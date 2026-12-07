import express from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PgDialect } from "drizzle-orm/pg-core";
const { select, predicates, limits, offsets, orders } = vi.hoisted(() => ({
  select: vi.fn(), predicates: [] as any[], limits: [] as number[], offsets: [] as number[], orders: [] as any[][],
}));
vi.mock("../../middlewares/requireAuth", () => ({
  requireAuth: (_req: unknown, res: any, next: () => void) => {
    res.locals.dbUser = { id: 1, role: "art" };
    next();
  },
}));
vi.mock("../../lib/objectStorage", () => ({ ObjectStorageService: class {} }));
vi.mock("@workspace/db", async importOriginal => ({
  ...await importOriginal<typeof import("@workspace/db")>(), db: { select },
}));
import router from "../eto-requests";
const app = express();
app.use("/eto-requests", router);

beforeEach(() => {
  vi.clearAllMocks();
  predicates.length = limits.length = offsets.length = orders.length = 0;
  select.mockImplementation((selection: any) => {
    const result = selection?.total ? [{ total: 61 }] : [];
    const query: any = {
      from: () => query,
      where: (predicate: any) => { predicates.push(predicate); return query; },
      groupBy: () => query,
      as: () => ({}),
      orderBy: (...order: any[]) => { orders.push(order); return query; },
      limit: (limit: number) => { limits.push(limit); return query; },
      offset: (offset: number) => { offsets.push(offset); return query; },
      then: (resolve: any, reject: any) => Promise.resolve(result).then(resolve, reject),
    };
    return query;
  });
});

describe("Request grid header filtering", () => {
  it("sorts the complete filtered result before applying page limits", async () => {
    const res = await request(app).get("/eto-requests").query({ sortBy: "customerName", sortDirection: "asc", page: 2, columnFilters: "{}", personalView: "engineering" });
    expect(res.status).toBe(200);
    const order = new PgDialect().sqlToQuery(orders[0][0]);
    expect(order.sql).toContain('"customer_name"');
    expect(order.sql).toContain("asc NULLS LAST");
    expect(offsets).toContain(50);
    expect(predicates.at(-1)).toBe(predicates.at(-2));
  });
  it.each([{ sortBy: "not-a-column" }, { sortDirection: "invalid" }, { sortBy: ["stage", "id"] }])("rejects invalid ordering %j", async query => {
    expect((await request(app).get("/eto-requests").query(query)).status).toBe(400);
    expect(select).not.toHaveBeenCalled();
  });
  it.each(["assigned", "engineering", "production", "submitted", "art"])(
    "paginates the authenticated user's %s report without expanding split families", async personalView => {
      const response = await request(app).get("/eto-requests").query({
        personalView, userId: "999", page: 2, splitFamilyId: 42,
      });
      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({ total: 61, totalGroups: 61, page: 2 });
      expect(predicates.at(-1)).toBe(predicates.at(-2));
      const query = new PgDialect().sqlToQuery(predicates.at(-1));
      expect(query.params).toContain(1);
      expect(query.params).not.toContain(999);
      expect(offsets).toContain(50);
    },
  );
  it.each(["unknown", ["engineering", "production"]])("rejects invalid personal reports %j", async personalView => {
    expect((await request(app).get("/eto-requests").query({ personalView })).status).toBe(400);
    expect(select).not.toHaveBeenCalled();
  });
  it("filters a dropdown employee selection by exact ID across the full result set", async () => {
    const response = await request(app).get("/eto-requests").query({
      columnFilters: JSON.stringify({ submittedById: "8", engineeringEnteredById: "27" }), page: 2,
    });
    expect(response.status).toBe(200);
    expect(predicates.at(-1)).toBe(predicates.at(-2));
    const query = new PgDialect().sqlToQuery(predicates.at(-1));
    expect(query.params).toEqual(expect.arrayContaining([8, 27]));
    expect(query.sql).not.toContain("ilike");
    expect(offsets).toContain(50);
  });
  it("applies combined filters before pagination and uses the same predicate for the count and page", async () => {
    const response = await request(app).get("/eto-requests").query({
      columnFilters: JSON.stringify({ customerName: "Customer", engineeringEnteredByName: "Engineer", createdOn: "2026-12-01" }),
      assigneeId: 7, stage: "production-review", page: 2, limit: 50,
    });
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ total: 61, totalGroups: 61, page: 2, items: [] });
    expect(predicates.at(-1)).toBe(predicates.at(-2));
    const query = new PgDialect().sqlToQuery(predicates.at(-1));
    expect(query.params).toEqual(expect.arrayContaining(["%Customer%", "%Engineer%", "2026-12-01", "production-review", 7]));
    expect(limits).toContain(50);
    expect(offsets).toContain(50);
  });
  it.each(['{', '{"createdOn":"2026-02-30"}', '{"unsupported":"x"}'])("rejects invalid filters before querying %s", async columnFilters => {
    const response = await request(app).get("/eto-requests").query({ columnFilters });
    expect(response.status).toBe(400);
    expect(select).not.toHaveBeenCalled();
  });
  it("supports the unassigned option without treating it as a real user ID", async () => {
    const response = await request(app).get("/eto-requests").query({ columnFilters: "{}", assigneeId: -1 });
    expect(response.status).toBe(200);
    expect(new PgDialect().sqlToQuery(predicates.at(-1)).sql).toContain('"assignee_id" is null');
  });
});
