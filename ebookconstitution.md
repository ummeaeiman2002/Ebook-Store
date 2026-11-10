# Ebook Store --- Project Constitution

**Project name:** Ebook Store\
**Constitution file:** `constitution.md`\
**Root project folder:** `ebook-store`\
**Status:** Initial project rules --- follow these unless the project
owner explicitly approves a change.

> **Owner amendment (2026-10-31):** Automated payment gateway integration is
> planned after the store is complete. Do not implement the manual
> bank-transfer/JazzCash/Easypaisa submission, proof upload, or admin payment
> review flow described in §4 and §9 for now. Order creation, server-side price
> checks, and access control still apply; payment confirmation will come from
> the automated gateway once selected. This amendment supersedes the manual
> payment requirements until the owner explicitly revisits them.

------------------------------------------------------------------------

## 1. Project purpose

Build a secure, polished, single-author ebook store where the owner
sells their own ebooks directly to customers.

The first release may contain only one ebook, but the data model and UI
must support at least 20 ebooks without redesign. The initial audience
may be around 10 buyers; the architecture should be designed with a
target of 100+ buyers per month in mind. This is a design goal, not a
guarantee of capacity; production capacity must be verified against
hosting limits, file sizes, bandwidth, and load tests.

### In scope

-   Public storefront and ebook detail pages
-   Checkout/order creation
-   Manual bank transfer, JazzCash, or Easypaisa payment submission
-   Admin review and approval/rejection of submitted payments
-   Buyer-specific PDF watermarking
-   Private file storage and secure, expiring download links
-   Admin dashboard for ebooks, orders, payments, buyers, and
    download-link reissues
-   Audit history for sensitive admin actions

### Out of scope for the initial version

-   Multi-author marketplace or author accounts
-   Commissions, subscriptions, or memberships
-   Automated payment gateway integration
-   Public user accounts or public signup with administrative privileges
-   A separate Python backend, microservices, or background-worker
    infrastructure unless later required by measured load

Do not add features outside the agreed scope without asking the project
owner first.

------------------------------------------------------------------------

## 2. Approved technology stack

Use the following stack unless the project owner explicitly approves a
change:

-   **Framework:** Next.js App Router
-   **UI library:** React
-   **Application language:** TypeScript, with strict type checking
-   **Styling:** Tailwind CSS
-   **UI components:** shadcn/ui where useful and compatible with the
    project
-   **Icons:** Lucide React
-   **Backend:** Next.js Route Handlers and server-side modules
-   **Database:** Supabase PostgreSQL
-   **Authentication:** Supabase Auth for admin access
-   **File storage:** Supabase Storage using private buckets
-   **PDF watermarking:** `pdf-lib`
-   **Input validation:** Zod
-   **Testing:** Appropriate unit, integration, and end-to-end tests as
    the project grows
-   **Documentation:** Markdown

Do not introduce a second backend language or framework. Do not use
Sanity CMS; ebook and store content will be managed through the database
and admin dashboard.

### Styling rules

-   Use Tailwind CSS as the primary styling system.
-   Use shadcn/ui components for accessible dialogs, forms, dropdowns,
    tables, and other suitable UI patterns.
-   Use Lucide React for consistent icons.
-   Build a polished, responsive, mobile-first interface.
-   Define reusable design tokens for colors, typography, spacing,
    borders, and shadows.
-   Avoid inconsistent one-off styling, excessive gradients, unnecessary
    animation, and cluttered layouts.
-   Keep public storefront UI and admin dashboard visually consistent
    while making their purposes distinct.
-   Ensure readable contrast, keyboard accessibility, visible focus
    states, and helpful validation/error messages.

------------------------------------------------------------------------

## 3. Product and capacity requirements

-   The catalog must support at least 20 ebooks.
-   The store must work correctly when only one ebook is published.
-   Do not hard-code the UI or database around a single ebook.
-   Use pagination or other appropriate listing patterns if the catalog
    grows.
