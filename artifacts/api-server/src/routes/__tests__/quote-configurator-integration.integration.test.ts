import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import express from "express";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eq, inArray } from "drizzle-orm";

const { sent } = vi.hoisted(() => ({ sent: [] as unknown[] }));
vi.mock("../../lib/email", () => ({
  sendTransitionEmails: vi.fn(async (ctx: unknown) => { sent.push(ctx); return true; }),
}));

import { db } from "@workspace/db";
import { commentsTable, etoRequestsTable, stageTransitionsTable, usersTable } from "@workspace/db/schema";
import integrationsRouter from "../integrations";
import { ETO_FORM_OPTIONS } from "../../lib/eto-form-options";

const KEY = "test-key-" + "x".repeat(40);
const users: (typeof usersTable.$inferSelect)[] = [];
let sales: typeof usersTable.$inferSelect;
let art: typeof usersTable.$inferSelect;

function app() {
  const a = express();
  a.use(express.json());
  a.use((req: any, _res, next) => { req.log = { error: vi.fn(), info: vi.fn(), warn: vi.fn() }; next(); });
  a.use("/api", integrationsRouter);
  a.use((err: unknown, _req: unknown, res: any, _next: unknown) => { console.error(err); res.status(500).json({ error: "Internal" }); });
  return a;
}

const request_ = (quoteNumber: string) => ({
  customerName: "Acme Labs",
  quoteNumber,
  distributor: "Yes",
  requestType: "Load Frame",
  machineType: "ST",
  expectedForceRange: "0-50",
  expectedForceUnit: "kN",
  expectedDisplacement: "500",
  expectedDisplacementUnit: "mm",
  materials: "Steel",
  specimenDimensions: "10 x 100 mm",
  resultsRequired: "Tensile strength",
  customDetails: "Special grips",
  budgetRange: "10000 - 20000",
  budgetCurrency: "USD",
});

beforeAll(async () => {
  process.env.QUOTE_CONFIGURATOR_API_KEY = KEY;
  const id = randomUUID().slice(0, 8);
  [sales] = await db.insert(usersTable).values({ authId: null, name: "Sales Person", email: `Sales.${id}@Example.com`, role: "sales" }).returning();
  [art] = await db.insert(usersTable).values({ authId: `art-${id}`, name: "Art Person", email: `art.${id}@example.com`, role: "art" }).returning();
  const [eng] = await db.insert(usersTable).values({ authId: `eng-${id}`, name: "Engineer", email: `eng.${id}@example.com`, role: "engineering" }).returning();
  users.push(sales, art, eng);
});

afterAll(async () => {
  const ids = (await db.select({ id: etoRequestsTable.id }).from(etoRequestsTable).where(inArray(etoRequestsTable.submittedById, users.map((u) => u.id)))).map((r) => r.id);
  if (ids.length) await db.delete(etoRequestsTable).where(inArray(etoRequestsTable.id, ids));
  await db.delete(usersTable).where(inArray(usersTable.id, users.map((u) => u.id)));
});

