import { adminHeaders } from "@/lib/admin-tab";
import { mapText, type Control } from "@/lib/wingsuit/map";
import { MAX_STEPS, parseStep, takeLines, type Step } from "@/lib/wingsuit/steps";
import { undoHistory } from "@/lib/wingsuit/request";
import { isCommand, namesControl, reflex, wantsWalk, wantsWords, type Known, type Reflex } from "@/lib/wingsuit/reflex";
import { makeRoom } from "../agent/room";
import { markActing } from "../agent/walk";
import { calm, reveal, spotOf } from "../agent/visible";
import { place, raise } from "../windows/stack";
import { onStop } from "../agent/stop";
import { keepNow } from "../play/bus";
import { Halt, encircleAll, goHome, halt, highlight, inUse, press, setBusy, slide, typeInto, waiting, yourTurn } from "./flight";
import { chosen, findText, pageWords, readOf, resolve, scan, scene, swept, windows } from "./scan";
import { keepSeen } from "./windows";

/** Wingsuit's executor: takes a request ("play the record and turn the volume down"), gets steps from the reflex or the
 *  planner, and runs each one on the live page as it arrives. Every step reports what really happened. The visitor always
 *  wins: Esc, a press or key in the window being worked in, or a new request stops it at once. */

/** What the site lends the executor: its own checked actions, named as RAG's tools are. */
export type Kit = {
  /** Runs one of RAG's tools on the page (opening, closing, moving, looks) and resolves to its checked result. */
  tool: (name: string, args: Record<string, string>) => Promise<string>;
  known: () => Omit<Known, "controls">;
  /** Floats the docked chat to the side, out of the way of what is being shown. */
  aside: (side: "left" | "right") => void;
  /** Adds a row to the chat log. */
  row: (name: string, args: string, result: string) => void;
};
let lent: Kit | null = null;
/** The agent lends its kit while it is on the page. */
export const setKit = (k: Kit | null) => { lent = k; };
/** `none`: nothing to do on the page, so the chat should answer. `failed`: the planner couldn't be reached and nothing was
 *  done, so whoever asked should try its own tools. `text` is the result for the model or the log. */
export type Outcome = { none?: boolean; failed?: boolean; text: string };

const ok = (did: string) => `Done: ${did}`;
const no = (why: string) => `Rejected: ${why}`;
const refused = (r: string) => r.startsWith("Rejected");
let turn = 0; // the newest request; an older one stops at its next step
let clearMarks: (() => void) | null = null;
/** What "undo" takes back, whoever did it: Wingsuit's own steps and every tool RAG runs on the page. */
export const past = undoHistory();

/** Watches for a change on the page while `f` runs and shortly after: whether anything a visitor would notice happened. */
async function changes(f: () => Promise<void>): Promise<boolean> {
  let seen = false, armed = false;
  const mo = new MutationObserver((l) => { if (armed && l.some((m) => !(m.target instanceof Element && m.target.closest(".ws-layer, .agent")))) seen = true; });
  mo.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ["aria-expanded", "aria-pressed", "aria-checked", "aria-selected", "aria-current", "aria-label", "open", "hidden", "data-open", "data-mode"] });
  const y = scrollY;
  armed = true;
  await f();
  for (let i = 0; i < 12 && !seen; i++) await new Promise((r) => setTimeout(r, 50));
  mo.disconnect();
  return seen || Math.abs(scrollY - y) > 4;
}
/** Makes sure the visitor can see what is about to be used: its window comes forward, the page scrolls to it, and what
 *  still covers it steps aside (on a phone it closes). False: still hidden. */
