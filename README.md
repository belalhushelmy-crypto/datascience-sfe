# Data Science SFE

A bilingual (English / Arabic, full RTL) class hub for Python fundamentals sessions:
sessions and rotating check-in codes, attendance, assignments, AI grading, points,
badges, privacy-safe leaderboard, announcements, analytics, CSV exports, session
materials, student notebooks and HR views.

Built with **Next.js 15 (App Router) + TypeScript (strict) + Tailwind CSS v4 +
Supabase**.

> **Status: feature-complete and deployed.** `HANDOFF.md` is the canonical handoff:
> verified build/deploy state, credentials locations, push/deploy commands,
> decisions that must not be undone, open items and the post-deploy smoke test.
> Keep this README aligned with it.

---

## 1. What is included

- Next.js 15 App Router, TypeScript strict mode, Tailwind CSS v4, light/dark theme
  (Egypt navy `#0B3C6F` + bronze `#B58A5B`; no purple), `framer-motion` animations.
- Bilingual UI (`next-intl`) with Arabic RTL, navbar language switcher and a
  remembered locale (`NEXT_LOCALE` cookie); every key exists in both locales,
  enforced by `npm run check:i18n`.
- Supabase clients for browser, server (RLS-scoped) and admin (service role, server only).
- **Full SQL schema for the whole product** — 53 migrations in `supabase/migrations/`,
  through `20261128000025`. All tables have RLS, explicit column grants, storage
  folder policies, and a leaderboard view that exposes only `rank`, `display_name`,
  `points`, `weekly_points`, `weekly_rank`.
- **Auth and roles:**
  - username/password login (a username is resolved to an email through
    `get_email_by_username()`; legacy accounts still use `<username>@cshub.local`);
  - **student self-signup** with email + password, then a 6–8 digit email OTP
    verification step (`/signup` → `/verify-email`), with resend (`/api/auth/resend-otp`);
  - Cloudflare Turnstile on auth forms (skipped in development when unconfigured,
    fails closed in production);
  - middleware enforces the verification gate, route/role protection and writes
    refreshed Supabase cookies back to the response, so sessions do not die after ~1h;
  - roles from `profiles.role`: `student`, `teacher`, `admin`, `hr`. Staff =
    `teacher` + `admin`; role-aware home (`/dashboard`, `/admin`, `/hr`).
- **Teacher account management:** create a student (auto student code like `CS-0001`),
  bulk CSV import (up to 200 rows, per-row results, generated passwords), reset a
  student password, username changes with a cooldown.
- **Sessions & attendance:**
  - create/edit/delete sessions with attendance counts; session detail puts
    **materials left, attendance right and the check-in panel below**;
  - rotating 6-character check-in codes with a configurable expiry window, QR code
    and copyable link; students self check in at `/check-in` while staff can also
    mark attendance manually (present / late / absent / not marked);
  - `mark_attendance()` is student-only; attendance history and class metrics
    (attendance %, average score, last attended), `cairoToday()`-based "today".
- **Assignments & AI grading:**
  - teacher assignment CRUD with task, rubric, expected output, max score, deadline,
    resubmit policy and **configurable allowed file formats** (file / text / both,
    allowed extensions); plain-text submissions keep `file_path = NULL`, only file
    uploads get short-lived signed URLs; admin submission lists show up to 500 rows;
  - automatic grading through an OpenAI-compatible API (Kilo AI Gateway by default),
    with a model catalog and three modes (`auto_free`, `manual_free`, `manual_paid`;
    paid models are admin-only), bilingual feedback and an issue list;
  - strict zod re-validation of the provider JSON, score clamped to `0..max_score`,
    fallback chain over free models and a persisted error reason;
  - durable `grading_jobs` queue (`/admin/grading/queue`), staff-only manual/regrade
    actions and `/api/cron/grading` (Bearer `CRON_SECRET`, daily 03:00 via `vercel.json`);
  - teacher feedback approval, final score, status (`graded` / `flagged`), audit trail
    (`graded_by`), and manual points entry; images/PDFs stay `pending` for manual review.
- **Points engine, leaderboard & badges:** Progress page (all-time and weekly points,
  rank and gap, attendance streaks, eight-week chart, component breakdown, badge grid),
  weekly/all-time Leaderboard with medals and `is_me` highlighting, opt-out respected
  everywhere, weekly rollover, trigger-awarded badges (`first_submission`,
  `first_to_submit`, `attendance_streak_5`, `perfect_score`, `comeback`), and a teacher
  Points console (editable weights/bonuses, visibility toggle, new week, badge recalc).