describe("Quote Configurator integration", () => {
  it("refuses calls without the right key, and says when the key is not set up", async () => {
    await request(app()).get("/api/integrations/quote-configurator/eto-form").expect(401);
    await request(app()).get("/api/integrations/quote-configurator/eto-form").set("Authorization", "Bearer wrong").expect(401);
    const saved = process.env.QUOTE_CONFIGURATOR_API_KEY;
    delete process.env.QUOTE_CONFIGURATOR_API_KEY;
    await request(app()).get("/api/integrations/quote-configurator/eto-form").set("Authorization", `Bearer ${KEY}`).expect(503);
    process.env.QUOTE_CONFIGURATOR_API_KEY = saved;
  });

  it("gives the form's choices, the same as the app's own form", async () => {
    const res = await request(app()).get("/api/integrations/quote-configurator/eto-form").set("Authorization", `Bearer ${KEY}`).expect(200);
    expect(res.body.options.requestType).toEqual([...ETO_FORM_OPTIONS.requestType]);
    const page = readFileSync(path.resolve(__dirname, "../../../../eto-tracker/src/pages/NewEtoRequest.tsx"), "utf8");
    const list = (name: string) => [...(page.match(new RegExp(`const ${name} = \\[([^\\]]*)\\]`))?.[1] ?? "").matchAll(/"([^"]+)"/g)].map((m) => m[1]);
    expect(list("DISTRIBUTOR_OPTIONS")).toEqual([...ETO_FORM_OPTIONS.distributor]);
    expect(list("REQUEST_TYPE_OPTIONS")).toEqual([...ETO_FORM_OPTIONS.requestType]);
    expect(list("MACHINE_TYPE_OPTIONS")).toEqual([...ETO_FORM_OPTIONS.machineType]);
    expect(list("CURRENCY_OPTIONS")).toEqual([...ETO_FORM_OPTIONS.budgetCurrency]);
    expect(list("FORCE_UNIT_OPTIONS")).toEqual([...ETO_FORM_OPTIONS.expectedForceUnit]);
    expect(list("DISPLACEMENT_UNIT_OPTIONS")).toEqual([...ETO_FORM_OPTIONS.expectedDisplacementUnit]);
  });

  it("creates the request for the Sales user, submits it to ART with an ETO number, and emails ART", async () => {
    const quoteNumber = `P-2026-${randomUUID().slice(0, 8)}`;
    const res = await request(app()).post("/api/integrations/quote-configurator/eto-requests")
      .set("Authorization", `Bearer ${KEY}`)
      .send({ salesPersonEmail: sales.email.toLowerCase(), proposal: { id: 7, number: quoteNumber, url: "https://quote.example/proposals/7" }, request: request_(quoteNumber) })
      .expect(201);
    expect(res.body.etoNumber).toMatch(/^ETO-\d{4,}$/);
    expect(res.body.stage).toBe("art-review");
    expect(res.body.submittedBy.email).toBe(sales.email);

    const [eto] = await db.select().from(etoRequestsTable).where(eq(etoRequestsTable.id, res.body.id));
    expect(eto).toMatchObject({ submittedById: sales.id, stage: "art-review", assigneeId: null, customerName: "Acme Labs", quoteNumber, distributor: "Yes" });
    const transitions = await db.select().from(stageTransitionsTable).where(eq(stageTransitionsTable.etoRequestId, eto.id));
    expect(transitions.map((t) => `${t.fromStage}>${t.toStage}:${t.decision}`).sort()).toEqual(["draft>art-review:submit", "draft>draft:submit"]);
    const [comment] = await db.select().from(commentsTable).where(eq(commentsTable.etoRequestId, eto.id));
    expect(comment.body).toContain(quoteNumber);

    await vi.waitFor(() => expect(sent.length).toBe(1));
    expect(sent[0]).toMatchObject({ etoId: eto.id, toStage: "art-review", decision: "submit", artEmails: expect.arrayContaining([art.email]) });
  });

  it("stops a second request for the same quote unless asked", async () => {
    const quoteNumber = `P-2026-${randomUUID().slice(0, 8)}`;
    const send = (allowDuplicate?: boolean) => request(app()).post("/api/integrations/quote-configurator/eto-requests")
      .set("Authorization", `Bearer ${KEY}`).send({ salesPersonEmail: sales.email, allowDuplicate, request: request_(quoteNumber) });
    await send().expect(201);
    const dup = await send().expect(409);
    expect(dup.body.code).toBe("DUPLICATE_QUOTE_NUMBER");
    expect(dup.body.existing).toHaveLength(1);
    await send(true).expect(201);
  });

  it("refuses unknown people and non-Sales users, and bad form values", async () => {
    const quoteNumber = `P-2026-${randomUUID().slice(0, 8)}`;
    const post = (body: object) => request(app()).post("/api/integrations/quote-configurator/eto-requests").set("Authorization", `Bearer ${KEY}`).send(body);
    expect((await post({ salesPersonEmail: "nobody@example.com", request: request_(quoteNumber) }).expect(403)).body.code).toBe("NOT_AN_ETO_USER");
    expect((await post({ salesPersonEmail: users[2].email, request: request_(quoteNumber) }).expect(403)).body.code).toBe("NOT_SALES");
    await post({ salesPersonEmail: sales.email, request: { ...request_(quoteNumber), requestType: "Spaceship" } }).expect(422);
    await post({ salesPersonEmail: sales.email, request: { ...request_(quoteNumber), budgetRange: "10.5k" } }).expect(422);
    await post({ salesPersonEmail: sales.email, request: { ...request_(quoteNumber), materials: "" } }).expect(422);
    expect(await db.select().from(etoRequestsTable).where(eq(etoRequestsTable.quoteNumber, quoteNumber))).toHaveLength(0);
  });

  it("shows the ETO list and detail read-only, exactly as a Sales user sees them", async () => {
    const quoteNumber = `P-2026-${randomUUID().slice(0, 8)}`;
    const created = await request(app()).post("/api/integrations/quote-configurator/eto-requests")
      .set("Authorization", `Bearer ${KEY}`)
      .send({ salesPersonEmail: sales.email, request: { ...request_(quoteNumber), customDetails: `Special zebra grips ${quoteNumber}` } })
      .expect(201);
    const id = created.body.id as number;
    const read = (path: string, email: string = sales.email) => request(app()).get(`/api/integrations/quote-configurator/read${path}`)
      .set("Authorization", `Bearer ${KEY}`).set("x-eto-user-email", email);

    // Search reaches the description (Custom Requests) through the app's own list query.
    const list = await read(`/eto-requests?search=${encodeURIComponent(`zebra grips ${quoteNumber}`)}&page=1&limit=50`).expect(200);
    expect(list.body.items.map((e: { id: number }) => e.id)).toEqual([id]);
    const mine = await read("/eto-requests?personalView=submitted&columnFilters=%7B%7D").expect(200);
    expect(mine.body.items.some((e: { id: number }) => e.id === id)).toBe(true);

    const detail = await read(`/eto-requests/${id}`).expect(200);
    expect(detail.body).toMatchObject({ id, quoteNumber, stage: "art-review", submittedByName: sales.name });
    const comments = await read(`/eto-requests/${id}/comments`).expect(200);
    expect(comments.body[0].body).toContain("Quote Configurator");
    const transitions = await read(`/eto-requests/${id}/transitions`).expect(200);
    expect(transitions.body.length).toBe(2);
    await read(`/eto-requests/${id}/attachments`).expect(200);
    await read(`/eto-requests/${id}/detail-changes`).expect(200);
    await read("/users").expect(200);

    // Engineering and production outputs are hidden from Sales, so they are not reachable at all.
    await read(`/eto-requests/${id}/engineering-output`).expect(404);
    await read(`/eto-requests/${id}/production-output`).expect(404);
    // Nothing can be changed, and unknown people get nothing.
    await request(app()).post(`/api/integrations/quote-configurator/read/eto-requests/${id}/comments`)
      .set("Authorization", `Bearer ${KEY}`).set("x-eto-user-email", sales.email).send({ body: "x" }).expect(404);
    expect((await read("/eto-requests", "nobody@example.com").expect(403)).body.code).toBe("NOT_AN_ETO_USER");
    await request(app()).get("/api/integrations/quote-configurator/read/eto-requests").set("x-eto-user-email", sales.email).expect(401);
  });
});