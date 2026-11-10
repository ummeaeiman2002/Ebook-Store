---
name: ebookstore-payments-flow
description: Use when implementing orders/payments. Enforce manual bank transfer/JazzCash/Easypaisa flow, server-side price, unique order numbers, pending_verification, admin approval/rejection, no download on submission.
license: MIT
compatibility: opencode
metadata:
  audience: maintainers
  workflow: ebookstore
---
# Payments Flow

States: pending_payment, pending_verification, approved, rejected, cancelled

Flow:
1. Browse published ebooks -> detail page
2. Purchase -> server creates order with unique non-guessable order number; check price/availability server-side
3. Show payment instructions + exact amount
4. Buyer submits tx/ref and optional screenshot. Order becomes pending_verification. **Never grant access**.
5. Admin reviews in relevant account, approves/rejects (reason if rejected)
6. Before PDF generation: collect/validate name/email/mobile if missing; get explicit watermark acknowledgement
7. On approval + PDF ready: create purchase, issue secure download link
8. Show confirmation + instructions; never expose internal paths

Rules:
- Validate state transitions server-side
- Never trust status from client
- Prevent duplicate tx refs where appropriate (allow admin resolution)
- Store order charged amount as snapshot
- Keep business logic out of components
- Public endpoints cannot approve/reject/issue admin links
