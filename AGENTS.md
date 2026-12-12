# AGENTS.md

This project follows `ebookstore/ebookconstitution.md`. All agents must comply.

## Core principles
- Security > features. Payment correctness, buyer privacy, secure delivery first.
- Next.js App Router + TypeScript strict + Tailwind + shadcn/ui + Supabase (Postgres/Auth/Storage) + pdf-lib + Zod.
- Server-side enforcement for authz, validation, pricing, payments, PDF gen, downloads.
- Payment integration: (1) Polar automatic card payments for USD orders (owner-directed 2026-12-11): hosted checkout, Standard-Webhooks signature verification, amount reconciliation against the order snapshot, idempotent on Polar order id, audit entry; only a verified webhook may mark a USD order paid. (2) Manual payment review (bank transfer/JazzCash/Easypaisa) for PKR orders: buyers submit a transaction reference plus a payment screenshot (private `payment-proofs` bucket); only an authenticated admin approval may mark an order paid. (3) Pakistan-IP gating (owner rule 2026-12-11): PKR pricing and JazzCash/Easypaisa are Pakistan-only; a known non-PK country is always charged USD, enforced server-side in currency resolution, order creation, and proof submission. Manual-only launch (owner decision 2026-12-12): card/Polar is behind CARD_PAYMENTS_ENABLED (default off; webhook still processed, no new card checkout); PK buyers choose JazzCash/Easypaisa or bank transfer in PKR, non-PK buyers pay USD by bank remittance with screenshot + admin approval. Whop integration is disabled/commented until the owner re-enables it. Never mark an order paid from client input.
- Private storage; RLS + least privilege.

## Workflows
- **Orders/Payments**: server price check, unique non-guessable order numbers, explicit statuses. Never grant access from client input or unconfirmed payment. Manual payments: store buyer proofs as pending submissions, allow at most one pending proof per order, and require an authenticated admin approval (server action + audit) before setting an order paid. Buyers cannot approve or self-verify their own payments.
- **PDF**: server-side only, watermark name+mobile on every page, footer warning, require acknowledgement before generation, store in private storage.
- **Downloads**: cryptographically secure tokens (hash stored), 10-min expiry, validate every download, no self-renewal, admin reissue revokes old + issues new (10 min) + audit.
- **Admin**: authz on every admin page/API, Supabase Auth, no auto-admin, audit sensitive actions.

## Phases (follow strictly)
1. Inspect repo, read constitution
2. Propose plan for next phase only
3. Implement agreed phase
4. Run tests/lint/typecheck/build
5. Security review
6. Summarize changes/commands/tests/issues/next phase

## Rules
- Never claim tests passed unless run
- Never replace approved stack/remove constitution rules silently
- Ask if ambiguous/security-sensitive/costly/architectural
- No secrets in client/logs/Git
- Validate all inputs server-side
- Keep business logic in `src/features/`, routes thin
- Don't expose private paths/stack traces
- Max catalog 20+ supported, don't hardcode single ebook

## File structure
Follow `constitution.md` §10 layout. Create files when features implemented.
Server-side business logic, auth, Supabase admin/server clients, payment/webhook
handling, validation, and server actions belong in `frontend/src/backend/`.
`src/app/api/*` route files must stay where Next.js requires them but should only
re-export thin handlers from `src/backend/http/`. Keep UI components and shared
types/constants outside `src/backend/`.
