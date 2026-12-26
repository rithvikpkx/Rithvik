import type { CodeWalk } from "@/lib/agent/code";
import { place, windowEl } from "../windows/stack";
import { calm, pointAsync } from "./cursor";
import { hold, introStarted, startWalk, until } from "./walk";

/** Opens the code window on a walk the server built (through `open`, the site's openCode) and walks through it: each
 *  range scrolls into view and glows, Wingsuit's clone resting on it. A window that wasn't open yet is placed right and
 *  large; one the visitor already arranged stays where they put it. Resolves false when the window never came up. */
export function startCodeWalk(walk: CodeWalk, open: (walk: CodeWalk) => void): Promise<boolean> {
  const fresh = !windowEl("code");
  return startWalk({
    kind: "code", title: `Code walk of ${walk.path}`, of: walk,
    steps: walk.steps.map((s) => ({ line: s.say })),
    open: async (signal) => {
      open(walk);
      const el = await until(() => windowEl("code"), 4000, signal);
      if (!el) return false;
      if (fresh) place(el, "right", "large");
      await introStarted(signal);
      return true;
    },
    act: async (_s, _i, alive) => {
      await hold(calm() ? 0 : 350); // the window scrolls to the range
      const glow = windowEl("code")?.querySelector(".code-glow");
      if (glow && alive()) await pointAsync(glow, alive, true);
    },
  });
}
