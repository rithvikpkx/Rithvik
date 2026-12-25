"use client";
/** The mock interview: choose what to be asked, talk with an interviewer in the site's live voice, then see which points
 *  of your own written answers you made. The session is ./live's, started at /api/admin/handbook/interview. */
import { useCallback, useEffect, useRef, useState } from "react";
import VoiceBars, { stillNow } from "@/components/site/agent/VoiceBars";
import { direct, liveAudio, livePhase, micLive, onLive, startLive, stopLive, useLive, type Phase } from "@/components/site/agent/live";
import { useSpeaker } from "@/components/site/agent/speech";
import type { Question } from "@/lib/handbook";
import type { Interview as Past } from "@/lib/handbook-db";
import { CUES, INTERVIEWERS, LENGTHS, askedNow, tally, type Score } from "@/lib/handbook-interview";
import { TONE } from "@/lib/pixel";
import { feedDelta, liveTurns } from "@/lib/voice-turns";
import { Bar, Card, Ico, Sq, stamp } from "../ui";
import "@/components/site/agent/voice.css";
import "./handbook.css";

type Turn = { who: "user" | "agent"; text: string };
type Run = { list: Question[]; who: string; each: boolean; minutes: number; scope: string };
type ScoreFn = (i: { scope: string; who: string; seconds: number; keys: string[]; transcript: string }) => Promise<{ score?: Score; error?: string }>;
type Doc = { id: string; short: string } | null;

/** `n` of a list, in a random order. */
function draw<T>(from: T[], n: number): T[] {
  const a = [...from];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a.slice(0, n);
}
/** One choice in a row of cards. */
const Pick = ({ name, value, title, note, on }: { name: string; value: string | number; title: string; note: string; on: boolean }) =>
  <label><input type="radio" name={name} value={value} defaultChecked={on} /><b>{title}</b><span>{note}</span></label>;

/** Per question: the points made and the points left out. */
function Scorecard({ score, base }: { score: Score; base: string }) {
  return score.items.map((x) => (
    <section key={x.key} className="card iv-res">
      <header><b>{x.q}</b><span className="end row">{x.covered.map((_, i) => <Sq key={i} t={TONE.lime} />)}{x.missed.map((_, i) => <Sq key={`m${i}`} t={TONE.orange} />)}</span></header>
      <div className="iv-cols">{([["You covered", x.covered, TONE.lime, "Nothing yet"], ["You left out", x.missed, TONE.orange, "Nothing"]] as const).map(([h, list, tone, none]) => (
        <div key={h}><h3>{h}</h3><ul className="ranks tight">{list.length ? list.map((p) => <li key={p}><Sq t={tone} /><span>{p}</span></li>) : <li className="dim">{none}</li>}</ul></div>
      ))}</div>
      <a className="more" href={`${base}/handbook/${x.doc}#${x.sec}`}>Read it in {x.short}</a>
    </section>
  ));
}

