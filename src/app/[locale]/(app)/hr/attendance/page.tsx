import { ArrowLeft, CalendarDays } from "lucide-react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { AttendanceForm } from "@/components/admin/attendance-form";
import { Alert, Card, CardHeader, EmptyState, PageHeader, badgeClass, buttonSecondary } from "@/components/ui";
import { requireHr } from "@/lib/auth";
import { toLocale } from "@/lib/locale";
import { createClient } from "@/lib/supabase/server";
import type { AttendanceStatus } from "@/lib/types";
import { cairoToday, cn, formatDate, formatNumber } from "@/lib/utils";

type SessionRow = { id: string; title: string; session_date: string };
type StudentRow = { id: string; full_name: string; student_code: string };
type AttendanceRow = { session_id: string; student_id: string; status: AttendanceStatus };
type SessionCounts = { present: number; late: number; absent: number; total: number };

export default async function HrAttendancePage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ session?: string }>;
}) {
  const { locale: raw } = await params;
  const locale = toLocale(raw);
  setRequestLocale(locale);

  await requireHr(locale);

  const t = await getTranslations("hr");
  const ts = await getTranslations("admin.sessions");
  const td = await getTranslations("admin.session");
  const tn = await getTranslations("nav");

  const { session: sessionIdParam } = await searchParams;
  const supabase = await createClient();
  const [sessionsResult, studentsResult, attendanceResult] = await Promise.all([
    supabase
      .from("sessions")
      .select("id, title, session_date")
      .order("session_date", { ascending: false })
      .limit(100)
      .returns<SessionRow[]>(),
    // HR has no SELECT on profiles (it contains emails); use the narrow RPC.
    supabase.rpc("hr_list_students"),
    supabase
      .from("attendance")
      .select("session_id, student_id, status")
      .returns<AttendanceRow[]>(),
  ]);

  const sessions = sessionsResult.data ?? [];
  const allStudents = (studentsResult.data ?? []) as StudentRow[];
  const attendanceRows = attendanceResult.data ?? [];

  const countsBySession = new Map<string, SessionCounts>();
  for (const row of attendanceRows) {
    const counts = countsBySession.get(row.session_id) ?? { present: 0, late: 0, absent: 0, total: 0 };
    if (row.status === "present") counts.present += 1;
    if (row.status === "late") counts.late += 1;
    if (row.status === "absent") counts.absent += 1;
    counts.total += 1;
    countsBySession.set(row.session_id, counts);
  }

  const selectedSession = sessionIdParam
    ? (sessions.find((s) => s.id === sessionIdParam) ?? null)
    : null;

  const existing: Record<string, AttendanceStatus> = {};
  if (selectedSession) {
    for (const row of attendanceRows) {
      if (row.session_id === selectedSession.id) existing[row.student_id] = row.status;
    }
  }

  const errorMessages: string[] = [];
  if (sessionsResult.error) errorMessages.push(sessionsResult.error.message);
  if (studentsResult.error) errorMessages.push(studentsResult.error.message);
  if (attendanceResult.error) errorMessages.push(attendanceResult.error.message);
  const hasError = errorMessages.length > 0;
  const today = cairoToday();

  return (
    <div className="space-y-6">
      <PageHeader
        title={t("attendanceCard")}
        description={t("attendanceCardHint")}
        action={
          <Link href="/hr" className={buttonSecondary}>
            {tn("overview")}
          </Link>
        }
      />

      {hasError ? (
        <Alert>
          {ts("loadError")}
          {errorMessages.length > 0 && process.env.NODE_ENV !== "production" && (
            <pre className="mt-2 max-h-24 overflow-auto rounded bg-[var(--glass-inset)] p-2 text-xs">
              {errorMessages.join("; ")}
            </pre>
          )}
        </Alert>
      ) : null}

      {selectedSession ? (
        <div className="space-y-4">
          <Link href="/hr/attendance" className={cn(buttonSecondary, "inline-flex")}>
            <ArrowLeft className="size-4" aria-hidden="true" />
            {t("attendanceCard")}
          </Link>
          <Card className="p-0">
            <CardHeader title={td("manualAttendance")} description={td("attendanceSubtitle")} />
            <AttendanceForm
              locale={locale}
              sessionId={selectedSession.id}
              students={allStudents}
              existing={existing}
            />
          </Card>
        </div>
      ) : sessions.length === 0 ? (
        <EmptyState title={ts("empty")} />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {sessions.map((session, index) => {
            const number = String(index + 1).padStart(2, "0");
            const published = new Date(session.session_date).getTime() <= new Date(today).getTime();
            const counts = countsBySession.get(session.id) ?? { present: 0, late: 0, absent: 0, total: 0 };

            return (
              <Link
                key={session.id}
                href={`/hr/attendance?session=${session.id}`}
                className="group overflow-hidden rounded-2xl border border-[var(--line)] bg-[var(--glass)] transition hover:border-bronze-400/50"
              >
                <div className="relative flex items-start justify-between border-b border-[var(--line)] bg-[var(--glass-inset)] px-4 py-3">
                  <span className={badgeClass}>{number}</span>
                  <span
                    className={cn(
                      badgeClass,
                      published
                        ? "border-emerald-500/20 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                        : "",
                    )}
                  >
                    {published ? ts("published") : ts("upcoming")}
                  </span>
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 grid place-items-center font-mono text-5xl font-bold text-[var(--ink)]/10"
                  >
                    {number}
                  </span>
                </div>
                <div className="p-4">
                  <h3 className="text-base font-bold text-[var(--ink)]">{session.title}</h3>
                  <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-[var(--ink-soft)]">
                    <span className="inline-flex items-center gap-1.5">
                      <CalendarDays className="size-3.5" aria-hidden="true" />
                      {formatDate(session.session_date, locale)}
                    </span>
                    <span className="ms-auto text-[var(--ink-muted)]">
                      {formatNumber(counts.present + counts.late, locale)} / {formatNumber(counts.total, locale)}{" "}
                      {ts("checkedIn")}
                    </span>
                  </div>
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
