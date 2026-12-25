import { after } from "next/server";
import { isAdmin } from "@/app/admin/auth-helper";
import { DOC_ID, passages, readDoc } from "@/lib/handbook";
import { getDoc } from "@/lib/handbook-db";
import { adminClient } from "@/lib/supabase-server";
import { synthesize } from "@/lib/tts";
import { pickStyle, ttsVoice } from "@/lib/voice";

const mp3 = (body: BodyInit) => new Response(body, { headers: { "Content-Type": "audio/mpeg", "Cache-Control": "private, max-age=86400" } });

/** GET ?doc=<id>&key=<passage>&voice=<id> -> mp3, owner only. The page names a passage, never sends text. Each clip is
 *  made once and kept in the private bucket, so listening again costs nothing; making a new one also clears the clips
 *  of passages that have since been edited away. */
export async function GET(req: Request) {
  if (!(await isAdmin())) return Response.json({ error: "unauthorized" }, { status: 401 });
  const q = new URL(req.url).searchParams, id = q.get("doc") ?? "", voice = ttsVoice(q.get("voice"));
  const row = DOC_ID.test(id) ? await getDoc(id) : null;
  if (!row) return Response.json({ error: "not found" }, { status: 404 });
  const all = passages(readDoc(row)), want = all.find((p) => p.key === q.get("key"));
  if (!want) return Response.json({ error: "This document changed. Reload the page." }, { status: 409 });
  const bucket = adminClient().storage.from("handbook"), path = `${id}/${voice}-${want.key}.mp3`;
  const kept = await bucket.download(path);
  if (kept.data) return mp3(kept.data);
  if (!process.env.OPENAI_API_KEY) return Response.json({ error: "Voice is not configured." }, { status: 503 });
  let res: Response;
  try { res = await synthesize(want.text, voice, pickStyle(), 45_000, "handbook"); } catch { return Response.json({ error: "Speech timed out." }, { status: 504 }); }
  if (!res.ok) {
    console.error("[handbook] speak failed:", res.status, (await res.text()).slice(0, 200));
    return Response.json({ error: "Speech failed." }, { status: 502 });
  }
  const audio = await res.arrayBuffer();
  after(async () => {
    const up = await bucket.upload(path, audio, { contentType: "audio/mpeg", upsert: true });
    if (up.error) return console.error("[handbook] clip not kept:", up.error.message);
    const live = new Set(all.map((p) => p.key)), { data: files } = await bucket.list(id, { limit: 1000 });
    const old = (files ?? []).filter((f) => !live.has(f.name.replace(/^[a-z]+-|\.mp3$/g, ""))).map((f) => `${id}/${f.name}`);
    if (old.length) await bucket.remove(old);
  });
  return mp3(audio);
}
