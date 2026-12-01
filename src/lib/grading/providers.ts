/**
 * Supported AI providers for the admin-managed key. Kept free of server-only
 * imports because the settings form is a client component.
 */

export type ProviderId =
  | "kilo"
  | "openrouter"
  | "groq"
  | "openai"
  | "deepseek"
  | "mistral"
  | "gemini"
  | "together"
  | "custom";

export type ProviderPreset = {
  id: ProviderId;
  label: string;
  /** Optional i18n key when the label itself needs translating. */
  labelKey?: string;
  /** Empty for Kilo (its catalog URL is fixed) and for a custom endpoint. */
  baseUrl: string;
  /** i18n key under `admin.grading` for the short description. */
  hintKey: string;
};

export const PROVIDER_PRESETS: ProviderPreset[] = [
  {
    id: "kilo",
    label: "Kilo Gateway",
    baseUrl: "",
    hintKey: "providerKiloHint",
  },
  {
    id: "openrouter",
    label: "OpenRouter",
    baseUrl: "https://openrouter.ai/api/v1",
    hintKey: "providerOpenRouterHint",
  },
  {
    id: "groq",
    label: "Groq",
    baseUrl: "https://api.groq.com/openai/v1",
    hintKey: "providerGroqHint",
  },
  {
    id: "openai",
    label: "OpenAI",
    baseUrl: "https://api.openai.com/v1",
    hintKey: "providerOpenAiHint",
  },
  {
    id: "deepseek",
    label: "DeepSeek",
    baseUrl: "https://api.deepseek.com/v1",
    hintKey: "providerDeepSeekHint",
  },
  {
    id: "mistral",
    label: "Mistral",
    baseUrl: "https://api.mistral.ai/v1",
    hintKey: "providerMistralHint",
  },
  {
    id: "gemini",
    label: "Google Gemini",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
    hintKey: "providerGeminiHint",
  },
  {
    id: "together",
    label: "Together AI",
    baseUrl: "https://api.together.xyz/v1",
    hintKey: "providerTogetherHint",
  },
  {
    id: "custom",
    label: "Custom",
    labelKey: "providerCustomLabel",
    baseUrl: "",
    hintKey: "providerCustomHint",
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
