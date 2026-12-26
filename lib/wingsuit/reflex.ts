/** Wingsuit's reflex: plain, reversible commands that need no model ("open the resume", "scroll down", "press play").
 *  It acts only when the whole sentence is one command and names exactly one thing; anything else (several requests, a
 *  negation, a question, a name it isn't sure of) is left to the planner or the chat. Pure so node:test can load it. */
import { besidesStop, stopIn } from "./stop.ts";
import type { Control } from "./map.ts";
import type { Step } from "./steps.ts";

type Named = { id: string; name: string };
export type Known = { controls: Control[]; projects: Named[]; looks: Named[]; toys: Named[]; windows: string[] };
export type Reflex = Step | { do: "stop" } | { do: "undo" };

const POLITE = /^(?:(?:hey|hi|ok|okay|so|now|and|rag|please|just|actually|could you|can you|would you|will you|i want you to|i'd like you to|i want to|let's|lets|go ahead and)[\s,]+)+/;
/** Lower case, politeness and end punctuation off. */
const plain = (s: string) => s.toLowerCase().replace(/[’]/g, "'").replace(/é/g, "e").replace(/[.!?]+$/, "").replace(/\s+/g, " ").trim().replace(POLITE, "").replace(/[\s,]+(?:please|for me|now|real quick|thanks|thank you)$/g, "").trim();
const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "");
const one = <T,>(list: T[]): T | null => (list.length === 1 ? list[0] : null);

const VERBS = "open|close|show|hide|go|scroll|jump|take me|click|press|tap|hit|push|play|pause|start|restart|turn|set|change|switch|try|use|move|put|place|resize|make (?:it|this|that|the|his)|maximi[sz]e|minimi[sz]e|flip|select|pick|choose|highlight|point|bring|pull up|fill|type|raise|lower|mute|unmute|zoom|expand|collapse|toggle|undo|stop|dismiss|dock";
const HOWTO = /^(?:how (?:do|can|would) (?:i|you)|how to|where (?:is|are|do i|can i)|which button)\b/;
/** Whether typed text asks for something to be done (or found) on the page, so it is worth a plan before the chat. */
/** Requests about words on the page: the planner then gets the words too. */
export const wantsWords = (text: string): boolean => /\b(?:highlight|underline|mark|circle|quote|show me where|find where|point (?:out|to|at)|which (?:line|part|bullet)|show\b.+\b(?:on|in) (?:(?:the|his) )?(?:resume|cv))\b/i.test(text);
/** Whether they want to be walked through something, or shown several things one by one: the chat's own walks do that,
 *  each step waiting for its line, never a plan of quick steps. */
