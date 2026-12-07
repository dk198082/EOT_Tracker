import { describe, expect, it } from "vitest";
import { PgDialect, QueryBuilder } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { etoRequestsTable } from "@workspace/db/schema";
import { etoRequestOrder, requestSortSchema } from "../eto-request-sort";

const dialect = new PgDialect();
const stage = sql<string>`${etoRequestsTable.stage}`;
describe("ETO grid ordering", () => {
  it.each(requestSortSchema.shape.sortBy.unwrap().options)("supports %s in both directions with stable null-last ordering", sortBy => {
    for (const sortDirection of ["asc", "desc"] as const) {
      const order = etoRequestOrder({ sortBy, sortDirection }, stage)!;
      expect(dialect.sqlToQuery(order[0]).sql).toContain(`${sortDirection} NULLS LAST`);
      expect(dialect.sqlToQuery(order[1]).sql).toContain('"id" DESC');
      expect(new QueryBuilder().select({ id: etoRequestsTable.id }).from(etoRequestsTable).orderBy(...order).toSQL().sql).not.toContain("undefined");
    }
  });
  it("keeps existing default ordering when no explicit column is selected", () => {
    expect(etoRequestOrder({ sortDirection: "desc" }, stage)).toBeUndefined();
  });
  it.each([
    { sortBy: "customerName; DROP TABLE users" }, { sortBy: ["stage"] },
    { sortBy: "password" }, { sortDirection: "desc;select" }, { sortDirection: ["asc"] },
  ])("rejects invalid sorting before making a query: %j", value => {
    expect(requestSortSchema.safeParse(value).success).toBe(false);
  });
  it("qualifies user lookup correlations even in single-table queries", () => {
    const order = etoRequestOrder({ sortBy: "assigneeName", sortDirection: "asc" }, stage)!;
    const query = new QueryBuilder().select({ id: etoRequestsTable.id }).from(etoRequestsTable).orderBy(...order).toSQL();
    expect(query.sql).toContain('sort_user.id = "crm"."eto_requests"."assignee_id"');
  });
});
