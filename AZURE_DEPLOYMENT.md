# ETO Tracker: Azure deployment notes (21 December 2026)

This replaces the 16 December `AZURE_DEPLOYMENT.md`. It compares that package
(ETO-Tracker-azure-ready-16122026, built on Replit commit `7342ff8`, 15 Dec) with the current Replit app
(commit `64b8df5`, 21 Dec), lists what is new, what was changed to make the app publishable on Azure,
what you must set in Azure, and what is still broken or worth changing.

**Unlike earlier rounds, the Azure files are now part of the Replit project** (`Dockerfile`,
`.dockerignore`, `deploy/`, the `app.ts` and `trustedOrigins.ts` changes). They are no longer lost on the
next export, so they don't need re-applying each time.

---

## 1. New since the 16 December package (8 commits, all in Replit)

| # | Change | Files | Effect on Azure |
|---|---|---|---|
| **N1** | **Sales Configurator integration: create and submit ETO requests server to server.** The Sales Configurator sends the New ETO Request form here with a shared key; the request is created for the Sales user (by email), numbered and moved to ART review, as if the user had submitted it. | `routes/integrations.ts`, `lib/quote-configurator-integration.ts`, `lib/eto-form-options.ts` | Needs `QUOTE_CONFIGURATOR_API_KEY`. |
| **N2** | **Read door for the Sales Configurator's ETO Requests pages** (list, detail, comments, history, attachments), read-only, with the Sales view of the user found by email. | `routes/integrations.ts`, `middlewares/requireAuth.ts` (accepts the user only after the key check) | Same key. |
| **N3** | **Sign-in return path:** links opened from the Sales Configurator (`?source=quote-configurator`) come back to the same page after sign-in; `/\host` is now refused as a return path (it was an open-redirect gap). | `routes/auth.ts`, `eto-tracker/src/App.tsx`, `lib/replit-auth-web/src/use-auth.ts` | None. |
| **N4** | **Attachments in Azure Blob Storage only.** Upload goes through this server (`PUT /api/storage/uploads/<id>`), checked to have arrived before it is saved; open/download use a 5-minute signed link (`/file`), which also works for Sales Configurator users; preview, delete, split copy and text search read Blob. | `lib/blobStorage.ts` (new), `routes/storage.ts`, `routes/attachments.ts`, `routes/eto-requests.ts`, `routes/index.ts`, `lib/attachmentTextExtractor.ts`, `lib/pendingUploads.ts`, `app.ts` | Needs the `AZURE_STORAGE_*` settings. Removes the Replit storage service, which does not exist on Azure. |
| **N5** | **`@google-cloud/storage` and `google-auth-library` removed**; `@azure/storage-blob` and `@azure/identity` added. `lib/objectStorage.ts` and `lib/objectAcl.ts` deleted. | `package.json`, `pnpm-lock.yaml` | Fewer packages in the image. |
| **N6** | **One-time copy of old Replit files to Blob** (already run in Replit: 2 copied, 4 were missing, see section 5). | `scripts/copyAttachmentsToBlob.ts`, `scripts/replitStorageReader.ts` | Replit only; never runs on Azure. |
| **N7** | **`app.ts` Azure changes now kept in Replit:** trust the Azure proxy, unknown `/api` paths answer JSON 404, serve the built web app when `STATIC_DIR` is set. | `app.ts` | Needed for the single container. |

Business logic from the 16 December round (ETO-NNNN numbering, Return to Quoted, Won/Lost emails,
Sales not seeing Engineering/Production output, "Split Request" wording) is unchanged.

---

## 2. Changed in this package to make it publishable

