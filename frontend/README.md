# Ebook Store

Secure, single-author ebook store following `ebookconstitution.md`. Payments
use Whop checkout with signed server-side webhook confirmation; manual payment
flows are not supported. Personalized watermarked PDFs and short-lived private
download links are in scope.

## Status

- Phase 1 complete: Next.js App Router setup, dependencies, design tokens,
  store/admin layout shells, shadcn/ui base components.
- Phase 2 implemented: database schema and migrations, RLS policies, private
  storage buckets, admin authentication, protected admin routes, admin API
  guards. Live Supabase verification is pending project credentials.
- Phase 3 implemented: public catalog and ebook detail pages, admin ebook CRUD,
  signed direct-to-storage cover/PDF uploads, and catalog/admin JSON endpoints.
- Phase 4 implemented: checkout/order creation with server-side price checks and
  unique order numbers.
- Phase 5 implemented: Whop checkout configuration created server-side, redirect
  to Whop, signed webhook verification, amount/currency/order reconciliation,
  and webhook-id/payment-id idempotency. Live Whop sandbox verification is
  pending credentials.
- Phase 6 implemented: server-side personalized PDF generation with name/mobile
  watermarks on every page, private storage, watermark acknowledgement, and a
  one-time 10-minute download link.
- Phase 7 implemented: download-token validation with rate limits, admin
  Orders/Buyers/Downloads pages, admin reissue (revoke + new link + audit), and
  dashboard stats.
- Phase 8 implemented: unit/integration tests, accessibility and error/loading
  states, security headers, deployment documentation, and a repeatable
  load-check script. Live Supabase verification is still required.
- Phase 9 implemented: Whop refund reconciliation (B1) plus abuse controls,
  retention cleanup via `CRON_SECRET`-protected cron endpoint, a health
  endpoint, and structured JSON logging (B2).

Admin access requires Supabase Auth plus a matching row in `public.admin_users`.

## Stack

- Next.js App Router, React, TypeScript (strict)
- Tailwind CSS v4 + shadcn/ui (Base UI) + Lucide React
- Supabase (Postgres, Auth, Storage), Zod, pdf-lib
- Vitest for unit and integration tests

## Project structure

Server-side code lives in `src/backend/`:

- `actions/` — customer, admin, and payment server actions
- `http/` — route-handler implementations re-exported by `src/app/api/*`
- `auth/`, `supabase/`, `rate-limit/`, `config/` — server infrastructure
- `admin/`, `audit/`, `buyers/`, `downloads/`, `ebooks/`, `orders/`,
  `payments/`, `pdf-generation/` — backend business logic

Next.js requires route handlers to remain under `src/app/api/*`; those files are
thin wrappers that only import and export the backend handlers. UI components,
shared types, and display constants remain under `src/components`, `src/features`,
and `src/types`.

## Getting started

```bash
npm install
npm run dev
```

Open http://localhost:3000.

Create `.env.local` from `.env.example` and fill in Supabase values. Never
commit real secrets. `SUPABASE_SERVICE_ROLE_KEY` is server-only and must never
be exposed with a `NEXT_PUBLIC_` prefix.

## Supabase setup

1. Create a Supabase project.
2. Copy the project URL, anon key, and service role key into `.env.local`.
3. Apply the migrations in order using the Supabase CLI or SQL editor:
   - `supabase/migrations/0001_initial_schema.sql`
   - `supabase/migrations/0002_storage_buckets.sql`
   - `supabase/migrations/0003_admin_audit_function.sql`
   - `supabase/migrations/0004_public_order_lookup.sql`
   - `supabase/migrations/0005_whop_payments.sql`
   - `supabase/migrations/0006_whop_refunds.sql`
   - `supabase/migrations/0007_purchase_download_issued_at.sql`
   - `supabase/migrations/0008_currency_pricing.sql`
4. Create an admin user in Supabase Dashboard > Authentication > Users.
5. Allowlist that user's UUID in SQL:

   ```sql
   insert into public.admin_users (user_id) values ('<auth-user-uuid>');
   ```

6. Sign in at `/admin/login`. No admin account is created automatically.
7. Uploads use short-lived signed URLs from `/api/admin/uploads/sign`; files go
   directly from the browser to the `covers` and `ebooks` buckets. Original
   PDFs stay private.