export default function Interview({ bank, doc, past, base, score: grade }: { bank: Question[]; doc: Doc; past: Past[]; base: string; score: ScoreFn }) {
  const [run, setRun] = useState<Run | null>(null), [result, setResult] = useState<{ run: Run; score: Score } | null>(null), [failed, setFailed] = useState("");
  if (run) return <Room key={run.list.map((q) => q.key).join()} run={run} grade={grade} done={(score) => { setResult({ run, score }); setRun(null); scrollTo(0, 0); }} quit={(why) => { setFailed(why); setRun(null); }} />;

  const back = <a className="back" href={`${base}/handbook${doc ? `/${doc.id}` : ""}`}>← {doc?.short ?? "Handbook"}</a>;
  if (result) {
    const { made, total } = tally(result.score), missed = result.score.items.filter((x) => x.missed.length).flatMap((x) => bank.find((q) => q.key === x.key) ?? []);
    return (
      <>
        {back}
        <header className="head">
          <div><h1>{total ? `You made ${made} of ${total} points` : "Nothing to score yet"}</h1><p className="st">{result.score.tip || "Answer at least one question to get a scorecard"}</p></div>
          <div className="head-r"><button type="button" className="btn" onClick={() => setResult(null)}>New interview</button>{missed.length > 0 && <button type="button" className="btn pri" onClick={() => { setRun({ ...result.run, list: missed }); setResult(null); }}>Practise what I missed</button>}</div>
        </header>
        <div className="iv"><Scorecard score={result.score} base={base} /></div>
      </>
    );
  }
  const here = doc ? bank.filter((q) => q.doc === doc.id) : [], hard = bank.filter((q) => q.doc === "interview-prep");
  const scopes = [
    ...(doc && here.length ? [{ title: doc.short, note: `${here.length} question${here.length === 1 ? "" : "s"} from this document`, list: here }] : []),
    ...(hard.length && doc?.id !== "interview-prep" ? [{ title: "The hardest questions", note: `${hard.length} from your interview prep`, list: hard }] : []),
    { title: "Everything", note: `${bank.length} questions, mixed`, list: bank },
  ];
  return (
    <>
      {back}
      <header className="head"><div><h1>Mock interview</h1><p className={`st${failed ? " bad" : ""}`} role="status">{failed || "Spoken, with questions and follow-ups drawn from your handbook"}</p></div></header>
      <div className="iv">
        {bank.length ? (
          <form className="card iv-set" onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget), s = scopes[Number(f.get("scope"))], len = LENGTHS[Number(f.get("len"))];
            setFailed("");
            setRun({ list: draw(s.list, len.count), who: String(f.get("who")), each: f.get("each") === "1", minutes: len.minutes, scope: s.title });
          }}>
            <fieldset><legend>Ask me about</legend><div className="iv-pick">{scopes.map((s, i) => <Pick key={s.title} name="scope" value={i} title={s.title} note={s.note} on={!i} />)}</div></fieldset>
            <fieldset><legend>Interviewer</legend><div className="iv-pick">{INTERVIEWERS.map((w) => <Pick key={w.id} name="who" value={w.id} title={w.name} note={w.note} on={w.id === "engineer"} />)}</div></fieldset>
            <fieldset><legend>Length</legend><div className="iv-pick half">{LENGTHS.map((l, i) => <Pick key={l.minutes} name="len" value={i} title={`${l.minutes} minutes`} note={`Up to ${l.count} questions`} on={!i} />)}</div></fieldset>
            <fieldset><legend>Feedback</legend><div className="iv-pick half"><Pick name="each" value="0" title="At the end" note="Like the real thing" on /><Pick name="each" value="1" title="After each answer" note="Better for learning" on={false} /></div></fieldset>
            <div className="iv-go"><button type="submit" className="btn pri"><Ico name="mic" />Start the interview</button><p>Uses your microphone. The audio is not kept, only your score.</p></div>
          </form>
        ) : <Card><p className="empty">The interview asks the “Likely questions” in your documents, and none have any yet.</p></Card>}
        {past.length > 0 && <Card title="Earlier interviews"><ul className="list">{past.map((p) => (
          <li key={p.id}><details className="iv-past"><summary><span className="two"><b>{p.scope}</b><span>{p.interviewer} · {stamp(p.created_at)}</span></span><Bar v={p.total ? p.made / p.total : 0} tone={TONE.lime} /><span className="num mut">{p.made} of {p.total}</span></summary><div className="iv">{p.score.tip && <p>{p.score.tip}</p>}<Scorecard score={p.score} base={base} /></div></details></li>
        ))}</ul></Card>}
      </div>
    </>
  );
}

const WORD: Record<Phase, string> = { off: "", connecting: "Connecting", switching: "One moment", ready: "Your turn", listening: "Listening", thinking: "Thinking", speaking: "Speaking", resting: "Waiting for you", error: "" };

