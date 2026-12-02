"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { verifyOtpAction } from "./actions";
import type { VerifyOtpState } from "@/lib/types";
import { Alert } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import Link from "next/link";

// Supabase OTPs are 6 digits by default and can be configured to 8. Accept
// both: the slots are purely visual, the real value is one plain input.
const OTP_LENGTH = 8;
const MIN_OTP_LENGTH = 6;

const initialState: VerifyOtpState = { status: "idle" };

export function VerifyEmailForm({ locale, email }: { locale: string; email: string }) {
  const t = useTranslations("auth");
  const [state, formAction] = useActionState(verifyOtpAction, initialState);
  const [otp, setOtp] = useState("");
  const [focused, setFocused] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [resendError, setResendError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  function handleChange(value: string) {
    // Mobile keyboards and SMS autofill can insert several digits at once, so
    // strip everything that is not a digit instead of keeping only one char.
    setOtp(value.replace(/\D/g, "").slice(0, OTP_LENGTH));
  }

  async function handleResend() {
    if (resendCooldown > 0) return;
    setResendError(null);
    try {
      const response = await fetch(`/api/auth/resend-otp`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, locale }),
      });
      const data = await response.json();
      if (!response.ok) {
        setResendError(data.error ?? "Failed to resend code");
        return;
      }
      setResendCooldown(60);
      const interval = setInterval(() => {
        setResendCooldown((prev) => {
          if (prev <= 1) {
            clearInterval(interval);
            return 0;
          }
          return prev - 1;
        });
      }, 1000);
    } catch {
      setResendError("Failed to resend code");
    }
  }

  // Start cooldown on mount if needed
  useEffect(() => {
    const saved = sessionStorage.getItem(`resend_cooldown_${email}`);
    if (saved) {
      const remaining = Math.max(
        0,
        parseInt(saved, 10) -
          Math.floor((Date.now() - parseInt(sessionStorage.getItem(`resend_time_${email}`) ?? "0", 10)) / 1000),
      );
      if (remaining > 0) {
        setResendCooldown(remaining);
        const interval = setInterval(() => {
          setResendCooldown((prev) => {
            if (prev <= 1) {
              clearInterval(interval);
              return 0;
            }
            return prev - 1;
          });
        }, 1000);
      }
    }
  }, [email]);

  // A rejected code is almost always a typo: clear it and put the cursor back
  // in the field so the student can retype without dismissing the keyboard.
  useEffect(() => {
    if (state.status === "error") {
      setOtp("");
      inputRef.current?.focus();
    }
  }, [state]);

  const complete = otp.length >= MIN_OTP_LENGTH;
  const activeIndex = Math.min(otp.length, OTP_LENGTH - 1);

  return (
    <form action={formAction} className="mt-8 space-y-4">
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="email" value={email} />

      <div>
        <div className="relative">
          {/* One real input keeps the native numeric keyboard, SMS autofill and
              paste working on phones. The boxes below are only a display. */}
          <input
            ref={inputRef}
            id="otp"
            name="token"
            type="text"
            value={otp}
            onChange={(e) => handleChange(e.target.value)}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            inputMode="numeric"
            pattern="[0-9]*"
            autoComplete="one-time-code"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            maxLength={OTP_LENGTH}
            enterKeyHint="done"
            required
            dir="ltr"
            aria-label={t("otpLabel")}
            className="absolute inset-0 z-10 h-full w-full cursor-text rounded-xl bg-transparent text-transparent caret-transparent outline-none"
          />

          <div aria-hidden="true" dir="ltr" className="flex w-full items-center justify-center gap-1 sm:gap-2">
            {Array.from({ length: OTP_LENGTH }, (_, i) => {
              const char = otp[i] ?? "";
              const isActive = focused && i === activeIndex;
              return (
                <div
                  key={i}
                  className={`flex h-12 min-w-0 flex-1 items-center justify-center rounded-xl border bg-[var(--glass-inset)] font-mono text-lg text-[var(--ink)] shadow-[inset_0_1px_0_rgb(255_255_255/0.04)] transition sm:h-14 sm:max-w-11 sm:text-xl ${
                    isActive
                      ? "border-bronze-400 ring-4 ring-bronze-500/15"
                      : "border-[var(--line-strong)]"
                  }`}
                >
                  {char}
                </div>
              );
            })}
          </div>
        </div>
        <p className="mt-2 text-center text-xs text-[var(--ink-muted)]">{t("otpHint")}</p>
      </div>

      {state.status === "error" ? <Alert>{state.error}</Alert> : null}

      <SubmitButton
        idle={t("verify")}
        pendingLabel={t("verifying")}
        className="w-full"
        disabled={!complete}
      />

      <div className="mt-4 text-center">
        <button
          type="button"
          onClick={handleResend}
          disabled={resendCooldown > 0}
          className="text-sm font-medium text-primary-600 hover:text-primary-500 dark:text-primary-400 disabled:text-[var(--ink-muted)] dark:disabled:text-[var(--ink-muted)]"
        >
          {resendCooldown > 0 ? t("resendCooldown", { seconds: resendCooldown }) : t("resendCode")}
        </button>
        {resendError && (
          <p className="mt-2 text-xs text-rose-600 dark:text-rose-400" role="alert">
            {resendError}
          </p>
        )}
      </div>

      <p className="mt-6 text-center text-xs text-[var(--ink-muted)]">
        {t("verifyHelp")}
        <Link href={`/${locale}/login`} className="ml-1 font-semibold underline underline-offset-2 hover:no-underline">
          {t("backToLogin")}
        </Link>
      </p>
    </form>
  );
}
