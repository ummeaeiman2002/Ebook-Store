---
name: ebookstore-pdf-watermark
description: Use when generating personalized PDFs. Enforce server-side generation, watermark buyer name+mobile on every page, add cybercrime warning footer, require acknowledgement, store in private storage, use pdf-lib.
license: MIT
compatibility: opencode
metadata:
  audience: maintainers
  workflow: ebookstore
---
# PDF Watermarking

Rules (from constitution):
- Server-side only; never in browser
- Use original PDF from private Supabase Storage
- Watermark buyer's name and mobile number on **every page**
- Diagonal, semi-transparent, readable without breaking usability
- Add footer warning: `⚠️ CYBERCRIME WARNING: This ebook is watermarked with your name and mobile number. Unauthorized sharing or distribution may be reported to Pakistan's relevant cybercrime authorities.`
- Require explicit acknowledgement of name/mobile watermark before generation
- Collect/validate name/email/mobile if missing
- Validate input/source file, handle page sizes/rotations
- Fail safely, log diagnostics without private info
- Avoid duplicates if valid copy exists
- Store personalized PDF in private storage, never expose original via public URL
- Watermark is deterrent only - don't claim impossibility

Implementation notes:
- Put in `src/features/pdf-generation/`
- Use `pdf-lib`
- Track generation status in `purchases`
- Idempotent where possible