/** The conversation itself, from asking for the microphone to handing the transcript over for scoring. */
function Room({ run, grade, done, quit }: { run: Run; grade: ScoreFn; done: (s: Score) => void; quit: (why: string) => void }) {
  const { message, phase, warning } = useLive(), { voice, rate } = useSpeaker();
  const [turns, setTurns] = useState<Turn[]>([]), [now, setNow] = useState(-1), [secs, setSecs] = useState(0), [mic, setMic] = useState(true);
  const [ended, setEnded] = useState<"" | "scoring" | "failed">(""), [why, setWhy] = useState("");
  const said = useRef<Turn[]>([]), spoken = useRef(""), began = useRef(0), over = useRef(false), stage = useRef<HTMLDivElement>(null), word = useRef<HTMLSpanElement>(null), log = useRef<HTMLDivElement>(null);
  const cb = useRef({ done, quit });
  useEffect(() => { cb.current = { done, quit }; });

  const score = useCallback(async () => {
    setEnded("scoring");
    const transcript = said.current.map((t) => `${t.who === "user" ? "Candidate" : "Interviewer"}: ${t.text.trim()}`).join("\n");
    const r = await grade({ scope: run.scope, who: run.who, seconds: began.current ? (Date.now() - began.current) / 1000 : 0, keys: run.list.map((q) => q.key), transcript }).catch((): { score?: Score; error?: string } => ({ error: "Scoring failed. The transcript is still here, so try again." }));
    if (r.score) cb.current.done(r.score); else { setWhy(r.error ?? "Scoring failed."); setEnded("failed"); }
  }, [grade, run]);
  /** Ends the call once, however it ended, and scores it if he said anything. */
  const finish = useCallback(() => {
    if (over.current) return;
    over.current = true;
    stopLive();
    if (said.current.some((t) => t.who === "user" && t.text.trim())) void score(); else cb.current.quit("The interview ended before you answered anything.");
  }, [score]);

  useEffect(() => { // one session for the life of this view
    let cue: ReturnType<typeof setInterval> | undefined;
    const rows = liveTurns();
    const off = onLive((e) => {
      if (e.t !== "ready" || began.current) return;
      began.current = Date.now();
      let tries = 0; // the channel may still be opening: try until the first line goes out
      cue = setInterval(() => { if (direct(CUES.start) || ++tries > 60) clearInterval(cue); }, 250);
    });
    const begin = setTimeout(() => { // a tick later, so React's development double mount never opens two
      void startLive({
        transcript: (who, delta) => {
          for (const op of feedDelta(rows, who, delta, Date.now())) {
            if (op.t === "open") said.current.push({ who: op.who, text: op.text });
            else if (op.t === "text") { const row = said.current.findLast((x) => x.who === op.who); if (row) row.text = op.text; }
          }
          setTurns(said.current.map((x) => ({ ...x })));
          if (who === "agent") { spoken.current += delta; setNow((n) => askedNow(spoken.current, run.list, n)); }
        },
        turnEnd: () => {}, tool: async () => "", ended: () => finish(),
        start: { url: "/api/admin/handbook/interview", body: { keys: run.list.map((q) => q.key), who: run.who, each: run.each } },
      }, { voice, style: "upbeat", rate });
    }, 0);
    return () => { clearTimeout(begin); clearInterval(cue); off(); if (!over.current) stopLive(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the voice and speed are read once, at the start
  }, []);
  useEffect(() => { if (phase === "error" && !over.current) { over.current = true; cb.current.quit(message); } }, [phase, message]);

  useEffect(() => { // the clock: a word of warning a minute out, then the end
    let wrapped = run.minutes >= 10; // at 10 minutes the live session warns and ends by itself
    const t = setInterval(() => {
      if (!began.current || over.current) return;
      const s = Math.floor((Date.now() - began.current) / 1000), left = run.minutes * 60 - s;
      setSecs(s);
      if (!wrapped && left <= 60) wrapped = direct(CUES.wrap);
      if (left <= -20) finish(); // a little grace, so the goodbye isn't cut off
    }, 500);
    return () => clearInterval(t);
  }, [run.minutes, finish]);
  useEffect(() => { log.current?.scrollTo({ top: log.current.scrollHeight }); }, [turns]);

  const read = () => {
    const ph = livePhase(), a = liveAudio(), bands = ph === "speaking" ? a.rag : ph === "listening" ? a.you : null;
    if (stage.current && word.current && stage.current.dataset.live !== ph) { stage.current.dataset.live = ph; word.current.textContent = WORD[ph]; }
    stage.current?.style.setProperty("--v", stillNow() ? "0" : (bands?.level ?? 0).toFixed(3));
    return { bands, wait: ph === "thinking" || ph === "connecting" };
  };
  const q = run.list[now], who = INTERVIEWERS.find((x) => x.id === run.who) ?? INTERVIEWERS[1];
  return (
    <>
      <header className="head"><div><h1>{run.scope}</h1><p className="st" role="status">{ended ? (ended === "scoring" ? "Scoring your answers…" : <span className="bad">{why}</span>) : <><Sq t={TONE.lime} />{who.name} · <span className="num">{Math.floor(secs / 60)}:{String(secs % 60).padStart(2, "0")}</span>{warning === "idle" && " · Say something to keep going"}</>}</p></div></header>
      <div className="iv"><section className="card iv-live">
        <div className="iv-stage" ref={stage}>
          <div className="row"><span className="st">{q ? `Question ${now + 1} of ${run.list.length}` : ""}</span><span className="row end">{run.list.map((x, i) => <Sq key={x.key} t={i < now ? TONE.high : i === now ? TONE.lime : TONE.faint} />)}</span></div>
          <div className="iv-mid"><span className="vo-orb" aria-hidden="true"><i /><i /><i /></span><h2>{q?.q ?? (phase === "connecting" ? "Allow the microphone to begin" : "Here we go")}</h2>{!ended && <VoiceBars read={read} />}<span className="iv-word" ref={word} /></div>
          <div className="iv-btns">{ended ? ended === "failed" && <><button type="button" className="btn" onClick={() => quit("")}>Leave</button><button type="button" className="btn pri" onClick={() => void score()}>Score it again</button></> : <>
            <button type="button" className="btn" aria-pressed={!mic} onClick={() => { micLive(!mic); setMic(!mic); }}>{mic ? "Mute" : "Unmute"}</button>
            <button type="button" className="btn" disabled={!q} onClick={() => direct(CUES.hint)}>Give me a hint</button>
            <button type="button" className="btn" disabled={!q} onClick={() => direct(CUES.next)}>Next question</button>
            <button type="button" className="btn pri" onClick={finish}>End and score</button>
          </>}</div>
        </div>
        <div className="iv-log" ref={log} tabIndex={0} role="log" aria-label="Transcript">{turns.length ? turns.map((t, i) => <div key={i} className={t.who === "user" ? "you" : undefined}><b>{t.who === "user" ? "You" : "Interviewer"}</b><p>{t.text}</p></div>) : <p className="dim">What you both say appears here.</p>}</div>
      </section></div>
    </>
  );
}
