import type { Content } from "@/lib/content/types";
import { TOUR_STARTED, buildTour, type TourKind, type TourStep } from "@/lib/agent/tour";
import { demoLook } from "@/lib/agent/tour-features";
import { SHOW_STARTED, buildShow, type ShowItem, type ShowKind } from "@/lib/agent/show-each";
import { LOOK_WAIT, lookTurn } from "../play/bus";
import { windowEl } from "../windows/stack";
import { calm, performAsync } from "./cursor";
import { panelCoversPage } from "./highlight";
import { liveActive } from "./live";
import { makeRoom } from "./room";
import { tourDemos, type DemoHost } from "./tourDemos";
import { reveal } from "./visible";
import { markActing, startWalk } from "./walk";

/** The walks over the page itself: narrated tours (lib/agent/tour builds the stops from Content) and showing looks,
 *  projects or roles one by one (lib/agent/show-each). ./walk paces and steers them; here is what each stop does, with
 *  Wingsuit's clone clicking what it opens. */

/** What they need from the page (the full tour's demos also run toys and switch looks: DemoHost). */
export type TourHost = DemoHost & {
  content: Content;
  openCase: (slug: string) => void;
  openResume: () => void;
  /** Closes the case sheet, the resume window or the Play window. */
  closeLayer: (kind: "case" | "resume" | "play") => void;
  /** Gets the agent panel out of the way where it covers the page (phones). */
  hidePanel: () => void;
};
type Started = { ok: boolean; reply: string };

/** Scrolls a section to the top of what the visitor can see, the chat stepping aside first when it would hide it. */
async function scrollTo(id: string) {
  const el = document.getElementById(id);
  if (id === "top") window.scrollTo({ top: 0, behavior: calm() ? "auto" : "smooth" });
  if (!el) return;
  await makeRoom(el, true);
  if (id !== "top") await reveal(el, "start");
}
/** Opens what a stop shows, unless it is open already. */
const reopen = (host: TourHost, s: TourStep) => {
  if (s.action === "case" && !windowEl("project")) host.openCase(s.target ?? "");
  if (s.action === "resume" && !windowEl("resume")) host.openResume();
};

/** Starts a `kind` tour (an engineer tour centred on `focus`, a project slug). Typed chat gets each line through
 *  `caption`. `reply` is what the voice model hears: TOUR_STARTED, or why it didn't start. */
export function startTour(kind: TourKind, host: TourHost, o: { focus?: string; caption?: (line: string) => void } = {}): Started {
  const lk = host.looks?.(), look = lk ? demoLook(lk.current, lk.offered) : null; // chosen now, so the line can name it
  // copies: a demo that can't run swaps its own step's line for the alt (./tourDemos)
  const steps = buildTour(host.content, kind, o.focus, { look: look?.name, voice: liveActive() }).map((s) => ({ ...s }));
  if (!steps.length) return { ok: false, reply: "There's nothing to tour right now." };
  const demos = tourDemos(host, look);
  if (panelCoversPage()) host.hidePanel();
  void startWalk({
    kind: "tour", title: "Tour", steps, caption: o.caption,
    act: async (s, _i, alive) => {
      const t = s.target || "top";
      if (s.action === "feature" || s.action === "demo" || s.action === "undo") await demos.act(s, alive);
      else if (s.action === "section") await performAsync("show_section", { id: t }, () => void scrollTo(t), undefined, alive);
      else if (s.action === "case") await performAsync("open_project", { slug: t }, () => host.openCase(t), undefined, alive);
      else if (s.action === "resume") await performAsync("open_resume", {}, host.openResume, undefined, alive);
      else host.closeLayer(s.action === "close-case" ? "case" : "resume");
    },
    again: (s) => reopen(host, s),
    ended: () => { demos.undoAll(); markActing(0); }, // the visitor gets their own look back, and no window they didn't open
  });
  return { ok: true, reply: TOUR_STARTED };
}

/** Shows looks, projects or roles one by one with a line over each; without `items`, all of them. After looks the
 *  visitor's own comes back, unless they stopped on one. */
export function showEach(what: ShowKind, items: ShowItem[] | undefined, host: TourHost, caption?: (line: string) => void): Started {
  const lk = host.looks?.() ?? null;
  if (what === "looks" && !lk) return { ok: false, reply: "Rejected: the look can't be changed on this page." };
  const steps = buildShow(host.content, what, lk?.offered ?? [], items, lk?.current);
  if (!steps.length) return { ok: false, reply: "Rejected: none of those are on this page." };
  if (panelCoversPage()) host.hidePanel();
  void startWalk({
    kind: "show", title: { looks: "Looks", projects: "Projects", roles: "Experience" }[what], steps, caption,
    act: async (s, _i, alive) => {
      if (what === "projects") await performAsync("open_project", { slug: s.id }, () => host.openCase(s.id), undefined, alive);
      else if (what === "roles") await performAsync("show_section", { id: `experience-${s.id}` }, () => void scrollTo(`experience-${s.id}`), undefined, alive);
      else {
        await makeRoom(document.querySelector("main"));
        if (host.looks?.()?.current !== s.id && !(await lookTurn(12_000))) throw new Error(LOOK_WAIT); // it may not flash the page
        let done: unknown;
        await performAsync("switch_design", { id: s.id }, () => { done = host.looks?.()?.set(s.id); }, undefined, alive);
        await done;
      }
    },
    again: (s) => { if (what === "projects" && !windowEl("project")) host.openCase(s.id); },
  });
  return { ok: true, reply: SHOW_STARTED };
}
