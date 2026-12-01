"use client";

import { useActionState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { gradeSubmissionAction } from "@/actions/grading";
import type { GradeState } from "@/lib/types";
import { Alert, buttonSecondary } from "@/components/ui";

const initialState: GradeState = { status: "idle" };

export function GradeSubmissionButton({
  locale,
  submissionId,
  label,
  idle,
}: {
  locale: string;
  submissionId: string;
  label?: string;
  idle?: string;
}) {
  const t = useTranslations("admin.review");
  const router = useRouter();
  const [state, formAction, pending] = useActionState(gradeSubmissionAction, initialState);

  // revalidatePath updates the server tree; explicitly re-read the submission
  // so the review form is remounted with the new AI feedback.
  useEffect(() => {
    if (state.status === "success") router.refresh();
  }, [state, router]);

  return (
    <div className="space-y-3">
      <form action={formAction}>
        <input type="hidden" name="locale" value={locale} />
        <input type="hidden" name="submission_id" value={submissionId} />
        <input type="hidden" name="force" value="1" />
        <button type="submit" disabled={pending} aria-busy={pending} className={buttonSecondary}>
          {pending ? t("regrading") : (idle ?? label ?? t("regrade"))}
        </button>
      </form>
      {state.status === "success" ? <Alert tone="success">{state.message}</Alert> : null}
      {state.status === "error" ? <Alert>{state.error}</Alert> : null}
    </div>
  );
}
