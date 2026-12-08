# SESSION BRIEF — Data Science SFE

Last updated: 2026-11-28. Branch `main`, working tree clean, production deployed.
This file is the canonical handoff. It contains **no secret values** (the repo is public).

---

## 1. What this is

Bilingual (EN / AR, full RTL) class hub for Python fundamentals sessions:
sessions + rotating check-in codes, attendance, assignments, AI grading,
points / badges / leaderboard, announcements, analytics, CSV exports, session
materials, HR views.

- **Repo:** `belalhushelmy-crypto/datascience-sfe` (public) — `origin/main`
- **Production:** https://datascience-sfe.vercel.app
- **Vercel project:** `datascince/datascience-sfe` (`prj_HkMWeZytukOWzlVYWIblYhqL1wvr`)
- **Supabase project:** `axgenhgitkmfykpyfcyh` (`https://axgenhgitkmfykpyfcyh.supabase.co`)

Stack: Next.js 15.5.29 (App Router, React 19.3, TS strict), Supabase
(`@supabase/ssr` + Postgres/RLS/Storage), next-intl 4.15, Tailwind 4, zod 4,
qrcode, sharp, vitest. AI grading is OpenAI-compatible (Kilo AI Gateway).

---

## 2. Current state (verified this session)

| Check | Result |
|---|---|
| `git status` | clean, up to date with `origin/main` |
| `npm ci` | passes (lockfile pinned to `@swc/helpers@0.5.24`) |
| `npm run typecheck` | passes |
| `npm run check:i18n` | 1251 keys EN = AR, full parity |
| `npm test` | 8/8 passing (2 files) |
| `npm run build` | passes |
| Production deploy | READY (`e5e4b55`) |
| Hosted DB | migrations applied through `20261128000025` |

Latest commits:

```
e5e4b55 Session detail: materials left, attendance right, check-in below
ee3130a Fix 28 audit findings: auth cookies, email, check-in, points privacy, CSV, notebooks and setup
1a64303 Fix lockfile, middleware cookie refresh, profile email and check-in flow
ae302e7 Audit: align AI provider docs/config, cron docs, Python leftovers, tests, rate limits and security
```

Verified in the hosted DB: `profiles.email` backfilled, `handle_new_user`,
`mark_attendance`, `student_points`, `admin_points_overview` all exist,
`session-materials` bucket exists with 10 materials, 0 published notebooks.

**Auth email delivery — RESOLVED (2026-11-29):** Supabase Auth SMTP uses
**Gmail SMTP** (`smtp.gmail.com:587`, user `belalhushelmy@gmail.com`, App Password
stored in Supabase Auth config only — never in the repo). Sender name is
`Data Science`; confirmation subject is `Your verification code`. End-to-end
verified: a real signup produced an email in the Gmail **Inbox** with the new
English subject. Earlier attempts with Mailjet (third-party relay with a
`gmail.com` From) always landed in Spam, Resend's onboarding domain only mails
the account owner, and Zoho Mail forbids automated/transactional mail and
rate-limited the account. Do not rotate the Gmail App Password without updating
Supabase. If a custom domain is ever purchased, migrate to a transactional
provider (Resend/ZeptoMail) with SPF/DKIM/DMARC on that domain.

---

## 3. Dependencies & credentials

### Toolchain
- Node **>= 20.6** (`engines`); local machine runs Node 26 / npm 12.
- All deps are in `package.json`; use `npm ci` (never `npm install` for a clean check).

### Secrets location (NOT in the repo)
`~/.config/cs-hub/env` (mode 600) holds:
- `SUPABASE_TOKEN` — Supabase Management API (Personal Access Token)
- `VERCEL_TOKEN` — Vercel CLI / API
- `GITHUB_TOKEN` — GitHub fine-grained PAT (contents: write on the repo)

Local `.env.local` (not committed) currently has:
`NEXT_PUBLIC_SITE_URL`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`,
`SUPABASE_SERVICE_ROLE_KEY`, `NEXT_PUBLIC_TURNSTILE_SITE_KEY`,
`TURNSTILE_SECRET_KEY`, `VERCEL_OIDC_TOKEN`.
**Missing locally:** `AI_API_KEY`, `AI_BASE_URL`, `AI_MODEL`, `CRON_SECRET`,
`UPSTASH_*` → AI grading needs `AI_MOCK=1` in local dev unless you add the key.

Vercel Production env (all set): `CRON_SECRET`, `GITHUB_TOKEN`, `AI_MOCK`,
`AI_MODEL`, `AI_BASE_URL`, `AI_API_KEY`, `TURNSTILE_SECRET_KEY`,
`NEXT_PUBLIC_TURNSTILE_SITE_KEY`, `NEXT_PUBLIC_SITE_URL`,
`SUPABASE_SERVICE_ROLE_KEY`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`,
`NEXT_PUBLIC_SUPABASE_URL`.

