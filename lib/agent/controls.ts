/** The site control layer's table: every interactive part of the site the agent may operate (the toys, the open project
 *  window, performance mode), each action's arguments, and the checks the `operate` tool's arguments pass on the server
 *  (validateOperate) before the page runs them through the toy bus (components/site/play/bus.ts). The model only names
 *  things: effect ids, presets and keys are checked against the registries here, numbers are clamped, unknown keys are
 *  dropped. The page re-checks what it runs (readSteps, nudgeStep). Pure (no "@/" imports) so node:test can load it. */
import { BY_ID, fill } from "../darkroom/registry.ts";
import type { Step } from "../darkroom/types.ts";
import { VIBES, VIBE_BY_NAME } from "../darkroom/vibes.ts";
import { GAMES } from "../play/games.ts";

/** Darkroom's stack holds at most this many effects (matches the toy's own cap). */
export const MAX_STACK = 6;
/** The validated stack travels as JSON in args.steps, at most this long. */
export const MAX_STEPS_JSON = 1500;
export const KNOBS = ["sound", "speed", "delay", "volume"] as const;
export const LAYERS = ["orig", "lofi", "rev"] as const;
export const LAYER_NAMES: Record<string, string> = { orig: "Original", lofi: "Lo-fi", rev: "Reverse" };

/** How one argument is checked: a clamped number, a record number in the crate, a fixed word, a yes/no, a Darkroom
 *  effect id, one of its parameter keys, a parameter object, a whole stack, or a preset name. */
export type ArgSpec =
  | { t: "num"; min: number; max: number }
  | { t: "track" } | { t: "enum"; of: readonly string[] } | { t: "bool" }
  | { t: "fx" } | { t: "param" } | { t: "params" } | { t: "steps" } | { t: "vibe" };
/** One action: its arguments (`need` lists the required ones) and an optional hint for the manifest. */
export type ActionSpec = { args?: Record<string, ArgSpec>; need?: string[]; doc?: string };
/** One operable target: what it is (for the manifest), whether it is a Play toy (opens itself first), its actions, and
 *  an optional group the manifest lists on one line (the games). */
export type TargetSpec = { what: string; toy?: boolean; group?: string; actions: Record<string, ActionSpec> };

const UNIT = { t: "num", min: 0, max: 1 } as const;
const restart: Record<string, ActionSpec> = { restart: { doc: "a fresh round" } };

/** Every target → action → argument checker. Games expose restart only: no score action, so the agent can't post one. */
export const CONTROLS: Record<string, TargetSpec> = {
  darkroom: {
    what: "photo effects on Rithvik's portrait, or the visitor's own photo (it never leaves their browser); a stack of up to 6 effects applied in order",
    toy: true,
    actions: {
      preset: { args: { name: { t: "vibe" } }, need: ["name"], doc: "a curated look; prefer one" },
      set_stack: { args: { steps: { t: "steps" } }, need: ["steps"], doc: "replace the whole stack (\"now X\")" },
      add: { args: { id: { t: "fx" }, intensity: UNIT, params: { t: "params" } }, need: ["id"], doc: "stack one more effect" },
      nudge: { args: { id: { t: "fx" }, param: { t: "param" }, by: { t: "num", min: -1, max: 1 } }, need: ["by"], doc: "\"more/less X\": by = share of the param's range; no id = last effect (one not stacked is added); no param = its first; intensity = its mix" },
      remove: { args: { id: { t: "fx" } }, need: ["id"] },
      clear: { doc: "back to the plain picture" },
      randomize: {},
      use_portrait: { doc: "back from the visitor's photo" },
      state: { doc: "read the stack" },
      export: { doc: "a PNG download; always a button" },
    },
  },
  records: {
    what: "the record player (his record crate)",
    toy: true,
    actions: {
      play: {}, pause: {},
      track: { args: { n: { t: "track" } }, need: ["n"], doc: "pick a record" },
      set: { args: { knob: { t: "enum", of: KNOBS }, value: UNIT }, need: ["knob", "value"], doc: "sound .5 flat, lower muffles, higher thins; speed .5 normal, lower is slower and deeper; delay 0 dry; volume is capped while you talk" },
      layer: { args: { layer: { t: "enum", of: LAYERS }, on: { t: "bool" } }, need: ["layer", "on"], doc: "orig the record, lofi a gramophone layer, rev backwards" },
      seek: { args: { at: UNIT }, need: ["at"], doc: "share of the record" },
      state: { doc: "read the deck" },
    },
  },
  ...Object.fromEntries(GAMES.map((g) => [g.id, { what: "the games (no score action)", toy: true, group: "games", actions: restart }])),
  artboard: { what: "the drawing board", toy: true, actions: { clear: { doc: "erase the drawing; always a button" } } },
  case: {
    what: "the open project window (open one with open_project first)",
    actions: { next: { doc: "the next project" }, max: { doc: "fill the screen" }, restore: { doc: "back to its size" }, top: { doc: "scroll it to the top" }, close: {} },
  },
  site: { what: "the whole page", actions: { performance: { args: { on: { t: "bool" } }, need: ["on"], doc: "performance mode: a lighter, calmer page" } } },
};

