"use server";

import { revalidatePath } from "next/cache";
import { getTranslations } from "next-intl/server";
import { getCurrentProfile } from "@/lib/auth";
import { toLocale } from "@/lib/locale";
import { createAdminClient } from "@/lib/supabase/admin";
import { setStoredAiApiKey, setStoredProviderConfig, getStoredProviderConfig } from "@/lib/grading/api-key";
import {
  ensureModelCatalog,
  invalidateModelCatalogCache,
} from "@/lib/grading/catalog";
import { DEFAULT_PROVIDER_ID, isProviderId, providerPreset } from "@/lib/grading/providers";
import type { GradingMode } from "@/lib/grading/fallback-core";
import type { GradingSettingsState } from "@/lib/types";

function isStaff(role: string | undefined): boolean {
  return role === "admin" || role === "teacher";
}

function parseMode(value: FormDataEntryValue | null): GradingMode | null {
  return value === "auto_free" ||
    value === "manual_free" ||
    value === "manual_paid"
    ? value
    : null;
}

export async function saveGradingSettingsAction(
  _previous: GradingSettingsState,
  formData: FormData,
): Promise<GradingSettingsState> {
  const locale = toLocale(formData.get("locale"));
  const t = await getTranslations({ locale, namespace: "admin.grading" });

  const profile = await getCurrentProfile();
  if (!profile || !isStaff(profile.role)) {
    return { status: "error", error: t("errors.forbidden") };
  }

  const mode = parseMode(formData.get("mode"));
  if (!mode) {
    return { status: "error", error: t("errors.invalid") };
  }

  const allowPaid = formData.get("allow_paid") === "on";
  if (allowPaid && profile.role !== "admin") {
    return { status: "error", error: t("errors.paidAdminOnly") };
  }
  if (mode === "manual_paid" && profile.role !== "admin") {
    return { status: "error", error: t("errors.paidAdminOnly") };
  }

  const maxAttemptsRaw = Number(formData.get("max_attempts"));
  const maxAttempts =
    Number.isFinite(maxAttemptsRaw) && maxAttemptsRaw >= 1 && maxAttemptsRaw <= 10
      ? Math.floor(maxAttemptsRaw)
      : 3;

  const preferredRaw = String(formData.get("preferred_model") ?? "").trim();
  const preferredModel = preferredRaw || null;

  if (mode === "manual_free" || mode === "manual_paid") {
    if (!preferredModel) {
      return { status: "error", error: t("errors.modelRequired") };
    }
  }

  if (mode === "manual_paid" && !allowPaid) {
    return { status: "error", error: t("errors.paidNotEnabled") };
  }

  if (preferredModel) {
    const models = await ensureModelCatalog(false);
    const selected = models.find((model) => model.id === preferredModel);
    if (!selected) {
      return { status: "error", error: t("errors.modelNotFound") };
    }
    if (mode === "manual_free" && !selected.isFree) {
      return { status: "error", error: t("errors.notFree") };
    }
  }

  const admin = createAdminClient();
  const { error } = await admin
    .from("grading_settings")
    .update({
      mode,
      preferred_model: preferredModel,
      allow_paid: profile.role === "admin" ? allowPaid : false,
      max_attempts: maxAttempts,
      updated_by: profile.id,
      updated_at: new Date().toISOString(),
    })
    .eq("id", 1);

  if (error) {
    console.error("saveGradingSettingsAction failed:", error.message);
    return { status: "error", error: t("errors.saveFailed") };
  }

  revalidatePath(`/${locale}/admin/grading`);
  revalidatePath(`/${locale}/admin/assignments`);
  return { status: "success", message: t("saved") };
}

export async function refreshGradingModelsAction(
  _previous: GradingSettingsState,
  formData: FormData,
): Promise<GradingSettingsState> {
  const locale = toLocale(formData.get("locale"));
  const t = await getTranslations({ locale, namespace: "admin.grading" });

  const profile = await getCurrentProfile();
  if (!profile || !isStaff(profile.role)) {
    return { status: "error", error: t("errors.forbidden") };
  }

  try {
    const models = await ensureModelCatalog(true);
    const free = models.filter((model) => model.isFree).length;
    if (models.length === 0) {
      return { status: "error", error: t("errors.catalogEmpty") };
    }
    revalidatePath(`/${locale}/admin/grading`);
    return {
      status: "success",
      message: t("refreshed", { count: models.length, free }),
    };
  } catch (error) {
    console.error(
      "refreshGradingModelsAction failed:",
      error instanceof Error ? error.message : error,
    );
    return { status: "error", error: t("errors.refreshFailed") };
  }
}