async function bring(el: Element, kit: Kit): Promise<boolean> {
  const w = el.closest<HTMLElement>("[data-win]");
  if (w) { if (!spotOf(el)) raise(w); el.scrollIntoView({ block: "nearest", behavior: "auto" }); }
  await scrolled();
  if (spotOf(el) || (await reveal(el))) return true;
  const phone = innerWidth <= 640;
  for (const w of windows()) {
    if (w.el.contains(el)) continue;
    // on a phone every sheet covers the page; elsewhere the window moves to the side the control isn't on
    if (phone) await kit.tool("arrange_window", { window: w.name, action: "close" });
    else if (w.name === "chat") kit.aside(away(el));
    else place(w.el, away(el), "medium");
    await new Promise((f) => setTimeout(f, 150));
    if (await reveal(el)) return true;
  }
  return spotOf(el) !== null;
}
/** Scrolls so several things on the page are in view at once when they fit, and moves the chat off them. */
async function together(els: Element[]) {
  const free = els.filter((e) => !e.closest("[data-win], .agent, .ly-head"));
  await makeRoom(free);
  if (free.length < 2 || free.every((e) => spotOf(e))) return;
  const r = free.map((e) => e.getBoundingClientRect()), top = Math.min(...r.map((x) => x.top)), bottom = Math.max(...r.map((x) => x.bottom));
  if (bottom - top > innerHeight - 160) return;
  window.scrollBy({ top: (top + bottom - innerHeight) / 2, behavior: "auto" });
  await makeRoom(free);
}
/** The side of the screen `el` isn't on. */
const away = (el: Element) => { const r = el.getBoundingClientRect(); return r.left + r.width / 2 > innerWidth / 2 ? "left" as const : "right" as const; };
let wheelAt = 0;
/** Never fights the visitor for the page: waits (at most 3 s) until they stop scrolling. */
async function scrolled() { for (let i = 0; i < 30 && performance.now() - wheelAt < 400; i++) await new Promise((r) => setTimeout(r, 100)); }

/** Sets a slider to `to` percent, the way its own keyboard or value works. */
async function setSlider(el: Element, to: number) {
  const now = () => { const v = el instanceof HTMLInputElement ? [+el.value, +(el.min || 0), +(el.max || 100)] : ["now", "min", "max"].map((k) => Number(el.getAttribute(`aria-value${k}`))); return v[2] > v[1] ? (v[0] - v[1]) / (v[2] - v[1]) : 0; };
  const from = now(), want = to / 100;
  const key = (k: string) => el.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true }));
  if (el instanceof HTMLInputElement) {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!, lo = +(el.min || 0), hi = +(el.max || 100);
    const put = (v: number) => { set.call(el, String(lo + (hi - lo) * v)); el.dispatchEvent(new Event("input", { bubbles: true })); };
    await slide(el, now, (k) => put(from + (want - from) * k));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  } else {
    // a custom slider (a deck knob) only takes keys: step towards the target, reading back what it says
    if (want === 0 || want === 1) await slide(el, now, (k) => { if (k === 1) key(want ? "End" : "Home"); });
    else {
      await slide(el, now, () => {});
      for (let i = 0; i < 110 && Math.abs(now() - want) > 0.012; i++) { const d = Math.sign(want - now()); key(d > 0 ? "ArrowUp" : "ArrowDown"); await new Promise((r) => setTimeout(r, 8)); if (Math.sign(want - now()) === -d) break; }
    }
  }
  await new Promise((r) => setTimeout(r, 40));
  return { now: Math.round(now() * 100), from: Math.round(from * 100) };
}

/** Taking it back failed, so "undo" must not say it worked. */
const lost = (): never => { throw new Error("no way back"); };
/** Presses a control again and checks it is back to what it said and was set to (a "Copied" button isn't). */
async function pressBack(el: HTMLElement, was: { label: string; state?: string }) {
  if (!el.isConnected) lost();
  el.click();
  for (let i = 0; i < 10; i++) { await new Promise((r) => setTimeout(r, 50)); const is = readOf(el); if (is.label === was.label && is.state === was.state) return; }
  lost();
}

/** Runs one step. Resolves to "Done: …" or "Rejected: …"; throws Halt when the visitor stopped it. `early` hands back a
 *  result before a wait for the visitor, so the voice isn't left hanging. */
