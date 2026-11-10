# Process / Session Recovery

If session expires or context is lost:
1. Read `AGENTS.md` and `ebookstore/ebookconstitution.md` (root/child as present)
2. Read `spec/spec.md`, `spec/plan.md`, `spec/tasks.md`
3. Check git status/diff/log (if repo) and recent files
4. Resume from current phase/task in `spec/tasks.md` (mark in_progress/completed as needed)
5. Follow constitution workflow: propose plan for next phase only, implement agreed phase, run tests/lint/typecheck/build, security review, summarize
6. Never skip security rules (authz, validation, tokens, watermark, private storage)
7. If ambiguous, ask owner before proceeding
