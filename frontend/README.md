# Huma Qureshi Ebooks (Ebook Store)

Secure, single-author ebook store following `ebookconstitution.md`, branded
"Huma Qureshi Ebooks" with an Emerald + Gold theme (deep emerald `#0E3B2E`,
gold `#C9A227`, background `#F0F5F2`) and the owner's official HQ logo. The
store is planned to live at `https://store.humaqureshinovels.com`.

Payments run on two routes. International (USD) orders are paid by card
through Polar, a Merchant of Record: buyers check out on Polar's hosted
page and a signature-verified webhook marks the order paid after exact
amount reconciliation. Pakistan (PKR) orders use manual payment review:
buyers transfer to the store owner's bank/JazzCash/Easypaisa account,
submit a transaction reference plus a payment screenshot, and an admin
approves the proof before the order becomes paid. PKR pricing and the
manual route are restricted to Pakistan-IP visitors; everyone else pays
in USD by card. The previous Whop integration is disabled and left
commented for reference. Personalized watermarked PDFs and short-lived
private download links are in scope.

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
- Phase 5 replaced (owner-directed): manual payment review with bank transfer,
  JazzCash, and Easypaisa. Buyers submit a transaction reference and an admin
  approves it; only that server-side approval marks the order paid. Whop
  checkout/webhook code is disabled and commented. Apply migration `0009`.
- Phase 6 implemented: server-side personalized PDF generation with name/mobile
  watermarks on every page, private storage, watermark acknowledgement, and a
  one-time 10-minute download link.
- Phase 7 implemented: download-token validation with rate limits, admin
  Orders/Buyers/Downloads pages, admin reissue (revoke + new link + audit), and
  dashboard stats.
- Phase 8 implemented: unit/integration tests, accessibility and error/loading
  states, security headers, deployment documentation, and a repeatable
  load-check script. Live Supabase verification is still required.
- Phase 9 implemented: abuse controls, retention cleanup via
  `CRON_SECRET`-protected cron endpoint, a health endpoint, and structured JSON
  logging (B2). Whop refund reconciliation (B1) is disabled with the rest of the
  Whop integration.
- Phase 10 implemented: dual-currency pricing (PKR for Pakistan, USD
  international) with server-side currency resolution, per-ebook USD
  prices, order amount snapshots, and display-only local-currency
  conversion for international visitors (migration `0008`).
- Phase 11 implemented (owner-directed, 2026-12-11): Polar automatic card
  payments for USD orders (hosted checkout, signature-verified webhook,
  amount reconciliation, audit, full-refund handling with download
  revocation), JazzCash/Easypaisa payment screenshots (private
  `payment-proofs` bucket, admin signed-URL view, reference/screenshot
  deduplication), Pakistan-IP gating (PKR pricing and manual payments are
  Pakistan-only; international visitors pay by card in USD; unknown geo
  fails closed in production), buyer-email second factor for delivery and
  payment proofs, one-time download links, and checkout identity
  snapshots. Personalized PDFs also carry a license page naming the
  buyer, hidden order/buyer identity in the PDF metadata, and download
  activity logging (time + IP, admin-visible); the admin "Check PDF"
  page traces a suspect PDF back to its order. Apply migrations
  `0010`, `0011`, `0012`, `0013`, `0014`, `0015`, `0016`, `0017`, and
  `0018`. Pre-orders: an ebook with a future release date sells at its preorder price until release; paid pre-orders unlock on the release date. Discount codes: percent-off codes (admin-managed, optional expiry/max uses/per-ebook) validated server-side at checkout and counted on paid orders. Reviews: verified buyers (order number + checkout email) can rate and review; reviews appear after admin approval. Free samples: each published ebook can offer a watermarked sample of its opening pages (admin-set page count, default 8), generated server-side from the main PDF and cached in private storage; readers open it from the ebook page. A floating WhatsApp support button shows when `WHATSAPP_SUPPORT_NUMBER` (or `MANUAL_PAYMENT_WHATSAPP`) is set. Live
  verification needs a Polar sandbox account and a configured Supabase
  project.

Feature status (all implemented; live verification against the real
Supabase/Polar/Resend accounts is still required before launch):