-   Avoid unnecessary database queries and repeated PDF generation.
-   Keep PDF generation in a dedicated module so it can later be moved
    to a background job if real workload requires it.
-   Never claim that a monthly buyer target is guaranteed by the code
    alone.
-   Before launch, test typical and peak scenarios using realistic PDF
    sizes and hosting limits.

------------------------------------------------------------------------

## 4. Required purchase and payment workflow

1.  A buyer browses published ebooks and opens an ebook detail page.
2.  The buyer chooses to purchase an ebook. The server creates an order
    with a unique, non-guessable public order number.
3.  The buyer is shown the payment instructions and exact amount due.
4.  The buyer submits the payment transaction/reference ID and,
    optionally, a payment screenshot.
5.  The order remains **Pending Verification**. Submitting a reference
    or screenshot must never grant download access.
6.  An authenticated admin checks the actual payment in the relevant
    payment account.
7.  The admin approves or rejects the payment and records the decision.
    Rejection should include a reason where appropriate.
8.  Before generating the personalized PDF, collect and validate the
    buyer's full name, email address, and mobile number if they have not
    already been collected.
9.  Clearly disclose that the buyer's name and mobile number will be
    printed as a watermark on every page. Require explicit
    acknowledgement before generating the personalized copy.
10. After approval and successful PDF generation, create a purchase
    record and issue a secure download link.
11. Show the buyer a clear confirmation and download instructions. Do
    not expose internal storage paths.

Use explicit order/payment states, for example: - `pending_payment` -
`pending_verification` - `approved` - `rejected` - `cancelled` (only if
cancellation is implemented)

Define and validate allowed state transitions. Never trust a status
supplied by a public browser request.

------------------------------------------------------------------------

## 5. PDF watermark and copyright notice

Every personalized PDF must include: - The buyer's name and mobile
number on **every page** - A diagonal, semi-transparent watermark that
remains readable without making the ebook unusable - A short
copyright/cybercrime warning in a footer or other suitable page area,
without covering essential book text

Use this approved warning text:

> ⚠️ CYBERCRIME WARNING: This ebook is watermarked with your name and
> mobile number. Unauthorized sharing or distribution may be reported to
> Pakistan's relevant cybercrime authorities.

Treat this as a warning, not as a guarantee of a legal outcome. Do not
make unsupported legal claims.

PDF generation must: - Run on the server, never in the public browser -
Use the original PDF from private storage - Validate the input and the
source file - Handle page sizes and page rotations where supported -
Fail safely and log useful diagnostic details without exposing private
information - Avoid generating duplicate personalized PDFs unnecessarily
when a valid copy already exists - Store each generated PDF in private
storage - Never expose the original PDF through a public URL

A watermark is a deterrent and attribution aid; do not claim it makes
copying or redistribution impossible.

------------------------------------------------------------------------

## 6. Download-link rules

-   Download links must use cryptographically secure random tokens.
-   Store only a hash of each token in the database where practical; do
    not store raw tokens in logs.
-   Each issued link must expire after **10 minutes**.
-   Validate the token, expiration, revocation status, purchase status,
    and associated file permission on the server for every download.
-   Do not expose permanent public storage URLs.
-   Expired links must not be renewed by the buyer through a public
    endpoint.
-   The buyer must contact the store owner for a replacement link.
-   The admin must verify the purchase before reissuing a link.
-   Reissuing a link must revoke the previous active link and create a
    new token with a new 10-minute expiry.
-   Record issuance, expiration/revocation, and reissue history,
    including the responsible admin and timestamps.
-   Rate-limit download-token attempts and avoid revealing whether a
    token belongs to a particular buyer.
-   Do not claim that a 10-minute link expiration deletes a PDF that a
    buyer has already downloaded.

------------------------------------------------------------------------

## 7. Admin and access control

-   Admin pages and all admin API routes must require authenticated,
    authorized admin access.
-   Supabase Auth is for the admin; public signup must never
    automatically create an admin.
