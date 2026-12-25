"use client";
import "rrweb/dist/style.css";
import "./replay.css"; // the player's own layout, so it is the same on every page that uses it
import { useEffect, useImperativeHandle, useRef, useState, type Ref } from "react";
import type { Replayer } from "rrweb";

type Ev = { type: number; timestamp: number; data: unknown };
type SNode = { tagName?: string; attributes?: Record<string, unknown>; childNodes?: SNode[] };

/** rrweb absolutises every href when recording, which turns an in-document SVG reference like a textPath's "#rim" into
 *  "https://rithvik.ai/#rim", and that no longer points at anything in the replayed document. Put the fragments back.
 *  Mutates the snapshot nodes in place (full snapshots and added nodes). */
export function localiseFragments(events: Ev[]): Ev[] {
  const fix = (n: SNode | undefined) => {
    if (!n) return;
    const a = n.attributes;
    if (a) for (const k of ["href", "xlink:href"]) { const v = a[k]; if (typeof v === "string" && /^https?:\/\/[^#\s]+\/?#[\w-]+$/.test(v) && /^(textpath|use)$/i.test(n.tagName ?? "")) a[k] = v.slice(v.indexOf("#")); }
    n.childNodes?.forEach(fix);
  };
  for (const e of events) {
    const d = e.data as { node?: SNode; source?: number; adds?: { node: SNode }[] };
    if (e.type === 2) fix(d.node);
    else if (e.type === 3 && d.source === 0) d.adds?.forEach((x) => fix(x.node));
  }
  return events;
}

/** Fetches one gzip'd chunk and inflates it here (the route sends raw gzip bytes). */
async function chunk(visitId: string, seq: number): Promise<Ev[]> {
  const r = await fetch(`/api/admin/replay?visit=${visitId}&seq=${seq}`);
  if (!r.ok || !r.body) throw new Error(`chunk ${seq}: ${r.status}`);
  return new Response(r.body.pipeThrough(new DecompressionStream("gzip"))).json();
}

/** Session replay for one visit. Nothing downloads until "Load replay": then the chunks (gzip, decompressed in the
 *  browser) are fetched from the admin-only /api/admin/replay, stitched in order, and played by rrweb's Replayer,
 *  which is itself imported lazily. `events` lets the lab harness play fixtures without a backend. A timeline beside it
 *  can drive it (`ref.jump(epochMs)`, loading first if needed) and follow it (`onTime(epochMs)`). */
export type ReplayHandle = { jump: (at: number) => void };
export default function ReplayPlayer({ visitId, seqs, events, ref, onTime }: { visitId: string; seqs: number[]; events?: unknown[]; ref?: Ref<ReplayHandle>; onTime?: (at: number) => void }) {
  const host = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLDivElement>(null); // the "screen": a letterboxed box the recording is scaled into
  const player = useRef<HTMLDivElement>(null); // what goes full screen (screen + controls)
  const [fs, setFs] = useState(false);
  const rp = useRef<Replayer | null>(null);
  const [status, setStatus] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [why, setWhy] = useState("");
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [skip, setSkip] = useState(true);
  const [pos, setPos] = useState({ t: 0, total: 0 });

  const size = useRef<{ w: number; h: number } | null>(null);
  /** Scales the recording to fit the screen box like a video (contain), centred with letterbox bars. Inline
   *  the box is the card's width and at most 70% of the window's height; full screen it is the whole display. */
  const fit = () => {
    const p = rp.current, sz = size.current, f = frame.current, h = host.current;
    if (!p || !sz || !f || !h) return;
    const full = document.fullscreenElement === player.current;
    const fw = f.clientWidth;
    const fh = full ? f.clientHeight : Math.min(Math.round(fw * (sz.h / sz.w)), Math.round(innerHeight * 0.7));
    if (!full) f.style.height = `${fh}px`; else f.style.removeProperty("height");
    const sc = Math.min(fw / sz.w, fh / sz.h); // contain: shrink a big recording, enlarge a small one
    p.wrapper.style.transform = `scale(${sc})`;
    p.wrapper.style.transformOrigin = "top left";
    h.style.width = `${Math.round(sz.w * sc)}px`;
    h.style.height = `${Math.round(sz.h * sc)}px`;
    h.style.left = `${Math.round((fw - sz.w * sc) / 2)}px`;
    h.style.top = `${Math.round((fh - sz.h * sc) / 2)}px`;
  };
  const fitRef = useRef(fit);
  useEffect(() => { fitRef.current = fit; });
  useEffect(() => {
    const f = frame.current;
    const ro = f ? new ResizeObserver(() => fitRef.current()) : null; // the card (or the screen) resized
    if (f) ro!.observe(f);
    const onFs = () => { setFs(document.fullscreenElement === player.current); requestAnimationFrame(() => fitRef.current()); };
    document.addEventListener("fullscreenchange", onFs);
    return () => { ro?.disconnect(); document.removeEventListener("fullscreenchange", onFs); rp.current?.destroy(); rp.current = null; };
  }, []);
  /** Enters or leaves full screen (the screen and its controls). */
  const toggleFs = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void player.current?.requestFullscreen?.().catch(() => {});
  };

  const tell = useRef(onTime);
  useEffect(() => { tell.current = onTime; });
  // Progress readout while playing.
  useEffect(() => {
    if (!playing) return;
    const id = setInterval(() => { const p = rp.current; if (p) { const t = p.getCurrentTime(); setPos((x) => ({ ...x, t })); tell.current?.(p.getMetaData().startTime + t); } }, 250);
    return () => clearInterval(id);
  }, [playing]);

  /** Fetches and stitches the chunks, builds the Replayer, scales it to the card width, and starts playing. */
  async function load(at?: number) {
    setStatus("loading");
    try {
      // a missing chunk (pruned, or a failed upload) costs only its own stretch of the replay, not the whole thing
      const got = events ? [] : await Promise.allSettled(seqs.map((s) => chunk(visitId, s)));
      got.forEach((g) => { if (g.status === "rejected") console.warn("[replay]", g.reason); });
      const chunks: Ev[][] = events ? [events as Ev[]] : got.flatMap((g) => (g.status === "fulfilled" ? [g.value] : []));
      const all = localiseFragments(chunks.flat().sort((a, b) => a.timestamp - b.timestamp));
      if (all.length < 2 || !host.current) throw new Error("empty");
      const { Replayer } = await import("rrweb");
      host.current.replaceChildren();
      const p = new Replayer(all as never, { root: host.current, skipInactive: skip, speed, mouseTail: { strokeStyle: "#ef4444" }, showWarning: false });
      p.on("resize", (d: unknown) => { const { width, height } = d as { width: number; height: number }; size.current = { w: width, h: height }; fit(); });
      p.on("finish", () => setPlaying(false));
      rp.current = p;
      fit();
      const meta = p.getMetaData(), t = at === undefined ? 0 : Math.min(Math.max(0, at - meta.startTime), meta.totalTime);
      setPos({ t, total: meta.totalTime });
      p.play(t);
      setPlaying(true);
      setStatus("ready");
    } catch (e) {
      console.error("[replay]", e);
      setWhy(e instanceof Error ? e.message : String(e));
      setStatus("error");
    }
  }

  const toggle = () => { const p = rp.current; if (!p) return; if (playing) { p.pause(); setPlaying(false); } else { p.play(p.getCurrentTime() >= pos.total ? 0 : p.getCurrentTime()); setPlaying(true); } };
  const seek = (t: number) => { rp.current?.play(t); setPlaying(true); setPos((x) => ({ ...x, t })); };
  useImperativeHandle(ref, () => ({
    jump: (at) => {
      const p = rp.current;
      if (!p) { if (status === "idle") void load(at); return; }
      const m = p.getMetaData();
      seek(Math.min(Math.max(0, at - m.startTime), m.totalTime));
    },
  }));

  return (
    <div className="alog-replay" ref={player} data-fs={fs || undefined}>
      {status === "idle" && <button type="button" onClick={() => load()}>Load replay</button>}
      {status === "loading" && <p className="alog-muted">Loading replay…</p>}
      {status === "error" && <p className="alog-err">Could not load this replay{why === "empty" ? " (no recorded frames; it may have expired)" : why ? ` (${why})` : ""}.</p>}
      <div ref={frame} className="alog-replay-frame" hidden={status !== "ready"}>
        <div ref={host} className="alog-replay-stage" />
      </div>
      {status === "ready" && (
        <div className="alog-replay-bar" role="group" aria-label="Replay controls">
          <button type="button" onClick={toggle} aria-pressed={playing}>{playing ? "Pause" : "Play"}</button>
          <input type="range" min={0} max={pos.total} value={Math.min(pos.t, pos.total)} onChange={(e) => seek(Number(e.target.value))} aria-label="Position" />
          <span className="alog-mono">{Math.round(pos.t / 1000)}s / {Math.round(pos.total / 1000)}s</span>
          <label>Speed
            <select value={speed} onChange={(e) => { const s = Number(e.target.value); setSpeed(s); rp.current?.setConfig({ speed: s }); }}>
              {[1, 2, 4, 8].map((s) => <option key={s} value={s}>{s}x</option>)}
            </select>
          </label>
          <label className="inline"><input type="checkbox" checked={skip} onChange={(e) => { setSkip(e.target.checked); rp.current?.setConfig({ skipInactive: e.target.checked }); }} />Skip idle</label>
          <button type="button" className="alog-fs" onClick={toggleFs} aria-pressed={fs}>{fs ? "Exit full screen" : "Full screen"}</button>
        </div>
      )}
    </div>
  );
}