/** target.action pairs that always wait for the visitor's click, even in voice or cursor mode (they destroy work or
 *  download a file); any action named export counts too. */
export const OPERATE_BUTTON: ReadonlySet<string> = new Set(["artboard.clear", "darkroom.export"]);
/** Whether a validated operate call must stay a button. */
export const needsClick = (a: Record<string, string>) => OPERATE_BUTTON.has(`${a.target}.${a.action}`) || a.action === "export";

type Ok<T> = { ok: true; value: T } | { ok: false; error: string };
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const word = (v: unknown) => (typeof v === "string" ? v.trim().toLowerCase() : "");
/** `o[k]` only when it is o's own entry: a model-chosen "constructor" or "__proto__" must never reach Object.prototype. */
const own = <T>(o: Record<string, T>, k: string): T | undefined => (Object.hasOwn(o, k) ? o[k] : undefined);
const BOOLS: Record<string, string> = { true: "true", on: "true", yes: "true", "1": "true", false: "false", off: "false", no: "false", "0": "false" };
/** A finite number from a number or a numeric string; NaN otherwise. */
const num = (v: unknown) => (typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN);
/** Short text for a number: integers as is, fractions to two places without the leading zero ("0.55" → ".55"). */
export const fmt = (v: number) => (Number.isInteger(v) ? String(v) : String(+v.toFixed(2)).replace(/^(-?)0\./, "$1."));
const EFFECT_IDS = [...BY_ID.keys()];
const PARAM_KEYS = new Set([...BY_ID.values()].flatMap((e) => e.params.map((p) => p.key)));

/** An effect id from an id or a display name ("Chromatic Aberration"). */
function effectId(v: unknown): Ok<string> {
  const w = word(v);
  const id = BY_ID.has(w) ? w : [...BY_ID.values()].find((e) => e.name.toLowerCase() === w)?.id;
  return id ? { ok: true, value: id } : { ok: false, error: `Darkroom has no effect "${String(v ?? "").slice(0, 40)}"; effect ids: ${EFFECT_IDS.join(", ")}.` };
}

/** An effect's parameters with every given value finite (unknown keys dropped), filled and clamped by fill(). */
function effectParams(id: string, v: unknown): Ok<Record<string, number>> {
  const e = BY_ID.get(id)!;
  const given: Record<string, number> = {};
  if (v !== undefined && !isObj(v)) return { ok: false, error: `params must be an object of ${id}'s parameters: ${e.params.map((p) => p.key).join(", ")}.` };
  for (const p of e.params) {
    if (!v || !(p.key in v)) continue;
    const n = num(v[p.key]);
    if (!Number.isFinite(n)) return { ok: false, error: `${id} ${p.key} must be a number from ${p.min} to ${p.max}.` };
    given[p.key] = n;
  }
  return { ok: true, value: fill(e, given) };
}

