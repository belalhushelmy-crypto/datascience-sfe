"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { getTranslations } from "next-intl/server";
import { getCurrentProfile } from "@/lib/auth";
import { toLocale } from "@/lib/locale";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { deleteNotebookFromGithub } from "@/lib/notebook-github";
import { deleteNotebookFromDrive } from "@/lib/drive";
import {
  idSchema,
  MAX_SUBMISSION_BYTES,
  MAX_TEXT_SUBMISSION_BYTES,
  textSubmissionSchema,
} from "@/lib/validation";
import { rateLimitAsync } from "@/lib/rate-limit";
import { isGradingConfigured } from "@/lib/grading/provider";
import {
  markGradingUnavailable,
  processGradingQueue,
} from "@/lib/grading/service";
import type { SubmitAssignmentState } from "@/lib/types";

type AssignmentRow = {
  id: string;
  deadline: string | null;
  allow_resubmit: boolean;
  allowed_submission_types: "file" | "text" | "both";
  allowed_file_extensions: string[] | null;
  allow_any_file_extension: boolean | null;
};

/** Maximum resubmits/attempts from one student per 10 minutes. */
const UPLOAD_LIMIT = 5;
const UPLOAD_WINDOW_MS = 10 * 60_000;
const BINARY_EXTENSIONS = new Set([
  ".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg", ".bmp", ".tiff", ".pdf",
]);

function extensionOf(fileName: string): string {
  const index = fileName.lastIndexOf(".");
  return index < 0 ? "" : fileName.slice(index).toLowerCase();
}

function contentTypeFor(extension: string): string {
  const types: Record<string, string> = {
    ".ipynb": "application/x-ipynb+json",
    ".json": "application/json",
    ".pdf": "application/pdf",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".gif": "image/gif",
    ".webp": "image/webp",
    ".html": "text/html",
    ".css": "text/css",
    ".csv": "text/csv",
    ".md": "text/markdown",
  };
  return types[extension] ?? "application/octet-stream";
}

