# Apply: ETO attachments in Azure Blob Storage (no Replit storage, no @google-cloud/storage)

Apply after ETO-Tracker-Azure-Build-Fix.zip.

1. Unzip over the project root (files replace those with the same path).
2. **Delete** these three files (no longer used):
   - `artifacts/api-server/src/lib/objectStorage.ts`
   - `artifacts/api-server/src/lib/objectAcl.ts`
   - `artifacts/api-server/src/lib/__tests__/objectStorage.integration.test.ts`
3. `pnpm install` (adds `@azure/storage-blob` and `@azure/identity`; removes `@google-cloud/storage` and
   `google-auth-library`), then `pnpm run typecheck`.
4. Check the AZURE_STORAGE_* secrets exist (names only), restart the workflows.
5. In the Shell, from `artifacts/api-server`, run the copy without `--apply` and report what it lists
   (see AZURE-BLOB-STORAGE.md). Run with `--apply` only when asked.