/** One stack entry from an id string or {id, intensity?, params?}. */
function stepOf(v: unknown): Ok<Step> {
  const raw = isObj(v) ? v : { id: v };
  const id = effectId(raw.id);
  if (!id.ok) return id;
  const i = raw.intensity === undefined ? 1 : num(raw.intensity);
  if (!Number.isFinite(i)) return { ok: false, error: "intensity must be a number from 0 to 1." };
  const params = effectParams(id.value, raw.params);
  return params.ok ? { ok: true, value: { id: id.value, intensity: Math.min(1, Math.max(0, i)), params: params.value } } : params;
}

/** A whole stack from an array (or its JSON), capped at MAX_STACK. */
function stackOf(v: unknown): Ok<Step[]> {
  let list = v;
  if (typeof v === "string") { try { list = JSON.parse(v); } catch { return { ok: false, error: "steps must be a list of effects." }; } }
  if (!Array.isArray(list) || !list.length) return { ok: false, error: "steps must be a list of one to six effects, like [{\"id\":\"vhs\"},{\"id\":\"chroma\"}]." };
  const out: Step[] = [];
  for (const s of list.slice(0, MAX_STACK)) { const r = stepOf(s); if (!r.ok) return r; out.push(r.value); }
  return { ok: true, value: out };
}

/** A preset name from its name, title or words ("VHS 90s" finds vhs-90s). */
function vibeName(v: unknown): Ok<string> {
  const w = word(v), dashed = w.replace(/\s+/g, "-");
  const hit = VIBE_BY_NAME.get(w) ?? VIBE_BY_NAME.get(dashed) ?? VIBES.find((x) => x.title.toLowerCase() === w || x.words.includes(w));
  return hit ? { ok: true, value: hit.name } : { ok: false, error: `Darkroom has no preset "${String(v ?? "").slice(0, 40)}"; presets: ${VIBES.map((x) => x.name).join(", ")}.` };
}

/** Checks one argument against its spec and returns the flat string the call carries. */
function argOf(key: string, spec: ArgSpec, v: unknown, songs: number, fxId?: string): Ok<string> {
  switch (spec.t) {
    case "num": {
      const n = num(v);
      return Number.isFinite(n) ? { ok: true, value: fmt(Math.min(spec.max, Math.max(spec.min, n))) } : { ok: false, error: `${key} must be a number from ${spec.min} to ${spec.max}.` };
    }
    case "track": {
      if (songs < 1) return { ok: false, error: "the record crate is empty right now." };
      const n = num(v);
      return Number.isInteger(n) && n >= 1 && n <= songs ? { ok: true, value: String(n) } : { ok: false, error: `${key} must be a record number from 1 to ${songs}.` };
    }
    case "enum": {
      const w = word(v);
      return spec.of.includes(w) ? { ok: true, value: w } : { ok: false, error: `${key} must be one of ${spec.of.join(", ")}.` };
    }
    case "bool": {
      const w = typeof v === "boolean" ? String(v) : typeof v === "number" ? String(v !== 0) : word(v);
      const b = own(BOOLS, w);
      return b ? { ok: true, value: b } : { ok: false, error: `${key} must be true or false.` };
    }
    case "fx": return effectId(v);
    case "param": {
      const w = word(v);
      return w === "intensity" || PARAM_KEYS.has(w) ? { ok: true, value: w } : { ok: false, error: `"${String(v ?? "").slice(0, 30)}" is not a Darkroom parameter; use intensity or one of the effect's own (SITE CONTROLS).` };
    }
    case "params": {
      if (!fxId) return { ok: false, error: "params need an effect id." };
      const p = effectParams(fxId, v);
      return p.ok ? { ok: true, value: JSON.stringify(p.value) } : p;
    }
    case "steps": {
      const s = stackOf(v);
      if (!s.ok) return s;
      const json = JSON.stringify(s.value);
      return json.length <= MAX_STEPS_JSON ? { ok: true, value: json } : { ok: false, error: "that stack is too long; use fewer effects or fewer parameters." };
    }
    case "vibe": return vibeName(v);
  }
}

/** The whole check: target and action against CONTROLS, then each known argument (unknown keys dropped). The model may
 *  nest the arguments under `args` or put them beside target and action; both are read. */