- **Teaching toolkit:** announcements CRUD with pinned posts; CSV exports for the
  roster, session attendance and assignment grades (UTF-8 BOM + CRLF); similarity check
  (5-token shingles + Jaccard, configurable threshold, reviewed pairs survive
  recomputation, "flag both" excludes attempts from points/averages); `/admin/analytics`
  with totals, eight weekly attendance bars, six grade buckets and an at-risk table.
- **Session materials:** staff upload files into a private `session-materials` bucket
  (50 MB, `<session_id>/<file>`); students can read them from the session detail page.
- **Notebooks:** `.ipynb` submissions can be published to the public GitHub repo by an
  explicit staff action with a consent warning, producing a Colab link. Publishing is
  **never automatic**. See the privacy open item in `HANDOFF.md` §8.
- **HR area** at `/hr`: overview, announcements, student lookup, attendance and warnings,
  with a configurable absence threshold and least-privilege RPC grants.
- Middleware route protection, security headers, server-side zod validation, auth/signup
  rate limiting, loading/empty/error states, skip link and accessible tables.
- Seed script with a teacher, six students, sessions, attendance, assignments, graded
  sample submissions and announcements.

---

## 2. Supabase setup

1. Create a project at [supabase.com](https://supabase.com).
2. In **Project Settings → API**, copy:
   - Project URL → `NEXT_PUBLIC_SUPABASE_URL`
   - `anon` public key → `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - `service_role` key → `SUPABASE_SERVICE_ROLE_KEY` (server only — never expose it)
3. Apply **all** migrations in `supabase/migrations/` in filename order (53 files,
   latest `20261128000025_mark_attendance_students_only.sql`). Prefer
   `supabase db push` after linking the project, or run the files in the SQL Editor.
   Every migration ends with `notify pgrst, 'reload schema';` so PostgREST picks up
   schema changes immediately.
4. In **Storage**, confirm two private buckets exist:
   - `submissions` — up to 10 MB per file (text, `.py` / `.ipynb`, images/PDFs);
   - `session-materials` — up to 50 MB per file, any MIME type, paths `<session_id>/<file>`.
5. In **Authentication → Providers → Email**, leave **"Allow new users to sign up" on**
   so students can self-register, and keep email confirmation/OTP enabled (codes are
   6–8 digits). Staff accounts (`teacher` / `admin` / `hr`) are created by staff through
   the service role, not by public signup (new signups get role `student`).
6. In **Authentication → URL Configuration**, set:
   - Site URL: your production URL (e.g. `https://datascience-sfe.vercel.app`)
   - Redirect URLs: `http://localhost:3000/**`, Vercel preview URLs, production URLs,
     and the `/verify-email` path (used by signup and OTP resend).
7. For production, configure Cloudflare Turnstile keys (auth forms fail closed without
   them in production).
8. Configure Supabase Auth → SMTP so OTP emails actually send. The sender address
   must belong to a domain authenticated by the provider (SPF/DKIM/DMARC aligned);
   do not send from a `gmail.com` address through a third-party SMTP relay — Gmail
   and Yahoo will filter it. See `HANDOFF.md` for the currently deployed provider.
   With bad SMTP credentials Supabase returns *"Error sending confirmation email"*
   and the app shows the generic *"try again"* signup error.

### Seed data

```bash
cp .env.example .env.local     # fill in your project URL + service role key
npm ci
npm run seed
```

The seed is idempotent (rows are matched by username/title). Legacy password accounts:

| Role    | Username                     | Password        |
| ------- | ---------------------------- | --------------- |
| Teacher | `admin`                      | `ChangeMe123!`  |
| Student | `sara`, `omar`, `layla`, …   | `Student123!`   |

Today's seeded session has attendance code `DS101` (valid for 45 minutes after
seeding); the first seeded assignment also gets three graded example submissions.
Override passwords with `SEED_ADMIN_PASSWORD` / `SEED_STUDENT_PASSWORD`. Seeding a
non-local project requires `SEED_ALLOW_PROD=1` **and** `SEED_ADMIN_PASSWORD`.

---

## 3. Run locally

