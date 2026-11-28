import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { rateLimitAsync, type RateLimitResult } from "@/lib/rate-limit";

/**
 * Shared rate limiter for serverless instances. Uses the `rate_limits` table
 * via a definer RPC so a code request is counted once across all Vercel
 * instances. Falls back to the in-memory limiter only if the DB is unavailable.
 */
export async function sharedRateLimit(
  key: string,
  limit: number,
  windowMs: number,
): Promise<RateLimitResult> {
  try {
    const admin = createAdminClient();
    const { data, error } = await admin.rpc("consume_rate_limit", {
      p_identifier: key,
      p_action: "otp",
      p_limit: limit,
      p_window_ms: windowMs,
    });
    if (error) throw error;

    const row = Array.isArray(data) ? data[0] : data;
    if (!row || typeof row.allowed !== "boolean") throw new Error("Invalid rate-limit response");

    return {
      ok: row.allowed,
      retryAfterSeconds: Number(row.retry_after_seconds) || 0,
      remaining: row.allowed ? limit - 1 : 0,
    };
  } catch (error) {
    console.error("[rate-limit-db] shared counter failed, using local fallback:", error);
    return rateLimitAsync(`db-fallback:${key}`, limit, windowMs);
  }
}