| # | Change | Why |
|---|---|---|
| **C1** | **`Dockerfile` installs the packages the server bundle leaves out** (`@azure/storage-blob`, `@azure/identity`, `officeparser`, `tesseract.js`) through `deploy/docker-runtime-deps.mjs`, pinned to the versions in the lockfile. | **The 16 December image could not start:** it copied only `dist/`, so `node dist/index.mjs` stopped with `ERR_MODULE_NOT_FOUND`. Its boot test was run in the project folder, where the packages exist, so it did not show this. |
| **C2** | **`tesseract.js` named explicitly** for the image. | Text search of picture attachments runs `node -e "import Tesseract from 'tesseract.js'"` in a child process, which the bundle does not show; without it, picture text search fails in the container. |
| **C3** | `Dockerfile` pins **pnpm 10.28.0** (same as Replit). | `corepack enable` alone picks whatever pnpm it ships with, which may read the lockfile differently. |
| **C4** | **`lib/trustedOrigins.ts`: `APP_PUBLIC_ORIGIN`** added to the allowed origins (from the 16 December package; missing in Replit until now). | On Azure the Replit domains are empty, so without it credentialed requests from the app's own address are refused. |
| **C5** | `.dockerignore` (same as 16 December). | Smaller, faster builds. |
| **C6** | **Test fixes** (tests only, no app code): `eto-numbering.integration.test.ts` now expects `ETO-NNNN`; `users-role.integration.test.ts` mocks `requireAuthAllowNone` too; `auth-callback.integration.test.ts` stubs the request logger and lets the Admin Console check pass. | These were the 3 open test bugs flagged on 16 December. |

Not taken from the 16 December package: the `.gitignore` `.config/` line (Replit uses that folder; it does
not affect Azure) and the empty `artifacts/api-server/scripts` folder.

---

## 3. What you must set in Azure

Container: listens on **port 24972** (`EXPOSE 24972`). On App Service set `WEBSITES_PORT=24972`; on
Container Apps set the target port to 24972. `NODE_ENV=production` and `STATIC_DIR=/app/public` are set
in the image.

**Run exactly one instance (min = max = 1 replica)** until the points in section 4 (S2) are changed.

| Setting | Value | If missing |
|---|---|---|
| `APP_PUBLIC_ORIGIN` | This app's Azure address, e.g. `https://eto-tracker.azurewebsites.net` | Browser requests refused (CORS) |
| `APP_BASE_URL` | Same address (must be HTTPS); used in email links | Emails with links fail |
| `SESSION_SECRET` | Long random string; also signs attachment links | Sign-in and attachment links fail |
| `ENTRA_TENANT_ID` (or `AZURE_TENANT_ID` / `TENANT_ID`), `CLIENT_ID`, `CLIENT_SECRET` | App Registration values | No sign-in, no emails |
| `GRAPH_SENDER_EMAIL` | Mailbox emails are sent from | Emails off (logged, no crash) |
| `ADMIN_CONSOLE_URL` (HTTPS), `ADMIN_CONSOLE_API_KEY`, `ADMIN_CONSOLE_APP_NAME` | App name **exactly** as registered in the Admin Console | **Every sign-in answers 503** |
| `AZURE_PG_HOST`, `AZURE_PG_PORT`, `AZURE_PG_DATABASE` (`d365crm`), `AZURE_PG_SCHEMA` (`crm`), `AZURE_PG_SP_USER`, `AZURE_PG_PASSWORD`, `AZURE_PG_SSLMODE` | The app's only database | App does not start |
| `AZURE_STORAGE_ACCOUNT_NAME`, `AZURE_STORAGE_CONTAINER_NAME`, `AZURE_STORAGE_TENANT_ID`, `AZURE_STORAGE_CLIENT_ID`, `AZURE_STORAGE_CLIENT_SECRET`, `AZURE_STORAGE_BLOB_ENDPOINT` (`.blob.core.windows.net`) | Same values as in Replit | Uploads answer "File storage is not set up" |
| `QUOTE_CONFIGURATOR_API_KEY` | ≥ 32 characters; **same value** as the Sales Configurator's `ETO_APP_API_KEY` | Sales Configurator cannot create or read ETO requests |
| `LOG_LEVEL` | Optional (`info`) | |

**Not used on Azure:** `DATABASE_URL`, `PRIVATE_OBJECT_DIR`, `REPLIT_DEV_DOMAIN`, `REPLIT_DOMAINS`.

**Elsewhere:**
- **Entra App Registration:** add redirect URI `https://<ETO Azure address>/api/auth/callback`, and the
  address itself as a front-channel / post-logout URI.
- **Sales Configurator:** set `ETO_APP_URL` to the ETO Azure address (it defaults to the Replit address).
- **Storage account:** the App Registration in `AZURE_STORAGE_CLIENT_ID` needs *Storage Blob Data
  Contributor* (already working in Replit).