```bash
npm ci                         # clean install; use npm ci, not npm install
cp .env.example .env.local
# fill in NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY,
# SUPABASE_SERVICE_ROLE_KEY, NEXT_PUBLIC_SITE_URL and (for grading) AI_API_KEY
npm run dev
```

Open <http://localhost:3000> → redirected to `/en` (or `/ar` if that locale was chosen).
Grading needs either an `AI_API_KEY` or `AI_MOCK=1` in development; without either,
grade manually from the review page. In production an admin can instead pick a
provider and store its key from **AI → AI provider** (NVIDIA NIM, the default,
or Kilo Gateway). Each provider keeps its own key, so switching back and forth
does not overwrite the other one; the stored key is used before the environment
keys.

Useful commands:

```bash
npm run typecheck   # tsc --noEmit
npm run check:i18n  # EN/AR key parity + usage check
npm test            # vitest unit tests
npm run lint        # typecheck + check:i18n
npm run build       # production build
npm run start       # run the production build
npm run seed        # demo data (requires .env.local)
```

> After adding or deleting a route, run `rm -rf .next/types` before `typecheck`
> (stale generated types otherwise fail).

### Test the auth flow

1. Sign in as `admin` / `ChangeMe123!` → `/admin`. Sign in as a student → `/dashboard`,
   and as an `hr` user → `/hr`.
2. Sign up at `/signup` with a new email + password, then enter the emailed OTP at
   `/verify-email`; resend works via `/api/auth/resend-otp`.
3. As the teacher, use **Students → Add a student** or **Reset password**; the new
   student can log in with that username/password.
4. Try `/en/admin` as a student → redirected to `/en/dashboard`.
5. Switch to العربية in the navbar → URL becomes `/ar/...`, layout flips to RTL,
   and the choice survives a reload.

### Test the attendance flow

1. Sign in as staff and open **Sessions**. Create a session (today's date), open it:
   materials are on the left, attendance on the right, the code panel below.
2. Click **Generate code** (15 min is the default). The code, live countdown,
   copyable check-in link and QR appear; rotating a new code invalidates the old one.
3. As a student, open `/en/check-in` (the dashboard shows an "Attendance is open"
   banner while the code is live). Enter the code or scan the QR while signed in.
4. The student's **Attendance** page shows the session as present. Re-entering the
   same code is harmless; an expired/wrong code shows a clear error.
5. Back on the session page, change a student to **Late** or **Absent** and save —
   the counts and the student dashboard update.
6. Try `admin_session_overview()` or `admin_student_metrics()` from a student
   session (SQL/RPC) → `forbidden`.

### Test assignments, grading and notebooks

1. As staff, open **Assignments**, create one with a task, rubric, allowed formats
   and optional deadline (UTC input). Open `/admin/grading` to change the grading
   mode/model catalog; paid models are admin-only.
2. As a student, upload a small Python sample (e.g. `def add(a, b): return a + b`)
   or a `.ipynb`; text submissions have no file path, images/PDFs stay `pending`
   for manual review.
3. With `AI_API_KEY` set the attempt is graded through `grading_jobs`; with `AI_MOCK=1`
   you get a deterministic structural grade. `/admin/grading/queue` and
   `/api/cron/grading` run the same idempotent worker.
4. As staff, open **Submissions → Review**: check AI feedback, approve or edit it,
   set a final score and save; optionally award manual points. The student sees the
   new score immediately. **Regrade with AI** never overwrites a teacher score.
5. Set status to **Flagged** to exclude an attempt from points/averages.
6. For a `.ipynb`, the **Publish notebook** button appears only after review and
   warns that the target GitHub repo is public. Publishing is explicit.
7. Upload more than 5 files in 10 minutes as one student → clear rate-limit message.

Grading behavior worth knowing:

- Only staff writes grading columns (service role, after an explicit role check).
  Students can insert their own attempt but cannot set any score.
- Automatic attempts stop after `max_attempts` (default 3); staff can always regrade.
- The OpenAI-compatible provider's JSON is re-validated with zod before saving; the
  API key never leaves the server. Queue claims use `grading_attempts` +
  `grading_locked_at`, with stale locks (2 min) reclaimed.

### Test points, badges and the leaderboard

1. As a student, open **Progress**: total points, this week's points, rank (or
   "rank is hidden"), eight-week chart, component breakdown and badges.
