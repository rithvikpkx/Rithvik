import { hideClone, press, rest, typeInto, wingOn } from "../wingsuit/flight";
import { calm } from "./visible";
import { onStop, stopEra } from "./stop";

/** Shows the agent's own tools on the page with Wingsuit's clone (../wingsuit/flight): it flies to the control that does
 *  the action, clicks it, and the action runs; an email draft is typed into the composer. Actions queue, one at a time.
 *  An action with no control in sight (or reduced motion, or Wingsuit off) just runs. */

/** Reduced motion or performance mode (./visible); the walks read it from here. */
export { calm };
let queue: Promise<unknown> = Promise.resolve();
let lined = 0; // actions running or waiting
onStop(() => lined > 0);
/** Runs `job` after the ones before it; a halted or failed show never blocks the next. */
const inLine = (job: () => Promise<void>): Promise<void> => {
  const mine = stopEra();
  lined++;
  const r = queue.then(() => (mine === stopEra() ? job() : undefined)).catch(() => { /* the caller checks the page for what really happened */ }).finally(() => { lined--; });
  queue = r;
  return r;
};

/** The first match that can be seen or scrolled to. */
function find(...sels: string[]): Element | null {
  for (const s of sels) for (const e of document.querySelectorAll(s)) if (e.checkVisibility({ visibilityProperty: true }) && !e.closest("[aria-hidden='true'], [inert]")) return e;
  return null;
}
/** The control a visitor would use for each action; null when none is on the page (the action then runs unshown). */
function targetFor(name: string, a: Record<string, string>): Element | null {
  const id = CSS.escape(a.slug ?? a.id ?? "");
  switch (name) {
    case "open_project": return find(`.wk-item[data-case="${id}"]`, `[data-case="${id}"]`);
    case "show_section": return find(`.ly-nav a[href="#${id}"]`);
    case "open_resume": return find(".pt-resume", "[data-resume]");
    case "draft_email": return find(".pt-email", "[data-compose]");
    case "start_game": return find(`#play-tab-${id}`, `[data-play="${id}"]`, '.ly-nav a[href="#play"]');
    case "switch_design": return find(".sw-puck", ".theme-dial-aside button");
    case "arrange_window": return a.action === "close" ? find(`[data-win="${CSS.escape(a.window ?? "")}"] .win-actions [aria-label="Close"]`) : null;
    case "open_recruiter_mode": return find(".ly-recruit");
    case "exit_recruiter_mode": return find(".rt-brand", ".rt-full");
    default: return null;
  }
}
/** Waits up to ~1.5 s for an element to appear (a window that is opening). */
async function appear(sel: string): Promise<Element | null> {
  for (let i = 0; i < 30; i++) { const e = document.querySelector(sel); if (e) return e; await new Promise((r) => setTimeout(r, 50)); }
  return null;
}

/** Acts out one action, then runs it (`go`); resolves once it has run. `draft` is typed into the open composer. `alive`
 *  false (a tour stopped or skipped on mid-flight) drops the action. */
export function performAsync(name: string, a: Record<string, string>, go: () => void, draft?: { open: () => void; subject: string; body: string }, alive: () => boolean = () => true): Promise<void> {
  return inLine(async () => {
    const mine = stopEra(), live = () => alive() && mine === stopEra();
    if (!live()) return;
    const run = draft ? draft.open : go, t = wingOn() ? targetFor(name, a) : null;
    if (t) await press(t, run, live); else run();
    if (!draft || !live()) return;
    const subject = (await appear("#cmp-subj")) as HTMLInputElement | null, body = document.querySelector<HTMLTextAreaElement>("#cmp-body");
    if (!subject || !body || !live()) return;
    await typeInto(subject, draft.subject);
    if (live()) await typeInto(body, draft.body);
  });
}
/** Points the clone at `target` without a click (a tour showing part of RAG's own UI); `beside` as in flight's rest. */
export const pointAsync = (target: Element, alive: () => boolean = () => true, beside = false): Promise<void> => inLine(async () => { if (alive() && !calm()) await rest(target, beside); });
/** Sends the clone home now (a tour stopped). */
export const hideCursor = () => hideClone();
