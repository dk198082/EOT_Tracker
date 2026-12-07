import { z } from "zod";
import { and, eq, ilike, sql, type SQL } from "drizzle-orm";
import { etoRequestsTable, usersTable } from "@workspace/db/schema";
import { outputAuthorSelections, outputAuthorIdFilters, outputEnteredAtSelections } from "./output-authors";

const text = z.string().trim().max(200).optional();
const userId = z.union([z.number(), z.string().regex(/^[1-9]\d*$/)])
  .pipe(z.coerce.number().int().positive().max(2147483647)).optional();
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(value =>
  !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value,
  "Invalid calendar date",
).optional();

export const columnFilterSchema = z.object({
  etoNumber: text, customerName: text, machineType: text, quoteNumber: text,
  entity: text, distributor: text, requestType: text,
  submittedByName: text, artReviewEnteredByName: text,
  engineeringEnteredByName: text, productionEnteredByName: text, artFinalEnteredByName: text,
  submittedById: userId, artReviewEnteredById: userId,
  engineeringEnteredById: userId, productionEnteredById: userId, artFinalEnteredById: userId,
  createdOn: date, updatedOn: date, dueOn: date, artReviewEnteredOn: date,
  engineeringEnteredOn: date, productionEnteredOn: date, artFinalEnteredOn: date,
}).strict();

export function parseColumnFilters(raw: unknown) {
  try {
    return columnFilterSchema.safeParse(raw === undefined ? {} : typeof raw === "string" ? JSON.parse(raw) : null);
  } catch {
    return columnFilterSchema.safeParse(null);
  }
}

export function columnFilterPredicate(filters: z.infer<typeof columnFilterSchema>): SQL | undefined {
  const expressions = {
    etoNumber: sql<string>`COALESCE(${etoRequestsTable.etoNumber}, 'Draft')`,
    customerName: etoRequestsTable.customerName,
    machineType: etoRequestsTable.machineType,
    entity: etoRequestsTable.entity, distributor: etoRequestsTable.distributor, requestType: etoRequestsTable.requestType,
    quoteNumber: sql<string>`concat_ws(' ', ${etoRequestsTable.quoteNumber}, ${etoRequestsTable.quoteRevision})`,
    submittedByName: sql<string>`(SELECT sales_user.name FROM ${usersTable} sales_user WHERE sales_user.id = ${etoRequestsTable.submittedById})`,
    ...outputAuthorSelections,
  };
  const predicates: SQL[] = [];
  for (const key of Object.keys(expressions) as Array<keyof typeof expressions>) {
    const value = filters[key];
    if (value) predicates.push(ilike(expressions[key], `%${value.replace(/[\\%_]/g, "\\$&")}%`));
  }
  const userExpressions = { submittedById: sql<number | null>`${etoRequestsTable.submittedById}`, ...outputAuthorIdFilters };
  for (const key of Object.keys(userExpressions) as Array<keyof typeof userExpressions>) {
    const value = filters[key];
    if (value !== undefined) predicates.push(eq(userExpressions[key], value));
  }
  const dates = {
    createdOn: sql`${etoRequestsTable.createdAt}`, updatedOn: sql`${etoRequestsTable.updatedAt}`,
    artReviewEnteredOn: outputEnteredAtSelections.artReviewEnteredAt,
    engineeringEnteredOn: outputEnteredAtSelections.engineeringEnteredAt,
    productionEnteredOn: outputEnteredAtSelections.productionEnteredAt,
    artFinalEnteredOn: outputEnteredAtSelections.artFinalEnteredAt,
  };
  for (const key of Object.keys(dates) as (keyof typeof dates)[]) {
    if (filters[key]) predicates.push(sql`(${dates[key]} AT TIME ZONE 'UTC')::date = ${filters[key]}::date`);
  }
  if (filters.dueOn) predicates.push(sql`${etoRequestsTable.dueDate}::date = ${filters.dueOn}::date`);
  return and(...predicates);
}
