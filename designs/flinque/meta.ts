import type { DesignMeta } from "../../lib/designs/types";

// Flinqué: a watch dial. Engine-turned (guilloché) metal under translucent petrol enamel, and the pointer is the lamp.
// The shader is the dial, hosted in the hero only. Its rings are a rose-engine curve cut analytically (no textures, no
// loops): psi = k r (1 + e sin(N theta + twist r)), whose gradient gives the groove direction exactly, so every groove
// has a facet glint and the whole cut steers an anisotropic sunray that turns about the dial centre as the lamp moves.
// The enamel is Beer-Lambert absorption (deeper over a groove, smoked toward the rim). Everything is placed in the
// hero's own CSS pixels by motion.ts: `u_dial` puts the centre on the portrait (which sits in the plain-cut sub-dial),
// `u_lamp` is the lamp, `u_rose` the cam (a press re-cuts the rosette) and `u_text` the reserve, measured from the real
// copy, where the enamel is poured thicker so the lettering stays readable at any width. No time term and `onDemand`:
// a frame is drawn only when one of those changes, so a still dial costs nothing.
export const META: DesignMeta = {
  id: "flinque", name: "Flinqué", mood: "engine-turned metal under enamel", dark: true,
  keywords: ["flinque", "flinqué", "guilloche", "guilloché", "watch", "dial", "enamel", "horology", "engine-turned", "rosette", "petrol", "teal", "metal", "polished", "clock"],
  swatch: ["#0A3B36", "#F4F8F7", "#2F9E91", "#FFB347"],
  cardFont: "\"Marcellus\", \"Optima\", \"Palatino Linotype\", Georgia, serif",
  fonts: "family=Marcellus&family=Jost:wght@400;500;600",
  shader: {
    // enamel transmission per unit depth, the silver under it, the darkest the reserve may get, the chamfer's steel
    colors: ["#108F93", "#EDF2F7", "#243B3B", "#BDC7CC"], scale: 0.75, host: "#fq-dial", onDemand: true,
    source: `uniform vec3 u_dial; // dial centre (CSS px from the hero's top-left, y down) and the sub-dial's radius
uniform vec2 u_lamp; // the lamp, same space
uniform vec3 u_rose; // the cam: lobes, depth, twist (radians per CSS px)
uniform vec4 u_text; // the text reserve: centre and half-size, same space
void main(){
  vec2 fc = gl_FragCoord.xy;
  vec2 S = u_res / u_px;                                        // the hero in CSS px
  vec2 P = vec2(fc.x, u_res.y - fc.y) / u_px;                   // this pixel, CSS px, y down
  vec2 p = P - u_dial.xy;
  float r0 = u_dial.z, r = max(length(p), .001);
  vec2 rh = p / r, th = vec2(-rh.y, rh.x);
  float k = 6.2831853 / max(4.6, S.x / 150.);                   // groove pitch: finer on a phone, never hairline
  // rose-engine rings and their exact gradient
  float ph = u_rose.x * atan(p.y, p.x) + u_rose.z * r, s = sin(ph), c = cos(ph), e = u_rose.y;
  float psi = k * r * (1. + e * s);
  vec2 g = k * ((1. + e * s + e * r * u_rose.z * c) * rh + e * u_rose.x * c * th);
  // the sub-dial is cut plain and finer (azurage)
  float aw = max(.75, .9 / u_px);                               // edge softness: at least one canvas pixel
  float inner = 1. - smoothstep(r0 - aw, r0 + aw, r);
  psi = mix(psi, k * 1.5 * r, inner); g = mix(g, k * 1.5 * rh, inner);
  float gm = max(length(g), 1e-4);
  vec2 gd = g / gm, T = vec2(-gd.y, gd.x);                      // across / along the groove
  // grooves the canvas cannot resolve flatten out instead of aliasing; they still steer the sunray below
  float aa = smoothstep(2.4, 4.4, 6.2831853 * u_px / gm);
  float f = (cos(psi) + .18 * cos(2. * psi)) * aa, fp = (-sin(psi) - .36 * sin(2. * psi)) * aa;
  vec3 n = normalize(vec3(-mix(.62, .42, inner) * fp * gd, 1.));
  // the lamp: a point light over the dial, seen from straight above
  float lh = clamp(.5 * S.y, 260., 520.);
  vec2 d = u_lamp - P;
  vec3 L = normalize(vec3(d, lh)), Hh = normalize(L + vec3(0., 0., 1.));
  float d2 = dot(d, d) / (lh * lh);
  float diff = max(dot(n, L), 0.) / (1. + .55 * d2);
  float glint = pow(max(dot(n, Hh), 0.), 60.) / (1. + .4 * d2); // single facets catching the lamp
  float tdh = dot(T, Hh.xy);
  float ray = pow(max(1. - tdh * tdh, 0.), 40.) / (1. + .2 * d2); // the sunray
  float metal = .2 + .5 * diff + .78 * ray + .9 * glint;
  metal += (metal - .2) * .15 * u_voice.x; // RAG's voice turns the lamp up (its three terms, not the ambient .2)
  // the reserve: a soft box around the real copy, and a band under the header's lettering
  vec2 q = abs(P - u_text.xy) - u_text.zw;
  float sd = length(max(q, 0.)) + min(max(q.x, q.y), 0.);
  float tz = 1. - smoothstep(0., clamp(.09 * S.x, 44., 120.), sd);
  tz = max(tz, 1. - smoothstep(52., 128., P.y));
  // enamel: deeper over a groove, smoked toward the rim and over the reserve; light crosses it twice
  vec2 fr = max(u_dial.xy, S - u_dial.xy);
  float hn = .5 + .5 * f / 1.18;
  float thick = (.5 + .85 * (1. - hn)) * (1. + .9 * smoothstep(.25, 1.05, r / length(fr)) + .6 * tz + .5 * inner);
  vec3 col = u_c1 * metal * pow(u_c0, vec3(thick));
  col *= 1. - .4 * inner * smoothstep(r0 - 9., r0, r);          // the step down into the sub-dial holds a shadow
  // a polished chamfer between the two cuts, facing the centre
  float bw = max(2., r0 * .03);
  float band = smoothstep(r0 - aw, r0 + aw, r) * (1. - smoothstep(r0 + bw - aw, r0 + bw + aw, r));
  vec3 nb = normalize(vec3(-rh * .8, 1.));
  vec3 bev = u_c3 * (.26 + .5 * max(dot(nb, L), 0.)) + vec3(1.15 * pow(max(dot(nb, Hh), 0.), 18.));
  col = mix(col, bev, band);
  col = 1. - exp(-col * 1.35);                                   // soft shoulder: the lamp's pool rolls off, never clips
  // the enamel's own surface is glass: one small glint under the lamp, a little of the room
  col += pow(max(Hh.z, 0.), 900.) * .55 * (1. - .85 * tz);
  col += .022 * (.4 + .6 * fc.y / u_res.y);
  col = mix(col, min(col, u_c2), tz);                            // the reserve never out-shines the lettering
  col += (hash21(fc) - .5) / 128.;
  gl_FragColor = vec4(col, 1.);
}`,
  },
  load: () => import("@/designs/flinque"),
};
