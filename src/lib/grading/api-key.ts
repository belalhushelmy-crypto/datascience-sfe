import "server-only";
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { serviceEnv } from "@/lib/env";
import { createAdminClient } from "@/lib/supabase/admin";
import { DEFAULT_PROVIDER_ID, isProviderId, providerPreset } from "./providers";

const LEGACY_ROW_KEY = "api_key";
const PROVIDER_KEY = "provider";
const BASE_URL_KEY = "base_url";
const PREFIX = "v1";

export type StoredProviderConfig = {
  provider: string;
  baseUrl: string | null;
  apiKey: string | null;
};

function encryptionKey(): Buffer {
  const secret = serviceEnv().SUPABASE_SERVICE_ROLE_KEY;
  return createHash("sha256").update(`sfe-ai-key:${secret}`).digest();
}

function encrypt(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return [PREFIX, iv.toString("base64"), cipher.getAuthTag().toString("base64"), ciphertext.toString("base64")].join(":");
}

function decrypt(stored: string): string | null {
  try {
    const [version, ivPart, tagPart, dataPart] = stored.split(":");
    if (version !== PREFIX || !ivPart || !tagPart || !dataPart) return null;
    const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), Buffer.from(ivPart, "base64"));
    decipher.setAuthTag(Buffer.from(tagPart, "base64"));
    return Buffer.concat([
      decipher.update(Buffer.from(dataPart, "base64")),
      decipher.final(),
    ]).toString("utf8");
  } catch {
    return null;
  }
}

function keyRow(provider: string): string {
  return `api_key:${provider}`;
}

/** Read the admin-managed key for a provider (defaults to the active one). */
export async function getStoredAiApiKey(provider?: string): Promise<string | null> {
  const active = provider || (await readSetting(PROVIDER_KEY)) || DEFAULT_PROVIDER_ID;
  const specific = await readSetting(keyRow(active));
  const stored =
    specific ?? (active === "kilo" ? await readSetting(LEGACY_ROW_KEY) : null);
  return stored ? decrypt(stored) : null;
}

/** Save or clear the admin-managed key for a provider. */
export async function setStoredAiApiKey(
  value: string | null,
  actorId: string | null,
  provider?: string,
): Promise<void> {
  const active = provider || (await readSetting(PROVIDER_KEY)) || DEFAULT_PROVIDER_ID;
  await writeSetting(keyRow(active), value ? encrypt(value) : "", actorId);
  // The pre-provider single-key row is only a Kilo fallback; clear it too.
  if (active === "kilo" && value === null) {
    await writeSetting(LEGACY_ROW_KEY, "", actorId);
  }
}

/** Which providers have a stored key. Never returns the key itself. */
export async function getStoredKeyPresence(): Promise<Record<string, boolean>> {
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("ai_provider_settings")
    .select("key,value")
    .in("key", [keyRow("kilo"), keyRow("nvidia"), LEGACY_ROW_KEY])
    .returns<Array<{ key: string; value: string }>>();

  if (error) {
    console.error("[ai-key] presence read failed:", error.message);
    return {};
  }

  const values = new Map((data ?? []).map((row) => [row.key, row.value]));
  return {
    kilo: Boolean(values.get(keyRow("kilo")) || values.get(LEGACY_ROW_KEY)),
    nvidia: Boolean(values.get(keyRow("nvidia"))),
  };
}

async function readSetting(key: string): Promise<string | null> {
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("ai_provider_settings")
    .select("value")
    .eq("key", key)
    .maybeSingle()
    .returns<{ value: string } | null>();
  if (error) {
    console.error(`[ai-key] read ${key} failed:`, error.message);
    return null;
  }
  return data?.value?.trim() ? data.value.trim() : null;
}

async function writeSetting(key: string, value: string, actorId: string | null): Promise<void> {
  const admin = createAdminClient();
  const { error } = await admin
    .from("ai_provider_settings")
    .upsert(
      { key, value, updated_at: new Date().toISOString(), updated_by: actorId },
      { onConflict: "key" },
    );
  if (error) throw error;
}

export async function getStoredProviderConfig(): Promise<StoredProviderConfig> {
  const [provider, baseUrl] = await Promise.all([
    readSetting(PROVIDER_KEY),
    readSetting(BASE_URL_KEY),
  ]);
  const storedProvider = provider ?? "";
  const resolved = isProviderId(storedProvider) ? storedProvider : DEFAULT_PROVIDER_ID;
  const preset = providerPreset(resolved);
  const storedBase = baseUrl?.replace(/\/$/, "") || null;
  const apiKey = await getStoredAiApiKey(resolved);
  return {
    provider: resolved,
    // Kilo uses the gateway default/env URL; other providers need their own.
    baseUrl: storedBase || (resolved === "kilo" ? null : preset.baseUrl || null),
    apiKey,
  };
}

export async function setStoredProviderConfig(
  provider: string,
  baseUrl: string | null,
  actorId: string | null,
): Promise<void> {
  await Promise.all([
    writeSetting(PROVIDER_KEY, provider, actorId),
    writeSetting(BASE_URL_KEY, baseUrl?.trim() ?? "", actorId),
  ]);
}
