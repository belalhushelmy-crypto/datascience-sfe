/**
 * Supported AI providers for the admin-managed key. Kept free of server-only
 * imports because the settings form is a client component.
 */

export type ProviderId = "kilo" | "nvidia";

export type ProviderPreset = {
  id: ProviderId;
  label: string;
  /** Optional i18n key when the label itself needs translating. */
  labelKey?: string;
  /** Empty for Kilo (its catalog URL is fixed). */
  baseUrl: string;
  /** i18n key under `admin.grading` for the short description. */
  hintKey: string;
  /** Model selected when switching to this provider, if it has no auto-router. */
  defaultModel?: string;
};

export const PROVIDER_PRESETS: ProviderPreset[] = [
  {
    id: "kilo",
    label: "Kilo Gateway",
    baseUrl: "",
    hintKey: "providerKiloHint",
    defaultModel: "kilo-auto/free",
  },
  {
    id: "nvidia",
    label: "NVIDIA NIM",
    baseUrl: "https://integrate.api.nvidia.com/v1",
    hintKey: "providerNvidiaHint",
    defaultModel: "nvidia/nemotron-3-ultra-550b-a55b",
  },
];

export function isProviderId(value: string): value is ProviderId {
  return PROVIDER_PRESETS.some((preset) => preset.id === value);
}

export function providerPreset(id: string): ProviderPreset {
  return PROVIDER_PRESETS.find((preset) => preset.id === id) ?? PROVIDER_PRESETS[0];
}

/** Catalog rows are scoped per provider so switching never shows stale models. */
export function catalogSourceFor(provider: string): string {
  return isProviderId(provider) ? provider : "custom";
}
