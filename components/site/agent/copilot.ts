import { useSyncExternalStore } from "react";
import type { Content } from "@/lib/content/types";
import { ACTIVE_MS, DWELL_MS, SELECTION_HOLD_MS, SELECTION_MIN, hintFor, nextRemark, selectionNote, type CopilotSignal } from "@/lib/agent/copilot";
import { IGNORE_SELECTOR } from "@/lib/agent/ask";
import { collectContext } from "@/lib/agent/context";
import { lookPoint } from "./visible";
import { comment, livePhase, onLive, think } from "./live";
import { isTyping } from "./keys";
import { acting, tourRunning } from "./tour";

/** Co-pilot awareness on the page, while voice mode is live (Voice.tsx starts it with the page feed): it watches for a
 *  long read of one project or role, a highlighted passage, and the visitor opening a case sheet or the resume, and
 *  lets lib/agent/copilot decide whether that earns one of RAG's few unprompted offers, sent as an optional aside
 *  (comment(): session.commentary.append). Nothing is logged or tracked; the selection goes only to the visitor's own
 *  session, as quoted data. The on/off switch is a module store like ./sfx, remembered per browser. */

const KEY = "rithvik-copilot";
/** SiteProvider announces every layer it opens with this window event ({ kind, slug? }). */
export const OVERLAY_EVENT = "rv:overlay";
/** How often the dwell check reads the landmark at the viewport centre (ms). */
const TICK_MS = 1000;
/** think() sends after 1.5 s of quiet: the selection note gets this long to land before the remark that refers to it. */
const NOTE_LEAD_MS = 1700;

/** How long the on-page offer stays when the session was resting (the visitor's reply, or speech, clears it sooner). */
const HINT_MS = 12_000;

const subs = new Set<() => void>();
let on: boolean | null = null;
let hint = "";
let hintT: ReturnType<typeof setTimeout> | undefined;

/** Whether co-pilot remarks are on (default on; the choice is remembered per browser). */
export function copilotOn(): boolean {
  if (typeof window === "undefined") return true;
  if (on === null) { try { on = localStorage.getItem(KEY) !== "0"; } catch { on = true; } }
  return on;
}
/** Turns co-pilot remarks on or off (remembered per browser). */
export function setCopilot(v: boolean) {
  on = v;
  try { localStorage.setItem(KEY, v ? "1" : "0"); } catch { /* not remembered */ }
  subs.forEach((f) => f());
}
/** Co-pilot state for the UI. */
export function useCopilot(): boolean {
  return useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, copilotOn, () => true);
}

/** Shows (or, with "", clears) the on-page offer the voice stage displays in place of its phase label. */
function setHint(text: string) {
  clearTimeout(hintT);
  hint = text;
  if (text) hintT = setTimeout(() => setHint(""), HINT_MS);
  subs.forEach((f) => f());
}
/** The co-pilot's current on-page offer, or "" (Voice.tsx shows it while it lasts). */
export function useCopilotHint(): string {
  return useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => hint, () => "");
}

/** The page text the visitor has selected, or "" when it is in the agent, a window, a form field or an editor (the
 *  same rule as the chat's own "explain this" selection). */
function pageSelection(): string {
  const s = document.getSelection();
  const el = (n: Node | null | undefined) => (n instanceof Element ? n : n?.parentElement);
  const text = s?.toString().trim() ?? "";
  // both ends: a drag that starts on the page and ends in the chat still carries chat text
  const ignored = [el(s?.anchorNode), el(s?.focusNode)].some((n) => n?.closest(IGNORE_SELECTOR));
  // Chrome and Safari report a focused field's selection here too: a field is not page text
  const active = document.activeElement;
  if (!text || ignored || (active && (isTyping(active) || active.closest(IGNORE_SELECTOR)))) return "";
  return text;
}

/** Starts watching; `content` is read when a remark is worded. Returns the stop. Remarks, subjects and timers belong
 *  to this voice session: the next one starts over. */