-   Do not rely on hiding a button or page as the only authorization
    check.
-   Enforce authorization in server-side code for every protected
    action.
-   Use server-side session verification and secure cookie/session
    practices supported by the chosen Supabase setup.
-   Keep role assignment restricted to a trusted server-side process.
-   Log sensitive admin actions such as payment decisions, ebook
    changes, and download-link reissues.
-   Do not expose private buyer data to other buyers.

------------------------------------------------------------------------

## 8. Security and privacy rules

-   Never expose the Supabase service-role key or any secret in
    client-side code, browser bundles, public logs, or Git.
-   Use environment variables and provide an `.env.example` containing
    names and safe placeholders only.
-   Original and personalized PDFs, payment proof files, and private
    buyer records must not be publicly accessible.
-   Use private Supabase Storage buckets and short-lived
    server-authorized access where appropriate.
-   Configure Row Level Security (RLS) and least-privilege policies for
    database access.
-   Validate all incoming input on the server using Zod or an equivalent
    typed validation boundary.
-   Treat all client input, uploaded screenshots, transaction
    references, and URL parameters as untrusted.
-   Add rate limits to sensitive public endpoints, including order
    creation, payment submission, and download validation.
-   Enforce file type, file size, and upload constraints for payment
    proofs and PDFs.
-   Prevent duplicate payment transaction references where appropriate,
    while allowing the admin to resolve legitimate edge cases.
-   Use safe error messages for users; never return stack traces,
    secrets, SQL details, or private storage paths.
-   Keep dependencies updated and review security-sensitive package
    changes.
-   Collect only personal data needed to fulfil purchases and provide
    customer support.
-   Document data retention and deletion expectations before launch.
-   Do not store card details; the initial release does not process card
    payments.

------------------------------------------------------------------------

## 9. Database design principles

Use relational tables with foreign keys, appropriate indexes,
timestamps, and constraints. The initial schema should cover these
concepts:

-   `ebooks`: title, slug, description, price, cover path, original PDF
    path, publication status, timestamps
-   `buyers`: name, email, mobile, timestamps
-   `orders`: unique order number, ebook, buyer/contact details, amount
    snapshot, order status, timestamps
-   `payment_submissions`: order, transaction reference, private proof
    path, review status, reviewer, review time, rejection reason
-   `purchases`: approved order, ebook, buyer, personalized PDF path,
    generation status, timestamps
-   `download_links`: purchase, token hash, expiry, revocation, issuing
    admin, creation time
-   `admin_audit_logs`: admin, action, related order/purchase where
    applicable, timestamp, safe metadata

The final schema may combine or normalize records where there is a clear
reason, but do not remove the required business rules. Use migrations as
the source of truth for database structure. Never rely on a developer
manually changing production tables without a migration.

Recommended safeguards: - Foreign keys and unique constraints - Indexes
for slugs, order numbers, statuses, timestamps, and token hashes as
appropriate - Store the order's charged amount as a snapshot so later
ebook price changes do not rewrite historical orders - Use database
transactions or equivalent safe sequencing for related state changes -
Keep audit metadata free of passwords, raw tokens, secrets, and
unnecessary personal information

------------------------------------------------------------------------

## 10. Code organization and folder structure

Keep route handlers thin. Put business logic in feature modules and
shared infrastructure in `lib/`. Avoid giant page components and
duplicated logic.