- Bundles: admin-managed multi-ebook bundles at one price below the sum
  of the parts (migration `0019`); buyers unlock each ebook separately.
  A bundle with an archived/unpublished ebook is hidden from the
  catalog and shown as unavailable on its page/checkout, matching
  order-creation rejection.
- Email receipts: order receipt emails via Resend after payment
  confirmation (migration `0020`), with an admin resend action; the
  download link itself is never emailed. See "Email receipts (Resend)".
- Buyer library: magic-link sign-in at `/library`; buyers see their
  paid orders and unlock/re-download personalized copies there.
- Pre-orders: future release date + optional preorder prices
  (migration `0014`); paid pre-orders unlock on the release date.
- Discount codes: admin-managed percent-off codes with optional
  expiry/max uses/per-ebook scope (migration `0015`); a use is counted
  only on a paid order, and pending orders reserve against max uses.
- Reviews: verified-buyer reviews (order number + checkout email)
  shown after admin approval (migrations `0016`, `0017`).
- Free samples: watermarked opening pages per ebook, admin-set page
  count (migration `0018`), served from the ebook page.
- Manual refunds: admin can record a manual (bank/JazzCash) refund on
  a paid PKR order; Polar refunds reconcile cumulatively from webhook
  events. Refunded orders lose download access.
- Money hardening (migration `0021`): cumulative partial refunds,
  discount reservation, buyer-stated manual amount, product
  availability re-checks at payment time.

Deployment note: geo and client-IP headers are trusted only as set by
the hosting edge (Vercel/Cloudflare). Deploy behind the platform edge
only; never expose the origin server directly, or the Pakistan-IP gate
and rate limits can be spoofed.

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
   - `supabase/migrations/0009_manual_payments.sql`
   - `supabase/migrations/0010_payment_proof_screenshot.sql`
   - `supabase/migrations/0011_polar_payments.sql`
   - `supabase/migrations/0012_security_hardening.sql`
   - `supabase/migrations/0013_download_logging.sql`
   - `supabase/migrations/0014_preorders.sql`
   - `supabase/migrations/0015_discount_codes.sql`
   - `supabase/migrations/0016_reviews.sql`
   - `supabase/migrations/0017_reviews_column_grants.sql`
   - `supabase/migrations/0018_ebook_samples.sql`
   - `supabase/migrations/0019_bundles.sql`
   - `supabase/migrations/0020_email_receipts.sql`
   - `supabase/migrations/0021_money_hardening.sql`
   - `supabase/migrations/0022_backups.sql`
   - `supabase/migrations/0023_intl_manual_payments.sql`
   - `supabase/migrations/0024_checkout_country.sql`
   - `supabase/migrations/0025_admin_order_messages.sql`
   - `supabase/migrations/0026_refund_pending_amounts.sql`
   - `supabase/migrations/0027_store_settings.sql`

   Deploy order matters: apply migration `0021` BEFORE deploying the
   matching code — the app reads/writes its new columns and calls its
   RPCs, so code-first would break checkout/refunds. The same rule
   applies to `0026` (refund-pending amount columns are read/written
   by the admin order screen and approval flow) and to any future
   migration a release notes as required.
   `TRUSTED_EDGE` must also be set in production (see "Deployment
   notes"); without it Pakistan buyers lose PKR/JazzCash checkout.
4. Create an admin user in Supabase Dashboard > Authentication > Users >
   Add user. Enter the admin email and a strong password, and enable
   Auto Confirm so the account can sign in immediately. Then copy the
   user's UUID from the Authentication > Users list.
5. Allowlist that user's UUID in Dashboard > SQL Editor (run it there,
   as the database owner; the app itself cannot insert allowlist rows):

   ```sql
   insert into public.admin_users (user_id) values ('<auth-user-uuid>');
   ```

6. Sign in at `/admin/login`. No admin account is created automatically.
   Configure Supabase Auth URLs (Dashboard > Authentication > URL
   Configuration) or buyer magic links (My Library) will point at the
   wrong origin:
   - Site URL: `https://store.humaqureshinovels.com`
   - Redirect URLs: `https://store.humaqureshinovels.com/auth/callback**`
     and, for local development only,
     `http://localhost:3000/auth/callback**`
   `NEXT_PUBLIC_APP_URL` must match the Site URL exactly
   (`https://store.humaqureshinovels.com` in production, no trailing
   slash, no `www`): magic links, the Polar return URL, receipt
   links, canonical/OG URLs, the sitemap and robots.txt are all built
   from it.
