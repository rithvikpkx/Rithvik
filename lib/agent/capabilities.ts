/** The SITE CONTROLS manifest: a compact map of everything the agent can operate (built from CONTROLS, the Darkroom
 *  effects and presets, the games and the windows), appended to both the typed and the voice system prompts. It is
 *  deterministic for a given crate size, so it stays inside the cached prompt prefix. Pure (no "@/" imports). */
import { EFFECTS } from "../darkroom/registry.ts";
import { VIBES } from "../darkroom/vibes.ts";
import { WINDOWS } from "./context.ts";
import { CONTROLS, type ArgSpec } from "./controls.ts";

/** One argument as the manifest shows it: "value 0..1", "knob sound|speed|delay|volume", "n 1..3". */
function argText(key: string, s: ArgSpec, songs: number, optional: boolean): string {
  const q = optional ? "?" : "";
  switch (s.t) {
    case "num": return `${key}${q} ${s.min}..${s.max}`;
    case "track": return `${key}${q} 1..${Math.max(1, songs)}`;
    case "enum": return `${key}${q} ${s.of.join("|")}`;
    case "bool": return `${key}${q} true|false`;
    case "params": return `${key}${q} {param: number}`;
    case "steps": return `${key} [{id, intensity? 0..1, params?}] (max 6)`;
    default: return `${key}${q}`;
  }
}

/** The effect catalogue, one line each: id, name, family, three tags, parameters with ranges (choices by name). */
function effectLines(): string[] {
  return EFFECTS.map((e) => {
    const ps = e.params.map((p) => (p.options ? `${p.key} ${p.options.map((o, i) => `${i}=${o}`).join("/")}` : `${p.key} ${p.min}..${p.max}`));
    return `  ${e.id} ${e.name} (${e.family}: ${e.tags.filter((t) => t !== e.family).slice(0, 3).join(", ")}${e.animated ? ", moving" : ""}): ${ps.join("; ")}`;
  });
}

/** The SITE CONTROLS block for the prompts. `a.songs` is the number of records in the crate (track's range). */
export function capabilityManifest(a: { songs?: number }): string {
  const songs = a.songs ?? 0;
  const lines: string[] = [];
  const grouped = new Set<string>();
  for (const [id, t] of Object.entries(CONTROLS)) {
    if (t.group && grouped.has(t.group)) continue;
    // a group (the games) shares one line: its members' ids, then the first member's actions
    const ids = t.group ? Object.entries(CONTROLS).filter(([, x]) => x.group === t.group).map(([k]) => k) : [id];
    if (t.group) grouped.add(t.group);
    const acts = Object.entries(t.actions).map(([name, spec]) => {
      const args = Object.entries(spec.args ?? {}).map(([k, s]) => argText(k, s, songs, !spec.need?.includes(k)));
      return `${name}${args.length ? ` {${args.join(", ")}}` : ""}${spec.doc ? ` (${spec.doc})` : ""}`;
    });
    lines.push(`- ${ids.join("|")}: ${t.what}. ${acts.join("; ")}`);
  }
  return `SITE CONTROLS (the operate tool: {target, action, args}; use exactly these names):
Use operate for toys, performance mode and case sheets; switch_design, arrange_window, open_project and start_game stay the tools for those. A toy that isn't open opens itself. The result is the new state: describe the change in a few vivid words, never more than it says; if Rejected, fix the call or tell the visitor.
${lines.join("\n")}
Darkroom presets: ${VIBES.map((v) => `${v.name} (${v.words.slice(0, 2).join(", ")})`).join("; ")}.
Darkroom effects (id Name (family: tags): params):
${effectLines().join("\n")}
Windows (arrange_window): ${WINDOWS.join(", ")}. Looks: see Looks.`;
}
