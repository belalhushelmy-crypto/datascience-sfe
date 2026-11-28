"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { createClient } from "@/lib/supabase/server";
import { sharedRateLimit } from "@/lib/rate-limit-db";
import { toLocale } from "@/lib/locale";
import { verifyOtpSchema } from "@/lib/validation";
import type { VerifyOtpState } from "@/lib/types";

export async function verifyOtpAction(
  _previous: VerifyOtpState,
  formData: FormData,
): Promise<VerifyOtpState> {
  const locale = toLocale(formData.get("locale"));
  const t = await getTranslations({ locale, namespace: "auth" });

  // OTP verification is rate-limited instead of CAPTCHA-gated, so a blocked
  // Cloudflare widget can never prevent a student from verifying their email.
  const headerList = await headers();
  const ip = (headerList.get("x-forwarded-for") ?? "local").split(",")[0]?.trim() || "local";
  const rawEmail = String(formData.get("email") ?? "").trim().toLowerCase();
  const limit = await sharedRateLimit(`verify:${ip}:${rawEmail}`, 10, 600_000);
  if (!limit.ok) {
    return { status: "error", error: t("tooManyAttemptsTenMinutes") };
  }

  const parsed = verifyOtpSchema.safeParse({
    email: rawEmail,
    token: String(formData.get("token") ?? ""),
  });

  if (!parsed.success) {
    return { status: "error", error: t("errors.invalidCode") };
  }

  const { email, token } = parsed.data;

  const supabase = await createClient();

  const { data, error } = await supabase.auth.verifyOtp({
    email,
    token,
    type: "signup",
  });

  if (error || !data.user) {
    console.error("verifyOtpAction error:", error?.message);
    return { status: "error", error: t("errors.invalidOrExpiredCode") };
  }

  // Ensure profile exists and has email synced
  const { error: profileError } = await supabase
    .from("profiles")
    .update({ email: data.user.email })
    .eq("id", data.user.id);

  if (profileError) {
    console.error("verifyOtpAction profile sync error:", profileError.message);
  }

  redirect(`/${locale}/login?verified=1`);

  // This return is never reached due to redirect, but TypeScript needs it
  return { status: "success", message: t("verified") };
}