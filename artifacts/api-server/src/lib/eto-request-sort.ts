import { sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { etoRequestsTable, usersTable } from "@workspace/db/schema";
import { outputAuthorSelections, outputEnteredAtSelections } from "./output-authors";

export const requestSortSchema = z.object({
  sortBy: z.enum([
    "etoNumber", "customerName", "machineType", "quoteNumber", "stage", "assigneeName",
    "submittedByName", "artReviewEnteredByName", "engineeringEnteredByName", "productionEnteredByName",
    "artFinalEnteredByName", "createdAt", "entity", "dueDate", "updatedAt", "requestType", "distributor",
    "artReviewEnteredAt", "engineeringEnteredAt", "productionEnteredAt", "artFinalEnteredAt",
  ]).optional(),
  sortDirection: z.enum(["asc", "desc"]).default("desc"),
});
type Sort = z.infer<typeof requestSortSchema>;

/** Expressions work in both the ID page query and the joined row query. */
export function etoRequestOrder(sort: Sort, effectiveStage: SQL<string>): SQL[] | undefined {
  if (!sort.sortBy) return undefined;
  const qualified = (column: { name: string }) => sql`${etoRequestsTable}.${sql.identifier(column.name)}`;
  const userName = (column: { name: string }) => sql<string>`(
    SELECT sort_user.name FROM ${usersTable} sort_user WHERE sort_user.id = ${qualified(column)}
  )`;
  const expressions = {
    etoNumber: etoRequestsTable.etoNumber, customerName: etoRequestsTable.customerName,
    machineType: etoRequestsTable.machineType, quoteNumber: sql`concat_ws(' ', ${etoRequestsTable.quoteNumber}, ${etoRequestsTable.quoteRevision})`,
    stage: effectiveStage, assigneeName: userName(etoRequestsTable.assigneeId),
    submittedByName: userName(etoRequestsTable.submittedById), ...outputAuthorSelections,
    createdAt: etoRequestsTable.createdAt, entity: etoRequestsTable.entity, dueDate: etoRequestsTable.dueDate,
    updatedAt: etoRequestsTable.updatedAt, requestType: etoRequestsTable.requestType, distributor: etoRequestsTable.distributor,
    ...outputEnteredAtSelections,
  };
  const dateColumns = new Set(["createdAt", "updatedAt", "dueDate", ...Object.keys(outputEnteredAtSelections)]);
  const value = expressions[sort.sortBy];
  const expression = dateColumns.has(sort.sortBy) ? sql`${value}` : sql`lower(nullif(trim((${value})::text), ''))`;
  return [sql`${expression} ${sql.raw(sort.sortDirection)} NULLS LAST`, sql`${etoRequestsTable.id} DESC`];
}
