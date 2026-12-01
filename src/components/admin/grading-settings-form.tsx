"use client";

import { useActionState, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import {
  refreshGradingModelsAction,
  saveAiProviderAction,
  saveGradingSettingsAction,
} from "@/actions/grading-settings";
import type { GradingSettingsState } from "@/lib/types";
import type { CatalogModel } from "@/lib/grading/catalog-core";
import type { ModelState } from "@/lib/grading/catalog";
import { PROVIDER_PRESETS, providerPreset } from "@/lib/grading/providers";
import { Alert, buttonPrimary, buttonSecondary, Card, CardHeader, inputClass, labelClass } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";

const initial: GradingSettingsState = { status: "idle" };

function cooldownText(state: ModelState | undefined): string {
  if (!state || state.status === "ok") return "available";
  if (state.status === "rate_limited" && state.cooldownUntil) {
    const minutes = Math.max(1, Math.ceil((state.cooldownUntil - Date.now()) / 60_000));
    return `rate-limited (~${minutes}m)`;
  }
  return state.status;
}

export function GradingSettingsForm({
  locale,
  isAdmin,
  initialMode,
  initialPreferred,
  initialAllowPaid,
  initialMaxAttempts,
  models,
  states,
  catalogUpdatedAt,
  storedKeys = {},
  initialProvider = "kilo",
  initialBaseUrl = "",
}: {
  locale: string;
  isAdmin: boolean;
  initialMode: string;
  initialPreferred: string | null;
  initialAllowPaid: boolean;
  initialMaxAttempts: number;
  models: CatalogModel[];
  states: Record<string, ModelState>;
  catalogUpdatedAt: string | null;
  storedKeys?: Record<string, boolean>;
  initialProvider?: string;
  initialBaseUrl?: string;
}) {
  const t = useTranslations("admin.grading");
  const router = useRouter();
  const [mode, setMode] = useState(initialMode);
  const [allowPaid, setAllowPaid] = useState(initialAllowPaid);
  const [preferred, setPreferred] = useState(initialPreferred ?? "");
  const [provider, setProvider] = useState(initialProvider);
  const [baseUrl, setBaseUrl] = useState(
    initialBaseUrl || providerPreset(initialProvider).baseUrl,
  );
  const [providerFilter, setProviderFilter] = useState("all");
  const [apiKey, setApiKey] = useState("");
  const [clearKey, setClearKey] = useState(false);
  const [providerFormVersion, setProviderFormVersion] = useState(0);
  const refreshFormRef = useRef<HTMLFormElement>(null);
  const [state, formAction, pending] = useActionState(saveGradingSettingsAction, initial);
  const [refreshState, refreshAction, refreshPending] = useActionState(refreshGradingModelsAction, initial);
  const [keyState, keyAction] = useActionState(saveAiProviderAction, initial);

  useEffect(() => {
    if (keyState.status === "success") {
      setApiKey("");
      setClearKey(false);
      setProviderFormVersion((version) => version + 1);
      if (keyState.provider) {
        const switched = keyState.provider !== provider;
        setProvider(keyState.provider);
        setBaseUrl(
          keyState.baseUrl ?? providerPreset(keyState.provider).baseUrl,
        );
        // The action seeds this default in the database on a switch; mirror it
        // here so the settings form and the model dropdown stay in sync.
        if (switched) {
          setPreferred(providerPreset(keyState.provider).defaultModel ?? "");
        }
      }
      // Fetch the new provider's catalog in its own request. Keeping it out of
      // the save action stops large catalogs from blocking the save button.
      refreshFormRef.current?.requestSubmit();
    }
  }, [keyState]);

  useEffect(() => {
    if (refreshState.status === "success") router.refresh();
  }, [refreshState, router]);

  const freeModels = useMemo(
    () => models.filter((model) => model.isFree).sort((a, b) => a.id.localeCompare(b.id)),
    [models],
  );
  const paidModels = useMemo(
    () => models.filter((model) => !model.isFree).sort((a, b) => a.id.localeCompare(b.id)),
    [models],
  );
  const modelProviders = useMemo(
    () => Array.from(new Set(models.map((model) => model.provider))).sort(),
    [models],
  );
  const visibleFree = useMemo(
    () =>
      freeModels.filter(
        (model) => providerFilter === "all" || model.provider === providerFilter,
      ),
    [freeModels, providerFilter],
  );
  const visiblePaid = useMemo(
    () =>
      paidModels.filter(
        (model) => providerFilter === "all" || model.provider === providerFilter,
      ),
    [paidModels, providerFilter],
  );

  const selectedModel = models.find((model) => model.id === preferred) ?? null;
  const hasStoredKey = Boolean(storedKeys[provider]);

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader title={t("title")} description={t("subtitle")} />
        <form action={formAction} className="space-y-5 p-5">
          <input type="hidden" name="locale" value={locale} />

          <div className="space-y-2">
            <p className={labelClass}>{t("modeLabel")}</p>
            <div className="space-y-2">
              {[
                ["auto_free", t("modeAutoFree"), t("modeAutoFreeHint")],
                ["manual_free", t("modeManualFree"), t("modeManualFreeHint")],
                ["manual_paid", t("modeManualPaid"), t("modeManualPaidHint")],
              ].map(([value, label, hint]) => (
                <label key={value} className="flex items-start gap-3 rounded-xl border border-[var(--line)] p-3 ">
                  <input
                    type="radio"
                    name="mode"
                    value={value}
                    checked={mode === value}
                    onChange={() => setMode(value)}
                    className="mt-1"
                  />
                  <span>
                    <span className="block text-sm font-medium text-[var(--ink)]">{label}</span>
                    <span className="block text-xs text-[var(--ink-muted)]">{hint}</span>
                  </span>
                </label>
              ))}
            </div>
          </div>

          {isAdmin ? (
            <label className="flex items-center gap-3">
              <input
                type="checkbox"
                name="allow_paid"
                checked={allowPaid}
                onChange={(event) => setAllowPaid(event.target.checked)}
              />
              <span>
                <span className="block text-sm font-medium text-[var(--ink)]">{t("allowPaid")}</span>
                <span className="block text-xs text-[var(--ink-muted)]">{t("allowPaidHint")}</span>
              </span>
            </label>
          ) : null}

          {modelProviders.length > 1 ? (
            <div>
              <label htmlFor="model_provider_filter" className={labelClass}>
                {t("filterProvider")}
              </label>
              <select
                id="model_provider_filter"
                value={providerFilter}
                onChange={(event) => {
                  const next = event.target.value;
                  setProviderFilter(next);
                  if (next !== "all" && preferred) {
                    const current = models.find((model) => model.id === preferred);
                    if (current && current.provider !== next) setPreferred("");
                  }
                }}
                className={inputClass}
              >
                <option value="all">{t("allProviders")}</option>
                {modelProviders.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            </div>
          ) : null}

          <div>
            <label htmlFor="preferred_model" className={labelClass}>
              {t("preferredModel")}
            </label>
            <select
              id="preferred_model"
              name="preferred_model"
              value={preferred}
              onChange={(event) => setPreferred(event.target.value)}
              className={inputClass}
            >
              <option value="">{t("none")}</option>
              <optgroup label={t("freeModels")}>
                {visibleFree.map((model) => (
                  <option key={model.id} value={model.id}>
                    {model.displayName} — {model.provider} — {cooldownText(states[model.id])}
                  </option>
                ))}
              </optgroup>
              {isAdmin ? (
                <optgroup label={t("paidModels")}>
                  {visiblePaid.map((model) => (
                    <option key={model.id} value={model.id} disabled={!allowPaid}>
                      {model.displayName} — {model.provider} — ${(model.pricingPrompt ?? 0) * 1_000_000}
                      /1M · ${(model.pricingCompletion ?? 0) * 1_000_000}
                      /1M
                    </option>
                  ))}
                </optgroup>
              ) : null}
            </select>
            <p className="mt-1 text-xs text-[var(--ink-muted)]">{t("preferredModelHint")}</p>
            {visibleFree.length === 0 && visiblePaid.length > 0 ? (
              <p className="mt-1 text-xs text-amber-700 dark:text-amber-300">
                {t("noFreeModels")}
              </p>
            ) : null}
          </div>

          <div>
            <label htmlFor="max_attempts" className={labelClass}>
              {t("maxAttempts")}
            </label>
            <input
              id="max_attempts"
              name="max_attempts"
              type="number"
              min={1}
              max={10}
              defaultValue={initialMaxAttempts}
              className={inputClass}
            />
            <p className="mt-1 text-xs text-[var(--ink-muted)]">{t("maxAttemptsHint")}</p>
          </div>

          {selectedModel ? (
            <div className="rounded-xl bg-[var(--glass-inset)] p-3 text-xs text-[var(--ink-soft)] ">
              <p>
                {t("selectedSummary", {
                  model: selectedModel.displayName,
                  provider: selectedModel.provider,
                  status: cooldownText(states[selectedModel.id]),
                })}
              </p>
              {selectedModel.isFree ? null : (
                <p className="mt-1 text-amber-700 dark:text-amber-300">{t("paidWarning")}</p>
              )}
            </div>
          ) : null}

          {state.status === "error" ? <Alert>{state.error}</Alert> : null}
          {state.status === "success" ? <Alert tone="success">{state.message}</Alert> : null}

          <SubmitButton idle={t("save")} pendingLabel={t("saving")} disabled={pending} />
        </form>
      </Card>

      {isAdmin ? (
        <Card>
          <CardHeader title={t("providerTitle")} description={t("providerHint")} />
          <form key={providerFormVersion} action={keyAction} className="space-y-4 p-5">
            <input type="hidden" name="locale" value={locale} />

            <div>
              <label htmlFor="ai-provider" className={labelClass}>
                {t("providerLabel")}
              </label>
              <select
                id="ai-provider"
                name="provider"
                value={provider}
                onChange={(event) => {
                  const next = event.target.value;
                  setProvider(next);
                  setBaseUrl(providerPreset(next).baseUrl);
                }}
                className={inputClass}
              >
                {PROVIDER_PRESETS.map((preset) => (
                  <option key={preset.id} value={preset.id}>
                    {preset.labelKey ? t(preset.labelKey) : preset.label}
                  </option>
                ))}
              </select>
              <p className="mt-1 text-xs text-[var(--ink-muted)]">
                {t(providerPreset(provider).hintKey)}
              </p>
            </div>

            {provider !== "kilo" ? (
              <div>
                <label htmlFor="ai-base-url" className={labelClass}>
                  {t("providerBaseUrl")}
                </label>
                <input
                  id="ai-base-url"
                  name="base_url"
                  type="url"
                  value={baseUrl}
                  onChange={(event) => setBaseUrl(event.target.value)}
                  placeholder="https://api.example.com/v1"
                  className={inputClass}
                />
                <p className="mt-1 text-xs text-[var(--ink-muted)]">
                  {t("providerBaseUrlHint")}
                </p>
              </div>
            ) : null}

            <div>
              <label htmlFor="ai-api-key" className={labelClass}>
                {t("apiKeyLabel")}
              </label>
              <input
                id="ai-api-key"
                name="api_key"
                type="password"
                autoComplete="off"
                maxLength={500}
                value={apiKey}
                onChange={(event) => setApiKey(event.target.value)}
                placeholder={hasStoredKey ? t("apiKeyPlaceholderKeep") : t("apiKeyPlaceholder")}
                className={inputClass}
              />
              <p className="mt-1 text-xs text-[var(--ink-muted)]">
                {hasStoredKey ? t("apiKeyConfigured") : t("apiKeyMissing")}
              </p>
            </div>

            <label className="flex items-center gap-2 text-xs text-[var(--ink-soft)]">
              <input
                type="checkbox"
                name="clear_api_key"
                checked={clearKey}
                onChange={(event) => setClearKey(event.target.checked)}
              />
              {t("clearApiKey")}
            </label>
            {keyState.status === "error" ? <Alert>{keyState.error}</Alert> : null}
            {keyState.status === "success" ? <Alert tone="success">{keyState.message}</Alert> : null}
            <SubmitButton idle={t("saveProvider")} pendingLabel={t("savingApiKey")} />
          </form>
        </Card>
      ) : null}

      <Card>
        <CardHeader title={t("catalogTitle")} description={t("catalogSubtitle")} />
        <div className="space-y-3 p-5 text-sm text-[var(--ink-soft)]">
          <p>
            {t("catalogCount", {
              total: models.length,
              free: freeModels.length,
              paid: paidModels.length,
            })}
          </p>
          <p className="text-xs text-[var(--ink-muted)]">
            {t("catalogUpdated", {
              date: catalogUpdatedAt ? new Date(catalogUpdatedAt).toLocaleString() : t("never"),
            })}
          </p>
          <form action={refreshAction} ref={refreshFormRef}>
            <input type="hidden" name="locale" value={locale} />
            <button type="submit" disabled={refreshPending} className={buttonSecondary}>
              {refreshPending ? t("refreshing") : t("refresh")}
            </button>
          </form>
          {refreshState.status === "error" ? <Alert>{refreshState.error}</Alert> : null}
          {refreshState.status === "success" ? <Alert tone="success">{refreshState.message}</Alert> : null}
        </div>
      </Card>
    </div>
  );
}
