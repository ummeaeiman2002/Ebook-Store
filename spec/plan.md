# Plan

Owner decision (2026-10-31): use an automated payment gateway. Do not implement
manual payment flows. Whop was selected for checkout and signed webhook
confirmation.

Phases per constitution §15, adapted for the payment decision:
1. Repo setup, deps, design tokens, layouts, docs (done)
2. Supabase schema/migrations, RLS, storage policies, admin auth (implemented; live verification pending credentials)
3. Public catalog + admin ebook management (implemented; live verification pending credentials)
4. Checkout/order creation (server price check, unique order number); payment remains pending
5. Whop checkout + authoritative payment confirmation via signed webhook (implemented; live sandbox verification pending credentials)
6. Personalized PDF generation + watermark acknowledgement (implemented; live verification pending credentials)
7. Secure 10-min downloads, revocation, reissue, audit logs (implemented; apply migration 0004 and verify live)
8. Security review, accessibility, testing, load checks, deployment prep (implemented; live Supabase RLS/storage verification pending credentials)
9. Backend completion phases:
   - B1: Full Whop refund reconciliation (`refund.created`, `refund.updated`), refund audit fields, webhook processing tests (implemented; apply migration 0006)
   - B2: Abuse controls, expired-link/webhook retention, health/observability (implemented; apply migration 0007, set CRON_SECRET + schedule /api/cron/cleanup when deploying)
   - B3: Live Supabase/Whop sandbox verification and deployment readiness
10. Dual-currency pricing (implemented; apply migration 0008): PKR for Pakistan / USD international, server-side resolution (cookie switch > geo default > PKR), per-order currency amount snapshots, Whop per-currency checkout/webhook/refund reconciliation, approximate local-currency display (owner decisions 2026-11-10: auto-detect + manual switch, approx conversion from USD labeled approx., implement before sandbox verification)

Workflow: inspect -> read constitution -> propose plan for phase -> implement agreed phase only -> tests/lint/typecheck/build -> security review -> summarize.

Rules: no silent stack changes, ask if ambiguous/security-sensitive/costly/architectural, never claim tests passed unless run.
