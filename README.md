# EMSYS Portal

Next.js frontend for the EMSYS company management system (door-to-door shipping and logistics).

## Run locally

```bash
npm install
npm run dev
```

Open:

```txt
http://localhost:3000
```

## Test from iPhone / another device on your network

The dev command binds Next.js to all interfaces:

```bash
npm run dev
```

Then open your computer LAN IP from your phone, for example:

```txt
http://10.1.5.142:3000
```

If your LAN IP changes, update `allowedDevOrigins` in `next.config.js`.

## Using local API Server

The portal can talk to either the **remote development API** or a **local API** on your machine.

| Command | API target |
|---------|------------|
| `npm run dev` or `npm run dev:remote` | `NEXT_PUBLIC_API_BASE_URL` from `.env` |
| `npm run dev:local` | `http://localhost:8080/v1` (set in script) |

Set the remote API URL in `.env`:

```env
NEXT_PUBLIC_API_BASE_URL=https://api-dev.embarqueros.com/v1
```

Use `npm run dev:local` only when pointing at a local API on port 8080.

### Remote development API (default)

```bash
npm run dev
```

### Local API on port 8080

Start your local EMSYS API first, then:

```bash
npm run dev:local
```

### Direct API calls (no Next.js proxy)

The browser calls `NEXT_PUBLIC_API_BASE_URL` directly (for example `https://api-dev.embarqueros.com/v1/customers`). The EMSYS API must allow the portal origin in CORS (for local dev: `http://localhost:3000`).

### Env files

| File | Purpose |
|------|---------|
| `.env` | Shared config including `NEXT_PUBLIC_API_BASE_URL` for remote/dev API |
| `.env.local` | Personal overrides (dev bypass, credentials) |

Copy `.env.local.example` to `.env.local` if you need local-only auth settings.

Restart the dev server after changing env files.

### Developer docs