async function exec(s: Step, kit: Kit, early: (text: string) => void): Promise<string> {
  const target = "ref" in s ? resolve(s.ref) : null;
  if ("ref" in s && !target) return no(`${s.ref} isn't on the page right now`);
  const el = target?.el, c = target?.c;
  if (el) await bring(el, kit);
  for (let i = 0; el && (el as HTMLButtonElement).disabled && i < 20; i++) await new Promise((r) => setTimeout(r, 50)); // a button may wake once its form is filled
  if (el && (el as HTMLButtonElement).disabled) return no(`"${c!.label}" can't be used right now`);
  switch (s.do) {
    case "click": {
      if (c!.theirs) return theirTurn(el!, c!, `This one is yours: press "${c!.label}" when you're ready.`, early);
      const was = readOf(el!), before = chosen(), toy = el!.closest(".play-body") ? keepNow() : null;
      const moved = await changes(() => press(el!, () => { markActing(); (el as HTMLElement).click(); }));
      const is = readOf(el!), off = is.state === "selected" && was.state !== "selected" ? before.filter((x) => x.isConnected && readOf(x).state !== "selected") : [];
      // a tab or option is taken back by choosing the one before it; a button that turned into its opposite (Play to
      // Pause, open to closed) by pressing it again
      if (off.length === 1) past.add(() => (off[0] as HTMLElement).click());
      else if (moved && toy && el!.isConnected) past.add(toy); // a preset, a layer: the toy knows how it was set
      else if (is.state !== "selected" && el!.isConnected && (is.label !== was.label || is.state !== was.state)) past.add(() => pressBack(el as HTMLElement, was));
      else if (moved) past.stuck();
      return moved ? ok(`pressed "${c!.label}"`) : `Done: pressed "${c!.label}", but nothing on the page visibly changed.`;
    }
    case "set": {
      if (c!.theirs) return theirTurn(el!, c!, `This one is yours: "${c!.label}".`, early);
      if (c!.role === "slider") {
        if (!/^\d+$/.test(s.to)) return no(`"${c!.label}" takes a number from 0 to 100`);
        const r = await setSlider(el!, Number(s.to));
        if (r.now !== r.from) past.add(() => (el!.isConnected ? setSlider(el!, r.from) : lost()));
        if (Math.abs(r.now - Number(s.to)) > 4) return no(`"${c!.label}" stopped at ${r.now}%`);
        return ok(`set "${c!.label}" to ${r.now}%`);
      }
      if (c!.state === s.to) return ok(`"${c!.label}" is already ${s.to}`);
      if (c!.role !== "switch" && !c!.state) return no(`"${c!.label}" can't be turned ${s.to}`);
      await press(el!, () => (el as HTMLElement).click());
      for (let i = 0; i < 10 && resolve(s.ref)?.c.state !== s.to; i++) await new Promise((r) => setTimeout(r, 50));
      if (resolve(s.ref)?.c.state !== s.to) return no(`"${c!.label}" didn't turn ${s.to}`);
      past.add(() => pressBack(el as HTMLElement, { label: c!.label, state: c!.state }));
      return ok(`turned "${c!.label}" ${s.to}`);
    }
    case "type": {
      if (c!.role !== "field" || c!.theirs || !(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)) return no(`"${c!.label}" can't be typed into`);
      if (el.value && document.activeElement === el) return no("the visitor is typing there");
      const was = el.value;
      await typeInto(el, s.text);
      past.add(() => (el.isConnected ? typeInto(el, was) : lost()));
      return el.value.length >= Math.min(s.text.length, 1) ? ok(`typed into "${c!.label}"`) : no(`"${c!.label}" didn't take the text`);
    }
    case "wait": return theirTurn(el!, c!, s.note, early);
    case "dock": return kit.tool("arrange_window", { window: "chat", action: "dock" });
    case "open": return s.what === "project" ? kit.tool("open_project", { slug: s.id! }) : s.what === "resume" ? kit.tool("open_resume", {}) : s.what === "play" && s.id ? kit.tool("open_toy", { id: s.id }) : kit.tool("arrange_window", { window: s.what, action: "open" });
    case "close": return kit.tool("arrange_window", { window: s.win, action: "close" });
    case "place": return kit.tool("arrange_window", { window: s.win, action: "move", spot: s.spot, ...(s.size ? { size: s.size } : {}) });
    case "go": return kit.tool("show_section", { id: s.id });
    case "look": return kit.tool("switch_design", { id: s.id });
    case "scroll": {
      const y = scrollY, h = innerHeight * 0.8, top = s.to === "top" ? 0 : s.to === "bottom" ? document.documentElement.scrollHeight : y + (s.to === "down" ? h : -h);
      window.scrollTo({ top, behavior: calm() ? "auto" : "smooth" });
      await new Promise((r) => setTimeout(r, 350));
      await makeRoom(document.elementFromPoint(innerWidth / 2, innerHeight / 3)?.closest("section") ?? null);
      if (Math.abs(scrollY - y) > 2) past.add(() => scrollTo({ top: y }));
      return Math.abs(scrollY - y) > 2 ? ok(`scrolled ${s.to === "top" || s.to === "bottom" ? `to the ${s.to}` : s.to}`) : `Done: the page is already at the ${s.to === "up" || s.to === "top" ? "top" : "bottom"}.`;
    }
    case "point": {
      // one of each label (a page often repeats its contact links), the one in view winning
      const all = s.refs.map(resolve).filter((x) => !!x).sort((a, b) => Number(!spotOf(a.el)) - Number(!spotOf(b.el)));
      const got = all.filter((x, i) => all.findIndex((y) => y.c.label === x.c.label) === i);
      if (!got.length) return no("that isn't on the page right now");
      if (!(await bring(got[0].el, kit))) return no(`"${got[0].c.label}" is hidden right now`);
      await together(got.map((g) => g.el));
      const seen = got.filter((g) => spotOf(g.el)), names = (l: typeof got) => l.map((g) => `"${g.c.label}"`).join(", ");
      clearMarks?.();
      linger(await encircleAll(seen.map((g) => g.el)), seen.map((g) => g.el));
      return ok(`pointed out ${names(seen)} with an outline${seen.length < got.length ? `; ${names(got.filter((g) => !seen.includes(g)))} didn't fit in view with them` : ""}`);
    }
    case "mark": {
      const r = findText(s.text);
      if (!r) return no("those words aren't on the page right now");
      const at = r.startContainer.parentElement;
      if (at?.ownerDocument === document) { await bring(at, kit); await makeRoom(at); }
      else if (at) { // the resume's own page: only that scrolls (scrollIntoView would move the site too)
        const w = at.ownerDocument.defaultView!, q = r.getBoundingClientRect();
        if (q.top < 0 || q.bottom > w.innerHeight) w.scrollBy({ top: (q.top + q.bottom - w.innerHeight) / 2, behavior: "auto" });
      }
      const drop = await highlight(r), before = clearMarks;
      clearMarks = null;
      linger(() => { drop(); before?.(); }, []);
      return ok(`highlighted "${s.text.slice(0, 80)}"`);
    }
    case "cannot": return no(s.why);
    default: return "";
  }
}
/** Waits (at most 4 s) for what just opened to draw itself: its controls, and the resume's own page. */
async function drawn() {
  await new Promise((r) => setTimeout(r, 250));
  const busy = () => [...document.querySelectorAll<HTMLElement>("[data-win]")].some((w) => w.dataset.win !== "chat" && (!!w.querySelector('[aria-busy="true"], [data-loading]')));
  for (let i = 0; i < 75 && busy(); i++) await new Promise((r) => setTimeout(r, 50));
}
/** Highlights stay until the visitor uses what they point at, asks for something else, or ~9 seconds pass. */
function linger(drop: () => void, els: Element[]) {
  const c = new AbortController(), end = () => { clearTimeout(t); c.abort(); if (clearMarks === end) clearMarks = null; drop(); };
  const t = setTimeout(end, 9000);
  els.forEach((e) => e.addEventListener("click", end, { signal: c.signal, once: true }));
  clearMarks = end;
}
/** Waits beside a control only the visitor may use, until they use it (or fill it in). */
async function theirTurn(el: Element, c: Control, note: string, early: (text: string) => void): Promise<string> {
  early(`Waiting for the visitor: "${c.label}" is theirs to ${c.role === "field" ? "fill in" : "press"}, and a note on the page says so. Nothing was sent. Tell them.`);
  const did = await yourTurn(el, note, (done, signal) => {
    if (c.role !== "field") { el.addEventListener("click", done, { signal }); return; }
    const f = el as HTMLInputElement;
    f.focus({ preventScroll: true });
    let t: ReturnType<typeof setTimeout> | undefined;
    f.addEventListener("input", () => { clearTimeout(t); if (f.value.trim() && f.checkValidity()) t = setTimeout(done, 1200); }, { signal });
    f.addEventListener("keydown", (e) => { if (e.key === "Enter" && f.value.trim() && f.checkValidity()) { e.preventDefault(); done(); } }, { signal });
  });
  if (!did) throw new Halt("the visitor said not now");
  return ok(`the visitor ${c.role === "field" ? `filled in "${c.label}"` : `pressed "${c.label}"`} themselves`);
}

/** No plan came: the planner is down, refused, or broke off. */
class NoPlan extends Halt {}

/** Streams a plan for `goal` from the planner, one step at a time. */
async function* plan(goal: string, done: string[], signal: AbortSignal): AsyncGenerator<Step> {
  await swept();
  const lost = (e: unknown): never => { throw signal.aborted ? e : new NoPlan("the planner didn't answer"); };
  const res = await fetch("/api/wingsuit", { method: "POST", signal, headers: { "Content-Type": "application/json", ...adminHeaders() }, body: JSON.stringify({ goal, controls: mapText(scan()), scene: scene(), done, ...(wantsWords(goal) ? { words: pageWords() } : {}) }) }).catch(lost);
  if (!res.ok || !res.body) throw new NoPlan(res.status === 429 ? "too many requests in the last hour" : "the planner didn't answer");
  const reader = res.body.getReader(), dec = new TextDecoder();
  let buf = "";
  for (;;) {
    const { done: end, value } = await reader.read().catch(lost);
    buf += end ? "\n" : dec.decode(value, { stream: true });
    const t = takeLines(buf);
    buf = t.rest;
    for (const l of t.lines) { const s = parseStep(l); if (s) yield s; }
    if (end) return;
  }
}

/** A plan fetched before it is wanted (voice: while GPT-Live is still deciding). Using it costs no waiting; dropping it
 *  costs nothing but the request. */
let ahead: { goal: string; at: number; steps: Step[]; more: Promise<void>; ctl: AbortController; error?: unknown } | null = null;
export function planAhead(goal: string) {
  if (ahead?.goal === goal) return;
  ahead?.ctl.abort();
  const ctl = new AbortController(), me: NonNullable<typeof ahead> = { goal, at: performance.now(), steps: [], ctl, more: Promise.resolve() };
  me.more = (async () => { try { for await (const s of plan(goal, [], ctl.signal)) me.steps.push(s); } catch (e) { me.error = e; } })();
  ahead = me;
}
/** Whether the plan fetched for `goal` has something to do on the page. */
export const planned = (goal: string): boolean => { const f = ahead?.goal === goal.trim() ? ahead.steps[0] : undefined; return !!f && f.do !== "none" && f.do !== "cannot"; };
async function* prepared(a: NonNullable<typeof ahead>): AsyncGenerator<Step> {
  let i = 0, over = false;
  void a.more.then(() => { over = true; });
  for (;;) {
    if (i < a.steps.length) { yield a.steps[i++]; continue; }
    if (over) { if (a.error) throw a.error; return; }
    await new Promise((r) => setTimeout(r, 15));
  }
}

/** The visitor took over: a press or key of theirs in the window (or section) being worked in. Their own turn is theirs. */
function watch(): () => void {
  const c = new AbortController(), o = { capture: true, signal: c.signal } as const;
  const theirs = (e: Event) => { if (!e.isTrusted || waiting() || !(e.target instanceof Element)) return; const t = e.target, home = (x: Element) => x.closest("[data-win]") ?? x; if (inUse().some((el) => home(el).contains(t))) halt("the visitor took over"); };
  document.addEventListener("pointerdown", theirs, o);
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !waiting()) { e.preventDefault(); halt("the visitor stopped it"); turn++; } else theirs(e); }, o);
  addEventListener("wheel", (e) => { if (e.isTrusted) wheelAt = performance.now(); }, { capture: true, passive: true, signal: c.signal });
  return () => c.abort();
}

