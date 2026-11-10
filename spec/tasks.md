# Tasks

Owner decision (2026-10-31): automated payment gateway; do not implement manual
payment submission or admin payment review. Whop selected for automated checkout
and signed webhook confirmation.

- [x] Phase 1: Initialize Next.js App Router, TypeScript strict, Tailwind, shadcn/ui, deps (pdf-lib, zod, @supabase/supabase-js), structure per §10
- [x] Phase 2: Design schema (ebooks, buyers, orders, purchases, download_links, admin_audit_logs), migrations, RLS, private storage buckets/policies, admin auth (implemented; live Supabase verification pending credentials)
- [x] Phase 3: Public catalog (published only), ebook detail; admin CRUD for ebooks (implemented; live Supabase verification pending credentials)
- [x] Phase 4: Checkout/order creation (server price check, unique order number) (implemented; live Supabase verification pending credentials); no manual payment submission
- [x] Phase 5: Whop checkout + signed webhook confirmation (server-side amount/currency/order reconciliation, webhook-id/payment-id idempotency) (implemented; apply migration 0005 and verify in Whop sandbox)
- [x] Phase 6: Server-side PDF generation with pdf-lib (name+mobile every page, footer warning), store in private storage, idempotency; buyer watermark acknowledgement + one-time 10-min download link (implemented; apply migration 0004 and verify live Supabase)
- [x] Phase 7: 10-min download links (hash tokens), validation endpoint (paid + ready checks + rate limits), admin Orders/Buyers/Downloads UI, admin reissue (service role, revoke old + new + audit), dashboard stats (implemented; apply migration 0004 and verify live Supabase)
- [x] Phase 8: Vitest unit/integration tests, a11y (skip link, landmarks, active nav, error links), error/loading states, reissue confirmation, security headers, `.env.example`, README/deployment prep, load-check script (baseline run passed; live Supabase RLS/storage/payment verification pending credentials)
- [x] Backend structure: consolidate server business logic, auth, Supabase admin/server clients, webhook handling, validation, and server actions under `frontend/src/backend/`; keep `src/app/api/*` as thin Next.js entrypoints
- [x] Phase 9 / B1: Full Whop refund reconciliation (`refund.created`, `refund.updated`), refund audit fields, webhook payment/refund processing tests (implemented; apply migration 0006)
- [x] Phase 9 / B2: Abuse controls (bounded/sweepable in-memory limiter, order-page/catalog/webhook bad-signature throttles, shared client-key helper), expired download-link/webhook-event retention via `CRON_SECRET`-protected `/api/cron/cleanup` (purchases.download_issued_at flag keeps no-self-renewal invariant; apply migration 0007), health endpoint `/api/health`, structured JSON logging with redaction (implemented; apply migration 0007 and schedule the cron when deploying)
- [x] Phase 9 / B3 (deployment readiness, credentials-independent part): secrets scan clean, `.env.example` complete (incl. CRON_SECRET/CLEANUP_*/LOG_LEVEL), README deployment/cron/health docs, git repo initialized with clean history for GitHub push
- [x] Phase 10: Dual-currency pricing — server-side currency resolution (validated `store_currency` cookie > geo header default > PKR home market), header switcher, `ebooks.price_usd_cents` + admin form field, PKR-only fallback for ebooks without USD price, per-order currency amount snapshots (migration 0008: `orders.amount_usd_cents` + currency/amount pairing constraint, updated `published_ebooks` view + `get_public_order` RPC), Whop checkout/webhook per-currency reconciliation incl. USD refunds (`payment_webhook_events.currency`/`amount_usd_cents`), approximate local-currency display notes from live USD rates with static fallback (display-only; never used for charging), catalog/detail/checkout/order/admin pages currency-aware (implemented; apply migration 0008)
- [ ] Phase 9 / B3 (needs credentials): live Supabase RLS/storage verification, Whop sandbox end-to-end verification (incl. confirming Whop actually supports charging PKR and USD one-time plans), apply migrations 0004-0008 on live project
- [ ] Ongoing: Lint/typecheck/build, security checks, constitution compliance
