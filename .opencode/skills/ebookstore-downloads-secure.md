---
name: ebookstore-downloads-secure
description: Use when implementing downloads. Enforce cryptographically secure tokens (hash stored), 10-minute expiry, revocation, server validation, no self-renewal, admin reissue with audit.
license: MIT
compatibility: opencode
metadata:
  audience: maintainers
  workflow: ebookstore
---
# Secure Downloads

Rules:
- Tokens cryptographically secure random; store only hash in DB; never log raw tokens
- Each link expires after **10 minutes**
- Validate token, expiry, revocation, purchase status, file permissions on every download
- No permanent public storage URLs
- Expired links cannot be renewed by buyer via public endpoint - buyer contacts owner
- Admin must verify purchase before reissuing; reissuing revokes previous active link, creates new token with new 10-min expiry
- Record issuance/expiration/revocation/reissue with admin + timestamps (audit)
- Rate-limit download-token attempts; avoid revealing if token belongs to specific buyer
- 10-min expiry does not delete already-downloaded PDF

Tables: download_links (purchase, token_hash, expiry, revocation, issuing_admin, timestamps). Log to admin_audit_logs.
Routes: `/api/downloads/[token]/route.ts` for validation/download; admin APIs for reissue under `/api/admin/downloads/`.
