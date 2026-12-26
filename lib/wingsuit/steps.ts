/** Wingsuit's steps: the one-line commands a plan is made of. The planner (app/api/wingsuit) streams them, the reflex
 *  builds them, the page runs them (components/site/wingsuit/run). Names are checked again when a step runs; nothing here
 *  can carry a link or code. Pure (no "@/" imports) so node:test can load it. */

export const SPOTS = ["left", "right", "center", "top-left", "top-right", "bottom-left", "bottom-right"] as const;
export const SIZES = ["small", "medium", "large", "full"] as const;
export const WINS = ["chat", "email", "resume", "play", "project", "code"] as const;

export type Step =
  | { do: "click"; ref: string }
  | { do: "set"; ref: string; to: string } // 0-100 for a slider, on/off for a switch
  | { do: "type"; ref: string; text: string }
  | { do: "open"; what: "project" | "play" | "resume" | "email" | "chat"; id?: string }
  | { do: "close"; win: string }
  | { do: "dock" } // the floating chat goes back to its place
  | { do: "place"; win: string; spot: string; size?: string }
  | { do: "go"; id: string }
  | { do: "scroll"; to: "up" | "down" | "top" | "bottom" }
  | { do: "look"; id: string }
  | { do: "point"; refs: string[] }
  | { do: "mark"; text: string }
  | { do: "wait"; ref: string; note: string } // the visitor's turn
  | { do: "again" } // look at the page again and plan the rest
  | { do: "done" } // looked again, and nothing is left
  | { do: "none" } // not something to do on the page
  | { do: "cannot"; why: string };

const REF = /^[a-z0-9-]+\.[a-z0-9-]+(?:~\d+)?$/, ID = /^[a-z0-9-]{1,60}$/;
const has = (list: readonly string[], v: string | undefined): v is string => !!v && list.includes(v);

/** Text the page may show or type: no control characters, no links. */
export const cleanText = (s: string, max: number): string =>
  s.replace(/\\n/g, "\n").replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "").replace(/\b(?:https?|javascript|data):\S*/gi, "").trim().slice(0, max);

/** One line to a step, or null when it isn't one. */
export function parseStep(line: string): Step | null {
  const l = line.trim().replace(/^[-*\d.\s`]+(?=[a-z])/i, "").replace(/`$/, "");
  const [head, a, b, c] = l.split(/\s+/), verb = head.toLowerCase(), quoted = l.match(/"((?:[^"\\]|\\.)*)"\s*$/)?.[1]?.replace(/\\"/g, '"');
  switch (verb) {
    case "click": return REF.test(a ?? "") ? { do: "click", ref: a } : null;
    case "set": return REF.test(a ?? "") && (/^(on|off)$/.test(b ?? "") || (/^\d{1,3}%?$/.test(b ?? "") && parseInt(b) <= 100)) ? { do: "set", ref: a, to: b.replace("%", "") } : null;
    case "type": { const text = cleanText(quoted ?? "", 1200); return REF.test(a ?? "") && text ? { do: "type", ref: a, text } : null; }
    case "open": return a === "project" || a === "play" ? (b === undefined && a === "play" ? { do: "open", what: a } : ID.test(b ?? "") ? { do: "open", what: a, id: b } : null) : a === "resume" || a === "email" || a === "chat" ? { do: "open", what: a } : null;
    case "close": return has(WINS, a) ? { do: "close", win: a } : null;
    case "dock": return { do: "dock" };
    case "place": return has(WINS, a) && has(SPOTS, b) ? { do: "place", win: a, spot: b, ...(has(SIZES, c) ? { size: c } : {}) } : null;
    case "go": return ID.test(a ?? "") ? { do: "go", id: a } : null;
    case "scroll": return has(["up", "down", "top", "bottom"], a) ? { do: "scroll", to: a as "up" } : null;
    case "look": return ID.test(a ?? "") ? { do: "look", id: a } : null;
    case "point": { const refs = l.split(/\s+/).slice(1).filter((r) => REF.test(r)).slice(0, 4); return refs.length ? { do: "point", refs } : null; }
    case "mark": { const text = cleanText(quoted ?? "", 300); return text.length > 2 ? { do: "mark", text } : null; }
    case "wait": { const note = cleanText(quoted ?? "", 120); return REF.test(a ?? "") && note ? { do: "wait", ref: a, note } : null; }
    case "again": return { do: "again" };
    case "done": return { do: "done" };
    case "none": return { do: "none" };
    case "cannot": return { do: "cannot", why: cleanText(quoted ?? "", 160) || "that isn't possible on this page" };
  }
  return null;
}

/** Splits a growing stream into whole lines and the unfinished rest. */
export function takeLines(buf: string): { lines: string[]; rest: string } {
  const parts = buf.split("\n");
  return { rest: parts.pop() ?? "", lines: parts.filter((p) => p.trim()) };
}
/** At most this many steps in one request, however often it looks again. */
export const MAX_STEPS = 24;
