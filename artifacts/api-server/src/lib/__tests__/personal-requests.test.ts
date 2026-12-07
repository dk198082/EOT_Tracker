import { describe, expect, it } from "vitest";
import { PgDialect, QueryBuilder } from "drizzle-orm/pg-core";
import { etoRequestsTable } from "@workspace/db/schema";
import { personalRequestPredicate, personalViewSchema } from "../personal-requests";

const dialect = new PgDialect();
describe("Personal request reports", () => {
  it.each(["assigned", "engineering", "production", "submitted", "art"] as const)(
    "uses only the authenticated identity for %s", view => {
      const query = dialect.sqlToQuery(personalRequestPredicate(view, 37)!);
      expect(query.params).toContain(37);
      expect(query.sql).not.toMatch(/\.name|\.role|ilike/);
    },
  );
  it("matches all historical activity, not just the latest output author", () => {
    const query = dialect.sqlToQuery(personalRequestPredicate("engineering", 37)!);
    expect(query.sql).toContain("personal_transition.actor_id");
    expect(query.sql).toContain("personal_change.changed_by_id");
    expect(query.params).toContain("engineering-review");
    expect(query.params).toContain("engineering");
    expect(query.sql.toLowerCase()).not.toMatch(/limit|order by/);
    expect(query.sql).toContain('"sticky_engineer_user_id"');
  });
  it("includes Production's recorded reviewer without inferring current department membership", () => {
    const query = dialect.sqlToQuery(personalRequestPredicate("production", 37)!);
    expect(query.sql).toContain('"production_assignee_id"');
    expect(query.params).toContain("production-review");
  });
  it("does not count ART's handoff to Engineering as Engineering work", () => {
    const query = dialect.sqlToQuery(personalRequestPredicate("engineering", 37)!);
    expect(query.sql).toContain("personal_transition.from_stage IN");
    expect(query.sql).not.toContain("personal_transition.to_stage");
  });
  it("excludes terminal requests from current assignments", () => {
    const query = dialect.sqlToQuery(personalRequestPredicate("assigned", 37)!);
    expect(query.sql).toContain('"assignee_id"');
    for (const stage of ["won", "declined", "lost", "closed", "abandoned"]) expect(query.sql).toContain(`'${stage}'`);
  });
  it("keeps correlated request IDs qualified in single-table selections", () => {
    const query = new QueryBuilder().select({ id: etoRequestsTable.id }).from(etoRequestsTable)
      .where(personalRequestPredicate("engineering", 37)).toSQL();
    expect(query.sql).toContain('personal_transition.eto_request_id = "crm"."eto_requests"."id"');
    expect(query.sql).toContain('personal_change.eto_request_id = "crm"."eto_requests"."id"');
  });
  it.each(["other", "Engineering", ["assigned"], 7, null])("rejects unsupported report selections %j", value => {
    expect(personalViewSchema.safeParse(value).success).toBe(false);
  });
});