``` text
ebook-store/
├── constitution.md
├── README.md
├── .env.example
├── .gitignore
├── package.json
├── package-lock.json
├── tsconfig.json
├── next.config.ts
├── postcss.config.mjs
├── eslint.config.mjs
├── public/
│   ├── images/
│   └── fonts/
├── src/
│   ├── app/
│   │   ├── (store)/
│   │   │   ├── page.tsx
│   │   │   ├── ebooks/
│   │   │   │   ├── page.tsx
│   │   │   │   └── [slug]/
│   │   │   │       └── page.tsx
│   │   │   ├── checkout/
│   │   │   │   └── [ebookId]/
│   │   │   │       └── page.tsx
│   │   │   ├── orders/
│   │   │   │   └── [orderNumber]/
│   │   │   │       └── page.tsx
│   │   │   ├── privacy/
│   │   │   │   └── page.tsx
│   │   │   └── terms/
│   │   │       └── page.tsx
│   │   ├── admin/
│   │   │   ├── login/
│   │   │   │   └── page.tsx
│   │   │   ├── dashboard/
│   │   │   │   └── page.tsx
│   │   │   ├── ebooks/
│   │   │   │   ├── page.tsx
│   │   │   │   ├── new/
│   │   │   │   │   └── page.tsx
│   │   │   │   └── [ebookId]/
│   │   │   │       └── page.tsx
│   │   │   ├── orders/
│   │   │   │   ├── page.tsx
│   │   │   │   └── [orderId]/
│   │   │   │       └── page.tsx
│   │   │   ├── buyers/
│   │   │   │   └── page.tsx
│   │   │   └── downloads/
│   │   │       └── page.tsx
│   │   ├── api/
│   │   │   ├── ebooks/
│   │   │   │   └── route.ts
│   │   │   ├── orders/
│   │   │   │   └── route.ts
│   │   │   ├── payments/
│   │   │   │   └── route.ts
│   │   │   ├── downloads/
│   │   │   │   └── [token]/
│   │   │   │       └── route.ts
│   │   │   └── admin/
│   │   │       ├── ebooks/
│   │   │       │   └── route.ts
│   │   │       ├── orders/
│   │   │       │   └── route.ts
│   │   │       └── downloads/
│   │   │           └── route.ts
│   │   ├── layout.tsx
│   │   ├── globals.css
│   │   ├── loading.tsx
│   │   ├── error.tsx
│   │   └── not-found.tsx
│   ├── components/
│   │   ├── ui/
│   │   ├── layout/
│   │   ├── store/
│   │   ├── checkout/
│   │   └── admin/
│   ├── features/
│   │   ├── ebooks/
│   │   ├── orders/
│   │   ├── payments/
│   │   ├── buyers/
│   │   ├── pdf-generation/
│   │   └── downloads/
│   ├── lib/
│   │   ├── supabase/
│   │   │   ├── client.ts
│   │   │   ├── server.ts
│   │   │   └── admin.ts
│   │   ├── auth/
│   │   ├── security/
│   │   ├── validation/
│   │   ├── rate-limit/
│   │   ├── storage/
│   │   └── utils/
│   ├── types/
│   └── middleware.ts
├── supabase/
│   ├── migrations/
│   └── seed.sql
└── tests/
    ├── unit/
    ├── integration/
    └── e2e/
```

This is the intended organization, not a requirement to create every
file empty on day one. Create files when their corresponding feature is
implemented. Keep the actual generated Next.js configuration consistent
with the installed Next.js version.

------------------------------------------------------------------------

## 11. API and business-logic rules

-   Use clear, resource-oriented API routes and consistent response
    formats.
-   Validate request bodies, route parameters, and query parameters on
    the server.
-   Re-check price and ebook availability on the server when creating an
    order; never trust a price sent by the browser.
-   Make state-changing operations safe against accidental repeated
    submissions.
-   Use idempotency or duplicate detection where appropriate, especially
    for payment review and PDF generation.
-   Keep business rules out of React components.
-   Ensure public endpoints cannot approve payments, issue admin links,
    modify ebook prices, or access private files.
-   Use pagination and bounded queries for admin lists.
-   Avoid returning unnecessary buyer data from API responses.

------------------------------------------------------------------------

## 12. Accessibility, UX, and responsive behavior

-   Design mobile-first and verify common mobile, tablet, and desktop
    widths.
-   Use semantic HTML, labels for form fields, keyboard-accessible
    controls, and visible focus indicators.
-   Provide loading, empty, success, and error states.
-   Explain payment instructions and order status in plain language.
-   Show a clear notice about the name/mobile watermark before the buyer
    acknowledges it.
