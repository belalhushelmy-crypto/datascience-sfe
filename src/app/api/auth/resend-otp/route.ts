import { NextRequest, NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { sharedRateLimit } from "@/lib/rate-limit-db";
import { toLocale } from "@/lib/locale";

const emailSchema = z.string().trim().email().max(254);

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const localeStr = toLocale(body?.locale);
    const t = await getTranslations({ locale: localeStr, namespace: "auth" });

    const parsed = emailSchema.safeParse(body?.email);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid email" }, { status: 400 });
    }
    const email = parsed.data.toLowerCase();

    // Rate-limited instead of CAPTCHA-gated so verification never depends on
    // a third-party widget loading successfully on the student's device.
    const ip = (request.headers.get("x-forwarded-for") ?? "local").split(",")[0]?.trim() || "local";
    const [perEmail, perMinute, perHour] = await Promise.all([
      sharedRateLimit(`resend:email:${ip}:${email}`, 10, 600_000),
      sharedRateLimit(`resend:ip-minute:${ip}`, 30, 60_000),
      sharedRateLimit(`resend:ip-hour:${ip}`, 100, 3_600_000),
    ]);
    if (!perMinute.ok) {
      return NextResponse.json({ error: t("tooManyAttempts") }, { status: 429 });
    }
    if (!perHour.ok) {
      return NextResponse.json({ error: t("tooManyAttemptsHour") }, { status: 429 });
    }
    if (!perEmail.ok) {
      return NextResponse.json({ error: t("tooManyAttemptsTenMinutes") }, { status: 429 });
    }

    const supabase = await createClient();
    const { error } = await supabase.auth.resend({
      type: "signup",
      email,
      options: {
        emailRedirectTo: `${process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000"}/${localeStr}/verify-email`,
      },
    });

    if (error) {
      console.error("resend-otp error:", error.message);
      return NextResponse.json({ error: "Failed to resend code" }, { status: 500 });
    }

    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("resend-otp error:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
