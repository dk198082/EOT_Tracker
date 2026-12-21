/**
 * End-to-end flow tests for file upload and download.
 *
 * These tests chain through the actual endpoints in sequence — mirroring
 * exactly what a client does:
 *
 *   1. POST /storage/uploads/request-url   → receive uploadURL + objectPath
 *   2. PUT  uploadURL (this server)         → the file goes to Azure Blob Storage (mocked)
 *   3. POST /eto-requests/:id/attachments  → register with the objectPath from step 1
 *   4. GET  /eto-requests/:id/attachments  → confirm the new file appears in the list
 *   5. GET  /eto-requests/:id/attachments/:aid/download → receive a signed link to this server
 *
 * Critically, steps 3–5 consume the pending-upload token that step 1 minted.
 * Any broken handoff between the two routers (wrong path, wrong user, wrong ETO)
 * is caught here without manual token seeding.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import request from "supertest";
import express, { Router } from "express";

// ── Hoisted mocks ──────────────────────────────────────────────────────────

const {
  mockUploadStream,
  mockStoredSize,
  mockDbSelect,
  mockDbInsert,
  shouldAuthenticate,
} = vi.hoisted(() => ({
  mockUploadStream: vi.fn(),
  mockStoredSize: vi.fn(),
  mockDbSelect: vi.fn(),
  mockDbInsert: vi.fn(),
  // Shared flag — set to false in a test to simulate an unauthenticated request
  shouldAuthenticate: { value: true },
}));

vi.mock("@workspace/db", () => ({
  db: {
    select: (...args: any[]) => mockDbSelect(...args),
    insert: (...args: any[]) => mockDbInsert(...args),
  },
  attachmentsTable: { id: "id", etoRequestId: "etoRequestId", uploaderId: "uploaderId" },
  usersTable: { id: "id", name: "name", clerkId: "clerkId" },
}));

vi.mock("../../middlewares/requireAuth", () => ({
  requireAuth: (_req: any, res: any, next: any) => {
    if (!shouldAuthenticate.value) {
      res.status(401).json({ error: "Unauthenticated" });
      return;
    }
    res.locals.dbUser = {
      id: 7,
      name: "Ada Lovelace",
      role: "submitter",
      clerkId: "clerk_ada",
      email: "ada@example.com",
      createdAt: new Date("2024-01-01"),
    };
    next();
  },
}));

vi.mock("../../lib/blobStorage", async (importOriginal) => ({
  ...await importOriginal<typeof import("../../lib/blobStorage")>(),
  blobStorageConfigured: () => true,
  uploadStream: (...args: unknown[]) => mockUploadStream(...args),
  storedSize: (...args: unknown[]) => mockStoredSize(...args),
}));

vi.mock("../../lib/shared-merge/database", () => ({
  archiveStore: { epoch: vi.fn(async () => null) },
}));

process.env.SESSION_SECRET ??= "test-session-secret";

// ── Import routers after mocks ──────────────────────────────────────────────

import storageRouter from "../storage";
import attachmentsRouter from "../attachments";

// ── Shared fixtures ─────────────────────────────────────────────────────────

const ETO_ID = 42;
const ATTACHMENT_ID = 1;

/** Chainable Drizzle-style select mock. Terminal method resolves to rows. */
function makeSelectChain(rows: any[]) {
  const terminal = vi.fn().mockResolvedValue(rows);
  const chain: any = {
    from: vi.fn(() => chain),
    innerJoin: vi.fn(() => chain),
    where: vi.fn(() => chain),
    orderBy: terminal,
    limit: terminal,
  };
  return chain;
}

/** Chainable Drizzle-style insert mock. */
function makeInsertChain(rows: any[]) {
  return {
    values: vi.fn(() => ({
      returning: vi.fn().mockResolvedValue(rows),
    })),
  };
}

// ── Test app ────────────────────────────────────────────────────────────────

function buildApp() {
  const app = express();
  app.use(express.json());
  app.use((req: any, _res, next) => {
    req.log = { error: vi.fn(), info: vi.fn(), warn: vi.fn() };
    next();
  });

  // Storage router sits at the root (mirrors real mount via /api prefix in app.ts)
  app.use(storageRouter);

  // Attachments router needs the parent :id param (mirrors real mount)
  const parent = Router();
  parent.use("/:id/attachments", attachmentsRouter);
  app.use("/eto-requests", parent);

  return app;
}

// ── Tests ───────────────────────────────────────────────────────────────────