export async function submitAssignmentAction(
  _previous: SubmitAssignmentState,
  formData: FormData,
): Promise<SubmitAssignmentState> {
  const locale = toLocale(formData.get("locale"));
  const t = await getTranslations({ locale, namespace: "assignments" });

  const profile = await getCurrentProfile();
  if (!profile || profile.role !== "student") {
    return { status: "error", error: t("errors.forbidden") };
  }

  const assignmentId = idSchema.safeParse(formData.get("assignment_id"));
  if (!assignmentId.success) {
    return { status: "error", error: t("errors.invalid") };
  }

  const submissionType = formData.get("submission_type") as "file" | "text" | null;

  const supabase = await createClient();

  const { data: assignment, error: assignmentError } = await supabase
    .from("assignments")
    .select("id, deadline, allow_resubmit, allowed_submission_types, allowed_file_extensions, allow_any_file_extension")
    .eq("id", assignmentId.data)
    .maybeSingle()
    .returns<AssignmentRow | null>();

  if (assignmentError || !assignment) {
    return { status: "error", error: t("errors.notFound") };
  }

  if (assignment.deadline && Date.parse(assignment.deadline) <= Date.now()) {
    return { status: "error", error: t("errors.deadlinePassed") };
  }

  // Check if submission type is allowed for this assignment
  if (submissionType && assignment.allowed_submission_types !== "both" && assignment.allowed_submission_types !== submissionType) {
    return { status: "error", error: t("errors.invalidType") };
  }

  if (!assignment.allow_resubmit) {
    const { count } = await supabase
      .from("submissions")
      .select("id", { count: "exact", head: true })
      .eq("assignment_id", assignment.id)
      .eq("student_id", profile.id);

    if ((count ?? 0) > 0) {
      return { status: "error", error: t("errors.resubmitNotAllowed") };
    }
  }

  const limit = await rateLimitAsync(`submit:${profile.id}`, UPLOAD_LIMIT, UPLOAD_WINDOW_MS);
  if (!limit.ok) {
    return {
      status: "error",
      error: t("errors.tooManyUploads", { seconds: limit.retryAfterSeconds }),
    };
  }

  let codeText: string;
  let filePath: string | null = null;
  let isBinaryFile = false;

  if (submissionType === "text") {
    const code = formData.get("code_text") as string | null;
    if (!code) {
      return { status: "error", error: t("errors.codeMissing") };
    }
    const parsed = textSubmissionSchema.safeParse({ code });
    if (!parsed.success) {
      return { status: "error", error: t("errors.codeInvalid") };
    }
    codeText = parsed.data.code;
  } else {
    // Large files are uploaded straight to Storage by the browser (Vercel caps
    // request bodies at 4.5 MB), so the action usually only receives the path.
    const uploadedPath = String(formData.get("file_path") ?? "").trim();
    const file = formData.get("file");
    if (!uploadedPath && (!(file instanceof File) || file.size === 0)) {
      return { status: "error", error: t("errors.fileMissing") };
    }

    const storedName = uploadedPath
      ? uploadedPath.slice(uploadedPath.lastIndexOf("/") + 1)
      : (file as File).name;
    // Storage prefixes the readable name with "<timestamp>-<random>-".
    const originalName = storedName.replace(/^\d{10,}-[0-9a-f]{8}-/, "");
    const extension = extensionOf(originalName);
    const allowedExtensions = (assignment.allowed_file_extensions ?? []).map((value) =>
      value.toLowerCase().startsWith(".") ? value.toLowerCase() : `.${value.toLowerCase()}`,
    );
    const extensionAllowed =
      assignment.allow_any_file_extension !== false ||
      (extension.length > 0 && allowedExtensions.includes(extension));
    if (!extensionAllowed) {
      return { status: "error", error: t("errors.fileType", { formats: allowedExtensions.join(", ") }) };
    }
    isBinaryFile = BINARY_EXTENSIONS.has(extension);
    const maxBytes = MAX_SUBMISSION_BYTES;
    const tooLarge = () => ({ status: "error", error: t("errors.fileSize") }) as const;

    if (uploadedPath) {
      const folder = `${profile.id}/${assignment.id}/`;
      if (!uploadedPath.startsWith(folder) || uploadedPath.includes("..")) {
        return { status: "error", error: t("errors.uploadFailed") };
      }
      const admin = createAdminClient();
      const { data: listed, error: listError } = await admin.storage
        .from("submissions")
        .list(folder.slice(0, -1), { search: storedName, limit: 100 });
      const object = listed?.find((entry) => entry.name === storedName);
      if (listError || !object) {
        return { status: "error", error: t("errors.uploadFailed") };
      }
      const size = Number(object.metadata?.size ?? 0);
      if (size <= 0) {
        return { status: "error", error: t("errors.fileEmpty") };
      }
      if (size > maxBytes) {
        return tooLarge();
      }
      if (!isBinaryFile && size > MAX_TEXT_SUBMISSION_BYTES) {
        // Too big to send to the AI grader: keep it as a reviewed attachment.
        isBinaryFile = true;
      }
      if (isBinaryFile) {
        codeText = `[${originalName}]`;
      } else {
        const { data: blob, error: downloadError } = await admin.storage
          .from("submissions")
          .download(uploadedPath);
        if (downloadError || !blob) {
          console.error("submitAssignmentAction download failed:", downloadError?.message);
          return { status: "error", error: t("errors.uploadFailed") };
        }
        const bytes = new Uint8Array(await blob.arrayBuffer());
        codeText = new TextDecoder("utf-8").decode(bytes);
        if (bytes.includes(0) || codeText.includes("\uFFFD")) {
          return { status: "error", error: t("errors.fileNotText") };
        }
        if (!codeText.trim()) {
          return { status: "error", error: t("errors.fileEmpty") };
        }
      }
      filePath = uploadedPath;
    } else {
      const bytes = new Uint8Array(await (file as File).arrayBuffer());
      if (bytes.byteLength > maxBytes) {
        return tooLarge();
      }
      if (!isBinaryFile && bytes.byteLength > MAX_TEXT_SUBMISSION_BYTES) {
        isBinaryFile = true;
      }

      if (isBinaryFile) {
        codeText = `[${originalName}]`;
      } else {
        codeText = new TextDecoder("utf-8").decode(bytes);
        if (bytes.includes(0) || codeText.includes("\uFFFD")) {
          return { status: "error", error: t("errors.fileNotText") };
        }
        if (!codeText.trim()) {
          return { status: "error", error: t("errors.fileEmpty") };
        }
      }

      // Upload file to storage, keeping a readable (sanitized) original name.
      const safeName = (originalName.split(/[\\/]/).pop() || "submission")
        .replace(/[^a-zA-Z0-9._-]/g, "_")
        .replace(/\.+/g, ".")
        .slice(-80);
      filePath = `${profile.id}/${assignment.id}/${Date.now()}-${crypto
        .randomUUID()
        .slice(0, 8)}-${safeName}`;

      const { error: uploadError } = await supabase.storage
        .from("submissions")
        .upload(filePath, bytes, {
          contentType: contentTypeFor(extension),
          upsert: false,
        });

      if (uploadError) {
        console.error("submitAssignmentAction upload failed:", uploadError.message);
        const isDev = process.env.NODE_ENV !== "production";
        return {
          status: "error",
          error: isDev
            ? `${t("errors.uploadFailed")}: ${uploadError.message}`
            : t("errors.uploadFailed"),
        };
      }
    }
  }

  const { data: inserted, error: insertError } = await supabase
    .from("submissions")
    .insert({
      assignment_id: assignment.id,
      student_id: profile.id,
      file_path: filePath,
      code_text: codeText,
      submission_type: submissionType ?? "file",
    })
    .select("id")
    .single()
    .returns<{ id: string } | null>();

  if (insertError || !inserted) {
    console.error("submitAssignmentAction insert failed:", insertError?.message);
    if (filePath) {
      // Students cannot delete objects, so clean up with the service client.
      await createAdminClient().storage.from("submissions").remove([filePath]);
    }
    // In development, show the actual error for debugging; in production, keep it generic
    const isDev = process.env.NODE_ENV !== "production";
    return {
      status: "error",
      error: isDev && insertError?.message
        ? `${t("errors.saveFailed")}: ${insertError.message}`
        : t("errors.saveFailed"),
    };
  }

  // Attachments (images, PDFs, files too large to grade as text) are reviewed
  // by a teacher; drop the queued AI job so the cron never grades a placeholder.
  if (isBinaryFile) {
    const admin = createAdminClient();
    await admin
      .from("grading_jobs")
      .delete()
      .eq("submission_id", inserted.id)
      .in("status", ["queued", "pending_retry"]);
    await admin
      .from("submissions")
      .update({
        status: "pending",
        grading_error: "manual_review: awaiting teacher review",
        grading_locked_at: null,
      })
      .eq("id", inserted.id);
  } else {
    // The database trigger enqueues one job per submission. This RPC is a
    // safety net for databases where the trigger migration has not run yet.
    const { error: enqueueError } = await supabase.rpc("enqueue_grading_job", {
      p_submission: inserted.id,
    });
    if (enqueueError) {
      console.error(
        "submitAssignmentAction enqueue failed:",
        enqueueError.message,
      );
    }
  }

  revalidatePath(`/${locale}/assignments`);
  revalidatePath(`/${locale}/assignments/${assignment.id}`);
  revalidatePath(`/${locale}/dashboard`);
  revalidatePath(`/${locale}/admin/assignments`);
  revalidatePath(`/${locale}/admin/assignments/${assignment.id}`);

  if (isBinaryFile) {
    return {
      status: "success",
      message: t("submittedFileOnly"),
      grading: "queued",
      score: null,
    };
  }

  if (!(await isGradingConfigured())) {
    await markGradingUnavailable(inserted.id);
    return {
      status: "success",
      message: t("submittedNotGraded"),
      grading: "failed",
      score: null,
    };
  }

  // Do not make the student wait for the model. The queue is durable; this
  // callback is just the fast path, and /api/cron/grading is the safety net.
  after(async () => {
    try {
      await processGradingQueue({ limit: 1, worker: "submit" });
    } catch (error) {
      console.error(
        "Background grading failed:",
        error instanceof Error ? error.message : error,
      );
    }
  });

  return {
    status: "success",
    message: t("submittedQueued"),
    grading: "queued",
    score: null,
  };
}