function check(raw: unknown, a: { songs?: number }): Ok<Record<string, string>> {
  if (!isObj(raw)) return { ok: false, error: "operate needs a target and an action." };
  const target = word(raw.target), action = word(raw.action);
  const t = own(CONTROLS, target);
  if (!t) return { ok: false, error: `operate has no target "${target.slice(0, 30)}"; targets: ${Object.keys(CONTROLS).join(", ")}.` };
  const spec = own(t.actions, action);
  if (!spec) return { ok: false, error: `${target} has no action "${action.slice(0, 30)}"; use ${Object.keys(t.actions).join(", ")}.` };
  const flat = Object.fromEntries(Object.entries(raw).filter(([k]) => k !== "target" && k !== "action" && k !== "args"));
  const given: Record<string, unknown> = { ...flat, ...(isObj(raw.args) ? raw.args : {}) };
  const out: Record<string, string> = { target, action };
  for (const [k, s] of Object.entries(spec.args ?? {})) {
    if (given[k] === undefined || given[k] === null || given[k] === "") {
      if (spec.need?.includes(k)) return { ok: false, error: `${target} ${action} needs ${k}.` };
      continue;
    }
    const r = argOf(k, s, given[k], a.songs ?? 0, out.id);
    if (!r.ok) return r;
    out[k] = r.value;
  }
  // a parameter named with an effect must be one of that effect's own
  if (out.param && out.id && out.param !== "intensity") {
    const keys = BY_ID.get(out.id)!.params.map((p) => p.key);
    if (!keys.includes(out.param)) return { ok: false, error: `${out.id} has no parameter "${out.param}"; its parameters: ${keys.join(", ")}, or intensity.` };
  }
  return { ok: true, value: out };
}

/** The cleaned, flat arguments of an operate call ({target, action, ...}), or null when anything is wrong. */
export function validateOperate(raw: unknown, a: { songs?: number }): Record<string, string> | null {
  const r = check(raw, a);
  return r.ok ? r.value : null;
}

/** Why an operate call was refused, worded so the model can fix it ("darkroom has no action \"blur\"; use preset, …"); "" when it passes. */
export function operateError(raw: unknown, a: { songs?: number }): string {
  const r = check(raw, a);
  return r.ok ? "" : r.error;
}

/** The page side: a stack from args.steps, re-checked (ids, clamping, the cap), or null. The client trusts no frame. */
export function readSteps(json: string | undefined): Step[] | null {
  const r = stackOf(json ?? "");
  return r.ok ? r.value : null;
}

/** A preset's steps with every parameter filled, or null for an unknown name. */
export function vibeSteps(name: string | undefined): Step[] | null {
  const v = VIBE_BY_NAME.get(word(name));
  return v ? v.steps.map((s) => ({ id: s.id, intensity: s.intensity ?? 1, params: fill(BY_ID.get(s.id)!, s.params ?? {}) })) : null;
}

/** One parameter moved by `by` (-1..1, a share of its range; a choice moves to the nearest option), or the mix when
 *  `param` is "intensity". No param means the effect's first. Unknown params leave the step as it was. */
export function nudgeStep(step: Step, param: string | undefined, by: number): Step {
  const e = BY_ID.get(step.id);
  if (!e || !Number.isFinite(by)) return step;
  const d = Math.min(1, Math.max(-1, by));
  if (param === "intensity" || (!param && !e.params.length)) return { ...step, intensity: +Math.min(1, Math.max(0, step.intensity + d)).toFixed(3) };
  const p = param ? e.params.find((x) => x.key === param) : e.params[0];
  if (!p) return step;
  const cur = fill(e, step.params)[p.key], raw = cur + d * (p.max - p.min);
  const v = p.options ? Math.round(raw) : +(Math.round(raw / p.step) * p.step).toFixed(4);
  return { ...step, params: fill(e, { ...step.params, [p.key]: v }) };
}

/** A stack as a short spoken state line: "Stack: VHS (bleed 8, track .55) → CRT at 70% (pitch 3) on the portrait".
 *  `own` says "on your photo": never a file name, never anything about the pixels. */
