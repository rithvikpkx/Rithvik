import type { ResumeWalk } from "@/lib/agent/resume-walk";
import { place, windowEl } from "../windows/stack";
import { calm, pointAsync } from "./cursor";
import { hold, introStarted, startWalk, until } from "./walk";

/** Opens the resume window (through `open`, the site's openResume) and walks through the parts the server checked: each
 *  glows and scrolls into view (../overlays/ResumeWalkBar), Wingsuit's clone resting on it. A window that wasn't open yet
 *  is moved to the right; one the visitor already arranged stays put. Resolves false when there is no window to walk
 *  over (recruiter mode shows the resume inline), so the caller can say so. */
export function startResumeWalk(walk: ResumeWalk, open: () => void): Promise<boolean> {
  const fresh = !windowEl("resume");
  return startWalk({
    kind: "resume", title: "Resume walk", of: walk,
    steps: walk.steps.map((s) => ({ line: s.say })),
    open: async (signal) => {
      open();
      const el = await until(() => windowEl("resume"), 3000, signal);
      if (!el) return false;
      if (fresh) place(el, "right");
      // until its page has painted it shows a wireframe; one still loading after that isn't waited for: the glow joins in
      await until(() => !el.querySelector('[aria-busy="true"]'), 3000, signal);
      await introStarted(signal);
      return true;
    },
    act: async (_s, _i, alive) => {
      await hold(calm() ? 0 : 350); // the page scrolls to the part
      const ring = windowEl("resume")?.querySelector("iframe")?.contentDocument?.querySelector("[data-walk-ring]");
      if (ring && alive()) await pointAsync(ring, alive, true);
    },
  });
}