### Test accounts
Admin and student accounts exist in the hosted project. **Passwords are not
written here** — ask the user or read them from their password manager.

---

## 4. Commands

```bash
cd /home/belal/Projects/projects/cs-sessions-hub

npm ci                 # clean install (lockfile is fixed)
npm run dev            # http://localhost:3000 (needs .env.local)
npm run typecheck
npm run check:i18n
npm test
npm run build
npm run seed           # needs SEED_ADMIN_PASSWORD; refuses prod unless SEED_ALLOW_PROD=1
```

### Push

```bash
export GH_LOGIN=belalhushelmy-crypto
export GH_TOKEN=$(grep '^GITHUB_TOKEN=' ~/.config/cs-hub/env | cut -d= -f2-)
export GIT_ASKPASS=/tmp/opencode/gh-askpass.sh
git pull --rebase origin main && git push origin main
```

### Deploy

```bash
export VERCEL_TOKEN=$(grep '^VERCEL_TOKEN=' ~/.config/cs-hub/env | cut -d= -f2-)
npx --yes vercel deploy --prod --yes
```

### Leaderboard from the Google Sheet

The class tracker is the source of truth for points and is read as a public CSV
export (read-only, no login):
`https://docs.google.com/spreadsheets/d/1dojO3YKlJLiXoQbkmO8GFIRnDDswxKzG`
(gid `1287371615`, sheet “First_Term_Members_Grades_Tracker”).

```bash
node scripts/sheet-leaderboard-sync.mjs          # review: sheet vs site totals
node scripts/sheet-leaderboard-sync.mjs --apply  # write point adjustments
```

The sheet's own `Total` column is wrong in several rows, so the script rebuilds
each total from `Session N` + `Bonus` (+ `Project`). Matching is by e-mail, with
the alias table at the top of the script for the two rows that need it. Rows
without a site account are listed and skipped. Re-running is idempotent: it
replaces its own `Sheet sync (…)` rows so each total lands exactly on the sheet.

### Apply a migration (preferred: Management API)

```bash
TOKEN=$(grep '^SUPABASE_TOKEN=' ~/.config/cs-hub/env | cut -d= -f2-) TOKEN="$TOKEN" node -e '
const fs=require("fs");
fetch("https://api.supabase.com/v1/projects/axgenhgitkmfykpyfcyh/database/query",{
  method:"POST",
  headers:{Authorization:`Bearer ${process.env.TOKEN}`,"Content-Type":"application/json"},
  body:JSON.stringify({query:fs.readFileSync(process.argv[1],"utf8")})
}).then(async r=>console.log(r.status,(await r.text()).slice(0,300)));
' supabase/migrations/<file>.sql
```

Expect `201 []`. Migrations already end with `notify pgrst, 'reload schema';`.
Fallback: Supabase Dashboard → SQL Editor (the browser session may be signed out).

---

## 5. Code map

```
src/app/[locale]/
  login | signup | verify-email            public auth (8-digit email OTP)
  (app)/dashboard | progress | leaderboard | profile | attendance | sessions
  (app)/check-in                           student self check-in (code / QR link)
  (app)/assignments[/id]                   student assignments + Colab links
  (app)/admin/...                          overview, students, sessions, attendance,
                                           assignments, grading(+queue), points,
                                           announcements, analytics
  (app)/hr/...                             HR announcements, students, attendance, warnings
src/actions/                               server actions (auth, sessions, attendance,
                                           assignments, submissions, grading, materials,
                                           notebooks, points, students, similarity, exports, hr)
src/lib/                                   auth, validation, rate-limit, turnstile, env,
                                           materials, csv(-export), notebook-github, drive,
                                           colab, file-types, gamification, similarity
src/lib/grading/                           provider, service, schema, prompt, mock, catalog
src/lib/supabase/                          client (browser), server (RLS), admin (service role)
src/middleware.ts                          locale + role + verification gate + cookie refresh
messages/{en,ar}.json                      all UI strings (must stay at parity)
supabase/migrations/                       53 files; hosted DB is current through ...000025
tests/unit/                                csv-export, similarity
```

