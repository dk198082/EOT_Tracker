# Apply: ETO Tracker Azure deployment files

1. Unzip over the project root (files replace those with the same path).
2. Delete `AZURE-BUILD-FIX.md` (replaced by AZURE_DEPLOYMENT.md).
3. `pnpm install --frozen-lockfile`, then `pnpm run typecheck`.
4. Do not run the integration tests here: they write to the shared d365crm database (they were run
   against a separate test database for this package).
5. Restart the workflows. Nothing changes in Replit: the Dockerfile is used only by Azure, and
   APP_PUBLIC_ORIGIN is read only when set.
