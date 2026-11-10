---
name: ebookstore-admin-authz
description: Use when implementing admin features. Enforce authenticated+authorized admin access on all admin pages/APIs, Supabase Auth, no auto-admin on signup, server-side checks, audit logging, RLS/least privilege.
license: MIT
compatibility: opencode
metadata:
  audience: maintainers
  workflow: ebookstore
---
# Admin AuthZ & Audit

Rules:
- All admin pages and `/api/admin/*` require authenticated authorized admin access
- Supabase Auth for admin only; public signup must never auto-create admin
- Never rely on hiding UI as only check - enforce server-side on every action
- Use server-side session verification + secure cookies
- Role assignment restricted to trusted server-side process
- Log sensitive actions: payment decisions, ebook changes, download-link reissues (admin_audit_logs)
- Don't expose private buyer data to other buyers
- Follow RLS + least privilege

Files: `src/lib/auth/`, `src/middleware.ts`, `src/app/admin/*`, `src/app/api/admin/*`
