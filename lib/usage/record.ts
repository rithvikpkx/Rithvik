import "server-only";
import { headers } from "next/headers";
import { after } from "next/server";
import { adminClient } from "@/lib/supabase-server";
import { isOwnerHeaders, LOCAL_DEV } from "@/lib/track/owner";
import { clip, safeInt } from "@/lib/agent/obs";

export type Usage = {
  provider: "openai" | "elevenlabs" | "resend";
  feature: string;
  model?: string;
  tokensIn?: number; tokensOut?: number; tokensCached?: number; chars?: number;
  audioMs?: number; credits?: number;
  /** The provider's id for the call; a repeat (a redelivered webhook) is ignored. */
  ref?: string;
  ok?: boolean; latencyMs?: number;
};

/** Records one paid call's usage, copied from the provider's own response (api_usage). Never throws and never delays
 *  the caller: inside a request the write runs after the response; elsewhere (cron, cache fill) it runs inline. */
export async function recordUsage(u: Usage): Promise<void> {
  let owner = LOCAL_DEV; // local dev spends the owner's key too, so it counts as the owner's usage
  try { owner ||= isOwnerHeaders(await headers()); } catch { /* no request in scope */ }
  const write = async () => {
    try {
      const { error } = await adminClient().from("api_usage").insert({
        provider: u.provider, feature: clip(u.feature, 40) ?? "other", model: clip(u.model, 80),
        tokens_in: safeInt(u.tokensIn), tokens_out: safeInt(u.tokensOut), tokens_cached: safeInt(u.tokensCached), chars: safeInt(u.chars),
        ok: u.ok !== false, latency_ms: safeInt(u.latencyMs), owner,
        ...(u.audioMs !== undefined ? { audio_ms: safeInt(u.audioMs) } : {}), ...(u.credits !== undefined ? { credits: safeInt(u.credits) } : {}), ...(u.ref ? { ref: clip(u.ref, 120) } : {}),
      });
      if (error && error.code !== "23505") throw error; // 23505: a ref already recorded
    } catch (e) {
      console.error("[usage] record failed:", e instanceof Error ? e.message : e);
    }
  };
  try { after(write); } catch { await write(); }
}
