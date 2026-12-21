import { Router } from "express";
import usersRouter from "./users";
import etoRequestsRouter from "./eto-requests";
import transitionsRouter from "./transitions";
import commentsRouter from "./comments";
import attachmentsRouter from "./attachments";
import outputsRouter from "./outputs";
import { sharedArchiveMiddleware } from "../lib/shared-merge/runtime";
import { db } from "@workspace/db";
import { usersTable } from "@workspace/db/schema";
import { eq } from "drizzle-orm";
import { sendTransitionEmails } from "../lib/email";
import { archiveStore } from "../lib/shared-merge/database";
import { ETO_FORM_DEFAULTS, ETO_FORM_OPTIONS } from "../lib/eto-form-options";
import {
  createAndSubmitEtoRequest,
  findRequestsForQuote,
  findSalesUser,
  IntegrationError,
  QuoteConfiguratorEtoBody,
  requireQuoteConfiguratorKey,
} from "../lib/quote-configurator-integration";

/**
 * Server-to-server endpoints for the Quote Configurator. Every call needs the shared key
 * (see lib/quote-configurator-integration.ts). Nothing here is used by this app's own screens.
 */
const router = Router();
router.use("/integrations/quote-configurator", requireQuoteConfiguratorKey);

/** The form's choices, so the Quote Configurator shows the same lists as this app. */
router.get("/integrations/quote-configurator/eto-form", (_req, res) => {
  res.json({ options: ETO_FORM_OPTIONS, defaults: ETO_FORM_DEFAULTS });
});

/** ETO requests that already use this quote number. */
router.get("/integrations/quote-configurator/eto-requests", async (req, res, next) => {
  try {
    const quoteNumber = String(req.query.quoteNumber ?? "").trim();
    if (!quoteNumber) { res.status(400).json({ error: "quoteNumber is required" }); return; }
    res.json({ items: await findRequestsForQuote(quoteNumber) });
  } catch (err) { next(err); }
});

/** Create the request for the Sales user and submit it to ART. */
router.post("/integrations/quote-configurator/eto-requests", async (req, res, next) => {
  const parsed = QuoteConfiguratorEtoBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(422).json({ error: parsed.error.issues[0]?.message ?? "Validation failed", issues: parsed.error.issues });
    return;
  }
  const input = parsed.data;
  try {
    const user = await findSalesUser(input.salesPersonEmail);
    if (!input.allowDuplicate) {
      const existing = await findRequestsForQuote(input.request.quoteNumber);
      if (existing.length) {
        res.status(409).json({
          error: `Quote ${input.request.quoteNumber} already has ${existing.length === 1 ? "an ETO request" : `${existing.length} ETO requests`}`,
          code: "DUPLICATE_QUOTE_NUMBER",
          existing,
        });
        return;
      }
    }
    let epoch: string | null;
    try {
      epoch = await archiveStore.epoch();
    } catch (err) {
      req.log?.error({ err }, "Archive schema check failed");
      res.status(503).json({ error: "ETO Tracker database is not available right now", code: "ARCHIVE_SCHEMA_UNAVAILABLE" });
      return;
    }
    const eto = await createAndSubmitEtoRequest(input, user, Boolean(epoch));
    req.log?.info({ etoId: eto.id, etoNumber: eto.etoNumber, by: user.id }, "ETO request created from the Quote Configurator");
    res.status(201).json({
      id: eto.id,
      etoNumber: eto.etoNumber,
      stage: eto.stage,
      customerName: eto.customerName,
      quoteNumber: eto.quoteNumber,
      createdAt: eto.createdAt,
      submittedBy: { name: user.name, email: user.email },
    });

    // Same "submitted to ART" emails as the app's own Submit to ART; errors never affect the answer.
    void (async () => {
      const artUsers = await db.select({ email: usersTable.email }).from(usersTable).where(eq(usersTable.role, "art"));
      await sendTransitionEmails({
        etoId: eto.id,
        etoNumber: eto.etoNumber ?? `Draft #${eto.id}`,
        customerName: eto.customerName,
        fromStage: "draft",
        toStage: eto.stage,
        assigneeEmail: null,
        assigneeName: null,
        prevAssigneeEmail: null,
        artEmails: artUsers.map((u) => u.email),
        submitterEmail: user.email,
        submitterName: user.name,
        decision: "submit",
        dueDate: eto.dueDate ?? null,
        quoteNumber: eto.quoteNumber,
      });
    })().catch((err) => req.log?.error({ err }, "Workflow email notification failed"));
  } catch (err) {
    if (err instanceof IntegrationError) {
      res.status(err.status).json({ error: err.message, code: err.code });
      return;
    }
    next(err);
  }
});

/**
 * Read-only: the ETO Requests list and detail inside the Quote Configurator, exactly as a Sales user
 * sees them here. The call is passed to this app's own routes (same filters, sorting, search,
 * archive rules and Sales restrictions), as the Sales user named in x-eto-user-email, always with
 * the Sales role. Only the GET paths below are allowed; nothing can be changed this way.
 */
const READ_PATHS = [
  /^\/users$/,
  /^\/eto-requests$/,
  /^\/eto-requests\/\d+$/,
  /^\/eto-requests\/\d+\/(?:comments|transitions|attachments|art-final-output|detail-changes)$/,
  /^\/eto-requests\/\d+\/attachments\/\d+\/download$/,
];
export const isQuoteConfiguratorReadPath = (path: string) => READ_PATHS.some((re) => re.test(path));

const readRouter = Router();
readRouter.use(sharedArchiveMiddleware(archiveStore));
readRouter.use("/users", usersRouter);
readRouter.use("/eto-requests", etoRequestsRouter);
readRouter.use("/eto-requests/:id/transitions", transitionsRouter);
readRouter.use("/eto-requests/:id/comments", commentsRouter);
readRouter.use("/eto-requests/:id/attachments", attachmentsRouter);
readRouter.use("/eto-requests/:id", outputsRouter);

router.get(/^\/integrations\/quote-configurator\/read(\/.*)$/, async (req, res, next) => {
  const path = (req.params as Record<string, string>)[0] ?? "";
  if (!isQuoteConfiguratorReadPath(path)) {
    res.status(404).json({ error: "Not available to the Quote Configurator", code: "NOT_ALLOWED" });
    return;
  }
  const email = req.get("x-eto-user-email")?.trim();
  if (!email) {
    res.status(400).json({ error: "x-eto-user-email is required", code: "NO_USER" });
    return;
  }
  try {
    const user = await findSalesUser(email);
    // The Sales view, whatever other role the person has here.
    res.locals.quoteConfiguratorUser = { ...user, role: "sales" };
    const query = req.url.includes("?") ? req.url.slice(req.url.indexOf("?")) : "";
    req.url = `${path}${query}`;
    readRouter(req, res, next);
  } catch (err) {
    if (err instanceof IntegrationError) {
      res.status(err.status).json({ error: err.message, code: err.code });
      return;
    }
    next(err);
  }
});

export default router;
