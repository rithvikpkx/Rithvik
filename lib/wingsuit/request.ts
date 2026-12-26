/** The rules for what a visitor asks for, the same whether they type it or say it. What they said last and what can be
 *  taken back live with the page (components/site/agent/requests.ts). Pure so node:test can load it. */
import { isCorrection, type Reflex } from "./reflex.ts";

/** The last request carried out on the page, by whoever asked it. */
export type Last = { q: string; at: number };
/** One request, read: `goal` goes to the planner, `quick` is the step it plainly means, `about` the earlier request it
 *  corrects, `page` whether it is something to do on the page at all. */
export type Ask = { text: string; goal: string; quick: Reflex | null; about?: string; page: boolean };

/** A complaint this long after a request is still about it. */
const ABOUT_MS = 90_000;

/** Reads `text`. A correction ("you didn't pick the song") carries the request it is about, or the planner couldn't know. */
export function readAsk(text: string, o: { last: Last | null; now: number; quick: Reflex | null; command: boolean }): Ask {
  const t = text.trim(), about = !o.quick && o.last && o.now - o.last.at < ABOUT_MS && isCorrection(t) ? o.last.q : undefined;
  return { text: t, goal: about ? `${t} (they are correcting this earlier request: "${about}")` : t, quick: o.quick, about, page: !!o.quick || !!about || o.command };
}

const NODS = new Set("yes yeah yep yup ok okay sure thanks thank you great cool nice please uh um hm hmm mhm right good perfect awesome alright wow oh ah got it rag".split(" "));
/** Whether the visitor said something new, or only nodded along ("okay, thanks"). */
export const saidMore = (words: string): boolean => words.toLowerCase().split(/[^\p{L}\p{N}']+/u).some((w) => w && !NODS.has(w));

/** Tools that change what is on screen. */
const PAGE_TOOLS = new Set(["open_project", "show_section", "open_resume", "start_game", "switch_design", "arrange_window", "operate", "use_site", "draft_email", "show_each", "show_resume", "show_code", "start_tour"]);
export const changesPage = (name: string): boolean => PAGE_TOOLS.has(name);
/** Tools that show one more thing: never on top of a walk that is showing things itself. */
export const showsMore = (name: string, a: Record<string, unknown>): boolean =>
  name === "switch_design" || name === "open_project" || name === "show_section" || (name === "operate" && a.target === "case" && (a.action === "next" || a.action === "prev"));

/** How an "undo" went: `partly` and `cant` when the request also (or only) did something with no way back. */
export type Undone = "done" | "partly" | "cant" | "nothing";
type Group = { back: (() => unknown)[]; stuck: boolean };
const KEEP = 10;

/** What can be taken back, newest request last. While a request is open its changes form one entry; anything done outside
 *  one is an entry of its own. */
export function undoHistory() {
  const past: Group[] = [];
  let open: Group | null = null;
  const start = (): Group => { const g = { back: [], stuck: false }; past.push(g); if (past.length > KEEP) past.shift(); return g; };
  return {
    /** Opens an entry for a request; the result closes it. */
    begin(): () => void { const g = open = start(); return () => { if (open === g) open = null; }; },
    /** Notes how to take back the change just made. A function that finds it already taken back gives false. */
    add(f: () => unknown) { (open ?? start()).back.push(f); },
    /** Notes a change that can't be taken back, so "undo" says so instead of reaching past it. */
    stuck() { (open ?? start()).stuck = true; },
    /** Takes back the newest request, its last change first, each finished before the next (a slider needs its window
     *  open to slide back). One that fails counts as having no way back. */
    async undo(): Promise<Undone> {
      open = null;
      for (let g = past.pop(); g; g = past.pop()) {
        let did = false;
        for (const f of g.back.reverse()) try { if ((await f()) !== false) did = true; } catch { g.stuck = true; }
        if (did || g.stuck) return !g.stuck ? "done" : did ? "partly" : "cant";
      }
      return "nothing";
    },
    clear() { past.length = 0; open = null; },
  };
}
