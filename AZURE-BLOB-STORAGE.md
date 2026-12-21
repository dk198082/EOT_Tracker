# ETO attachments in Azure Blob Storage only (ETO Tracker)

ETO attachments are now kept in the Azure Blob container named by `AZURE_STORAGE_CONTAINER_NAME`.
Replit storage and the `@google-cloud/storage` package are no longer used by the app.

## How it works

- **Upload:** the page asks for an upload (`POST /api/storage/uploads/request-url`, unchanged rules:
  50 MB, allowed types, bound to the user and the ETO request), then sends the file to this server
  (`PUT /api/storage/uploads/<id>`), which writes it to `eto-attachments/<random id>/<file name>`.
  Only the user the upload was given to can send it, once, no larger than announced.
  Saving the attachment checks that the file really arrived.
- **Open / download:** `/download` answers a 5-minute signed link to this server
  (`/api/eto-requests/<id>/attachments/<id>/file?...`). It works without a session, so the Sales
  Configurator's users can open it too. PDFs and pictures open in the browser; every other type downloads.
- **Preview, delete, split (copies the files), text search** read and write Blob.
- The storage account needs no CORS rules and no key reaches the browser.

## Secrets

`AZURE_STORAGE_ACCOUNT_NAME`, `AZURE_STORAGE_CONTAINER_NAME`, `AZURE_STORAGE_TENANT_ID`,
`AZURE_STORAGE_CLIENT_ID`, `AZURE_STORAGE_CLIENT_SECRET`, and optionally `AZURE_STORAGE_BLOB_ENDPOINT`
(it must be the `.blob.core.windows.net` address). The App Registration needs **Storage Blob Data
Contributor** on the container or the storage account. `SESSION_SECRET` signs the file links (already set).
Without the storage secrets, uploads answer "File storage is not set up".

## Files from before (one-time copy)

Attachments uploaded before this change are still in Replit storage. Copy them once, in the Replit Shell,
from `artifacts/api-server`:

```
npx tsx src/scripts/copyAttachmentsToBlob.ts           # shows what it would copy
npx tsx src/scripts/copyAttachmentsToBlob.ts --apply   # copies
```

Each old file goes to `replit-objects/<its old id>` in the container, where the app now reads it. **The
database is not changed** (archived ETO requests are read-only there), so archived requests' files are
copied too. Safe to run again; the old files are left in Replit storage. Until a file is copied, opening it
answers "Attachment file not found in storage".

## Tested

- Blob functions against the local Azure Blob emulator: upload, no overwrite, size limit, read back
  identical, split copy, delete, old-key mapping, missing file.
- Through the Sales Configurator read door: `/download` gives a signed link; opening it without a session
  returns the file (200, identical bytes, `application/pdf` inline); a changed signature or no link: 401.
- Test suite: the same 35 failures as before the change, nothing new failing; upload, attachment and
  storage tests rewritten for Blob (new: wrong file name refused, larger than announced refused, file never
  arrived refused, signed file link, preview signature not accepted as a file link, missing file 404).