2. As staff, grade a submission or run **Recalculate** on the Points page and reload
   the student page. Homework, on-time and streak components update immediately;
   `first_submission`, `first_to_submit` and `perfect_score` are awarded by triggers.
3. Open **Leaderboard** as both roles: weekly/all-time tabs, medals, the "You"
   highlight and standing card. Staff rows are never marked as "You".
4. As a student, open **Profile → Hide me from the leaderboard**: the student
   disappears, their rank shows "—" and no points change.
5. As staff, open **Points** and change `attendance_points`; toggle
   *Show the leaderboard to students* off and confirm both roles see the hidden state.
6. Use **Start a new week**: weekly points reset, all-time totals stay the same.
   **Recalculate badges** is idempotent (returns `0` new badges).

Notes:

- `leaderboard_page()` returns only `rank`, `display_name`, `points` and `is_me`;
  student ids and codes are never exposed. `my_breakdown()` returns `null` ranks
  while the board is hidden or the student opted out.
- `student_points()` is revoked from `authenticated`; `admin_points_overview()` is
  rebuilt on it and re-checks `is_admin()`.

### Test announcements, exports, similarity, analytics, materials and HR

1. As staff, publish an announcement and check *Pin*: the student sees it first on
   the dashboard. Edit it, then delete it and confirm both views update.
2. On **Students**, click **Export CSV**; repeat from a session page (**Export
   attendance**) and an assignment page (**Export grades (CSV)**). Arabic names
   must be readable in Excel (UTF-8 BOM) and columns must match the table.
3. Open an assignment with at least two students' submissions and run the similarity
   check at the default 70%. Mark a pair **Reviewed** and confirm it survives a
   re-run; **Flag both** sets both attempts to `flagged` and moves the analytics counts.
4. Open **Analytics**: totals, eight weekly attendance bars, six grade buckets and
   the at-risk table. As a student, `/en/admin/analytics` must redirect to the dashboard.
5. On a session detail page, as staff upload a material (up to 50 MB) and confirm
   students can open it; try a path outside the session folder — it is rejected.
6. As an `hr` user, open `/hr`: overview, announcements, student lookup, attendance
   and warnings; adjust the absence threshold and create a warning for a student only.
7. Switch to Arabic (`/ar`) and re-check these pages: layout mirrors, numbers
   localize, and no English strings remain.

Notes:

- Exports are server actions guarded by `is_admin()`, not public routes.
- Similarity compares each student's latest attempt, ignores comments/whitespace
  and needs at least 40 tokens per file; flagging is a teacher decision.
- `admin_analytics()` and `admin_similarity_pairs()` re-check `is_admin()` inside
  the database, so calling them from a student session raises `forbidden`.

---

## 4. Environment variables

