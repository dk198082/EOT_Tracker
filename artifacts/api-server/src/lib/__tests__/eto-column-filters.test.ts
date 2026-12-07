import { describe, expect, it } from "vitest";
import { PgDialect, QueryBuilder } from "drizzle-orm/pg-core";
import { etoRequestsTable } from "@workspace/db/schema";
import { columnFilterPredicate, parseColumnFilters } from "../eto-column-filters";
import { outputAuthorSelections, outputEnteredAtSelections } from "../output-authors";

const dialect = new PgDialect();

describe("ETO column filters", () => {
  it.each(["entity", "distributor", "requestType"])("supports optional %s column filters", key => {
    const parsed = parseColumnFilters(JSON.stringify({ [key]: "100%_Example" }));
    expect(parsed.success).toBe(true);
    if (!parsed.success) return;
    expect(dialect.sqlToQuery(columnFilterPredicate(parsed.data)!).params).toEqual(["%100\\%\\_Example%"]);
  });
  it.each(["updatedOn", "dueOn", "artReviewEnteredOn", "engineeringEnteredOn", "productionEnteredOn", "artFinalEnteredOn"])(
    "supports optional %s date filters and rejects invalid dates", key => {
      const parsed = parseColumnFilters(JSON.stringify({ [key]: "2026-12-01" }));
      expect(parsed.success).toBe(true);
      if (!parsed.success) return;
      expect(dialect.sqlToQuery(columnFilterPredicate(parsed.data)!).params).toContain("2026-12-01");
      expect(parseColumnFilters(JSON.stringify({ [key]: "2026-02-30" })).success).toBe(false);
    },
  );
  it("filters System Type using the stored machine type with escaped text matching", () => {
    const parsed = parseColumnFilters(JSON.stringify({ machineType: "100%_System" }));
    expect(parsed.success).toBe(true);
    if (!parsed.success) return;
    const query = dialect.sqlToQuery(columnFilterPredicate(parsed.data)!);
    expect(query.sql).toContain('"machine_type" ilike');
    expect(query.params).toEqual(["%100\\%\\_System%"]);
  });
  it.each(["submittedById", "artReviewEnteredById", "engineeringEnteredById", "productionEnteredById", "artFinalEnteredById"])(
    "accepts an exact user selection for %s", key => {
      const parsed = parseColumnFilters(JSON.stringify({ [key]: "27" }));
      expect(parsed.success).toBe(true);
      if (!parsed.success) return;
      const query = dialect.sqlToQuery(columnFilterPredicate(parsed.data)!);
      expect(query.params).toContain(27);
      expect(query.params).not.toContain("%27%");
      expect(query.sql).not.toContain("ilike");
    },
  );
  it.each([0, -1, 1.5, true, [], "27x", "1 OR 1=1", 2147483648])(
    "rejects invalid employee selections %j", value => {
      expect(parseColumnFilters(JSON.stringify({ engineeringEnteredById: value })).success).toBe(false);
    },
  );
  it.each([undefined, "{}", '{"customerName":"Example","engineeringEnteredByName":"Engineer","createdOn":"2026-12-01"}'])(
    "accepts supported column filters %s", value => expect(parseColumnFilters(value).success).toBe(true),
  );
  it.each(['{', 'null', '[]', '{"unknown":"x"}', '{"createdOn":"2026-02-30"}', '{"createdOn":"not a date"}', '{"customerName":123}', ["{}"]])(
    "rejects malformed filters %j", value => expect(parseColumnFilters(value).success).toBe(false),
  );
  it("combines filters with parameterized, literal text matches", () => {
    const parsed = parseColumnFilters('{"customerName":"100%_Test","engineeringEnteredByName":"O\'Brien","quoteNumber":"Q1","createdOn":"2026-12-01"}');
    expect(parsed.success).toBe(true);
    if (!parsed.success) return;
    const query = dialect.sqlToQuery(columnFilterPredicate(parsed.data)!);
    expect(query.params).toContain("%100\\%\\_Test%");
    expect(query.params).toContain("%O'Brien%");
    expect(query.params).toContain("2026-12-01");
    expect(query.sql).toContain(" and ");
    expect(query.sql).not.toContain("O'Brien");
  });
  it("does not restrict the list for an empty filter object", () => {
    expect(columnFilterPredicate({})).toBeUndefined();
  });
});

describe("Output author selection", () => {
  it.each([
    ["artReviewEnteredByName", "artReviewEnteredAt"],
    ["engineeringEnteredByName", "engineeringEnteredAt"],
    ["productionEnteredByName", "productionEnteredAt"],
    ["artFinalEnteredByName", "artFinalEnteredAt"],
  ] as const)("selects the timestamp from the exact same activity as %s", (nameKey, timeKey) => {
    const name = dialect.sqlToQuery(outputAuthorSelections[nameKey]);
    const time = dialect.sqlToQuery(outputEnteredAtSelections[timeKey]);
    expect(time.params).toEqual(name.params);
    expect(time.sql).toContain("ORDER BY activity.occurred_at DESC, activity.priority DESC, activity.id DESC LIMIT 1");
    expect(time.sql).toContain("SELECT latest.occurred_at");
  });
  it("keeps the outer request ID qualified even in a single-table SELECT", () => {
    const query = new QueryBuilder().select(outputAuthorSelections).from(etoRequestsTable).toSQL();
    expect(query.sql).toContain('st.eto_request_id = "crm"."eto_requests"."id"');
    expect(query.sql).toContain('dc.eto_request_id = "crm"."eto_requests"."id"');
  });
  it.each(Object.entries(outputAuthorSelections))("uses recorded activity rather than assignments for %s", (_key, expression) => {
    const query = dialect.sqlToQuery(expression);
    expect(query.sql).toContain("st.actor_id");
    expect(query.sql).toContain("dc.changed_by_id");
    expect(query.sql).toContain("ORDER BY activity.occurred_at DESC");
    expect(query.sql).not.toContain("assignee_id");
  });
  it("excludes reassignment and return events from output authors", () => {
    expect(dialect.sqlToQuery(outputAuthorSelections.engineeringEnteredByName).params).toEqual(["engineering-quote-ready", "engineering"]);
    expect(dialect.sqlToQuery(outputAuthorSelections.productionEnteredByName).params).toEqual(["production-approve", "production"]);
    expect(dialect.sqlToQuery(outputAuthorSelections.artReviewEnteredByName).params).toEqual(["approve-engineering", null]);
  });
});
