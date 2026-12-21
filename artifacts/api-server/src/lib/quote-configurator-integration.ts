import { createHash, timingSafeEqual } from "node:crypto";
import type { RequestHandler } from "express";
import { z } from "zod";
import { and, eq, sql } from "drizzle-orm";
import { db, type User } from "@workspace/db";
import { commentsTable, etoRequestsTable, stageTransitionsTable, usersTable } from "@workspace/db/schema";
import { CreateEtoRequestBody } from "@workspace/api-zod";
import { allocateEtoNumber } from "./eto-number";
import { validateAndAdvance } from "./workflow";
import { hasRole } from "./roles";
import { isWholeBudget } from "./money";
import { ETO_FORM_OPTIONS } from "./eto-form-options";

/**
 * Lets the Quote Configurator create an ETO request and submit it to ART for one of our Sales users,
 * without that user signing in here. Only for calls that carry the shared key
 * QUOTE_CONFIGURATOR_API_KEY (server to server; the key never reaches a browser).
 *
 * It does exactly what a Sales user does in this app: New ETO Request (Draft), then Submit to ART
 * (ETO number assigned, request goes to the ART queue, ART is emailed). The requester is the Sales
 * user whose email the Quote Configurator sends. Attachments are added later in this app.
 */

export const QUOTE_CONFIGURATOR_KEY_ENV = "QUOTE_CONFIGURATOR_API_KEY";

function digest(value: string) {
  return createHash("sha256").update(value, "utf8").digest();
}

/** Accepts only "Authorization: Bearer <QUOTE_CONFIGURATOR_API_KEY>". */
export const requireQuoteConfiguratorKey: RequestHandler = (req, res, next) => {
  const expected = process.env[QUOTE_CONFIGURATOR_KEY_ENV]?.trim() ?? "";
  if (expected.length < 32) {
    res.status(503).json({ error: "The Quote Configurator connection is not set up in the ETO app", code: "NOT_CONFIGURED" });
    return;
  }
  const header = req.get("authorization") ?? "";
  const given = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!given || !timingSafeEqual(digest(given), digest(expected))) {
    res.status(401).json({ error: "Invalid Quote Configurator key", code: "BAD_KEY" });
    return;
  }
  next();
};

const oneOf = <T extends readonly string[]>(values: T, label: string) =>
  z.string().trim().refine((v) => (values as readonly string[]).includes(v), `${label} must be one of: ${values.join(", ")}`);

export const QuoteConfiguratorEtoBody = z.object({
  salesPersonEmail: z.string().trim().email("Sales person email is required"),
  /** Create even if this quote number already has an ETO request. */
  allowDuplicate: z.boolean().optional().default(false),
  proposal: z.object({
    id: z.number().int().positive().optional(),
    number: z.string().trim().max(100).optional(),
    url: z.string().trim().url().max(500).optional(),
  }).optional(),
  request: CreateEtoRequestBody.extend({
    distributor: oneOf(ETO_FORM_OPTIONS.distributor, "Distributor"),
    requestType: oneOf(ETO_FORM_OPTIONS.requestType, "Request Type"),
    machineType: oneOf(ETO_FORM_OPTIONS.machineType, "System Type"),
  }).refine((r) => isWholeBudget(r.budgetRange), {
    message: "Customer Budget must contain whole-number amounts (for example, 1000 - 2000)",
    path: ["budgetRange"],
  }),
});
export type QuoteConfiguratorEtoInput = z.infer<typeof QuoteConfiguratorEtoBody>;

export class IntegrationError extends Error {
  constructor(public status: number, public code: string, message: string, public details?: unknown) {
    super(message);
  }
}

/** The Sales user for this email (case-insensitive). */
export async function findSalesUser(email: string): Promise<User> {
  const [user] = await db.select().from(usersTable)
    .where(sql`lower(${usersTable.email}) = lower(${email.trim()})`).limit(1);
  if (!user) {
    throw new IntegrationError(403, "NOT_AN_ETO_USER", `${email} is not an ETO Tracker user. Ask an ETO admin to add them with the Sales role.`);
  }
  if (!hasRole(user, "sales")) {
    throw new IntegrationError(403, "NOT_SALES", `${user.name} (${user.email}) does not have the Sales role in ETO Tracker, so cannot create ETO requests.`);
  }
  return user;
}

export async function findRequestsForQuote(quoteNumber: string) {
  return db.select({ id: etoRequestsTable.id, etoNumber: etoRequestsTable.etoNumber, stage: etoRequestsTable.stage, createdAt: etoRequestsTable.createdAt })
    .from(etoRequestsTable)
    .where(sql`lower(trim(${etoRequestsTable.quoteNumber})) = lower(trim(${quoteNumber}))`);
}

/**
 * Creates the request and submits it to ART in one transaction: either both happen or neither.
 * Same rows as the app's own create and Submit to ART: request, the two stage-change records,
 * plus one comment saying where it came from.
 */
export async function createAndSubmitEtoRequest(input: QuoteConfiguratorEtoInput, user: User, sharedSchema: boolean) {
  const { toStage } = validateAndAdvance("draft", "submit", user.role);
  return db.transaction(async (tx) => {
    const [created] = await tx.insert(etoRequestsTable).values({
      ...input.request,
      quoteRevision: input.request.quoteRevision ?? "",
      testType: "",
      etoNumber: null,
      submittedById: user.id,
      stage: "draft",
    }).returning();

    await tx.insert(stageTransitionsTable).values({
      etoRequestId: created.id, actorId: user.id, simulatedRole: null,
      fromStage: "draft", toStage: "draft", decision: "submit", createdAt: created.createdAt,
    });

    const etoNumber = await allocateEtoNumber(tx, new Date(), sharedSchema);
    const [submitted] = await tx.update(etoRequestsTable)
      .set({ etoNumber, stage: toStage, assigneeId: null, updatedAt: new Date() })
      .where(and(eq(etoRequestsTable.id, created.id), eq(etoRequestsTable.stage, "draft")))
      .returning();

    await tx.insert(stageTransitionsTable).values({
      etoRequestId: created.id, actorId: user.id, simulatedRole: null,
      fromStage: "draft", toStage, decision: "submit", reason: null,
      includeEngineeringReview: null, includeProductionReview: null,
    });

    const p = input.proposal;
    const proposalText = p?.number ? `proposal ${p.number}` : "a proposal";
    await tx.insert(commentsTable).values({
      etoRequestId: created.id, authorId: user.id, simulatedRole: null,
      body: `Created and submitted to ART from the Quote Configurator (${proposalText}).${p?.url ? ` ${p.url}` : ""}`,
    });

    return submitted;
  });
}