| Doc | Purpose |
|-----|---------|
| [`AGENTS.md`](./AGENTS.md) | Frontend architecture standards for agents and developers |
| [`APP_CONTEXT.md`](./APP_CONTEXT.md) | Domain meaning of each workspace section |
| [`.reference/emsys-api/docs/swagger.json`](.reference/emsys-api/docs/swagger.json) | API reference: schemas, endpoints, headers and payloads from a local clone of [`emsys-api`](https://github.com/embarques/emsys-api) (`dev`). Not committed; clone it into `.reference/emsys-api` and `git pull` to update. |
| [`API-List-Query.md`](./API-List-Query.md) | GET list query format (`page`, `limit`, `sort`, filters) |
| [`API-Permission.md`](./API-Permission.md) | Route permissions and sidebar gating |
| [`API-Query-Usage.md`](./API-Query-Usage.md) | How portal code should call the EMSYS API |
| [`DEPLOYMENT.md`](./DEPLOYMENT.md) | Local and production Docker Compose |
| [`PLAYWRIGHT.md`](./PLAYWRIGHT.md) | End-to-end test setup and troubleshooting |
| [`docs/inventory-workflow.md`](docs/inventory-workflow.md) | Remaining inventory integration gaps |
| [`docs/verification-issues.md`](docs/verification-issues.md) | Open frontend and tooling verification work |
| [`docs/backend-api-gaps.md`](docs/backend-api-gaps.md) | Open backend defects and acceptance work |

Write payload builders live in `src/lib/api/payloads.ts` and each feature's `src/lib/<feature>/api/*-api.ts` file.

## Portal tests

Run `npm run test:unit` for unit tests and `npm run test:browser` for all local browser fixtures. The browser fixtures require Chromium (`npx playwright install chromium`) and use fixture data. `npm run test:keyboard` runs the two focused keyboard test files.

### Required API workflow checks

Set `EMSYS_API_BASE_URL`, `EMSYS_COMPANY_ID`, and a temporary `EMSYS_TOKEN` for an approved disposable environment before running these commands.

- Run `npm run simulate:logistics -- --require-delivery` to require shared-trip assignment and completion of one label. The run verifies the delivered invoice and catalog rows, and the untouched sibling. Cleanup removes unrelated fixtures and verifies that the shared delivery and its linked records remain readable in the disposable tenant.
- Run `npm run simulate:accounting -- --seed-closeout-receipt` while the test branch has an open closeout. It prints the receipt ID and leaves that fixture outstanding. After the branch's business date advances, open the next day's closeout through Daily Income to close the prior one. Run `npm run simulate:accounting -- --closed-receipt <id>` to require clearance and replay against the saved receipt. It checks the queue, invoice balance, closed status, and the settlement changes allowed by currency conversion and rounding while preserving the entry-day totals. Replay must leave both settlement totals identical. Cleanup reverses the receipt and voids the seeded invoice while retaining their audit links.

### Barcode route unassignment

Use a loopback API backed by a disposable test company and an existing assignable RD delivery route. Set `EMSYS_TOKEN` for a fixture operator with route view, labels create/view/update/delete, and direct-edit permission. Set `EMSYS_BARCODE_ROUTE_DENIED_TOKEN` for a different fixture operator who can view the barcode but lacks labels update or direct-edit permission. The run checks 403 and unchanged assignment for the restricted operator, checks a successful clear and fresh readback for both methods, then verifies fixture cleanup.

```bash
npm run simulate:logistics -- --verify-barcode-unassign --bearer \
  --base-url http://127.0.0.1:8080/v1 --company '<fixture-company-id>' \
  --daily-route-id '<fixture-daily-route-id>'
```

Run the focused Portal permission fixture with `node --test tests/browser/barcode-route-unassign.test.mjs`.

## Playwright integration tests

Playwright integration tests use an EMSYS dev session and an approved non-production EMSYS API.

**[PLAYWRIGHT.md](./PLAYWRIGHT.md)**

### Run tests

```bash
# Playwright UI (recommended)
npm run test:integration:accounting:daily-income:ui

# Terminal
npm run test:integration:accounting:daily-income
```

Set `PLAYWRIGHT_TEST_EMAIL` and `PLAYWRIGHT_TEST_PASSWORD` in `.env.local` (see `.env.local.example`).

### Manual verification (same conditions as Playwright)

Use this when a test fails but you want to confirm the app works with the **same auth path** Playwright uses.

Playwright does **not** use `npm run dev` on port 3000. It starts its own server on **port 3100** with `NEXT_PUBLIC_BYPASS_AUTH=false`.

1. **Configure credentials** in `.env.local`:

   ```env
   PLAYWRIGHT_TEST_EMAIL=your-test-user@example.com
   PLAYWRIGHT_TEST_PASSWORD=your-password
   ```

   Optional — pin Daily Income branch (date is picked automatically by the test):

   ```env
   PLAYWRIGHT_DAILY_INCOME_BRANCH=NY
   ```

2. **Stop anything on port 3100** (Playwright UI, a previous manual run):

   ```bash
   lsof -ti :3100 | xargs kill -9
   ```

3. **Start the Playwright-equivalent dev server**:

   ```bash
   NEXT_PUBLIC_BYPASS_AUTH=false NEXT_DIST_DIR=.next-playwright npx next dev -H 127.0.0.1 -p 3100
   ```

4. **Open** [http://127.0.0.1:3100/login](http://127.0.0.1:3100/login) and sign in with `PLAYWRIGHT_TEST_EMAIL` / `PLAYWRIGHT_TEST_PASSWORD` (real Firebase login — not dev bypass).

5. **Open Daily Income**: Accounting → Daily Income (or [http://127.0.0.1:3100/accounting/daily-income](http://127.0.0.1:3100/accounting/daily-income)).

6. **Confirm the closeout** — branch/date should show a green **`OPEN · #…`** badge (e.g. `OPEN · #32571`). **Add transaction** should be enabled.

| Session | Port | Auth | Same as Playwright? |
|---------|------|------|---------------------|
| `npm run dev` + bypass in `.env.local` | 3000 (or custom) | Dev session / auto-login | No |
| Manual Firebase login on port 3100 | 3100 | Firebase JWT | **Yes** |

If Daily Income works manually on port 3100 but the test still fails, check the terminal for `[playwright:api]` lines (HTTP status, `x-company-id`, response body). See [PLAYWRIGHT.md](./PLAYWRIGHT.md) troubleshooting.

## Included

- Pulse-style sidebar behavior
- Expanded desktop sidebar
- Collapsed icon rail sidebar
- Topbar collapse/expand button placed to the right of the sidebar
- Smaller windows show the icon rail
- Light/dark/system theme toggle
- Search popup menu
- User profile dropdown
- Sample dashboard pages
- Workspace root warning fixed with `turbopack.root`


### Audit timestamp timezone

Set `NEXT_PUBLIC_APP_TIMEZONE` to the same IANA timezone as the API's
`APP_TIMEZONE` (both default to `America/New_York`). Audit timestamps display
in that business timezone with the zone abbreviation, independent of the browser
or server machine timezone. Plain `YYYY-MM-DD` calendar dates keep their date.
This is a public build-time setting; rebuild the portal after changing it.