7. Uploads use short-lived signed URLs from `/api/admin/uploads/sign`; files go
   directly from the browser to the `covers` and `ebooks` buckets. Original
   PDFs stay private.

Storage buckets (created by migrations `0002` and `0010`; verify them
in Dashboard > Storage after applying migrations, and never flip a
private bucket to public):

| Bucket | Access | Contents |
| --- | --- | --- |
| `covers` | public | Ebook/bundle cover images (JPG/PNG/WebP, 5 MB) |
| `ebooks` | private | Original source PDFs + cached free samples |
| `purchases` | private | Personalized watermarked buyer PDFs |
| `payment-proofs` | private | Buyer payment screenshots (JPG/PNG/WebP, 5 MB) |

Only `covers` is publicly readable. Everything else is served through
the app (signed URLs / streamed responses) after server-side checks.

Migration `0004_public_order_lookup.sql` also adds a unique partial index that
allows only one unrevoked download link per purchase. Apply it before using
reissue in production.

## Publishing your first ebook (owner walkthrough)

1. Sign in at `/admin/login` and open **Ebooks > New ebook**.
2. Fill in the title, slug (the URL part, e.g. `haraa-junoon`), and a
   description readers will see on the ebook page.
3. Set **Price (PKR)**. Set **Price (USD, optional)** too if
   international buyers should be able to buy it by bank remittance
   (or by card later); leave USD empty for a Pakistan-only (PKR)
   ebook — non-PK visitors then see it as unavailable instead of a
   checkout that would fail. Suggested first-ebook prices (owner
   direction, 2026-12-12): pre-order 600 PKR, regular 800 PKR,
   USD 4.99. JazzCash/bank PKR arrives in full with no fees; the
   higher USD price leaves room for bank/card fees later.
4. Upload the cover image (JPG/PNG/WebP) and the ebook PDF. The PDF
   goes to private storage and is never publicly linked; buyers only
   ever receive their personalized watermarked copy.
5. Optionally enable **Offer a free sample** and set the sample page
   count (opening pages, watermarked as a free sample).
6. For a pre-order, set the release date and optional preorder
   prices; buyers pay the preorder price and unlock on release day.
   Leave the release date empty for a normal ebook.
7. Set **Publication status** to Published and save. (Draft and
   Archived ebooks never appear in the catalog; archiving an ebook
   that is inside a published bundle makes that bundle unavailable
   until the bundle is fixed.)
8. Verify like a buyer: open `/ebooks`, open the ebook page, read the
   free sample, and place a test order. For a bundle, repeat under
   **Bundles > New bundle** (at least two published ebooks, bundle
   price below the total of the parts in each currency set).

## Manual-only launch (card switch off)

Owner decision (2026-12-12): launch with manual payments only, card
payments later. `CARD_PAYMENTS_ENABLED=false` (the default) hides
every card/Polar option, rejects new card checkout creation
server-side, closes the USD manual-proof route once card is on (and
vice versa), and switches buyer wording to manual payment. Polar
refund webhook events are still processed for safety, but a card
checkout created before the switch was turned off that still settles
at Polar does NOT mark the order paid or unlock the ebook: the
webhook queues a `card_disabled_payment_refund_needed` audit entry
and acknowledges the event, and the owner refunds that payment in
the Polar dashboard. Card needs BOTH switches on: the `CARD_PAYMENTS_ENABLED` server
setting (master safety, hosting dashboard only) AND the admin-panel
toggle under **Settings** (migration `0027`, default off). Either
off means manual-only and no card/Polar wording anywhere. After
Polar review approval, set `CARD_PAYMENTS_ENABLED=true` in hosting
settings, then turn the Settings toggle ON; no code change is
needed. The toggle alone cannot enable card while the server
setting is off, and the Settings page says so plainly.

While card is off:

