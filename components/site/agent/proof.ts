import { findProof } from "@/lib/agent/proof";
import { neverGlow } from "@/lib/agent/resume-walk";
import type { Step } from "@/lib/wingsuit/steps";
import { leafBlocks } from "../overlays/resumeGlow";
import { place, windowEl } from "../windows/stack";
import { fly, idle } from "../wingsuit/run";
import { findText, share } from "../wingsuit/scan";
import { wingOn } from "../wingsuit/flight";
import { stepAside } from "./room";
import type { Cited } from "./types";
import { until, walkRunning } from "./walk";

/** Shows what an answer rests on: the exact lines of the resume and the page, quoted under the answer. One that is
 *  already on screen is highlighted there; the page never moves by itself, a click goes to the line. */

const SECTIONS = "#experience, #education, #work, #about";
type Line = { text: string; label: string; anchor?: string; el?: HTMLElement };
const said = (el: Element) => (el.textContent ?? "").replace(/\s+/g, " ").trim();

let resume: Promise<void> | null = null, resumeLines: Line[] = [];
/** Fetches the resume's lines once, when the chat opens. Phone numbers, graduation dates and the GPA are never quoted. */
export function loadResume(): Promise<void> {
  return (resume ??= fetch("/resume.html").then(async (r) => {
    if (!r.ok) return;
    const text = leafBlocks(new DOMParser().parseFromString(await r.text(), "text/html").body).map(said), hide = neverGlow(text);
    resumeLines = text.filter((_, i) => !hide[i]).map((t) => ({ text: t, label: "Resume" }));
  }).catch(() => { resume = null; })); // offline: tried again the next time it opens
}

/** Whether they are here yet. */
export const resumeReady = () => resumeLines.length > 0;

/** The page's own lines a visitor can read, each with the record it belongs to. */
function pageLines(): Line[] {
  return [...document.querySelectorAll<HTMLElement>(SECTIONS)].flatMap((s) => leafBlocks(s).filter((el) => !el.closest("[aria-hidden='true'], .agent, [data-win]") && el.checkVisibility({ visibilityProperty: true })).map((el) => ({
    text: said(el), el, label: s.querySelector("h2")?.textContent?.trim() || s.id, anchor: el.closest("[id^='project-'], [id^='experience-']:not(h2)")?.id ?? s.id,
  })));
}

/** The footnotes of a finished answer: the records it cites, then the lines that say the same. `still`: RAG did nothing
 *  on the page this turn, so a line in view may be highlighted. */
export function prove(answer: string, cited: Cited[], still: boolean): Cited[] {
  const lines = [...pageLines(), ...resumeLines], open = !!windowEl("resume");
  const found = findProof(answer, lines.map((l) => l.text), (i) => (!!lines[i].el === open ? 1 : 1.15)).map((i) => lines[i]);
  const seen = found.filter((l) => l.el && share(l.el) > 0.9);
  if (seen.length && still && wingOn() && !walkRunning() && idle()) void fly("show the proof", seen.map((l): Step => ({ do: "mark", text: l.text })));
  const out = cited.map((c) => ({ ...c }));
  for (const l of found) {
    const note = out.find((c) => c.anchor && c.anchor === l.anchor && !c.quote);
    if (note) note.quote = l.text;
    else out.push({ label: out.find((c) => c.anchor === l.anchor)?.label ?? l.label, ...(l.anchor ? { anchor: l.anchor } : {}), quote: l.text });
  }
  return out;
}

/** Goes to a quoted line and highlights it. A resume line opens the resume first, straight away: sending the clone to the
 *  Resume button would scroll the page off what the visitor is reading. False when it can't be shown. */
export async function showProof(c: Cited, openResume: () => void): Promise<boolean> {
  const text = c.quote ?? "";
  if (!c.anchor && !windowEl("resume")) {
    openResume();
    const wait = new AbortController().signal, win = await until(() => windowEl("resume"), 3000, wait);
    if (win) { // side by side, so the quotes stay readable
      stepAside(win);
      const chat = document.querySelector<HTMLElement>('.agent[data-detached="true"]')?.getBoundingClientRect();
      place(win, chat && chat.left + chat.width / 2 < innerWidth / 2 ? "right" : "left");
    }
    await until(() => findText(text), 5000, wait);
  }
  const o = await fly("show the proof", { do: "mark", text });
  return !o.failed && !/^(?:Rejected|Stopped)/m.test(o.text);
}
