import type { DesignMeta } from "./types";
import { META as flux } from "../../designs/flux/meta.ts"; // relative + .ts: node tests import this
import { META as lucid } from "../../designs/lucid/meta.ts";
import { META as clay } from "../../designs/clay/meta.ts";
import { META as lumen } from "../../designs/lumen/meta.ts";
import { META as blueprint } from "../../designs/blueprint/meta.ts";
import { META as corsa } from "../../designs/corsa/meta.ts";
import { META as flinque } from "../../designs/flinque/meta.ts";
import { META as kintsugi } from "../../designs/kintsugi/meta.ts";
import { META as chladni } from "../../designs/chladni/meta.ts";
import { META as cloudchamber } from "../../designs/cloudchamber/meta.ts";
import { META as corememory } from "../../designs/corememory/meta.ts";
import { META as photoelastic } from "../../designs/photoelastic/meta.ts";

/** Designs added after the original nine. Each lives entirely in designs/<id>/ (its metadata and shader in
 *  designs/<id>/meta.ts); registering it is one import and one entry here. See docs/design-systems.md. */
export const MORE_DESIGNS: DesignMeta[] = [
  flux, lucid, clay, lumen, blueprint, corsa,
  flinque, kintsugi, chladni, cloudchamber, corememory, photoelastic,
];