- **Pakistan buyers** pay in PKR by JazzCash, Easypaisa, or bank
  transfer to the owner's account, then upload a payment screenshot.
- **International buyers** pay the USD price by bank remittance to
  the same account (`BANK_ACCOUNT_TITLE`, `BANK_NAME`, `BANK_IBAN`,
  `BANK_SWIFT` in hosting settings, never in chat), then upload a
  payment screenshot. Bank fees are paid by the sender.
- The admin approval queue labels each proof JazzCash, bank transfer
  (PKR), or bank transfer (USD remittance) with expected vs stated
  amount and currency. Approval unlocks the ebook and sends the
  email receipt, exactly like the JazzCash flow.
- JazzCash/Easypaisa and PKR pricing stay Pakistan-only; a known
  non-PK visitor can never submit a PKR proof.

Apply migrations `0023` (USD stated amount on payment proofs) and
`0024` (checkout country on orders) and `0025` (admin order messages + refund-pending note) and `0026` (refund-pending amounts, stronger reference normalization, deduped duplicate-payment audit entries) and `0027` (store settings / admin card toggle) with the rest of the migrations
before deploying this mode. One-click buyer message templates:
cancelling templates only work through the Reject button (which
cancels the order, rejects pending proofs, emails the buyer when
Resend is configured, and records a refund-pending amount only when
a proof exists or the admin confirms the buyer sent money);
non-cancelling templates only send while payment is pending. The
admin order page shows the refund-pending amount with a
mark-returned button once the money has been sent back. The admin approval screen shows the
order country, method, and expected vs stated amount, and warns
with an extra confirmation checkbox when they mismatch (for
example a USD order whose proof was paid in PKR in Pakistan).

## Polar card payments (automatic)

USD orders are paid by card through Polar, a Merchant of Record. The buyer
is redirected to Polar's hosted checkout; card details never touch this
store. A signature-verified webhook (`POST /api/payments/polar`, Standard
Webhooks) marks the order paid only after the paid subtotal matches the
order snapshot exactly, with no discount applied. Polar handles sales tax
and VAT. Marking paid unlocks the same buyer delivery flow as a manual
approval (watermark acknowledgement, personalized PDF, 10-minute link).

Setup:

