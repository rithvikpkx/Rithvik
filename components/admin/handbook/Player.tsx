"use client";
/** Reads a document aloud in one of the site's voices, a passage at a time, marking the one being read and fetching the
 *  next while it plays. Clips come from /api/admin/handbook/speak, which keeps them. */
import { useCallback, useEffect, useRef, useState } from "react";
import { setVoicePrefs, useSpeaker } from "@/components/site/agent/speech";
import { plain, type Doc, type Passage } from "@/lib/handbook";
import { BASE_RATE, VOICES, ttsVoice } from "@/lib/voice";
import { calm } from "../Px";

const RATES = [1, 1.25, 1.5, 1.75];
const CHARS_PER_MIN = 900; // how fast these voices read at 1x, for the time left

export default function Player({ doc, lines, close }: { doc: Doc; lines: Passage[]; close: () => void }) {
  const { voice: pick } = useSpeaker(), voice = ttsVoice(pick);
  const [i, setI] = useState(0), [on, setOn] = useState(true), [rate, setRate] = useState(1), [err, setErr] = useState("");
  const audio = useRef<HTMLAudioElement>(null), clips = useRef(new Map<string, Promise<string>>());
  const line = lines[i];

  /** A clip's local address, fetched once; a failure is forgotten so Play tries again. */
  const clip = useCallback((p: Passage): Promise<string> => {
    const name = `${voice}-${p.key}`, had = clips.current.get(name);
    if (had) return had;
    const made = fetch(`/api/admin/handbook/speak?${new URLSearchParams({ doc: doc.id, key: p.key, voice })}`).then(async (r) => {
      if (!r.ok) throw new Error(r.status === 401 ? "Sign in again to listen." : ((await r.json().catch(() => ({}))) as { error?: string }).error ?? "This part would not play.");
      return URL.createObjectURL(await r.blob());
    });
    made.catch(() => clips.current.delete(name));
    clips.current.set(name, made);
    return made;
  }, [doc.id, voice]);
  useEffect(() => { const all = clips.current; return () => { for (const c of all.values()) c.then(URL.revokeObjectURL, () => {}); all.clear(); }; }, []);

  useEffect(() => { // load and play the passage, and have the next one ready
    const a = audio.current!;
    if (!line || !on) { a.pause(); return; }
    let live = true;
    clip(line).then((src) => {
      if (!live) return;
      if (a.src !== src) a.src = src;
      a.playbackRate = rate * BASE_RATE;
      return a.play();
    }).catch((e: Error) => { if (live && e.name !== "AbortError") { setErr(e.message); setOn(false); } });
    if (lines[i + 1]) clip(lines[i + 1]).catch(() => {});
    return () => { live = false; };
  }, [line, on, clip, i, lines, rate]);

  useEffect(() => { // mark it on the page, opening an answer that is closed
    const el = line && document.querySelector<HTMLElement>(`.hb-body [data-at="${CSS.escape(line.at)}"]`);
    if (!el) return;
    const d = el.closest("details");
    if (d) d.open = true;
    el.classList.add("hb-now");
    const r = el.getBoundingClientRect();
    if (r.top < 70 || r.bottom > innerHeight - 170) el.scrollIntoView({ block: r.height > innerHeight / 2 ? "start" : "center", behavior: calm() ? "auto" : "smooth" });
    return () => el.classList.remove("hb-now");
  }, [line]);

  const chars = (list: Passage[]) => list.reduce((n, l) => n + l.text.length, 0), total = chars(lines), gone = chars(lines.slice(0, i));
  const go = (n: number) => { if (n >= 0 && n < lines.length) { setErr(""); setI(n); } };
  const first = lines.findIndex((l) => l.sec === line?.sec); // where this section starts
  const back = () => go(i - first > 1 || !first ? first : lines.findIndex((l) => l.sec === lines[first - 1].sec));
  const skip = lines.findIndex((l, k) => k > i && l.sec !== line?.sec);
  if (!line) return null;
  return (
    <section className="hb-player" aria-label="Read aloud">
      <audio ref={audio} onEnded={() => (i + 1 < lines.length ? setI(i + 1) : close())} onError={() => { if (on) { setErr("This part would not play."); setOn(false); } }} />
      <button type="button" className="play" aria-label={on ? "Pause" : "Play"} onClick={() => { setErr(""); setOn(!on); }}><svg viewBox="0 0 12 12" aria-hidden="true"><path d={on ? "M2 1h3v10H2zM7 1h3v10H7z" : "M2 1l9 5-9 5z"} /></svg></button>
      <div className="two"><b className="cut">{plain(doc.sections.find((s) => s.id === line.sec)?.title ?? "") || doc.short}</b><span role="status" className={err ? "bad" : undefined}>{err || `${Math.max(1, Math.round((total - gone) / CHARS_PER_MIN / rate))} min left`}</span></div>
      <div className="row">
        <button type="button" className="btn" onClick={back}>Back</button>
        <button type="button" className="btn" disabled={skip < 0} onClick={() => go(skip)}>Next section</button>
        <select aria-label="Speed" value={rate} onChange={(e) => setRate(Number(e.target.value))}>{RATES.map((r) => <option key={r} value={r}>{r}×</option>)}</select>
        <select aria-label="Voice" value={voice} onChange={(e) => setVoicePrefs({ voice: e.target.value })}>{VOICES.filter((v) => v.tts).map((v) => <option key={v.id} value={v.id}>{v.id[0].toUpperCase() + v.id.slice(1)}</option>)}</select>
        <button type="button" className="icon-btn hb-shut" aria-label="Stop listening" onClick={close}>✕</button>
      </div>
      <span className="track" aria-hidden="true"><i style={{ width: `${total ? (100 * gone) / total : 0}%` }} /></span>
    </section>
  );
}