export function startCopilot(content: () => Content): () => void {
  const st = { startedAt: Date.now(), count: 0, lastAt: -Infinity, lastSpeechAt: -Infinity, done: [] as string[] };
  let activeAt = Date.now(); // the visitor's last scroll, pointer or key: an idle tab isn't reading
  let dwell = { id: "", since: 0 };
  let selT: ReturnType<typeof setTimeout> | undefined;
  let noteT: ReturnType<typeof setTimeout> | undefined;

  /** The remark `sig` earns right now, or null (every gate is in lib/agent/copilot). */
  const gate = (sig: CopilotSignal) => nextRemark({ ...st, on: copilotOn(), phase: livePhase(), tour: tourRunning(), actingUntil: acting.until }, sig, Date.now(), content());
  /** Sends the remark if it is still allowed, and counts it once the session took it. */
  const deliver = (sig: CopilotSignal) => {
    const r = gate(sig);
    if (!r || !comment(r.text)) return; // comment() is false once the commentary budget is spent
    st.count++; st.lastAt = Date.now(); st.done.push(r.subject);
    // a resting session may not voice an append until the visitor speaks, so the page shows the offer meanwhile
    if (livePhase() === "resting") setHint(hintFor(sig));
  };

  const offLive = onLive((e) => {
    if (e.t === "in" && e.text.trim()) { st.lastSpeechAt = Date.now(); if (hint) setHint(""); } // they answered
    // the warm-up counts from the session being up, not from the click that started connecting (a voice swap keeps it)
    else if (e.t === "ready" && !e.swap && st.count === 0) st.startedAt = Date.now();
  });
  const seen = () => { activeAt = Date.now(); };

  // Dwell: one project or role at the centre of what the visitor can see (beside the chat) for DWELL_MS, in a visible tab the visitor is using, with no
  // window open over the page (the case sheet and the resume are windows: what is read then is the window, not the
  // landmark behind it).
  const iv = setInterval(() => {
    const now = Date.now();
    const id = document.visibilityState === "visible" && !document.querySelector(".win, .sheet") ? collectContext({}, lookPoint()).section ?? "" : "";
    if (!/^(project|experience)-/.test(id)) { dwell = { id: "", since: now }; return; }
    if (id !== dwell.id) { dwell = { id, since: now }; return; }
    if (now - dwell.since >= DWELL_MS && now - activeAt <= ACTIVE_MS) deliver({ t: "dwell", target: id });
  }, TICK_MS);

  // Selection: SELECTION_MIN+ characters of page text, still held SELECTION_HOLD_MS later. The quote goes to the
  // session as data first; the remark that offers to explain it follows once that has landed.
  const onSel = () => {
    clearTimeout(selT);
    const text = pageSelection();
    if (text.length < SELECTION_MIN) return;
    selT = setTimeout(() => {
      if (pageSelection() !== text || !gate({ t: "selection" })) return;
      // sent even while resting: the visitor's reply ("explain this") must find the highlighted text already there
      think("selection", selectionNote(text), { evenResting: true });
      clearTimeout(noteT);
      noteT = setTimeout(() => deliver({ t: "selection" }), NOTE_LEAD_MS);
    }, SELECTION_HOLD_MS);
  };

  // The visitor opened a case sheet or the resume (RAG's and a tour's own openings fall inside acting.until).
  const onOverlay = (e: Event) => {
    const d = (e as CustomEvent<{ kind?: string; slug?: string }>).detail;
    if (Date.now() < acting.until) return;
    if (d?.kind === "case" && d.slug) deliver({ t: "case", slug: d.slug });
    else if (d?.kind === "resume") deliver({ t: "resume" });
  };

  document.addEventListener("selectionchange", onSel);
  addEventListener(OVERLAY_EVENT, onOverlay);
  for (const ev of ["scroll", "pointermove", "pointerdown", "keydown"]) addEventListener(ev, seen, { passive: true, capture: true });
  return () => {
    clearInterval(iv); clearTimeout(selT); clearTimeout(noteT);
    setHint("");
    offLive();
    document.removeEventListener("selectionchange", onSel);
    removeEventListener(OVERLAY_EVENT, onOverlay);
    for (const ev of ["scroll", "pointermove", "pointerdown", "keydown"]) removeEventListener(ev, seen, { capture: true });
  };
}