1. Create a Polar organization (sandbox first: https://sandbox.polar.sh).
2. Create an Organization Access Token with checkout and product write
   scopes; set it as `POLAR_ACCESS_TOKEN`.
3. Add a webhook endpoint pointing at
   `https://<your-domain>/api/payments/polar` (Raw format) subscribed
   to ALL FOUR events — `order.paid`, `order.updated`,
   `refund.created`, and `refund.updated` — and set its signing
   secret as `POLAR_WEBHOOK_SECRET`. The refund events are required:
   partial refunds are accumulated from `refund.created` /
   `refund.updated`, so subscribing only to the order events would
   understate refunds and overstate revenue.
4. Set `POLAR_SERVER=sandbox` while testing, then `production` with the
   production token and secret when going live. Apply migration `0011`.

Polar products are created server-side on demand from each ebook's USD
price. Polar prices are immutable, so changing an ebook's USD price
creates a fresh Polar product on the next checkout.

Reminder: keep the Polar organization/product tax behavior set to
tax-EXCLUSIVE (check it again whenever a Polar product is recreated).
Reconciliation expects the webhook's paid subtotal to equal the order
snapshot exactly; with tax-inclusive pricing the subtotal comes back
lower and valid payments would be rejected. Confirm this in the sandbox
test before going live. For this store the production webhook URL is
`https://store.humaqureshinovels.com/api/payments/polar`.

## Email receipts (Resend)

After a payment is confirmed (Polar webhook or admin approval of a
manual proof), the buyer is emailed an order receipt with the order
number and a link back to the order page. The download link itself
is never emailed. Receipts are best-effort: if email is not
configured or sending fails, payment and delivery are unaffected,
and the admin can resend a receipt from the order page.

Setup:

1. Create a free Resend account (https://resend.com).
2. Add and verify your sending domain in Resend (Domains > Add
   domain; add the DNS records Resend shows you). Receipts must come
   from the verified domain or they will be rejected/spam-foldered.
3. Create an API key in Resend and set it as `RESEND_API_KEY` in the
   hosting environment settings only — never in chat, tickets, or
   git. It is server-only; do not prefix it with `NEXT_PUBLIC_`.
4. Set `EMAIL_FROM` to a sender on the verified domain, in the form
   `Huma Qureshi Ebooks <receipts@humaqureshinovels.com>`.
5. Leave both variables empty to disable receipt emails entirely.

## Pakistan-only manual payments

PKR pricing and the JazzCash/Easypaisa manual route are available
only to visitors whose geo-IP country is Pakistan (missing geo data falls
back to the home market for local development). A known non-PK country is
always charged in USD: the currency switcher cannot move them
into PKR, order creation forces USD, and a PKR manual proof is
rejected server-side. USD orders pay by international bank remittance
while the card switch is off (see Manual-only launch above), or by
card through Polar when it is on. Pakistan buyers may also choose
bank transfer in PKR instead of JazzCash/Easypaisa. Non-PK visitors still see display-only local
currency prices (AED, GBP, EUR, INR, and others) with the exact USD charge
shown underneath.

Manual buyers pay from their own bank/wallet app to the account shown at
checkout, then submit the transaction reference **and a payment
screenshot** (JPG/PNG/WebP, max 5 MB). Screenshots are stored in the
private `payment-proofs` bucket (migration `0010`); the admin sees the
screenshot next to the proof through a short-lived signed URL and
approves only after verifying it against their own statement.

## Dual-currency pricing (PKR / USD)

The store charges Pakistani buyers in PKR and international buyers in USD.

- Admin sets `price_pkr` (whole rupees) and an optional `price_usd_cents`
  per ebook. Ebooks without a USD price are PKR-only and cannot be
  purchased while the store currency is USD.
- The buyer's currency is resolved server-side on every request from the
  country in the `x-vercel-ip-country` / `cf-ipcountry` edge header
  (Pakistan -> PKR, anything else -> USD, no geo data -> PKR for local
  development). A known non-PK visitor is always charged in USD: the
  header currency switcher offers USD only, the currency-switch action
  rejects PKR server-side, order creation forces USD, and manual proof
  submission is rejected. Pakistan visitors may still choose USD card
  payment via the switcher. Note the known limit: a visitor on a
  Pakistan VPN exit IP is treated as Pakistani; the personalized
  name+mobile watermark is the real leak protection.
- Orders snapshot the amount in their own currency (`amount_pkr` rupees or
  `amount_usd_cents`), enforced by a database constraint so exactly one
  amount column is set per order. Prices always come from the ebook row;
  the browser never sends amounts or currency.
- Manual payment instructions and admin approval apply to PKR orders.
  International orders are priced and charged in USD by card through
  Polar; the exact USD amount is reconciled by the webhook before the
  order is marked paid.
- For display only, international buyers in mapped countries see the price
  in their local currency as the primary price (e.g. "£3.98" for the UK or
  "AED 18" for the UAE), converted from live rates (open.er-api.com, cached
  ~12h in memory) with a static fallback table. The exact USD charge is
  always shown underneath, e.g. "Charged in USD ($5.00)", and buyers in
  unmapped countries (including the US) see the plain USD price. Charging
  never uses these rates — international orders always charge in USD.

## Manual payments

Pakistan (PKR) buyers:

1. Set `MANUAL_PAYMENT_ACCOUNT_NAME` and at least one of
   `MANUAL_PAYMENT_ACCOUNT_NUMBER` (bank), `MANUAL_PAYMENT_JAZZCASH_NUMBER`, or
   `MANUAL_PAYMENT_EASYPAISA_NUMBER` in the hosting environment.
2. Optionally add `MANUAL_PAYMENT_BANK_NAME`, `MANUAL_PAYMENT_IBAN`,
   `MANUAL_PAYMENT_INSTRUCTIONS`, and `MANUAL_PAYMENT_WHATSAPP`.
3. Set `MANUAL_PAYMENT_ENABLED=false` to hide these instructions temporarily
   without deleting the account details.

International (USD) buyers pay by card through Polar (see "Polar card
payments" above); they are never shown JazzCash/Easypaisa or a local PKR
account, and manual proof submission is rejected for USD orders and for
known non-PK visitors. The `MANUAL_PAYMENT_INTL_*` variables are legacy
configuration kept only for a possible future manual USD route; they are
not read by the live checkout flow and can stay unset. USD checkout is
paused by unsetting the Polar variables, not by the INTL flags.

Buyer flow (PKR manual orders): creating an order stores it as
`pending_payment`. The order page shows the Pakistan accounts and the
exact PKR amount. After paying from their own bank/wallet app, the buyer
submits the payment method, transaction ID/reference, an optional note,
and a required payment screenshot (JPG/PNG/WebP, max 5 MB, stored in the
private `payment-proofs` bucket). The submission is stored as
`pending_review`; the order stays `pending_payment`. Only one proof can be
pending per order. The server re-checks the submitted method against the
Pakistan account set and rejects manual proofs from non-PK visitors. USD
orders instead show a "Pay by card" panel that redirects to Polar's
hosted checkout.

Admin review: open the order in `/admin/orders/[orderId]`. The "Manual payment"
card lists proof submissions. Check the transaction in your bank/wallet
account, then approve or reject. Approving marks the order `paid` and records
`paid_at`, the reviewing admin, and an audit entry. Rejecting requires a
reason, which is shown to the buyer so they can resubmit. Buyers can never
self-approve or mark an order paid from the browser.

Whop compatibility: `src/backend/payments/whop/*`, the Whop action, config
functions, and Whop tests are commented out. `/api/payments/whop` returns `410`.
Migrations `0005` and `0006` remain for history; the
`payment_webhook_events` table is reused by Polar (rows carry
`provider = 'polar'`).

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

## Backups

Backup lazmi mehfooz hai: poori store ka data ek hi **encrypted** file
mein milta hai (AES-256-GCM; key aap ke `BACKUP_PASSPHRASE` se banti
hai). Bina passphrase ke file kisi ke kaam ki nahi, aur bina encryption
ke backup kabhi banta hi nahi.

**Pehli dafa setup (sirf ek martaba):**

1. Hosting dashboard (Vercel/Cloudflare) > Settings > Environment
   Variables mein `BACKUP_PASSPHRASE` add karein: ek lamba jumla jo
   sirf aap ko yaad ho, kam az kam 16 characters. Ye sirf wahan
   likhein — chat mein kabhi nahi bhejna, database mein bhi store
   nahi hota. Ek copy password manager ya kagaz par alag mehfooz
   jagah rakhein. **Passphrase bhool gayin to backup kabhi nahi
   khulega.**
2. `BACKUP_CRON_SECRET` bhi add karein (koi lambi random value), ya
   khali chor dein to `CRON_SECRET` hi istemal hoga.
3. Supabase mein migration `0022_backups.sql` apply karein (private
   `backups` bucket + `backup_runs` table), phir site redeploy karein.

**Haftay mein ek dafa (aap ka kaam, 2 minute):**

1. Admin panel > **Backup** > "Download full backup" dabayein.
   `huma-qureshi-ebooks-backup-YYYY-MM-DD.enc` file download hogi.
2. File apne laptop **aur** ek USB/cloud par rakhein. Passphrase file
   ke saath kabhi na rakhein — alag jagah.
3. Dashboard par agar "aakhri backup 7 din se purana" wali warning
   aaye to usi din download kar lein.

**Daily automatic backup (khud-ba-khud):** free account
[cron-job.org](https://cron-job.org) par banayein, phir ek job:

- URL: `https://store.humaqureshinovels.com/api/cron/backup`
- Method: `POST`, schedule: daily (maslan raat 3 bajay Pakistan time)
- Header: `Authorization: Bearer <BACKUP_CRON_SECRET ki value>`
  (value sirf cron-job.org aur hosting settings mein; chat mein nahi)

Har raat encrypted backup private `backups` bucket mein save hota hai
aur 14 din se puranay khud delete ho jate hain. Galat secret par
endpoint sirf `401` deta hai. Note: ye automatic copies Supabase ke
andar hoti hain, is liye haftay wala laptop download phir bhi lazmi
hai — backup jo sirf usi cheez ke andar ho jis ka backup hai, wo
backup nahi hota.

**Backup mein kya hai / kya nahi:**

- Hai: saari tables (ebooks, bundles, buyers, orders, order items,
  purchases, manual payment submissions, discount codes, reviews,
  webhook events, admin allowlist, audit log) har table ke row count
  aur SHA-256 checksum ke saath; storage ki list (bucket, path, size)
  aur — agar kul size 100 MB tak ho to — asal files bhi
  (`ebooks`, `purchases`, `covers`, `payment-proofs`). 100 MB se zyada
  hon to sirf list aayegi aur file ke andar note bhi hoga; phir
  Supabase Dashboard > Storage se buckets alag download kar lein.
- Nahi hai: login passwords (auth users). Restore ke baad admin
  account haath se dobara banana parta hai. Download links bhi nahi
  hain; buyers ko restore ke baad naye links milte hain.

**Backup check karna (restore kiye baghair):**

```bash
BACKUP_PASSPHRASE='<aap ka passphrase>' \
  node scripts/verify-backup.mjs huma-qureshi-ebooks-backup-2026-12-12.enc
```

Ye passphrase, har table ka count aur checksum verify karta hai;
file mein zara si tabdeeli bhi pakri jati hai.

**Restore (Allah na kare zaroorat pare to):**

1. Naya fresh Supabase project banayein.
2. Migrations `0001` se `0027` tak tartib se apply karein.
3. Supabase Auth > Users mein apna admin user haath se banayein, phir
   SQL Editor mein us ki id `admin_users` mein dal dein.
4. Pehle dry-run (kuch write nahi hota), phir asal restore:

```bash
BACKUP_PASSPHRASE='<aap ka passphrase>' \
  node scripts/restore-backup.mjs <backup.enc>

BACKUP_PASSPHRASE='<aap ka passphrase>' \
NEXT_PUBLIC_SUPABASE_URL='https://<naya-project>.supabase.co' \
SUPABASE_SERVICE_ROLE_KEY='<naye project ki service-role key>' \
  node scripts/restore-backup.mjs <backup.enc> --apply
```

   Tables sahi tartib (FK-safe) mein import hoti hain aur embedded
   storage files dobara upload ho jati hain.
5. Hosting env vars naye project ki taraf kar ke redeploy karein,
   admin login aur ek test order lazmi check karein.

**Launch se pehle ek dafa test restore lazmi karein** (scratch
project par): jo backup kabhi restore kar ke nahi dekha, wo umeed
hai, backup nahi. Supabase Dashboard > Database > Backups mein
scheduled backups bhi confirm kar lein, lekin apna encrypted backup
hi asal bharosa hai.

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
in-memory rate limiting, health configuration, Polar webhook signature
verification and amount reconciliation, payment-screenshot validation, and
Pakistan-IP currency gating. The disabled Whop suites are skipped. An integration test builds a two-page PDF with pdf-lib, applies the
watermark, and verifies the watermark and warning appear on both pages.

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

- Set the full environment in the hosting settings (`.env.example`
  documents each variable; this is the complete deployment list):
  - Supabase: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`,
    `SUPABASE_SERVICE_ROLE_KEY` (server-only).
  - App origin: `NEXT_PUBLIC_APP_URL` — must be the exact public HTTPS
    origin (`https://store.humaqureshinovels.com` in production, no
    trailing slash). Magic links, the Polar return URL, receipt
    links, canonical/OG URLs, sitemap and robots.txt are built from
    it, and it must match the Supabase Auth Site URL.
  - Edge trust: `TRUSTED_EDGE` (`vercel` or `cloudflare`) — required
    in production, see below.
  - Manual payments: `MANUAL_PAYMENT_ENABLED`,
    `MANUAL_PAYMENT_ACCOUNT_NAME`, `MANUAL_PAYMENT_BANK_NAME`,
    `MANUAL_PAYMENT_ACCOUNT_NUMBER`, `MANUAL_PAYMENT_IBAN`,
    `MANUAL_PAYMENT_JAZZCASH_NUMBER`, `MANUAL_PAYMENT_EASYPAISA_NUMBER`,
    `MANUAL_PAYMENT_INSTRUCTIONS`, `MANUAL_PAYMENT_WHATSAPP`
    (the `MANUAL_PAYMENT_INTL_*` set is legacy/unused; leave it unset).
  - Support: `WHATSAPP_SUPPORT_NUMBER` (optional; falls back to
    `MANUAL_PAYMENT_WHATSAPP`).
  - Polar: `POLAR_ACCESS_TOKEN`, `POLAR_WEBHOOK_SECRET`,
    `POLAR_SERVER` (`sandbox` or `production`).
  - Email receipts: `RESEND_API_KEY`, `EMAIL_FROM` (see "Email
    receipts (Resend)"; both empty disables receipts).
  - Maintenance: `CRON_SECRET`, and optionally
    `CLEANUP_DOWNLOAD_LINK_RETENTION_DAYS` /
    `CLEANUP_WEBHOOK_EVENT_RETENTION_DAYS`.
  - Logging: `LOG_LEVEL` (optional, default `info`).
  - Backups: `BACKUP_PASSPHRASE` (16+ characters; without it backups
    are disabled, never plaintext) and `BACKUP_CRON_SECRET` (falls
    back to `CRON_SECRET`). See "Backups".
  Bank/wallet account details and all secrets are server-only and are
  never exposed to the browser. Never commit `.env.local` or paste
  secret values into chat/tickets.
- Apply migrations deliberately and back up important data before risky
  production changes. Migration `0021_money_hardening.sql` must be applied
  BEFORE deploying the matching code: the app reads/writes its new columns
  (cumulative refunds, discount claim, buyer-stated amount) and calls its
  RPCs (discount reservation, refund recording).
- Set `TRUSTED_EDGE` to the platform in front of the app (`vercel` or
  `cloudflare`). Only that platform's IP/country headers are trusted; the
  other platform's headers are client-spoofable. If it is unset in
  production the store fails closed: country is unknown, so everyone gets
  USD card checkout only and PKR/JazzCash disappears for Pakistan buyers.
- Pending orders expire 7 days after creation on every payment path. A
  Polar payment that arrives after expiry, or a second Polar payment for
  an already-paid order, is not fulfilled; it is queued in the admin audit
  log as `expired_order_payment_refund_needed` /
  `duplicate_payment_refund_needed` for a manual refund in Polar. Check
  the order's audit history when a buyer reports a double charge.
- Known limitation: partial Polar refunds are accumulated from
  `refund.created`/`refund.updated` events (deduped by refund id);
  `order.updated` refunded amounts only confirm/sync full refunds, so a
  missed refund event can understate the cumulative partial total until
  the refund completes. Sales revenue is net of the recorded cumulative
  partial refunds.
- Security headers are set in `next.config.ts` (nosniff, frame denial, referrer
  policy, permissions policy, COOP, HSTS).
- The in-memory rate limiter is per-instance and best-effort. It bounds its
  own memory and sweeps stale buckets, but on multi-instance hosting pair it
  with edge/platform rate limiting. Rate limits apply to order creation,
  payment-proof submission, delivery actions, admin sign-in, catalog and order
  lookups, downloads, and admin reissue/uploads.
- Do not deploy an unfinished payment or download-security flow as if it were
  production-ready. Before accepting real payments, test end to end on the
  real Supabase project: (1) Polar sandbox card purchase -> webhook ->
  order paid -> watermark acknowledgement -> PDF download, with Polar tax
  behavior confirmed tax-exclusive; (2) JazzCash manual order -> screenshot
  upload -> admin approve -> download; (3) a non-PK IP (for example a VPN)
  sees USD card checkout only, with no PKR price or JazzCash option.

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
  backend/              server-only business logic, actions, http handlers
  features/             UI feature components and formatting helpers
  lib/                  env access, Supabase clients, utilities
  types/                shared TypeScript types
supabase/               migrations
tests/                  unit and integration tests
scripts/                load-check script
```

## Documentation

- `../ebookconstitution.md` - binding project rules (repo root)
- `../AGENTS.md` - agent workflow and guardrails (repo root)
- `../spec/spec.md`, `../spec/plan.md`, `../spec/tasks.md` - product scope and phases (repo root)