---

## 6. Decisions that must not be undone

1. **Attendance**: students self check in only with a live code; staff can also
   record/edit manually. `mark_attendance` is student-only (migration 25).
2. **Roles** come from `profiles.role`; staff = admin + teacher. Admin-only:
   student management, points config. HR role has its own `/hr` area.
3. **Theme**: Egypt navy `#0B3C6F` + bronze `#B58A5B`, light and dark, no purple.
4. **i18n**: nested keys only (no `.` in key names), every key in both locales.
   `npm run check:i18n` must stay green.
5. **AI grading**: OpenAI-compatible, server-only, structured JSON re-validated
   with zod, score clamped to `0..max_score`, durable `grading_jobs` queue plus
   `/api/cron/grading` (Bearer `CRON_SECRET`, daily 03:00 via `vercel.json`).
   The admin-only **AI provider** card offers **NVIDIA NIM** (the default) and
   **Kilo Gateway**, stores the selected provider and its base URL, and keeps one encrypted
   key per provider (`ai_provider_settings` rows `api_key:kilo` and
   `api_key:nvidia`). The stored key for the active provider is used before the
   environment keys, which remain as fallback. The model catalog is scoped per
   provider (`grading_models.catalog_source`) so switching never shows the
   previous provider's models. Switching to NVIDIA seeds
   `nvidia/nemotron-3.5-bolt-e4b` as the preferred model; Kilo keeps its
   auto-router first in `auto_free`, and the preferred model is honoured when
   the provider has no auto-router. The catalog read only returns currently
   available rows, so stale entries do not inflate the model count. NVIDIA NIM
   models are treated as free for the paid-model gate because NVIDIA bills
   account credits rather than per token.
6. **Storage**: text submissions have `file_path = NULL`; only file uploads get
   signed URLs. Materials bucket is private, 50 MB, paths `<session_id>/<file>`.
7. **Notebooks are never auto-published.** Publishing to the public GitHub repo
   is an explicit admin/teacher action with a consent warning.
8. **Service role key is server-only**; never expose it to the client.
9. **RLS on every table**; writes that must bypass RLS go through
   `createAdminClient()` after an explicit role check.

---

## 7. Work completed in the last session

- The terminal loader now starts on every in-app link/tab click and on browser
  back/forward, not only on routes that suspend during navigation. A persistent
  host in `(app)/layout.tsx` plus an immediate mode keeps it visible across the
  fallback unmount, with the 10 s safety stop.
- AI grading was failing with `auth` errors: the raw `.ipynb` payload (including
  every table/plot output) was sent to the model, and the NVIDIA catalog mixed
  in task-specific endpoints (PII, content safety, detectors, calibration,
  code completion). Submitted notebooks are now reduced to code + markdown
  before prompting (`src/lib/grading/artifact.ts`, 80k-char cap; the two failed
  notebooks went from ~240k to ~7k chars), those non-chat models are filtered
  out of the catalog, and a per-model 401/403/404 no longer aborts the fallback
  chain (all models rejecting auth still fails fast). The preferred NVIDIA
  model is `nvidia/nemotron-3.5-bolt-e4b`, which graded both queued notebooks
  in ~8 s (4/25 and 12/25) with Egyptian-Arabic feedback.

- Lockfile fixed (`@swc/helpers@0.5.24`) → `npm ci` works.
- `middleware.ts` now writes refreshed Supabase cookies onto the response
  (sessions no longer die after ~1h).
- `handle_new_user` stores `email`; existing rows backfilled (migration 23).
- Session detail page shows the check-in code/QR/link panel; new student
  `/check-in` page + action + nav link.
- OTP inputs accept 6–8 digits (paste, submit, validation) to match the project's
  8-digit setting.
- Mobile OTP entry rebuilt as one real `inputMode="numeric"` field behind eight
  display slots (no per-digit focus juggling, digits can no longer be clipped to
  dots on narrow screens); login/password-change fields got a show/hide toggle.
- `admin_points_overview` rebuilt on `student_points`; `student_points` execute
  revoked from `authenticated` (privacy) (migration 24).
- Image/PDF submissions stay `pending` for manual review instead of `failed`.
- Attendance "today" uses `cairoToday()`; attendance rate counts only sessions
  since the student joined; CSV `on_time` is empty for non-submitters.
- Assignment delete aborts before file cleanup on DB failure; material delete
  validates `file_path` stays inside the session folder.