Migration `0004_public_order_lookup.sql` also adds a unique partial index that
allows only one unrevoked download link per purchase. Apply it before using
reissue in production.

## Dual-currency pricing (PKR / USD)

The store charges Pakistani buyers in PKR and international buyers in USD.

- Admin sets `price_pkr` (whole rupees) and an optional `price_usd_cents`
  per ebook. Ebooks without a USD price are PKR-only and cannot be
  purchased while the store currency is USD.
- The buyer's currency is resolved server-side on every request: an explicit
  choice stored in the `store_currency` cookie wins, otherwise the country
  from the `x-vercel-ip-country` / `cf-ipcountry` edge header decides
  (Pakistan -> PKR, anything else -> USD, no geo data -> PKR). Buyers can
  switch currency at any time from the header, so geo detection is only a
  display default and the flow stays VPN-proof.
- Orders snapshot the amount in their own currency (`amount_pkr` rupees or
  `amount_usd_cents`), enforced by a database constraint so exactly one
  amount column is set per order. Prices always come from the ebook row;
  the browser never sends amounts or currency.
- Whop checkout and webhook reconciliation use the order's stored currency,
  including refunds. International amounts are always charged in USD.
- For display only, international buyers in mapped countries see the price
  in their local currency as the primary price (e.g. "£3.98" for the UK or
  "AED 18" for the UAE), converted from live rates (open.er-api.com, cached
  ~12h in memory) with a static fallback table. The exact USD charge is
  always shown underneath, e.g. "Charged in USD ($5.00)", and buyers in
  unmapped countries (including the US) see the plain USD price. Charging
  never uses these rates — international orders always charge in USD.

## Whop payments

1. Create a Whop company and an API key with checkout and plan permissions.
2. Set `WHOP_API_KEY`, `WHOP_COMPANY_ID`, and the public
   `NEXT_PUBLIC_APP_URL` in the hosting environment.
3. Create a webhook at `https://<your-domain>/api/payments/whop`, subscribe it
   to `payment.succeeded`, `refund.created`, and `refund.updated`, and store the
   one-time signing secret as `WHOP_WEBHOOK_SECRET`.
4. For sandbox testing, set `WHOP_API_BASE_URL` to
   `https://sandbox-api.whop.com/api/v1` and use sandbox keys and a sandbox
   webhook secret.

Buyer flow: creating an order stores it as `pending_payment`. The buyer clicks
"Pay securely with Whop" on the order page; the server creates (or reuses) a
Whop checkout configuration for the exact stored amount in the order's
currency (PKR or USD) and redirects to Whop. Whop redirects the buyer back to
the order page after checkout.

Order confirmation: `/api/payments/whop` reads the raw request body, verifies
the Standard Webhooks signature with `WHOP_WEBHOOK_SECRET`, rejects malformed or
mismatched events, and confirms the payment only when all of these match the
stored order: `payment.succeeded` status, the order's currency, order metadata,
checkout configuration ID, and amount. Confirmed orders become `paid` with a
unique Whop payment ID and `paid_at` timestamp. Webhook deliveries are recorded
by `webhook-id` for idempotency. Fulfillment still requires the buyer to
acknowledge the watermark notice on the order page.

Refund lifecycle: verified `refund.created` and `refund.updated` events are
matched to the order by Whop payment ID. A succeeded full refund changes the
order to `refunded`, records `refunded_at`, and blocks further downloads.
Partial or pending refunds are recorded in `payment_webhook_events` for audit
but keep the order `paid`, because the buyer retains access. Dispute events
(`dispute.created`, `dispute.updated`) are not reconciled automatically yet;
review those in the Whop dashboard.

## Health and maintenance

Health check: `GET /api/health` returns `200` when the database is reachable
and payments are configured, otherwise `503` with a JSON body naming the
failing check. Responses are never cached.

Retention cleanup: `GET /api/cron/cleanup` deletes download-link rows past
`CLEANUP_DOWNLOAD_LINK_RETENTION_DAYS` after expiry (default 7 days) and
processed webhook-event records past `CLEANUP_WEBHOOK_EVENT_RETENTION_DAYS`
(default 90 days). It requires `CRON_SECRET` and must be called with
`Authorization: Bearer <CRON_SECRET>`; without the env var the endpoint
returns `503` and nothing is deleted.

