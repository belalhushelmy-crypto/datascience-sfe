# Data Science SFE

## Canonical handoff
- `HANDOFF.md` is the source of truth for current state, credentials locations, push/deploy commands, decisions that must not be undone, open items and the smoke test. Read it before starting work and keep `README.md` aligned with it.
- Deployed Next.js 15 App Router + TypeScript strict + Supabase (RLS) + next-intl 4 + Tailwind 4. Bilingual EN/AR (full RTL); every UI string must exist in both locales (`npm run check:i18n`).
- Roles come from `profiles.role`: `student`, `teacher`, `admin`, `hr`. Staff = teacher + admin. HR has its own `/hr` area. Never default an orphan auth user to `student`.
- Auth: username/password login (username → email via `get_email_by_username`, legacy `@cshub.local`), student self-signup with email + 6–8 digit OTP verification, Turnstile (fails closed in production), middleware verification gate + refreshed cookies.
- 53 migrations in `supabase/migrations/` (hosted DB current through `20261128000025`). Always end new migrations with `notify pgrst, 'reload schema';` and use unique `$tag$` delimiters for multi-function SQL.
- Storage: private `submissions` bucket (10 MB, text submissions have `file_path = NULL`) and private `session-materials` bucket (50 MB, paths `<session_id>/<file>`). Both stay private; use signed URLs for file downloads.
- Grading is server-only and OpenAI-compatible, re-validated with zod and clamped to `0..max_score`; durable `grading_jobs` queue + daily cron (`CRON_SECRET`). Notebook publishing to the public GitHub repo is an explicit staff action with a consent warning — never auto-publish.

## Performance profile
- Tier: S for UI/caching/images; M for submissions/grading database path (decided 2026-11-27)
- Expected users (6 months): under 100
- Biggest growing tables: submissions / grading_jobs (~100k-1M rows/year)
- Freshness needs: instant for grading/submission status
- Images: barely any (avatars, logos, session materials)
- Infra budget: free tier baseline; no Redis/CDN/queues unless measured need
- Always use the `speed-engineer` skill when touching DB queries/schema, lists, data fetching, images or loading states.
- Rate limiting falls back to in-memory per instance; Upstash only when configured. Verify combined peaks and avoid extra infrastructure unless a measurement justifies it.