export type DeleteSubmissionState =
  | { status: "idle" }
  | { status: "error"; error: string }
  | { status: "success"; message: string };

/** Students may withdraw their own attempt only while the assignment is open. */
export async function deleteSubmissionAction(
  _previous: DeleteSubmissionState,
  formData: FormData,
): Promise<DeleteSubmissionState> {
  const locale = toLocale(formData.get("locale"));
  const t = await getTranslations({ locale, namespace: "assignments" });

  const profile = await getCurrentProfile();
  if (!profile || profile.role !== "student") {
    return { status: "error", error: t("errors.forbidden") };
  }

  const parsedId = idSchema.safeParse(formData.get("submission_id"));
  if (!parsedId.success) {
    return { status: "error", error: t("errors.invalid") };
  }

  const admin = createAdminClient();
  const { data: submission } = await admin
    .from("submissions")
    .select("id, student_id, assignment_id, file_path, notebook_github_path, notebook_drive_file_id")
    .eq("id", parsedId.data)
    .maybeSingle()
    .returns<{
      id: string;
      student_id: string;
      assignment_id: string;
      file_path: string | null;
      notebook_github_path: string | null;
      notebook_drive_file_id: string | null;
    } | null>();

  if (!submission || submission.student_id !== profile.id) {
    return { status: "error", error: t("errors.notFound") };
  }

  const { data: assignment } = await admin
    .from("assignments")
    .select("deadline")
    .eq("id", submission.assignment_id)
    .maybeSingle()
    .returns<{ deadline: string | null } | null>();

  if (assignment?.deadline && Date.parse(assignment.deadline) <= Date.now()) {
    return { status: "error", error: t("errors.deadlinePassed") };
  }

  if (submission.notebook_github_path) {
    await deleteNotebookFromGithub(submission.notebook_github_path).catch((error) =>
      console.error("deleteSubmissionAction github cleanup failed:", error),
    );
  }
  if (submission.notebook_drive_file_id) {
    await deleteNotebookFromDrive(submission.notebook_drive_file_id).catch((error) =>
      console.error("deleteSubmissionAction drive cleanup failed:", error),
    );
  }
  if (submission.file_path) {
    await admin.storage.from("submissions").remove([submission.file_path]);
  }

  const { error } = await admin.from("submissions").delete().eq("id", submission.id);
  if (error) {
    console.error("deleteSubmissionAction failed:", error.message);
    return { status: "error", error: t("errors.removeFailed") };
  }

  revalidatePath(`/${locale}/assignments`);
  revalidatePath(`/${locale}/assignments/${submission.assignment_id}`);
  revalidatePath(`/${locale}/dashboard`);
  revalidatePath(`/${locale}/progress`);
  revalidatePath(`/${locale}/leaderboard`);
  revalidatePath(`/${locale}/admin/assignments`);
  revalidatePath(`/${locale}/admin/assignments/${submission.assignment_id}`);

  return { status: "success", message: t("attemptRemoved") };
}