export const wantsWalk = (text: string): boolean => /\b(?:tour|walk ?through|walk me|walk us|one by one|one at a time|one after (?:the )?(?:other|another)|show me everything)\b|\b(?:go|click|flip|run|cycle) through\b|\bshow me how\b.*\b(?:works?|built|made)\b|\b(?:show|see|explain|read)\b.*\b(?:source|code)\b(?! window)|\b(?:show|see|open)\b.*\b(?:all|each|every)\b.*\b(?:themes?|designs?|looks?|styles?|projects?|roles?|jobs?|experiences?)\b/i.test(text);
/** What a short typed line means to a running walk ("next", "keep going"), as tour_control names it; null otherwise. */
export function walkWord(text: string): "pause" | "resume" | "next" | "back" | null {
  const t = plain(text);
  return /^(?:pause|hold on|wait)(?: (?:it|that|there|the \w+))?$/.test(t) ? "pause" : /^(?:yes )?(?:resume|continue|keep going|go on|carry on|unpause)(?: (?:it|the \w+))?$/.test(t) ? "resume"
    : /^(?:next|skip|skip (?:it|this|ahead)|next one|move on)$/.test(t) ? "next" : /^(?:back|go back|previous|previous one|the last one again)$/.test(t) ? "back" : null;
}
/** Whether they are saying the last thing went wrong ("you didn't pick the song", "no, the other one"). */
export const isCorrection = (text: string): boolean => /^(?:(?:no|nope|hey|but|rag|um|uh)[\s,]+)*(?:you |it |that |this )?(?:(?:didn['’]?t|did not|hasn['’]?t|haven['’]?t|still (?:isn|not|hasn)|wasn['’]?t|isn['’]?t)\b|wrong\b|not (?:that|this)\b|i (?:meant|said|wanted)\b|the other\b|that['’]?s (?:not|wrong|the wrong))/i.test(text.trim());
export const isCommand = (text: string): boolean => { const t = plain(text); return new RegExp(`^(?:${VERBS})\\b`).test(t) || HOWTO.test(t); };

/** The same, for a verb only this page knows: the request starts like one of its controls ("launch…" and a Launch button). */
export const namesControl = (text: string, controls: Control[]): boolean => {
  const w = plain(text).split(" ")[0];
  return w.length > 2 && !/^(?:what|why|who|when|which|where|how|are|is|does|did|can|the|his|tell|about|email|write|draft)$/.test(w) && controls.some((c) => c.label.toLowerCase().split(/[^a-z]+/).filter(Boolean)[0] === w);
};

/** "Undo that", in the ways people say it. */
const UNDO = /^(?:(?:no|nope|wait|oops|never ?mind)[\s,]+)*(?:(?:undo|revert)(?: (?:that|it|this|everything|(?:the |that )?last (?:one|thing|change|step|action)|what you (?:just )?did))?|(?:take|change|switch|turn|put) (?:that|it|this|everything) back(?: (?:to )?(?:how|the way) it was)?|(?:go|put it) back to (?:how|the way) it was)$/;
const SECTIONS: Record<string, string> = { top: "top", work: "work", projects: "work", experience: "experience", about: "about", play: "play", games: "play", questions: "questions", faq: "questions", contact: "contact" };
const WINDOW: Record<string, string> = { resume: "resume", cv: "resume", chat: "chat", email: "email", composer: "email", play: "play", games: "play", project: "project", code: "code" };

/** The one step `text` means, or null when a model should decide. */
export function reflex(text: string, k: Known): Reflex | null {
  const t = plain(text);
  if (stopIn(text) === "stop" && !besidesStop(text)) return { do: "stop" };
  if (/^(?:dock|re-?dock)(?: the| this)? ?(?:chat|window|it)?(?: back)?$|^put (?:the )?chat back(?: in(?:to)? (?:its|the) (?:dock|place))?$/.test(t)) return { do: "dock" };
  if (UNDO.test(t)) return { do: "undo" };
  const meant = t.match(/^(?:no|nope)[\s,]+(?:i meant|i mean|i said|i want(?:ed)?|i'm in|the)(?: the)? (.+?)(?: theme| look| design| one)?$/); // "I'm in": how speech hears "I meant"
  if (meant) { const l = one(k.looks.filter((x) => key(x.name) === key(meant[1]))); return l ? { do: "look", id: l.id } : null; }
  if (t.length > 60 || /\b(?:don't|dont|do not|never|not|no|without|instead|but|if|then|and|or|after|before|while|when|how|why|what|which|who)\b|,/.test(t)) return null;
  let m: RegExpMatchArray | null;
  if ((m = t.match(/^(?:scroll|go|jump)(?: back)?(?: to)?(?: the)? (up|down|top|bottom)(?: a (?:bit|little)| of the page)?$/))) return { do: "scroll", to: m[1] as "up" };
  if ((m = t.match(/^(?:close|hide|dismiss)(?: the| his| this| that)? ?(.*)$/))) {
    const what = m[1].replace(/ window$/, "");
    if (!what || what === "it" || what === "window") { const w = one(k.windows.filter((x) => x !== "chat")); return w ? { do: "close", win: w } : null; }
    const w = WINDOW[what];
    return w && k.windows.includes(w) ? { do: "close", win: w } : null;
  }
  if ((m = t.match(/^(?:switch|change|set)(?: the| it)?(?: theme| look| design| style)? to(?: the)? (.+?)(?: theme| look| design)?$/)) || (m = t.match(/^(?:use|try)(?: the)? (.+?) (?:theme|look|design)$/))) {
    const l = one(k.looks.filter((x) => key(x.name) === key(m![1]) || x.id === m![1]));
    return l ? { do: "look", id: l.id } : null;
  }
  if ((m = t.match(/^(?:go|scroll|jump|take me)(?: back)? to(?: the| his)? (\w+)(?: section| part)?$/)) && SECTIONS[m[1]]) return m[1] === "top" ? { do: "scroll", to: "top" } : { do: "go", id: SECTIONS[m[1]] };
  if ((m = t.match(/^(?:open|show|show me|pull up|bring up|play|start)(?: up)?(?: the| his| your)? (.+?)(?: project| page| game| window)?$/))) {
    const what = key(m[1]);
    if (["resume", "cv"].includes(what)) return { do: "open", what: "resume" };
    const p = one(k.projects.filter((x) => key(x.name) === what)), g = one(k.toys.filter((x) => key(x.name) === what || x.id === what));
    if (p && !g) return { do: "open", what: "project", id: p.id };
    if (g && !p) return { do: "open", what: "play", id: g.id };
  }
  if ((m = t.match(/^turn (on|off)(?: the)? (.+)$/)) || (m = t.match(/^turn(?: the)? (.+) (on|off)$/))) {
    const [on, name] = /^(on|off)$/.test(m[1]) ? [m[1], m[2]] : [m[2], m[1]], c = one(k.controls.filter((x) => x.role === "switch" && key(x.label) === key(name)));
    return c ? { do: "set", ref: c.ref, to: on } : null;
  }
  m = t.match(/^(?:click|press|tap|hit|push|select|choose|pick)(?: on)?(?: the)? (.+?)(?: button| link| tab)?$/) ?? t.match(/^(play|pause)$/);
  if (m) {
    const c = one(k.controls.filter((x) => !x.theirs && x.role !== "field" && x.role !== "slider" && key(x.label) === key(m![1])));
    return c ? { do: "click", ref: c.ref } : null;
  }
  return null;
}