export function stackLine(steps: Step[], own: boolean): string {
  const on = own ? "on your photo" : "on the portrait";
  if (!steps.length) return `Stack empty: the plain picture, ${on}.`;
  const one = (s: Step) => {
    const e = BY_ID.get(s.id);
    if (!e) return s.id;
    const vals = fill(e, s.params);
    const ps = e.params.slice(0, 3).map((p) => `${p.key} ${p.options ? p.options[vals[p.key]] ?? fmt(vals[p.key]) : fmt(vals[p.key])}`);
    return `${e.name}${s.intensity < 1 ? ` at ${Math.round(s.intensity * 100)}%` : ""}${ps.length ? ` (${ps.join(", ")})` : ""}`;
  };
  return `Stack: ${steps.map(one).join(" → ")} ${on}.`;
}

const fxName = (id?: string) => (id && BY_ID.get(id)?.name) || "the last effect";
const KNOB_NAMES: Record<string, string> = { sound: "Sound", speed: "Speed", delay: "Delay", volume: "Volume" };
const pct = (v?: string) => `${Math.round(Number(v ?? 0) * 100)}%`;

/** The button / tool-row label for a validated operate call ("Apply VHS-90s in Darkroom"); "" for an unknown pair. */
export function operateLabel(a: Record<string, string>): string {
  const game = GAMES.find((g) => g.id === a.target);
  if (game) return a.action === "restart" ? `Restart ${game.name}` : "";
  switch (`${a.target}.${a.action}`) {
    case "darkroom.preset": return `Apply ${VIBE_BY_NAME.get(a.name)?.title ?? a.name} in Darkroom`;
    case "darkroom.set_stack": return `Apply ${(readSteps(a.steps) ?? []).map((s) => fxName(s.id)).join(" + ") || "a stack"} in Darkroom`;
    case "darkroom.add": return `Add ${fxName(a.id)} in Darkroom`;
    case "darkroom.nudge": return `${Number(a.by) < 0 ? "Less" : "More"} ${fxName(a.id)}${a.param && a.param !== "intensity" ? ` ${a.param}` : ""} in Darkroom`;
    case "darkroom.remove": return `Remove ${fxName(a.id)} in Darkroom`;
    case "darkroom.clear": return "Clear the Darkroom stack";
    case "darkroom.randomize": return "Randomize Darkroom";
    case "darkroom.use_portrait": return "Use the portrait in Darkroom";
    case "darkroom.state": return "Read Darkroom";
    case "darkroom.export": return "Export the Darkroom PNG";
    case "records.play": return "Play the record";
    case "records.pause": return "Pause the record";
    case "records.track": return `Play record ${a.n}`;
    case "records.set": return `Set ${KNOB_NAMES[a.knob] ?? a.knob} to ${pct(a.value)}`;
    case "records.layer": return `Turn ${a.on === "true" ? "on" : "off"} ${LAYER_NAMES[a.layer] ?? a.layer}`;
    case "records.seek": return `Seek to ${pct(a.at)}`;
    case "records.state": return "Read the deck";
    case "artboard.clear": return "Clear the artboard";
    case "case.next": return "Next project";
    case "case.max": return "Maximise the project";
    case "case.restore": return "Restore the project window";
    case "case.top": return "Back to the project's top";
    case "case.close": return "Close the project";
    case "site.performance": return `Turn ${a.on === "true" ? "on" : "off"} performance mode`;
  }
  return "";
}

/** A rate gate for look and performance-mode changes the agent makes: at most one every `gapMs` and `max` per
 *  `windowMs`, so a chatty model can't flash the page. Returns a check that records the change when it allows it. */
export function rateGate(gapMs = 3000, max = 3, windowMs = 10_000): (now: number) => boolean {
  const hits: number[] = [];
  return (now) => {
    while (hits.length && now - hits[0] >= windowMs) hits.shift();
    if ((hits.length && now - hits[hits.length - 1] < gapMs) || hits.length >= max) return false;
    hits.push(now);
    return true;
  };
}
