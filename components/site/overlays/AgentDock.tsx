"use client";
import { place, raise, windowEl, type Size, type Spot } from "../windows/stack";
import { useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { matchCommands, NO_ARG } from "@/lib/agent/commands";
import { EditModeContext } from "@/components/EditModeProvider";
import { DesignContext } from "../DesignProvider";
import { useSite } from "../SiteProvider";
import { Icon } from "../Glyph";
import { setAdminMode } from "../agent/adminCommands";
import StatusLine from "../agent/StatusLine";
import Handoff from "../agent/Handoff";
import Transcript, { type RowHandlers } from "../agent/Transcript";
import { useAgent } from "../agent/useAgent";
import { panelCoversPage, scrollAndHighlight } from "../agent/highlight";
import { loadResume, showProof } from "../agent/proof";
import { cmdKElsewhere, escElsewhere, isTyping } from "../agent/keys";
import Voice from "../agent/Voice";
import { pageFeed } from "../agent/pageFeed";
import VoiceInvite from "../agent/VoiceInvite";
import WalkHud from "../agent/WalkHud";
import { chatIsTheirs, setRoom } from "../agent/room";
import { useVoiceFresh } from "../agent/voiceHint";
import { setReady, setWing, useWing } from "../wingsuit/flight";
import { useLive } from "../agent/live";
import "../wingsuit/wingsuit.css";
import "../agent/agent.css";

/** The log follows new rows only while the reader is this close to its bottom (px), so scrolling up to reread sticks. */
const STICK_PX = 40;
/** A tap on the stop button this soon after sending is a double tap, not a request to interrupt (ms). */
const DOUBLE_TAP_MS = 400;
/** The bare "u" key undoes the last switch only this long after it happened (ms); later it is just a letter. */
const UNDO_KEY_MS = 6000;
/** The clock, read only from event handlers (the purity lint can't tell those apart from render). */
const now = () => Date.now();

/** Narrow screens get a shorter placeholder: a wrapped one makes the prompt two lines tall. */
const NARROW = "(max-width: 560px)";
const subscribeNarrow = (cb: () => void) => { const m = matchMedia(NARROW); m.addEventListener("change", cb); return () => m.removeEventListener("change", cb); };

/** The bottom-centre agent prompt. Always mounted so the transcript survives while another overlay
 *  is open; the panel expands when overlay.kind === "agent" (the bar itself is always there). */
export default function AgentDock() {
  const site = useSite();
  const { overlay, content, openAgent } = site;
  const design = useContext(DesignContext); // null in the lab harness: /theme then says so instead of throwing
  const open = !!site.layers.agent;
  const admin = useContext(EditModeContext)?.isEditing ?? false; // null in the lab harness
  useEffect(() => { setAdminMode(admin); return () => setAdminMode(false); }, [admin]);
  const narrow = useSyncExternalStore(subscribeNarrow, () => matchMedia(NARROW).matches, () => false);
  const [full, setFull] = useState(false);
  const wing = useWing();
  // the outline on the visitor's pointer: only while RAG is around, never on a plain visit
  const voiceOn = !["off", "error"].includes(useLive().phase);
  useEffect(() => { setReady(open || voiceOn); return () => setReady(false); }, [open, voiceOn]);
  const voiceFresh = useVoiceFresh(); // voice mode not yet found: the invite shows and the bar's voice button pulses
  const [detached, setDetached] = useState(false); // a floating, movable, resizable chat window instead of the dock
  const dock = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  // closing also docks a floating chat again (dropping its spot and size), and leaves the prompt: typing into a
  // focused prompt with the panel shut would send a question nobody can see the answer to
  const toDock = useCallback(() => { chatIsTheirs(); dock.current?.removeAttribute("style"); setDetached(false); }, []);
  const close = useCallback(() => { inputRef.current?.blur(); toDock(); site.close("agent"); }, [site, toDock]);
  // RAG moves the docked chat off what it is showing, and back
  useEffect(() => {
    setRoom({ float: (spot) => { setDetached(true); setFull(false); requestAnimationFrame(() => { if (dock.current) place(dock.current, spot, "small"); }); }, dock: toDock });
    return () => setRoom(null);
  }, [toDock]);
  const [input, setInput] = useState("");
  const [palIdx, setPalIdx] = useState(0);
  const logRef = useRef<HTMLDivElement>(null);
  const recalled = useRef<string | null>(null); // the history entry currently in the input, so repeated up-arrows keep walking
  const liveOpened = useRef(false); // this voice session has opened the panel already

  // openAgent(question) prefills the prompt; derived during render so no effect has to set state.
  // With a rect the question flies in from there instead (Handoff), and is sent once it lands.
  const [seen, setSeen] = useState(overlay);
  const caseSlug = site.layers.case?.slug ?? null; // the case sheet open under the agent, for page context
  const [fly, setFly] = useState<{ id: number; q: string; from: DOMRect } | null>(null);
  if (overlay !== seen) {
    setSeen(overlay);
    if (overlay?.kind === "agent" && overlay.question) {
      const { question: q, originRect: from } = overlay;
      if (from) setFly((f) => ({ id: (f?.id ?? 0) + 1, q, from }));
      else setInput(q);
    }
    if (overlay?.kind !== "agent") setFly(null);
  }

  // Overlays restore focus to whatever had it when they close; if that is this input, its onFocus
  // would reopen the agent over them (instantly under StrictMode's double effect). So blur first.
  const host = useMemo(() => {
    const away = <A extends unknown[]>(f: (...a: A) => void) => (...a: A) => { inputRef.current?.blur(); f(...a); };
    return {
      content, design, caseSlug,
      openCase: away(site.openCase), openResume: away(site.openResume), openComposer: away(site.openComposer), openPlay: away(site.openPlay), openCode: away(site.openCode), lite: site.lite, setLite: site.setLite,
      close, toggleFull: () => setFull((f) => !f), toast: (m: string) => site.toast(m),
      arrange: (a: Record<string, string>) => {
        const name = a.window, kind = ({ chat: "agent", email: "composer", resume: "resume", play: "play", project: "case", code: "code" } as const)[name as "chat"];
        if (!kind) return "Rejected: unknown window";
        if (a.action === "dock") { if (name !== "chat") return "Rejected: only the chat has a dock"; toDock(); return "Docked the chat"; }
        if (a.action === "close") { if (name === "chat") close(); else site.close(kind); return `Closed ${name}`; }
        if (name === "project" && !site.layers.case) return "Rejected: no project is open (open one with open_project)";
        if (name === "code" && !site.layers.code) return "Rejected: no code is open (show a file with show_code)";
        if (a.action === "open" && !site.layers[kind]) {
          inputRef.current?.blur();
          if (name === "email") site.openComposer(); else if (name === "resume") site.openResume(); else if (name === "play") site.openPlay();
        }
        if (name === "chat" && (a.spot || a.size)) { chatIsTheirs(); setDetached(true); setFull(false); } // placing the chat floats it
        // a window opened just now mounts over the next frames
        let tries = 0;
        const go = () => {
          const el = name === "chat" ? dock.current : windowEl(name);
          if (!el) { if (++tries < 30) requestAnimationFrame(go); return; }
          if (a.spot || a.size) place(el, a.spot as Spot | undefined, a.size as Size | undefined); else raise(el);
        };
        requestAnimationFrame(go);
        return `${a.action === "open" ? "Opened" : a.action === "front" ? "Brought forward" : "Moved"} ${name}${a.spot ? ` to the ${a.spot}` : ""}${a.size ? `, ${a.size}` : ""}`;
      },
    };
  }, [content, design, caseSlug, site, close, toDock]);
  const agent = useAgent(host);
  const { items, busySince } = agent;
  // the status bar shows this visitor's windows (chat, voice) as soon as the panel opens
  const refreshUsage = agent.refreshUsage;
  useEffect(() => { if (open) { void refreshUsage(); loadResume(); } }, [open, refreshUsage]); // and the resume's lines are there before an answer needs them
  // a window opened or closed (case sheet, resume, play, email, this panel): the voice page feed reports it
  useEffect(() => { pageFeed.poke(); }, [site.layers, open, full, detached]); // full or floating changes what the chat covers
  const busy = busySince !== null;

  // Handlers read the latest agent/state through a ref, so the row callbacks (and memoised rows) stay stable.
  const latest = useRef({ agent, open, input, full, overlay, close, openResume: site.openResume });
  useEffect(() => { latest.current = { agent, open, input, full, overlay, close, openResume: site.openResume }; });

  const sentAt = useRef(0); // when the last question went out, so a double tap on send doesn't interrupt it
  /** Sends what was typed. A closed panel opens first, so the answer is never streamed where nobody can see it. */
  const go = (q: string) => {
    if (!open && q.trim()) openAgent();
    if (agent.submit(q)) { setInput(""); setPalIdx(0); recalled.current = null; sentAt.current = now(); }
  };
  /** Forgets the history walk once the recalled line is edited or cleared, so the next ↑ starts at the newest again. */
  const unrecall = () => { recalled.current = null; agent.resetRecall(); };
  // The flown question has landed in the prompt: leave it there for a beat so the eye catches it, then send it as if typed.
  const landTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const land = (q: string) => {
    setInput(q);
    clearTimeout(landTimer.current);
    landTimer.current = setTimeout(() => { const L = latest.current; if (L.input === q && L.agent.submit(q)) { setInput(""); recalled.current = null; } }, 240);
  };
  useEffect(() => () => clearTimeout(landTimer.current), []);
  const flyTarget = useCallback(() => inputRef.current, []);
  const tick = useRef<HTMLSpanElement>(null);
  // Keystroke feedback: the prompt glyph nudges down a hair, like a key travelling. WAAPI (transform only), skipped in performance mode.
  const keyFeel = () => {
    if (document.documentElement.classList.contains("lite") || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    tick.current?.animate([{ transform: "translateY(1.5px) scale(.94)" }, { transform: "none" }], { duration: 90, easing: "ease-out" });
  };
  const h = useMemo<RowHandlers>(() => ({
    send: (q) => { if (latest.current.agent.submit(q)) { setInput(""); sentAt.current = now(); } },
    fill: (q) => { setInput(q); inputRef.current?.focus(); },
    press: (row, btn) => latest.current.agent.press(row, btn),
    undo: (id) => latest.current.agent.undo(id),
    copy: (t) => { void latest.current.agent.copy(t, "Copied"); },
    // on a phone the panel covers the page, so it gets out of the way before the page moves
    cite: (c) => {
      if (panelCoversPage()) latest.current.close();
      const section = () => { if (c.anchor) scrollAndHighlight(c.anchor); };
      if (c.quote) void showProof(c, () => latest.current.openResume()).then((ok) => { if (!ok) section(); }); else section();
    },
  }), []);

  // Auto-grow: reset, then fit the content; CSS caps it at six rows and scrolls beyond.
  useLayoutEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto"; // empty: stay one row (scrollHeight would count a wrapped placeholder)
    if (input) el.style.height = `${el.scrollHeight}px`;
    // Pill-shaped bars (999px radius) would clip a tall draft, so CSS squares them once it wraps.
    if (el.form) el.form.dataset.grown = String(!!input && el.scrollHeight > parseFloat(getComputedStyle(el).lineHeight) * 1.5);
  }, [input]);

  useEffect(() => { if (open) inputRef.current?.focus(); }, [open]);
  // The log follows new rows only while the reader is at its bottom; a new question, or opening the panel, always jumps there.
  const stick = useRef(true);
  const lastUser = useRef<number | null>(null);
  useEffect(() => {
    const el = logRef.current;
    if (!el) { stick.current = true; return; } // closed: the next open starts at the bottom
    const u = items.findLast((i) => i.kind === "user")?.id ?? null;
    if (u !== lastUser.current) { lastUser.current = u; stick.current = true; }
    if (stick.current) el.scrollTop = el.scrollHeight;
  }, [items, open]);

  // Global keys: Cmd+K toggles, "/" and "?" summon (never while typing elsewhere), Esc interrupts then closes.
  // Esc and Cmd+K leave the Artboard, the floating windows and dialogs alone (they own those keys while focused).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const L = latest.current;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        if (cmdKElsewhere(e)) return;
        e.preventDefault();
        if (L.open && document.activeElement === inputRef.current) { close(); inputRef.current?.blur(); }
        else { openAgent(); inputRef.current?.focus(); }
        return;
      }
      if (e.key === "Escape" && L.open) {
        if (escElsewhere(e, dock.current)) return;
        if (L.agent.busySince !== null) L.agent.interrupt();
        else if (matchCommands(L.input).length) setInput("");
        else { close(); inputRef.current?.blur(); }
        return;
      }
      if (isTyping(e.target) || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "/") { e.preventDefault(); openAgent(); setInput("/"); inputRef.current?.focus(); }
      else if (e.key === "?") { e.preventDefault(); openAgent(); L.agent.submit("/help"); }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [openAgent, close]);

  const matches = open ? matchCommands(input, admin) : [];
  const pal = Math.min(palIdx, Math.max(0, matches.length - 1));

  /** Prompt keys: palette, history, undo, send (Enter; Shift+Enter is a newline),
   *  full screen, Ctrl+L / Ctrl+U, "?" for help. */
  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    // History only walks when the caret is on the first/last line, so ↑/↓ still move through a multi-line draft.
    const { value, selectionStart: at, selectionEnd: to } = e.currentTarget;
    const firstLine = !value.slice(0, at).includes("\n") && at === to;
    const lastLine = !value.slice(to).includes("\n") && at === to;
    if (matches.length && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
      e.preventDefault();
      setPalIdx(Math.max(0, Math.min(matches.length - 1, pal + (e.key === "ArrowDown" ? 1 : -1))));
      return;
    }
    if (matches.length && (e.key === "Tab" || (e.key === "Enter" && !e.shiftKey))) {
      e.preventDefault();
      const [c] = matches[pal];
      if (e.key === "Enter" && NO_ARG.has(c)) go(c);
      else setInput(`${c} `);
      return;
    }
    if (e.key === "ArrowUp" && firstLine && (!input || input === recalled.current)) {
      const v = agent.recall(1);
      if (v !== null) { e.preventDefault(); recalled.current = v; setInput(v); }
      return;
    }
    if (e.key === "ArrowDown" && lastLine && recalled.current !== null && input === recalled.current) {
      e.preventDefault();
      const v = agent.recall(-1) ?? "";
      recalled.current = v || null;
      setInput(v);
      return;
    }
    const last = items[items.length - 1];
    // bare "u" right after a switch undoes it; any later (or with a modifier) it is just typing
    if (!input && e.key === "u" && !e.ctrlKey && !e.metaKey && !e.altKey && last?.kind === "tool" && last.undo && now() - (last.at ?? 0) < UNDO_KEY_MS) {
      e.preventDefault(); agent.undo(last.id); return;
    }
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); host.toggleFull(); return; }
    // IME composition also fires Enter; never send mid-composition. An empty Enter does nothing: while an answer
    // streams, a double Enter must not interrupt it (the stop button and Esc do that).
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); if (input.trim()) e.currentTarget.form?.requestSubmit(); return; }
    if (e.key === "l" && e.ctrlKey) { e.preventDefault(); agent.clear(); return; }
    if (e.key === "u" && e.ctrlKey) { e.preventDefault(); setInput(""); unrecall(); return; }
    if (e.key === "?" && !input) { e.preventDefault(); go("/help"); }
  };

  return (
    <div className="agent" ref={dock} data-win="chat" data-open={open} data-full={open && full && !detached} data-detached={open && detached} data-voice-fresh={voiceFresh || undefined}
      onPointerDownCapture={(e) => { if (open) raise(e.currentTarget); }}>
      {open && (
        <section className="agent-panel" aria-label="RAG, Rithvik's agent">
          <header className="agent-head" onPointerDown={(e) => {
            // a detached chat is dragged by its header (buttons stay clickable)
            const el = dock.current;
            if (!detached || !el || (e.target as Element).closest("button")) return;
            const dx = e.clientX - el.offsetLeft, dy = e.clientY - el.offsetTop, bar = e.currentTarget;
            bar.setPointerCapture(e.pointerId);
            chatIsTheirs();
            const move = (ev: PointerEvent) => {
              el.style.left = `${Math.max(80 - el.offsetWidth, Math.min(innerWidth - 80, ev.clientX - dx))}px`;
              el.style.top = `${Math.max(8, Math.min(innerHeight - 48, ev.clientY - dy))}px`;
            };
            const up = () => { bar.removeEventListener("pointermove", move); bar.removeEventListener("pointerup", up); bar.removeEventListener("pointercancel", up); };
            bar.addEventListener("pointermove", move); bar.addEventListener("pointerup", up); bar.addEventListener("pointercancel", up);
          }}>
            <span className="agent-title"><span className="at-mark" aria-hidden="true">✻</span> RAG</span>
            <span className="agent-actions">
              <button type="button" className="ag-btn ag-cursor" aria-pressed={wing} aria-label={wing ? "Wingsuit on: watch RAG work the page with a copy of your cursor" : "Wingsuit off: RAG asks with a button before it does anything"} onClick={() => setWing(!wing)}>
                <Icon name="mouse-pointer-2" /><span>Wingsuit</span>
              </button>
              <button type="button" className="ag-btn" aria-label="Copy chat as Markdown" title="Copy chat" disabled={!agent.canExport} onClick={agent.copyChat}><Icon name="copy" /></button>
              <button type="button" className="ag-btn" aria-label="Download chat as Markdown" title="Download chat" disabled={!agent.canExport} onClick={agent.downloadChat}><Icon name="download" /></button>
              <button type="button" className="ag-btn" aria-label="Share this conversation" title={agent.canShare ? "Copy a share link" : "Ask something first"} disabled={!agent.canShare} onClick={() => void agent.share()}><Icon name="share-2" /></button>
              {!narrow && (
                <button type="button" className="ag-btn" aria-pressed={detached} aria-label={detached ? "Dock the chat" : "Detach the chat into a window"} title={detached ? "Dock" : "Detach"}
                  onClick={() => {
                    const el = dock.current;
                    if (detached) { toDock(); return; }
                    chatIsTheirs(); setDetached(true); setFull(false);
                    requestAnimationFrame(() => { if (el) place(el, "right", "medium"); }); // after the detached styles apply
                  }}>
                  <svg className="ic" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    {detached ? <><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M3 15h18" /></> : <><rect x="3" y="4" width="18" height="16" rx="2" /><rect x="12" y="11" width="7" height="6" rx="1" /></>}
                  </svg>
                </button>
              )}
              <button type="button" className="ag-btn" aria-label="Full screen (Cmd+Enter)" title="Full screen" onClick={host.toggleFull}><Icon name={full ? "minimize-2" : "maximize-2"} /></button>
              <button type="button" className="ag-btn" aria-label="Close (Esc)" title="Close" onClick={close}><Icon name="chevron-down" /></button>
            </span>
          </header>
          <div className="agent-log" ref={logRef} role="log"
            onScroll={(e) => { const el = e.currentTarget; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < STICK_PX; }}>
            <Transcript items={items} h={h} />
          </div>
          {matches.length > 0 && (
            <div className="agent-palette" role="listbox" aria-label="Commands">
              {matches.map(([c, d], i) => (
                <button key={c} type="button" role="option" aria-selected={i === pal}
                  // keep the highlighted command in view as the arrows walk past the palette's edge
                  ref={i === pal ? (el) => el?.scrollIntoView({ block: "nearest" }) : undefined}
                  onMouseDown={(e) => e.preventDefault()} onClick={() => { setInput(`${c} `); inputRef.current?.focus(); }}>
                  {c}<span>{d}</span>
                </button>
              ))}
            </div>
          )}
          </section>
      )}
      {/* above the prompt, so it is seen on opening without covering answers; out of the way of the command palette */}
      <VoiceInvite open={open && !detached && !matches.length} />{/* a floated chat is too narrow for it */}
      <form className="agent-bar live-host" autoComplete="off" onSubmit={(e) => {
        e.preventDefault();
        // the stop button interrupts, but not as the second half of a double tap on send
        if (busy && !input.trim()) { if (now() - sentAt.current > DOUBLE_TAP_MS) agent.interrupt(); }
        else go(input);
      }}>
        <span className="ab-prompt" ref={tick} aria-hidden="true" />
        <label htmlFor="agent-input" className="sr-only">Ask about Rithvik</label>
        <textarea id="agent-input" ref={inputRef} className="ab-input" rows={1} value={input} maxLength={500} enterKeyHint="send"
          placeholder={narrow ? "Ask about Rithvik" : "Ask about Rithvik, or type / for commands"}
          onChange={(e) => { const v = e.target.value; if (recalled.current !== null && v !== recalled.current) unrecall(); setInput(v); setPalIdx(0); keyFeel(); }}
          onFocus={() => { if (!open) openAgent(); }} onClick={() => { if (!open) openAgent(); }}
          onKeyDown={onKeyDown} />
        <kbd className="ab-kbd" aria-hidden="true">⌘K</kbd>
        <Voice onTranscript={(t) => { openAgent(); setInput(t); inputRef.current?.focus(); }} live={{
            // a voice session opens the panel once, on its first words; after that a visitor who closes it keeps it closed
            transcript: (w, d) => { if (!liveOpened.current) { liveOpened.current = true; openAgent(); } agent.liveText(w, d); },
            turnEnd: () => { liveOpened.current = false; agent.liveTurnEnd(); }, tool: agent.liveTool, rescue: agent.liveRescue,
            history: () => agent.turns.slice(-6).map((t) => `Visitor: ${t.q}\nRAG: ${t.a}`).join("\n"), refreshUsage: agent.refreshUsage,
            context: agent.pageContext, ended: agent.liveEnded }}
          reveal={open ? undefined : () => openAgent()} />
        <button className={`ab-send${busy ? " busy" : ""}`} type="submit" aria-label={busy ? "Interrupt" : "Send"}><Icon name={busy ? "square" : "arrow-up"} /></button>
      </form>
      {open && <StatusLine usage={agent.usage} busySince={busySince} cooldown={agent.cooldown} model={process.env.NEXT_PUBLIC_CHAT_MODEL} onForget={agent.forgetMe} />}
      <WalkHud />{/* portalled above the dock */}
      {fly && open && <Handoff key={fly.id} question={fly.q} from={fly.from} target={flyTarget} onLand={() => land(fly.q)} onDone={() => setFly(null)} />}
    </div>
  );
}
