# Spec: Ebook Store

## Purpose
Single-author ebook store selling directly to customers. An automated payment
gateway is planned after the store is complete; manual payment flows are
deferred. Buyer-specific PDF watermarking and secure expiring downloads remain
in scope.

## Scope
In scope: storefront, checkout/order creation, automated payment integration
(planned later), buyer-specific PDF watermarking, private storage + expiring
links, admin dashboard, audit logs.

Deferred / out of scope for now: manual payment submission and admin payment
review (bank transfer/JazzCash/Easypaisa), multi-author, subscriptions,
public signup with admin privileges, separate backend/microservices unless
measured load requires.

## Requirements
- Catalog supports >=20 ebooks, works with 1
- Order numbers unique/non-guessable; server-side price check
- Payment status must be authoritative; client input or unconfirmed payment never grants access
- Watermark name+mobile on every page + warning footer; require acknowledgement
- Download tokens hash-stored, 10-min expiry, validate every time, no self-renewal, admin reissue revokes old
- Admin authz on every page/API; RLS + least privilege
- Private buckets, no secrets in client/logs/Git
- Zod validation, safe errors
- Phased development per constitution

## Acceptance
- Unpaid/unconfirmed orders cannot download
- Watermark on all pages
- Expired tokens fail
- Reissue revokes previous token + logs
- Private files not publicly accessible
