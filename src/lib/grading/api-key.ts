import "server-only";
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { serviceEnv } from "@/lib/env";
import { createAdminClient } from "@/lib/supabase/admin";

const ROW_KEY = "api_key";
const PREFIX = "v1";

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

/** Read the admin-managed key. Never exposed to the browser. */
export async function getStoredAiApiKey(): Promise<string | null> {
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("ai_provider_settings")
    .select("value")
    .eq("key", ROW_KEY)
    .maybeSingle()
    .returns<{ value: string } | null>();

  if (error) {
    console.error("[ai-key] read failed:", error.message);
    return null;
  }
  if (!data?.value) return null;
  return decrypt(data.value);
}

/** Save or clear the admin-managed key (encrypted at rest). */
export async function setStoredAiApiKey(value: string | null, actorId: string | null): Promise<void> {
  const admin = createAdminClient();
  const { error } = await admin
    .from("ai_provider_settings")
    .upsert(
      {
        key: ROW_KEY,
        value: value ? encrypt(value) : "",
        updated_at: new Date().toISOString(),
        updated_by: actorId,
      },
      { onConflict: "key" },
    );

  if (error) throw error;
}