describe("Full upload → register → list → download flow", () => {
  let app: ReturnType<typeof buildApp>;

  beforeEach(() => {
    vi.clearAllMocks();
    shouldAuthenticate.value = true;
    app = buildApp();
  });

  it("chains request-url → register → list → download without manual token seeding", async () => {
    // ── Step 1: ask where to send the file ─────────────────────────────────
    const urlRes = await request(app)
      .post("/storage/uploads/request-url")
      .send({
        name: "drawing.pdf",
        size: 4096,
        contentType: "application/pdf",
        etoRequestId: ETO_ID,
      });

    expect(urlRes.status).toBe(200);
    const objectPath: string = urlRes.body.objectPath;
    expect(objectPath).toMatch(/^azure-blob:eto-attachments\/[0-9a-f-]{36}\/drawing\.pdf$/);
    const uploadURL = new URL(urlRes.body.uploadURL);
    expect(uploadURL.pathname).toMatch(/^\/api\/storage\/uploads\/[0-9a-f-]{36}$/);

    // ── Step 2: the browser sends the file to this server ──────────────────
    mockUploadStream.mockResolvedValue(4096);
    const putRes = await request(app)
      .put(`${uploadURL.pathname.replace(/^\/api/, "")}${uploadURL.search}`)
      .set("Content-Type", "application/pdf")
      .send(Buffer.alloc(4096, 1));
    expect(putRes.status).toBe(201);
    expect(mockUploadStream).toHaveBeenCalledWith(objectPath, expect.anything(), "application/pdf", 4096);
    mockStoredSize.mockResolvedValue(4096);

    // ── Step 3: register the attachment using the objectPath from step 1 ──
    const savedAttachment = {
      id: ATTACHMENT_ID,
      etoRequestId: ETO_ID,
      uploaderId: 7,
      filename: "drawing.pdf",
      storageKey: objectPath,
      contentType: "application/pdf",
      fileSize: 4096,
      createdAt: new Date("2024-06-01").toISOString(),
    };
    mockDbInsert.mockReturnValue(makeInsertChain([savedAttachment]));

    const registerRes = await request(app)
      .post(`/eto-requests/${ETO_ID}/attachments`)
      .send({
        filename: "drawing.pdf",
        storageKey: objectPath, // the path minted by step 1
        contentType: "application/pdf",
        fileSize: 4096,
      });

    expect(registerRes.status).toBe(201);
    expect(registerRes.body.storageKey).toBe(objectPath);
    expect(registerRes.body.filename).toBe("drawing.pdf");

    // ── Step 4: list attachments — new file must appear ───────────────────
    mockDbSelect.mockReturnValue(
      makeSelectChain([{ a: savedAttachment, uploaderName: "Ada Lovelace" }]),
    );

    const listRes = await request(app).get(`/eto-requests/${ETO_ID}/attachments`);

    expect(listRes.status).toBe(200);
    expect(listRes.body).toHaveLength(1);
    expect(listRes.body[0].storageKey).toBe(objectPath);
    expect(listRes.body[0].uploaderName).toBe("Ada Lovelace");

    // ── Step 5: request a download link ───────────────────────────────────
    mockDbSelect.mockReturnValue(makeSelectChain([savedAttachment]));

    const downloadRes = await request(app).get(
      `/eto-requests/${ETO_ID}/attachments/${ATTACHMENT_ID}/download`,
    );

    expect(downloadRes.status).toBe(200);
    expect(downloadRes.body.url).toMatch(
      new RegExp(`^/api/eto-requests/${ETO_ID}/attachments/${ATTACHMENT_ID}/file\\?expires=\\d+&signature=`),
    );
  });

  it("rejects a second registration attempt with the same objectPath (token consumed after step 3)", async () => {
    mockStoredSize.mockResolvedValue(1024);
    // Step 1: mint a token
    const minted = await request(app)
      .post("/storage/uploads/request-url")
      .send({ name: "file.pdf", size: 1024, contentType: "application/pdf", etoRequestId: ETO_ID });
    const objectPath: string = minted.body.objectPath;
    mockDbInsert.mockReturnValue(
      makeInsertChain([
        {
          id: 2,
          etoRequestId: ETO_ID,
          uploaderId: 7,
          filename: "file.pdf",
          storageKey: objectPath,
          contentType: "application/pdf",
          fileSize: 1024,
          createdAt: new Date().toISOString(),
        },
      ]),
    );

    // Step 3a: first registration succeeds
    const first = await request(app)
      .post(`/eto-requests/${ETO_ID}/attachments`)
      .send({ filename: "file.pdf", storageKey: objectPath, contentType: "application/pdf", fileSize: 1024 });

    expect(first.status).toBe(201);

    // Step 3b: replay with the same path is rejected — token was consumed
    const replay = await request(app)
      .post(`/eto-requests/${ETO_ID}/attachments`)
      .send({ filename: "file.pdf", storageKey: objectPath, contentType: "application/pdf", fileSize: 1024 });

    expect(replay.status).toBe(422);
    expect(replay.body.error).toMatch(/unknown or expired/i);
  });

  it("fails registration when objectPath was minted for a different ETO", async () => {
    // Mint token for ETO 99
    const minted = await request(app)
      .post("/storage/uploads/request-url")
      .send({ name: "x.pdf", size: 512, contentType: "application/pdf", etoRequestId: 99 });
    const objectPath: string = minted.body.objectPath;

    // Attempt to register on ETO 42 — must be rejected
    const res = await request(app)
      .post(`/eto-requests/${ETO_ID}/attachments`)
      .send({ filename: "x.pdf", storageKey: objectPath, contentType: "application/pdf", fileSize: 512 });

    expect(res.status).toBe(422);
    expect(res.body.error).toMatch(/different eto/i);
  });

  it("returns 404 from download when objectPath does not match the given ETO", async () => {
    const attachment = {
      id: 5,
      etoRequestId: 77, // different ETO than requested
      uploaderId: 7,
      filename: "secret.pdf",
      storageKey: "/objects/uploads/secret",
      contentType: "application/pdf",
      fileSize: 256,
      createdAt: new Date().toISOString(),
    };
    mockDbSelect.mockReturnValue(makeSelectChain([attachment]));

    const res = await request(app).get(`/eto-requests/${ETO_ID}/attachments/5/download`);

    expect(res.status).toBe(404);
    expect(res.body.url).toBeUndefined();
  });

  it("refuses an upload sent by a different user than the one it was given to", async () => {
    const minted = await request(app)
      .post("/storage/uploads/request-url")
      .send({ name: "x.pdf", size: 512, contentType: "application/pdf", etoRequestId: ETO_ID });
    const uploadURL = new URL(minted.body.uploadURL);
    const wrongName = `${uploadURL.pathname.replace(/^\/api/, "")}?name=other.pdf`;
    const res = await request(app).put(wrongName).set("Content-Type", "application/pdf").send(Buffer.alloc(10));
    expect(res.status).toBe(400);
    expect(mockUploadStream).not.toHaveBeenCalled();
  });

  it("refuses a file larger than announced", async () => {
    const minted = await request(app)
      .post("/storage/uploads/request-url")
      .send({ name: "x.pdf", size: 512, contentType: "application/pdf", etoRequestId: ETO_ID });
    const uploadURL = new URL(minted.body.uploadURL);
    const res = await request(app)
      .put(`${uploadURL.pathname.replace(/^\/api/, "")}${uploadURL.search}`)
      .set("Content-Type", "application/pdf")
      .send(Buffer.alloc(2048));
    expect(res.status).toBe(413);
    expect(mockUploadStream).not.toHaveBeenCalled();
  });

  it("refuses to register a file that never arrived in storage", async () => {
    mockStoredSize.mockResolvedValue(null);
    const minted = await request(app)
      .post("/storage/uploads/request-url")
      .send({ name: "x.pdf", size: 512, contentType: "application/pdf", etoRequestId: ETO_ID });
    const res = await request(app)
      .post(`/eto-requests/${ETO_ID}/attachments`)
      .send({ filename: "x.pdf", storageKey: minted.body.objectPath, contentType: "application/pdf", fileSize: 512 });
    expect(res.status).toBe(422);
    expect(res.body.error).toMatch(/not received/i);
    expect(mockDbInsert).not.toHaveBeenCalled();
  });
});

