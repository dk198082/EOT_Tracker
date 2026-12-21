# Apply: read-only ETO Requests for the Quote Configurator (ETO Tracker)

Built on commit a0fae14 (your latest upload). No database changes, no new packages, no new secrets
(uses the existing QUOTE_CONFIGURATOR_API_KEY).

Files:
- `artifacts/api-server/src/routes/integrations.ts`: adds `GET /api/integrations/quote-configurator/read/*`
- `artifacts/api-server/src/middlewares/requireAuth.ts`: accepts the Sales user that integrations.ts sets
  after the key check (only for those read calls). Sign-in for people using this app is unchanged.
- `artifacts/api-server/src/routes/__tests__/quote-configurator-integration.integration.test.ts`: new test
- `QUOTE-CONFIGURATOR-INTEGRATION.md`, `replit.md`

Nothing in this app's screens, actions or data changes. The new calls can only read.