-   Never show a download button as available before payment approval
    and PDF readiness.
-   Keep admin actions such as approve, reject, and reissue link clearly
    labelled and confirm destructive or sensitive actions.

------------------------------------------------------------------------

## 13. Testing and verification

Add tests as features are implemented. At minimum, verify:

-   A visitor can browse published ebooks, but cannot see unpublished
    ebooks through public APIs.
-   An order uses the current server-side price and gets a unique order
    number.
-   Payment submission never grants download access by itself.
-   Only an authorized admin can approve or reject a payment.
-   Unapproved, rejected, or cancelled orders cannot download an ebook.
-   Watermark text is applied to every page of the generated PDF.
-   The watermark consent is captured before generation.
-   Download tokens are random, expire after 10 minutes, and can be
    revoked.
-   Expired tokens fail; a buyer cannot self-renew them.
-   Reissuing a link revokes the previous token and records the admin
    action.
-   Private original PDFs and payment proofs are not publicly
    accessible.
-   Public users cannot access admin pages or admin APIs by changing a
    URL.
-   RLS and storage access rules are tested, not merely assumed.
-   TypeScript, linting, production build, and relevant tests pass
    before a phase is considered complete.

Do not claim tests passed unless they were actually run and their
results were checked.

------------------------------------------------------------------------

## 14. Environment and deployment

-   Keep `.env.local` out of Git.
-   Commit only `.env.example` with variable names and safe placeholder
    values.
-   Document how to configure Supabase URL, public anon key, and
    server-only service-role credentials where required.
-   Use the service-role key only in trusted server-side code and only
    when necessary.
-   Choose a hosting plan/provider whose terms permit commercial ebook
    sales.
-   Review database, storage, bandwidth, function-duration, and
    file-size limits before launch.
-   Configure production secrets separately from local development
    secrets.
-   Run migrations deliberately and back up important data before risky
    production changes.
-   Do not deploy unfinished payment or download-security flows as if
    they were production-ready.

------------------------------------------------------------------------

## 15. Required development workflow for OpenCode

Work in small, verifiable phases:

1.  Inspect the existing repository and report its current state before
    modifying files.
2.  Read this `constitution.md` before making architecture decisions.
3.  Propose a short implementation plan for the next phase.
4.  Implement only the agreed phase; do not generate the entire
    application in one unreviewed pass.
5.  Run relevant tests, linting, type checks, and build checks.
6.  Review security-sensitive changes, especially authorization, payment
    approval, storage, and download links.
7.  Summarize files changed, commands run, test results, known issues,
    and the next recommended phase.
8.  Never claim a feature is complete if it is only a UI mockup or has
    no working backend.
9.  Never silently replace the approved stack or remove a requirement
    from this constitution.
10. If a requirement is ambiguous, security-sensitive, costly, or would
    change the architecture, ask the project owner before proceeding.

Suggested phases: - **Phase 1:** Repository setup, dependencies, design
tokens, base layouts, and documentation - **Phase 2:** Supabase schema,
migrations, RLS, storage policies, and admin authentication - **Phase
3:** Public ebook catalog and admin ebook management - **Phase 4:**
Order creation and manual payment submission - **Phase 5:** Admin
payment review and purchase state transitions - **Phase 6:**
Personalized PDF generation and watermark acknowledgement - **Phase 7:**
Secure 10-minute downloads, revocation, reissue, and audit logs -
**Phase 8:** Security review, accessibility, testing, load checks, and
deployment preparation

------------------------------------------------------------------------

## 16. Definition of done

A feature is complete only when: - Its UI and server-side behavior both
work as required. - Authorization and input validation are enforced
server-side. - Relevant tests are added and run. - Loading, empty, and
error states are handled. - No secret or private file is exposed. -
Documentation is updated where needed. - The feature has been checked
against this constitution.

**Final rule:** Security, correct payment state, buyer privacy, and
reliable delivery are more important than rushing to add features.
