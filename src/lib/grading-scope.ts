import "server-only";
import { getCurrentProfile } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

/**
 * Grading visibility scope. Admins see everything; teachers only manage
 * students explicitly assigned to them through grading_teacher_id.
 */
export type GradingScope = {
  isAdmin: boolean;
  /** null = no restriction (admin). Empty array = no assignees. */
  studentIds: string[] | null;
};

const NO_STUDENT = "00000000-0000-0000-0000-000000000000";

export async function getGradingScope(): Promise<GradingScope> {
  const profile = await getCurrentProfile();
  if (!profile) return { isAdmin: false, studentIds: [] };
  if (profile.role === "admin") return { isAdmin: true, studentIds: null };
  if (profile.role !== "teacher") return { isAdmin: false, studentIds: [] };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("profiles")
    .select("id")
    .eq("grading_teacher_id", profile.id)
    .returns<Array<{ id: string }>>();

  if (error) {
    console.error("[grading-scope] assignee lookup failed:", error.message);
    return { isAdmin: false, studentIds: [] };
  }
  return { isAdmin: false, studentIds: (data ?? []).map((row) => row.id) };
}

export function scopeFilter<T extends { student_id: string }>(rows: T[], scope: GradingScope): T[] {
  if (scope.studentIds === null) return rows;
  const allowed = new Set(scope.studentIds);
  return rows.filter((row) => allowed.has(row.student_id));
}

export function inScopeClause(scope: GradingScope): string[] {
  return scope.studentIds === null ? [] : scope.studentIds.length > 0 ? scope.studentIds : [NO_STUDENT];
}

export async function canManageStudent(studentId: string): Promise<boolean> {
  const scope = await getGradingScope();
  return scope.studentIds === null || scope.studentIds.includes(studentId);
}
