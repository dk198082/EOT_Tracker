# Quote Configurator → ETO Tracker

The Quote Configurator shows our New ETO Request form inside its proposal flow. When the sales person saves,
its server calls this app; this app creates the request for that Sales user and submits it to ART.
Nothing changes for this app's own screens.

## Endpoints (server to server only)

All need `Authorization: Bearer <QUOTE_CONFIGURATOR_API_KEY>` (secret, at least 32 characters). Without the
secret set, they answer 503; with a wrong key, 401. No user session is used.

| Call | Does |
|---|---|
| `GET /api/integrations/quote-configurator/eto-form` | Form choices (`lib/eto-form-options.ts`; a test keeps them equal to `NewEtoRequest.tsx`) |
| `GET /api/integrations/quote-configurator/eto-requests?quoteNumber=` | Requests with that quote number |
| `POST /api/integrations/quote-configurator/eto-requests` | Create + submit to ART |

POST body: `{ salesPersonEmail, allowDuplicate?, proposal?: { id, number, url }, request: <same fields as New ETO Request> }`.

POST does, in one transaction (all or nothing):
1. Finds the user by email (case-insensitive); must have the Sales role (403 otherwise).
2. Refuses a second request for the same quote number unless `allowDuplicate` (409, lists the existing ones).
3. Inserts the Draft and its first stage record, exactly as `POST /api/eto-requests`.
4. Submits to ART, as the Submit decision in `routes/transitions.ts`: ETO number from `allocateEtoNumber`,
   stage `art-review`, ART queue (no assignee), stage record.
5. Adds a comment: "Created and submitted to ART from the Quote Configurator (proposal P-…)" with the proposal link.

Then it sends the same "submitted to ART" emails (`sendTransitionEmails`). Code: `routes/integrations.ts`,
`lib/quote-configurator-integration.ts`. If the Submit rules in `routes/transitions.ts` change, update step 4 too.

## Read-only ETO Requests pages in the Quote Configurator

`GET /api/integrations/quote-configurator/read/<path>` (same key, plus header `x-eto-user-email`) passes the call
to this app's own routes, so the Quote Configurator's ETO Requests grid and detail work exactly like here:
same filters, sorting, search, personal reports, archive rules and Sales restrictions. The person is the
user with that email, and the view is always the Sales role. Only these GET paths are allowed:
`/users`, `/eto-requests`, `/eto-requests/:id`, `/eto-requests/:id/{comments,transitions,attachments,art-final-output,detail-changes}`,
`/eto-requests/:id/attachments/:aid/download`. Engineering and production outputs are not reachable.
`requireAuth` accepts this user only when `routes/integrations.ts` has set it (after the key check);
sign-in for people using this app is unchanged.

## Sign-in from Quote Configurator links

Links from the Quote Configurator carry `?source=quote-configurator`. For those, Sign In returns to the same
page instead of the Dashboard (`SignInPage` in `App.tsx`, `login(returnTo)` in `lib/replit-auth-web`).
`safeReturnTo` in `routes/auth.ts` now also refuses `/\host`.

## Setup

Secret `QUOTE_CONFIGURATOR_API_KEY` here = secret `ETO_APP_API_KEY` in the Quote Configurator (same value).
Every sales person needs the same email here (Sales role) as in the Quote Configurator's Users.
