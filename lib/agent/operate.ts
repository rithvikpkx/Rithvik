/** The browser's half of the site control layer: what the chat and the toy bus need to show and gate an operate call
 *  (its button label, whether it always waits for a click, the look-change throttle, the deck's knob and layer names).
 *  Kept apart from controls.ts, whose validators load the whole Darkroom registry (its pixel code), so the always-loaded
 *  chat chunk, the record player and the project window stay light. Pure (no "@/" imports) so node:test can load it. */
import { FX_NAMES } from "../darkroom/names.ts";
import { VIBE_BY_NAME } from "../darkroom/vibes.ts";
import { GAMES } from "../play/games.ts";

export const KNOBS = ["sound", "speed", "delay", "volume"] as const;
export const LAYERS = ["orig", "lofi", "rev"] as const;
export const LAYER_NAMES: Record<string, string> = { orig: "Original", lofi: "Lo-fi", rev: "Reverse" };

/** target.action pairs that always wait for the visitor's click, even in voice or cursor mode (they destroy work or
 *  download a file); any action named export counts too. */
export const OPERATE_BUTTON: ReadonlySet<string> = new Set(["artboard.clear", "darkroom.export"]);
/** Whether a validated operate call must stay a button. */
export const needsClick = (a: Record<string, string>) => OPERATE_BUTTON.has(`${a.target}.${a.action}`) || a.action === "export";

const fxName = (id?: string) => (id && Object.hasOwn(FX_NAMES, id) && FX_NAMES[id]) || "the last effect";
const KNOB_NAMES: Record<string, string> = { sound: "Sound", speed: "Speed", delay: "Delay", volume: "Volume" };
const pct = (v?: string) => `${Math.round(Number(v ?? 0) * 100)}%`;

/** The effect ids of a validated stack (args.steps), for a label only: the page re-checks the stack itself. */
function stackIds(json?: string): string[] {
  try {
    const list: unknown = JSON.parse(json ?? "");
    return Array.isArray(list) ? list.map((s) => (s && typeof s === "object" && "id" in s ? String(s.id) : "")).filter(Boolean) : [];
  } catch { return []; }
}

/** The button / tool-row label for a validated operate call ("Apply VHS-90s in Darkroom"); "" for an unknown pair. */
export function operateLabel(a: Record<string, string>): string {
  const game = GAMES.find((g) => g.id === a.target);
  if (game) return a.action === "restart" ? `Restart ${game.name}` : "";
  switch (`${a.target}.${a.action}`) {
    case "darkroom.preset": return `Apply ${VIBE_BY_NAME.get(a.name)?.title ?? a.name} in Darkroom`;
    case "darkroom.set_stack": return `Apply ${stackIds(a.steps).map(fxName).join(" + ") || "a stack"} in Darkroom`;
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