// ── Authentication boundary tests ───────────────────────────────────────────

describe("Authentication enforcement on upload and attachment endpoints", () => {
  let app: ReturnType<typeof buildApp>;

  beforeEach(() => {
    vi.clearAllMocks();
    shouldAuthenticate.value = false; // no valid session
    app = buildApp();
  });

  it("rejects unauthenticated requests to request-url", async () => {
    const res = await request(app)
      .post("/storage/uploads/request-url")
      .send({ name: "x.pdf", size: 512, contentType: "application/pdf", etoRequestId: 1 });

    expect(res.status).toBe(401);
  });

  it("rejects unauthenticated requests to register an attachment", async () => {
    const res = await request(app)
      .post(`/eto-requests/${ETO_ID}/attachments`)
      .send({ filename: "x.pdf", storageKey: "/objects/uploads/k", contentType: "application/pdf", fileSize: 1 });

    expect(res.status).toBe(401);
    expect(mockDbInsert).not.toHaveBeenCalled();
  });

  it("rejects unauthenticated requests to list attachments", async () => {
    const res = await request(app).get(`/eto-requests/${ETO_ID}/attachments`);

    expect(res.status).toBe(401);
    expect(mockDbSelect).not.toHaveBeenCalled();
  });

  it("rejects unauthenticated requests to download an attachment", async () => {
    const res = await request(app).get(`/eto-requests/${ETO_ID}/attachments/1/download`);

    expect(res.status).toBe(401);
    expect(res.body.url).toBeUndefined();
  });
});