| Variable                        | Where                  | Purpose                                              |
| ------------------------------- | ---------------------- | ---------------------------------------------------- |
| `NEXT_PUBLIC_SUPABASE_URL`      | client + server        | Supabase project URL                                 |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | client + server        | Public key, RLS enforced                             |
| `SUPABASE_SERVICE_ROLE_KEY`     | **server only**        | Admin user creation/reset; bypasses RLS              |
| `AI_API_KEY_2`                  | **server only**        | Preferred environment AI key                         |
| `AI_API_KEY`                    | **server only**        | Fallback environment AI key                          |
| `AI_BASE_URL`                   | **server only**        | Default OpenAI-compatible base URL, `https://ai-gateway.kilo.ai/api/v1` |
| `AI_MODEL`                      | **server only**        | Default model id, `kilo-auto/free`                   |
| `AI_MOCK`                       | development only       | `1` = deterministic fake grader when no key is set   |
| `CRON_SECRET`                   | **server only**        | Bearer token required by `/api/cron/grading`         |
| `UPSTASH_REDIS_REST_URL`        | **server only**        | Optional shared rate-limit backend                   |
| `UPSTASH_REDIS_REST_TOKEN`      | **server only**        | Optional shared rate-limit backend token             |
| `SEED_ADMIN_PASSWORD`           | seed script            | Teacher password; required when seeding production   |
| `SEED_STUDENT_PASSWORD`         | seed script            | Demo student password                                |
| `SEED_ALLOW_PROD`               | seed script            | `1` required to seed a non-local Supabase URL        |
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY` | client                 | Cloudflare Turnstile site key                        |
| `TURNSTILE_SECRET_KEY`          | **server only**        | Cloudflare Turnstile secret                          |
| `NEXT_PUBLIC_SITE_URL`           | client + server        | Absolute site URL for OTP/resend redirects           |
| `GITHUB_TOKEN` (`GH_TOKEN`)     | **server only**        | Optional: publish/delete notebooks in the GitHub repo |

Never prefix secrets with `NEXT_PUBLIC_`. The service role, AI, cron and GitHub keys
are only read inside server-side code and server route handlers. Turnstile is
optional in development but fails closed in production.

---

## 5. Security model (RLS)

`public.is_admin()` and `public.is_teacher_or_admin()` are `SECURITY DEFINER`
functions that check the caller's profile role. `mark_attendance()` is
student-only; staff attendance writes use different RPCs. Every privileged write
re-checks the caller's role inside the database or in a server action.

| Table / view               | Student                                        | Staff                                   |
| -------------------------- | ----------------------------------------------- | --------------------------------------- |
| `profiles`                 | read own; update display name/email/opt-out only | read all; role/username via service role |
| `sessions`                 | read (attendance code column is **not granted**) | full access; codes via RPC/service role |
| `attendance`               | read own; writes only through `mark_attendance()` | full access (manual marking)           |
| `assignments`              | read                                            | full access                           |
| `submissions`              | read own; insert own before deadline (grading columns must be empty) | read/write all |
| `submission_similarity`    | no access                                       | full access                           |
| `announcements`            | read                                            | full access                           |
| `badges` / `student_badges`| badges read; own awards read                    | full access                           |
| `points_config`            | read                                            | update                                |
| `session_materials`        | read materials for sessions                     | upload/delete materials                |
| `leaderboard` (view)       | `rank`, `display_name`, `points`, `weekly_points`, `weekly_rank` only; opted-out excluded | same |
| `storage.objects`          | upload/read own submissions (`<uid>/…`), read session materials | read/delete all |

Additional notes:

- `mark_attendance(code)` is a definer RPC: it only inserts the caller's own row,
  only while the code is active, and never exposes other students' attendance.
- `generate_attendance_code(session, minutes)` is definer + staff-only; a new code
  immediately replaces the previous one and expires after the chosen window (1–240 min).
- `admin_session_overview()`, `admin_student_metrics()`, `admin_assignment_overview()`,
  `admin_analytics()` and `admin_similarity_pairs()` are definer RPCs that re-check
  staff/admin access; students get `forbidden`. HR RPCs are scoped to the HR role
  with least-privilege grants and only create warnings for students.
- CSV exports run in `"use server"` actions guarded by `is_admin()`, read through
  the RLS-scoped client and return a Blob; no query-string token or signed URL.
- `my_standing()` and `my_breakdown()` return only the caller's own rank/gap and
  components (one row), so the UI cannot leak relative standing when the board is hidden.
- `leaderboard_page(period)` is a definer RPC returning only `rank`, `display_name`,
  `points` and `is_me`; it excludes opted-out students and returns no rows while the
  teacher has hidden the board.
- `my_progress_weeks(weeks)` and `admin_points_overview()` are read-only definer RPCs;
  `student_points()` is revoked from `authenticated` (privacy).
- Badge awarding runs in definer triggers and is idempotent; helper functions are
  revoked from `anon`/`authenticated`.
- AI grading writes only through the service-role client after an explicit staff
  check; queue claims use `grading_attempts` + `grading_locked_at` so two workers
  cannot grade the same row. Teacher review may set `final_score`, `status`,
  `graded_by`, `reviewed_at` and feedback approval; students have no UPDATE policy.
- Both buckets stay private. Submission downloads use short-lived signed URLs; text
  submissions have `file_path = NULL`. Notebook publishing is explicit-only and the
  target repo is public — see `HANDOFF.md` §8 for the open privacy decision.
- The service role key is server-only; no secret is ever prefixed `NEXT_PUBLIC_`.

### Known limits

- Rate limits fall back to in-memory per serverless instance unless Upstash Redis
  is configured via `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` (fine for
  one region, weaker with multiple instances).
- Grading is queued in `grading_jobs` and processed by the manual queue action and
  the daily `/api/cron/grading` worker (protected by `CRON_SECRET`), both idempotent.
- Attendance codes are short-lived by design. If a code leaks, generate a new one.
- CSV import creates users 5 at a time; split very large classes into batches of 200.
- The `session_materials` table started from a legacy schema and is patched by
  migrations 18–20; check before altering it.

---

## 6. Project structure

```
src/app/[locale]/
  login | signup | verify-email           public auth (password + email OTP, Turnstile)
  (app)/dashboard | progress | leaderboard | profile | attendance | sessions
  (app)/check-in                           student self check-in (code / QR link)
  (app)/assignments[/id]                   student assignments + Colab links
  (app)/admin/...                          overview, students, sessions, attendance,
                                           assignments, grading(+queue), points,
                                           announcements, analytics
  (app)/hr/...                             overview, announcements, students, attendance, warnings
