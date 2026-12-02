"use client";

import { useActionState, useState } from "react";
import { useTranslations } from "next-intl";
import { Eye, EyeOff } from "lucide-react";
import { loginAction } from "./actions";
import { Alert, inputClass, labelClass } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import Link from "next/link";

export function LoginForm({ locale, next }: { locale: string; next?: string }) {
  const t = useTranslations("auth");
  const [state, formAction] = useActionState(loginAction, { error: null });
  const [showPassword, setShowPassword] = useState(false);

  return (
    <form action={formAction} className="mt-8 space-y-4">
      <input type="hidden" name="locale" value={locale} />
      {next ? <input type="hidden" name="next" value={next} /> : null}

      <div>
        <label htmlFor="username" className={labelClass}>
          {t("usernameOrEmail")}
        </label>
        <input
          id="username"
          name="username"
          type="text"
          required
          autoComplete="username"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          dir="ltr"
          maxLength={254}
          placeholder={t("usernameOrEmailPlaceholder")}
          className={inputClass}
        />
        <p className="mt-1.5 text-xs text-[var(--ink-muted)]">{t("usernameOrEmailHint")}</p>
      </div>

      <div>
        <label htmlFor="password" className={labelClass}>
          {t("password")}
        </label>
        <div className="relative">
          <input
            id="password"
            name="password"
            type={showPassword ? "text" : "password"}
            required
            autoComplete="current-password"
            dir="ltr"
            maxLength={200}
            placeholder={t("passwordPlaceholder")}
            className={`${inputClass} pe-12`}
          />
          <button
            type="button"
            onClick={() => setShowPassword((prev) => !prev)}
            aria-label={showPassword ? t("hidePassword") : t("showPassword")}
            aria-pressed={showPassword}
            title={showPassword ? t("hidePassword") : t("showPassword")}
            className="absolute inset-y-0 end-0 flex w-11 items-center justify-center rounded-e-xl text-[var(--ink-muted)] transition hover:text-[var(--ink)]"
          >
            {showPassword ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
          </button>
        </div>
      </div>

      {state.error ? <Alert>{state.error}</Alert> : null}

      <SubmitButton idle={t("signIn")} pendingLabel={t("signingIn")} className="w-full" />

      <p className="mt-6 text-center text-xs text-[var(--ink-muted)]">
        {t("noAccount")}
        <Link href={`/${locale}/signup`} className="ml-1 font-semibold underline underline-offset-2 hover:no-underline">
          {t("signUp")}
        </Link>
      </p>
    </form>
  );
}