let asked: { goal: string; text: string } | null = null; // the last thing left to the visitor, and what was answered
let flights = 0; // requests being carried out (or waiting for the visitor)
/** Nothing is being carried out. */
export const idle = () => flights === 0;
onStop(() => { const on = flights > 0; stopFlying(); return on; });
/** Stops whatever Wingsuit is doing. */
export function stopFlying(why = "the visitor stopped it") { turn++; ahead?.ctl.abort(); ahead = null; clearMarks?.(); halt(why); }

/** The step a plain command means, without a model; null when it needs one. */
export const quickStep = (text: string): Reflex | null => lent && reflex(text, { ...lent.known(), controls: scan(), windows: windows().map((w) => w.name) });

/** Whether typed text is something to do on this page rather than a question for the chat. */
export const forThePage = (text: string): boolean => !wantsWalk(text) && (isCommand(text) || namesControl(text, scan()));

/** Carries out `goal`. `quick` skips the planner with a reflex's step, or a few known ones. Resolves when it is done, stopped, or waiting for
 *  the visitor (then the rest goes on by itself once they have done their part). */
export function fly(goal: string, quick?: Step | Step[]): Promise<Outcome> {
  const kit = lent;
  if (!kit) return Promise.resolve({ text: "Rejected: the page isn't ready yet." });
  // the same request again while its note is still up: the visitor has already been asked
  if (asked?.goal === goal && waiting()) return Promise.resolve({ text: asked.text });
  const me = ++turn;
  halt("a newer request replaced it");
  clearMarks?.();
  return new Promise((answer) => {
    let told = false;
    // while it waits for the visitor, whatever else RAG does is a request of its own to "undo"
    const early = (text: string) => { asked = { goal, text }; past.next(); if (told) return; told = true; answer({ text: [...did, text].join("\n") }); };
    const did: string[] = [];
    void (async () => {
      const unwatch = watch(), ctl = new AbortController();
      flights++;
      setBusy(true);
      let none = false, failed = false, missed = -1; // the refused step being tried again, dropped from the report once that works
      const once = new Set<string>(); // what already worked: a re-plan must not open and close the same thing again
      try {
        for (let round = 0, n = 0; round < 4 && n < MAX_STEPS; round++) {
          const a = ahead && ahead.goal === goal && performance.now() - ahead.at < 20_000 ? ahead : null;
          ahead = null;
          let more = false, got = 0;
          for await (const s of quick ? [quick].flat() : round === 0 && a ? prepared(a) : plan(goal, did, ctl.signal)) {
            if (me !== turn) throw new Halt("a newer request replaced it");
            got++;
            if (s.do === "done") break;
            if (s.do === "none") { none = !did.length; if (!none) did.push(no("the rest of that couldn't be done on the page")); break; }
            if (s.do === "again") { more = round < 3; break; }
            if (++n > MAX_STEPS) break;
            const key = ["open", "close", "place", "go", "look"].includes(s.do) ? JSON.stringify(s) : "";
            if (key && once.has(key)) continue;
            const r = await exec(s, kit, early);
            did.push(r);
            if (!refused(r)) { if (key) once.add(key); if (missed >= 0) { did.splice(missed, 1); missed = -1; } }
            if (s.do === "open") keepSeen(s.what === "play" ? "play" : s.what);
            if (!refused(r)) continue;
            // the page wasn't as planned: look once more, unless the step itself said it can't be done
            more = !quick && s.do !== "cannot" && round < 1;
            if (more) missed = did.length - 1;
            break;
          }
          if (!got && !round) throw new NoPlan("the planner didn't answer");
          if (!got) did.push(no("the rest of that couldn't be done on the page"));
          if (!more) break;
          await drawn();
        }
      } catch (e) {
        if (e instanceof NoPlan && !did.length) { failed = true; did.push(no(e.message)); }
        else if (e instanceof Halt) did.push(`Stopped: ${e.message}.`);
        else if (!(e instanceof DOMException && e.name === "AbortError")) { console.error("[wingsuit]", e); did.push("Rejected: that failed on the page."); }
      } finally {
        ctl.abort(); unwatch(); flights--;
        if (me === turn) { setBusy(false); goHome(); }
      }
      await swept();
      const text = did.join("\n") || (none ? "" : "Rejected: nothing on the page matched that request.");
      if (!told) { told = true; answer({ none, failed, text: `${text}${none ? "" : `\nOn screen now: ${scene()}`}` }); }
      else if (did.length) kit.row("Wingsuit", goal.slice(0, 60), did.at(-1)!.replace(/^(Done|Rejected): /, ""));
    })();
  });
}