/** Admin-only: choose the provider and store its key/base URL. */
export async function saveAiProviderAction(
  _previous: GradingSettingsState,
  formData: FormData,
): Promise<GradingSettingsState> {
  const locale = toLocale(formData.get("locale"));
  const t = await getTranslations({ locale, namespace: "admin.grading" });
  const profile = await getCurrentProfile();
  if (!profile || profile.role !== "admin") {
    return { status: "error", error: t("errors.forbidden") };
  }

  const provider = String(formData.get("provider") ?? DEFAULT_PROVIDER_ID).trim();
  if (!isProviderId(provider)) {
    return { status: "error", error: t("errors.invalid") };
  }

  let baseUrl: string | null = null;
  if (provider !== "kilo") {
    const rawBase = String(formData.get("base_url") ?? "").trim();
    if (!rawBase) {
      return { status: "error", error: t("errors.baseUrlRequired") };
    }
    try {
      const parsed = new URL(rawBase);
      const isLocal =
        parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1";
      if (parsed.protocol !== "https:" && !(isLocal && parsed.protocol === "http:")) {
        return { status: "error", error: t("errors.baseUrlInvalid") };
      }
      baseUrl = rawBase.replace(/\/+$/, "");
    } catch {
      return { status: "error", error: t("errors.baseUrlInvalid") };
    }
  }

  const clear = formData.get("clear_api_key") === "on";
  const raw = String(formData.get("api_key") ?? "").trim();
  if (!clear && raw) {
    if (raw.length < 8 || raw.length > 500 || /\s/.test(raw)) {
      return { status: "error", error: t("errors.invalid") };
    }
  }

  const previous = await getStoredProviderConfig();

  try {
    await setStoredProviderConfig(provider, baseUrl, profile.id);
    if (clear) {
      await setStoredAiApiKey(null, profile.id, provider);
    } else if (raw) {
      await setStoredAiApiKey(raw, profile.id, provider);
    }
  } catch (error) {
    console.error(
      "saveAiProviderAction failed:",
      error instanceof Error ? error.message : error,
    );
    return { status: "error", error: t("errors.saveFailed") };
  }

  invalidateModelCatalogCache();

  const admin = createAdminClient();
  const { data: currentSettings } = await admin
    .from("grading_settings")
    .select("preferred_model")
    .eq("id", 1)
    .maybeSingle<{ preferred_model: string | null }>();
  const currentPreferred = currentSettings?.preferred_model ?? null;
  const switched = previous.provider !== provider;

  // A model id belongs to the previous provider. On a switch, seed the new
  // provider's default (Kilo has none because it uses its auto-router).
  let preferredModel = switched
    ? (providerPreset(provider).defaultModel ?? null)
    : currentPreferred;

  // Non-Kilo catalogs are small, so load them here and let the page refresh
  // show the models immediately. Kilo's catalog is fetched by the page when
  // it is stale, keeping this save fast.
  let modelCount = 0;
  if (provider !== "kilo") {
    try {
      const models = await ensureModelCatalog(true);
      modelCount = models.length;
      if (preferredModel && !models.some((model) => model.id === preferredModel)) {
        preferredModel = null;
      }
    } catch (error) {
      console.error(
        "saveAiProviderAction catalog refresh failed:",
        error instanceof Error ? error.message : error,
      );
    }
  }

  if (preferredModel !== currentPreferred) {
    await admin
      .from("grading_settings")
      .update({ preferred_model: preferredModel })
      .eq("id", 1);
  }

  revalidatePath(`/${locale}/admin/grading`);
  revalidatePath(`/${locale}/admin/assignments`);

  if (provider !== "kilo" && modelCount === 0) {
    return {
      status: "success",
      message: t("providerSavedNoModels", { provider: providerPreset(provider).label }),
      provider,
      baseUrl,
      preferredModel,
    };
  }

  return {
    status: "success",
    message:
      provider === "kilo"
        ? t("providerSaved", { provider: providerPreset(provider).label })
        : t("providerSavedCount", {
            provider: providerPreset(provider).label,
            count: modelCount,
          }),
    provider,
    baseUrl,
    preferredModel,
  };
}