Schedule it with any external scheduler (for example, a daily Vercel Cron or a
system cron entry):

```bash
curl -fsS -H "Authorization: Bearer $CRON_SECRET" \
  https://<your-domain>/api/cron/cleanup
```

Deleting an expired link never re-enables buyer self-service issuance: the
purchase keeps `download_issued_at`, so buyers must still contact the owner
for a replacement link (constitution §6). Admin reissue is unaffected.

Server logs are JSON lines with level, timestamp, message, and context.
Sensitive keys (tokens, secrets, signatures, passwords) are redacted. Set
`LOG_LEVEL` to `debug`, `info`, `warn`, or `error` (default `info`).

## Scripts

```bash
npm run dev         # development server
npm run build       # production build
npm run start       # run production build
npm run lint        # eslint
npm run typecheck   # tsc --noEmit
npm test            # vitest run (unit + integration)
npm run test:watch  # vitest watch mode
npm run load:check  # lightweight HTTP load check (see below)
```

## Tests

Unit tests cover download-token generation/hashing, order-number format,
checkout/order validation, ebook/upload validation, formatting, link status,
in-memory rate limiting, and Whop webhook signature verification. An integration
test builds a two-page PDF with pdf-lib, applies the watermark, and verifies the
watermark and warning appear on both pages.

Run `npm test` before considering a phase complete. Tests do not require a live
Supabase project. Database RLS, storage permissions, signed uploads, and live
payment behaviour still need verification against a configured Supabase project.

## Load check

The load-check script sends plain HTTP requests to public pages and reports
latency percentiles and status counts. Start a production build, then run it:

```bash
npm run build
npm run start -- -p 3100
npm run load:check
```

Configure it with environment variables:

```bash
LOAD_BASE_URL=http://127.0.0.1:3100
LOAD_PATHS=/,/ebooks,/privacy,/terms
LOAD_REQUESTS=200
LOAD_CONCURRENCY=20
LOAD_TIMEOUT_MS=15000
```

This is a smoke/load baseline, not a guarantee of production capacity. Before
launch, test realistic PDF sizes, concurrent downloads, and hosting bandwidth
limits. Download and PDF-generation routes are intentionally not included in
the default load check because they require live data and consume storage.

## Deployment notes

- Set `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`,
  `SUPABASE_SERVICE_ROLE_KEY`, `NEXT_PUBLIC_APP_URL`, `WHOP_API_KEY`,
  `WHOP_COMPANY_ID`, and `WHOP_WEBHOOK_SECRET` in the hosting environment.
  `NEXT_PUBLIC_APP_URL` must be the public HTTPS origin; it is used for absolute
  reissue URLs, metadata, and Whop redirects. Whop secrets are server-only.
- Apply migrations deliberately and back up important data before risky
  production changes.
- Security headers are set in `next.config.ts` (nosniff, frame denial, referrer
  policy, permissions policy, COOP, HSTS).
- The in-memory rate limiter is per-instance and best-effort. It bounds its
  own memory and sweeps stale buckets, but on multi-instance hosting pair it
  with edge/platform rate limiting. Rate limits apply to order creation,
  checkout/payment/delivery actions, admin sign-in, catalog and order lookups,
  downloads, admin reissue/uploads, and repeated invalid webhook signatures.
- Do not deploy an unfinished payment or download-security flow as if it were
  production-ready. Phase 5 must be completed and verified before taking real
  payments.

## Structure

```text
src/
  app/
    (store)/            public storefront routes
    admin/login/        public admin sign-in
    admin/(protected)/  authenticated admin routes and shell
    api/                route handlers
  components/
    layout/             site header, footer, admin shell
    ui/                 shadcn/ui base components
  features/             business logic modules
  lib/
    auth/               session and admin authorization helpers
    supabase/           browser, server, and service-role clients
  types/                shared TypeScript types
supabase/               migrations
tests/                  unit and integration tests
scripts/                load-check script
spec/                   product spec, plan, tasks, process notes
```

## Documentation

- `ebookconstitution.md` - binding project rules
- `AGENTS.md` - agent workflow and guardrails
- `spec/spec.md`, `spec/plan.md`, `spec/tasks.md` - product scope and phases
