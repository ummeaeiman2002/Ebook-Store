---
name: ebookstore-constitution-compliance
description: Use when implementing features for the ebookstore. Enforces Next.js App Router + Supabase + manual payments + server-side PDF watermarking + 10-min expiring download links + admin approval + strict security per ebookconstitution.md.
license: MIT
compatibility: opencode
metadata:
  audience: maintainers
  workflow: ebookstore
---
# Ebookstore Constitution Compliance

Always follow `ebookstore/ebookconstitution.md`. Key rules:

## Stack
- Next.js App Router, React, TypeScript (strict), Tailwind CSS, shadcn/ui, Lucide React
- Next.js Route Handlers + server modules
- Supabase PostgreSQL, Auth (admin), Storage (private buckets)
- pdf-lib for watermarking, Zod for validation

## Critical workflows
- Order: create order with unique non-guessable order number, server-side price check. Statuses: pending_payment, pending_verification, approved, rejected, cancelled
- Payment: buyer submits tx/ref + optional screenshot. Never grants download access on submission. Admin approves/rejects (reject with reason). 
- Before PDF: collect/validate buyer name/email/mobile if missing; disclose watermark (name+mobile on every page) and require explicit acknowledgement.
- PDF: server-side only, use original from private storage, watermark every page + warning footer, store personalized PDF in private storage, fail safely without leaking details.
- Downloads: cryptographically secure tokens (store hash), expire 10 min, validate on every download (token/expiry/revocation/purchase), no public URLs, cannot self-renew (buyer contacts owner), admin reissue revokes old token + issues new 10-min token + logs.

## Security
- Never expose service-role key to client; use env vars + .env.example
- RLS + least privilege, private buckets
- Validate all inputs server-side with Zod
- AuthZ on every admin action (not just UI)
- No card details
- Safe error messages

## Phases
Follow the phased workflow: inspect repo, read constitution, propose plan for phase, implement agreed phase only, run tests/lint/typecheck/build, security review, summarize.

Never claim tests passed unless run. Never replace approved stack. Ask owner if ambiguous/security-sensitive/costly/architectural change.