src/actions/                               auth, sessions, attendance, assignments,
                                           submissions, grading, grading-settings, materials,
                                           notebooks, points, students, similarity, exports, hr
src/lib/                                   auth, validation, rate-limit, turnstile, env,
                                           materials, csv/csv-export, notebook-github, drive,
                                           colab, file-types, gamification, leaderboard-data
src/lib/grading/                           provider, service, schema, prompt, mock, catalog
src/lib/supabase/                          client (browser), server (RLS), admin (service role)
src/middleware.ts                          locale + role + verification gate + cookie refresh
src/app/api/                               auth/resend-otp, cron/grading
messages/{en,ar}.json                      all UI strings (must stay at parity)
supabase/migrations/                       53 files (hosted DB current through ...000025)
tests/unit/                                csv-export, similarity
scripts/seed.mjs                           demo teacher/students/sessions
```

---

## 7. Deploy to Vercel

1. Push the repository to GitHub; the Vercel framework preset is detected automatically.
   Node >= 20.6 is required.
2. Add all variables from section 4 (mark service role, AI, cron and GitHub tokens as
   sensitive; never use `NEXT_PUBLIC_` for secrets).
3. Deploy, then add the deployment URL to Supabase **Authentication → URL
   Configuration** (Site URL + redirect URLs, including `/verify-email`).
4. Keep public signup + email confirmation enabled, and configure Turnstile keys;
   production auth requests fail closed without them.
5. Seed only if you want demo data in production: `SEED_ALLOW_PROD=1` plus an explicit
   `SEED_ADMIN_PASSWORD` are required, otherwise create staff accounts manually.
6. `CRON_SECRET` protects `/api/cron/grading`; `vercel.json` schedules it daily at
   03:00 UTC. Re-run the deploy after any Vercel env change.
7. Run the smoke test in `HANDOFF.md` §9 after every deploy.

### Launch checklist

1. **Supabase**: all 53 migrations applied; public signup + OTP enabled; Site URL and
   redirects point at production; private buckets `submissions` (10 MB) and
   `session-materials` (50 MB) exist.
2. **Secrets**: Supabase URL/anon key, service role key, AI key (or `AI_MOCK`),
   `CRON_SECRET`, Turnstile keys and `NEXT_PUBLIC_SITE_URL` set in Vercel; no secrets
   in the client bundle.
3. **First login**: create the staff accounts (seed or Supabase Auth), sign in and
   change demo passwords immediately from **Profile**.
4. **Smoke test in production**: follow `HANDOFF.md` §9 (login as teacher/student,
   session + code + check-in, upload and grade, notebook publish warning, CSV export,
   `/en` and `/ar`, leaderboard/points/analytics).
5. **Backups**: enable Supabase daily backups or schedule `pg_dump`; include both
   storage buckets in the backup plan.

---

## 8. Current status and roadmap

Historical phases: **1** foundation/SQL+RLS/auth/i18n; **2** sessions + attendance;
**3** assignments + AI grading; **4** points/leaderboard/badges; **5** similarity,
announcements, CSV, analytics; **6** accessibility, seed enrichment, launch checklist;
**7** durable queue, configurable formats, staff-scoped grading, feedback approval,
session materials and multi-file uploads.

Current (post-audit, Nov 2026): student self-signup + email OTP + Turnstile, teacher
and HR roles with least-privilege RPCs, privacy hardening (`profiles.email`,
`mark_attendance` student-only, `student_points()` revoked, `admin_points_overview`
rebuilt), private materials bucket, explicit notebook publishing, and the session
detail layout (materials left, attendance right, check-in below).

For verified deploy state, decisions that must not be undone, open items/risks and
the smoke test, see **`HANDOFF.md`** — it is the canonical handoff for this repo.
