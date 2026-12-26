"use client";
import dynamic from "next/dynamic";
import type { ComponentType } from "react";
import type { DesignProps } from "@/lib/designs/types";

/* Every look's module, imported only from this client file. A server component (or anything it imports, like the registry)
 * that mentions these imports makes Next attach the CSS and JS of all of them to every page. */

/** Loads a look's module in the browser, for a switch. "classic" renders every palette. */
export const LOAD_LOOK: Record<string, () => Promise<{ default: ComponentType<DesignProps> }>> = {
  nimbus: () => import("@/designs/nimbus"),
  stipple: () => import("@/designs/stipple"),
  glyph: () => import("@/designs/glyph"),
  prism: () => import("@/designs/prism"),
  mercury: () => import("@/designs/mercury"),
  thermal: () => import("@/designs/thermal"),
  starlight: () => import("@/designs/starlight"),
  tracker: () => import("@/designs/tracker"),
  foil: () => import("@/designs/foil"),
  blueprint: () => import("@/designs/blueprint"),
  chladni: () => import("@/designs/chladni"),
  clay: () => import("@/designs/clay"),
  cloudchamber: () => import("@/designs/cloudchamber"),
  corememory: () => import("@/designs/corememory"),
  corsa: () => import("@/designs/corsa"),
  departures: () => import("@/designs/departures"),
  devboard: () => import("@/designs/devboard"),
  flinque: () => import("@/designs/flinque"),
  flux: () => import("@/designs/flux"),
  lucid: () => import("@/designs/lucid"),
  lumen: () => import("@/designs/lumen"),
  nightdunes: () => import("@/designs/nightdunes"),
  photoelastic: () => import("@/designs/photoelastic"),
  classic: () => import("@/designs/classic"),
};

/** The same modules for the server render: next/dynamic sends the page only the rendered look's CSS and JS.
 *  Each import is spelled out because the compiler reads it from the dynamic() call. */
const LOOKS: Record<string, ComponentType<DesignProps>> = {
  nimbus: dynamic(() => import("@/designs/nimbus")),
  stipple: dynamic(() => import("@/designs/stipple")),
  glyph: dynamic(() => import("@/designs/glyph")),
  prism: dynamic(() => import("@/designs/prism")),
  mercury: dynamic(() => import("@/designs/mercury")),
  thermal: dynamic(() => import("@/designs/thermal")),
  starlight: dynamic(() => import("@/designs/starlight")),
  tracker: dynamic(() => import("@/designs/tracker")),
  foil: dynamic(() => import("@/designs/foil")),
  blueprint: dynamic(() => import("@/designs/blueprint")),
  chladni: dynamic(() => import("@/designs/chladni")),
  clay: dynamic(() => import("@/designs/clay")),
  cloudchamber: dynamic(() => import("@/designs/cloudchamber")),
  corememory: dynamic(() => import("@/designs/corememory")),
  corsa: dynamic(() => import("@/designs/corsa")),
  departures: dynamic(() => import("@/designs/departures")),
  devboard: dynamic(() => import("@/designs/devboard")),
  flinque: dynamic(() => import("@/designs/flinque")),
  flux: dynamic(() => import("@/designs/flux")),
  lucid: dynamic(() => import("@/designs/lucid")),
  lumen: dynamic(() => import("@/designs/lumen")),
  nightdunes: dynamic(() => import("@/designs/nightdunes")),
  photoelastic: dynamic(() => import("@/designs/photoelastic")),
  classic: dynamic(() => import("@/designs/classic")),
};

/** The look the server renders for this request, by layout id. */
export default function ServerLook({ id, content }: DesignProps & { id: string }) {
  const Look = LOOKS[id] ?? LOOKS.classic;
  return <Look content={content} />;
}