- Notebook publishing is explicit-only; the two previously published notebooks
  were deleted from the public repo and their DB paths cleared.
- Minor: real double-space Tab in the code editor, CSS class typo, dead
  `turnstileSiteKey` removed, Turnstile token log removed, generic signup error,
  duplicate `grading/settings` route removed, username change no longer copies
  the whole profile into `user_metadata`, assignment submissions limit 100 → 500.
- Session detail layout: **materials left, attendance right, check-in below**.
- Leaderboard podium: slots are filled by array position (`topThree[place-1]`),
  not by SQL `rank` — `rank()` over points leaves gaps when two students tie
  (e.g. 75/75/72 gives ranks 1,1,3), which used to blank the silver card and
  put a BRONZE-tier label on both 1st and 2nd. Podium labels are now
  Gold / Silver / Bronze (`gamification.gold|silver|bronze`), while list rows
  keep the XP tier (`rankTierFor`).
- Session-sheet points imported as `point_adjustments` (one row per student,
  `created_at = 2026-11-27T12:00Z`, i.e. before the week window so the weekly
  board is unaffected). Totals were recomputed from the per-session columns +
  bonus because the sheet's own Total column is wrong in several rows
  (e.g. Ahmed Hamdy: 22+25+30+25+2, sheet said 3). Students with 0 in the sheet
  were left alone; 8 sheet names still have no site account.
- Leaderboard now tracks the Google Sheet end to end: `scripts/sheet-leaderboard-sync.mjs`
  diffs the sheet against live totals and `--apply` rewrites the sync adjustments,
  so every matched student's all-time total equals the sheet exactly (the earlier
  import had added the sheet totals on top of the site points).
- Submission uploads were moved to direct browser → Storage uploads (50 MB cap)
  because Vercel rejects request bodies over 4.5 MB. The action only receives the
  object path, re-checks the size/metadata with the service client, and decodes
  text files up to 1 MB for AI grading; anything larger is stored as an
  attachment for manual review and its queued AI job is deleted so the cron never
  grades a placeholder. Buckets `submissions`/`assignment-tasks` raised to 50 MB.

---

## 8. Open items / risks

1. **Notebook privacy (blocked on a decision).** Colab delivery currently points
   at the **public** repo `belalhushelmy-crypto/datascience-sfe/notebooks`. The
   audit wants a **private** repo. Options: separate private repo + Colab's
   GitHub auth flow, or drop Colab links for private notebooks. Needs the user's
   call; the code repo itself is also public.
2. **Local AI grading** is unconfigured (no `AI_API_KEY` in `.env.local`); use
   `AI_MOCK=1` or add the key.
3. ~~`README.md` and `AGENTS.md` still carry some older phase wording; docs drift,
   not a runtime bug.~~ **Resolved 2026-11-28:** both docs refreshed to the current
   architecture (self-signup/OTP, Turnstile, teacher + HR roles, 53 migrations,
   materials/notebooks, grading settings/queue, explicit notebook publishing).
   Residual: `scripts/seed.mjs` header comment still says "Phases 1–5" (comment only).
4. Rate limiting falls back to in-memory when Upstash vars are unset (fine for
   one region, weaker under multiple instances).
5. No CI workflow; the checks in section 2 are run manually before pushing.

---

## 9. Smoke test after any deploy

- `/en` and `/ar` load; language switch persists.
- Login (admin) → `/admin` cards; login (student) → `/dashboard`.
- Admin → Sessions → open a session: materials left, attendance right, code panel
  below; rotate a code, open the QR link, check in as a student.
- Student → Assignments → upload `.py`; status moves to graded/queued.
- Admin → review page → feedback edits, approve, final score; notebook publish
  button appears only for `.ipynb` and shows the public-repo warning.
- `/leaderboard`, `/progress`, `/admin/points`, `/admin/analytics` load without
  RPC errors.
- CSV export from an assignment downloads and opens.

## 10. Gotchas

- After deleting/adding a route, run `rm -rf .next/types` before `typecheck`
  (stale generated types otherwise fail).
- Multi-function SQL: use unique `$tag$` delimiters or run statements separately.
- PostgREST caches schema: always end migrations with `notify pgrst, 'reload schema';`.
- `createSignedUrl(null)` crashes — always guard on `submission_type === 'file'`.
- Vercel env changes require a redeploy.
- The `session_materials` table started from a legacy schema (`kind`/`url`/
  `storage_path`) and is patched by migrations 18–20; check before altering it.
