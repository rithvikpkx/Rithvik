import { adminClient } from "@/lib/supabase-server";
import { pendingRecaps, recapSession, type RecapOutcome } from "@/lib/track/recap";

const DAILY = 200;       // recaps per run at most: the cost cap (~$0.00016 each)
const PARALLEL = 8;      // summarizer calls in flight at once
// Stop starting new recaps after this. The route sets no maxDuration (none in the repo), so it stays well inside the
// shortest default function limit; anything left waits for tomorrow's run or the visitor's own catch-up.
const BUDGET_MS = 8_000;

/** Vercel Cron target (daily): runs memory_prune() so memories past their 90 days are deleted, then folds quiet
 *  conversations into their visitors' memory (lib/track/recap.ts). Pruning first means a run cut short by the
 *  function limit still enforces retention. */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }
  const { error } = await adminClient().rpc("memory_prune");
  if (error) {
    console.error("[memory] prune failed:", error.message);
    return Response.json({ error: "prune failed" }, { status: 500 });
  }
  const ids = await pendingRecaps(null, DAILY);
  const tally: Record<RecapOutcome, number> = { stored: 0, skipped: 0, failed: 0 };
  const t0 = Date.now();
  let next = 0;
  // a few workers drain one shared queue, so a slow call never holds up the rest
  await Promise.all(Array.from({ length: PARALLEL }, async () => {
    while (next < ids.length && Date.now() - t0 < BUDGET_MS) {
      const id = ids[next++]; // taken before the await, so no two workers share one
      tally[await recapSession(id)]++;
    }
  }));
  return Response.json({ ok: true, pending: ids.length, ...tally });
}
