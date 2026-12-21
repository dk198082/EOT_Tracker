# Apply: Quote Configurator integration (ETO Tracker)

Built on commit e0fa943. No database changes, no new packages. Only new endpoints plus the sign-in return for
links that carry `?source=quote-configurator`; all other screens and routes are unchanged.

Files:
- new: `artifacts/api-server/src/routes/integrations.ts`, `src/lib/quote-configurator-integration.ts`,
  `src/lib/eto-form-options.ts`, `src/routes/__tests__/quote-configurator-integration.integration.test.ts`
- changed: `artifacts/api-server/src/routes/index.ts` (mount), `src/routes/auth.ts` (`safeReturnTo`),
  `artifacts/eto-tracker/src/App.tsx` (Sign In), `lib/replit-auth-web/src/use-auth.ts` (`login(returnTo)`)
- docs: `QUOTE-CONFIGURATOR-INTEGRATION.md`, `replit.md`

Secret: `QUOTE_CONFIGURATOR_API_KEY` (same value as `ETO_APP_API_KEY` in the Quote Configurator).