- **Outbound network** from the container: `login.microsoftonline.com`, `graph.microsoft.com`, the Admin
  Console, the PostgreSQL server, the storage account, and `cdn.jsdelivr.net` (picture text search
  downloads its English language file once per start; see S3).
- **Database:** nothing to migrate; it is the same `d365crm` database Replit uses. **Do not run
  `drizzle-kit push`/`push-force` against it** from Azure or a build step.

---

## 4. Broken code and suggestions (not changed here)

**B1. Shared-merge guard still counts 18 tables; there are 20.** `lib/shared-merge/contracts.ts` line 99.
The two tables added since the guard was written are `crm.eto_email_notification_settings` (29 Oct) and
`crm.eto_email_delivery_events` (5 Nov). It only affects the offline merge tooling and its tests (30 of the
31 remaining test failures, plus the `shared-archive` test file); **the running app is not affected**.
Fix: decide how those two tables are merged (probably like the other settings / history tables), then
change 18 to 20. I did not change it because the guard exists to force that review.

**S1. One-time start-up jobs tied to one person.** `lib/etoSubmitterImport.ts` and `lib/roleImport.ts`
contain `jseidler@tiniusolsen.com`. They run on production starts while there is no shared-archive epoch
and log "One-time ETO submitter reassignment failed" when that user is not found. Remove them once you
confirm they have done their job.

**S2. Keep one instance, or change two things first.**
- Upload permissions (`lib/pendingUploads.ts`) are kept **in memory**. With two instances, a file
  requested on one and sent to the other is refused, and a restart between "attach" and "save" loses the
  upload (the user attaches again). Moving them to a small database table would remove this.
- The **08:00 UTC reminder job and the start-up reminder sweep** run in every instance, so two instances
  could send reminders twice.

**S3. Picture text search downloads its language file from the internet.** If outbound access to
`cdn.jsdelivr.net` is blocked, searching text inside picture attachments fails (logged, the attachment
still works). To make it independent: add `@tesseract.js-data/eng` and point `langPath` at it.

**S4. Four old attachments have no file** (ETO-0001 and ETO-0002, the TUKE / TQO-16778 documents, added
12 Nov). They were already missing in Replit storage and cannot be copied. Re-attach them from the
originals, then delete the old entries.

**S5. Sign-in builds its return address from the `X-Forwarded-Host` / `Host` headers** (`routes/auth.ts`
`getOrigin`). Azure App Service and Container Apps pass the public host, so this works; if you put Front Door
or a custom domain in front, make sure it forwards the public host, or sign-in will return to the wrong
address (Entra will refuse an unregistered one).

---

## 5. Verified

- **Container build, step by step** (same commands and files as the Dockerfile after `.dockerignore`, pnpm
  10.28.0): install with the frozen lockfile, typecheck, web build, server build, runtime packages. Docker
  itself was not available here.
- **Assembled image started** with `STATIC_DIR` and `APP_PUBLIC_ORIGIN`: `/` 200, `/eto-requests/123` 200,
  `/api/healthz` 200, `/api/eto-requests` 401, unknown `/api` path 404, CORS allows the Azure address,
  an attachment read from Blob through the Sales Configurator read door 200 (300,000 bytes).
- `tesseract.js` loads inside the image (it fails without C2).
- **Tests:** 627 pass, 31 fail (all from B1). Before this package: 623 pass, 34 fail; the 3 fixed are the
  test bugs in C6. Nothing newly failing.

## 6. Files in this package

New: `Dockerfile`, `.dockerignore`, `deploy/docker-runtime-deps.mjs`, `AZURE_DEPLOYMENT.md`,
`APPLY-AZURE-DEPLOYMENT.md`.
Changed: `artifacts/api-server/src/lib/trustedOrigins.ts`,
`artifacts/api-server/src/routes/__tests__/eto-numbering.integration.test.ts`,
`artifacts/api-server/src/routes/__tests__/users-role.integration.test.ts`,
`artifacts/api-server/src/routes/__tests__/auth-callback.integration.test.ts`.
Removed: `AZURE-BUILD-FIX.md` (replaced by this file).
