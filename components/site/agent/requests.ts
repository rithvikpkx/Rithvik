import { isCommand } from "@/lib/wingsuit/reflex";
import { readAsk, showsMore, type Ask, type Last, type Undone } from "@/lib/wingsuit/request";
import { fly, forThePage, past, planAhead, quickStep, stopFlying, type Outcome } from "../wingsuit/run";
import { goHome } from "../wingsuit/flight";
import { liveActive, think } from "./live";
import { stopAll } from "./stop";
import { walkPlaying } from "./walk";

/** Every request to do something on the page goes through here, typed or spoken: one reading of the words, one memory of
 *  the last request (so a correction works from either side) and one undo. The rules are in lib/wingsuit/request.ts. */

let last: Last | null = null;
/** Reads what the visitor typed or said (or the goal a model wrote from it). */
export const read = (text: string): Ask => readAsk(text, { last, now: Date.now(), quick: quickStep(text), command: forThePage(text) });
/** Notes a request that was carried out. A correction stays about the request it corrected. */
export const carried = (q: string) => { last = { q: read(q).about ?? q.trim(), at: Date.now() }; };
/** The chat took over: a complaint now is about its answer, not about an earlier request. */
export const forgetLast = () => { last = null; };

const UNDO: Record<Undone, string> = { done: "Done: undone", partly: "Done: undone, apart from what can't be taken back", cant: "Rejected: that one can't be undone", nothing: "Rejected: there is nothing to undo" };

/** Carries out a request: stops, undoes, or hands it to Wingsuit. */
export async function carryOut(a: Ask): Promise<Outcome> {
  if (a.quick?.do === "stop") return { text: stopAll() ? "Done: stopped" : "Done: nothing was running" };
  if (a.quick?.do === "undo") { stopFlying(); const text = UNDO[await past.undo()]; goHome(); return { text }; }
  const o = await fly(a.goal, a.quick ?? undefined);
  if (!o.none && !o.failed) carried(a.text);
  return o;
}

/** While the visitor is still speaking: fetches the plan their words will need, if they need one. */
export function prepare(heard: string) {
  if (!isCommand(heard) && !last) return;
  const a = read(heard);
  if (!a.quick && (a.about || isCommand(heard))) planAhead(a.goal);
}

const clip = (s: string, n: number) => { const t = s.replace(/\s+/g, " ").trim(); return t.length > n ? `${t.slice(0, n)}…` : t; };
/** Tells a running voice session what was typed and answered in the chat, so both know the same conversation. */
export function tellVoice(q: string, a: string) {
  if (liveActive()) think("typed", `The visitor typed in the chat: "${clip(q, 300)}". The chat has answered on screen: "${clip(a, 700)}". You know this now; don't read it out or answer it again.`);
}

/** Whether a tool would change the page under a walk that is showing things by itself. Stopping or undoing never does. */
export const walkBusy = (name: string, a: Record<string, unknown>): boolean => {
  if (!walkPlaying()) return false;
  const quick = name === "use_site" ? read(String(a.goal ?? "")).quick?.do : null;
  return name === "use_site" ? quick !== "stop" && quick !== "undo" : showsMore(name, a);
};
