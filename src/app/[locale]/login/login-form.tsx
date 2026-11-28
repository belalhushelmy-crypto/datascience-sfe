"use client";

import { useActionState } from "react";
import { useTranslations } from "next-intl";
import { loginAction } from "./actions";
import { Alert, inputClass, labelClass } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import Link from "next/link";

export function LoginForm({ locale, next }: { locale: string; next?: string }) {
  const t = useTranslations("auth");
  const [state, formAction] = useActionState(loginAction, { error: null });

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
        <input
          id="password"
          name="password"
          type="password"
          required
          autoComplete="current-password"
          dir="ltr"
          maxLength={200}
          placeholder={t("passwordPlaceholder")}
          className={inputClass}
        />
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
