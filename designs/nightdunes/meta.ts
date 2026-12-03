import type { DesignMeta } from "../../lib/designs/types";

// Night Dunes: a night walk. The shader is the sky behind the whole page: a deep ultramarine gradient with a fixed
// field of cream stars that slides a little as the camera walks (`u_cam`). Three things happen in it, all driven by
// motion.ts and none on a clock, so it is drawn on demand and a still page costs nothing:
// - Warp: thin star streaks travel outward along rays from the pointer (`u_ptr`, `u_warp.x` = how much, `.z` = their
//   phase), and a click punches a short hyperspace burst (`u_warp.y`): longer, faster dashes and a flash at the origin.
// - Fog Map: inside `u_map` (the About section's place tiles, in CSS px) the sky opens onto a night survey map
//   (fbm terrain with moonlit hillshade, cream contour lines, lakes and level-set rivers) under a drifting cloud deck
//   that parts around `u_fog.xy` (the pointer) and closes in again toward the rectangle's edge, so it has no edge.
// - The camp: a low warm glow at `u_camp`, the only warm light in the look, when the walk reaches the tent.
// The dunes, the walker and the tent are inline SVG over this canvas (index.tsx), not part of the shader.
export const META: DesignMeta = {
  id: "nightdunes", name: "Night Dunes", mood: "ultramarine night, inked dunes, one walker", dark: true,
  keywords: ["nightdunes", "night dunes", "dunes", "dune", "desert", "moon", "moonlit", "walker", "journey", "inked", "illustration", "storybook", "ultramarine", "warp", "camp", "tent", "zipper", "hand-drawn", "hand-lettered"],
  swatch: ["#14219A", "#F1E6CA", "#0C0B12", "#F4A63C"],
  cardFont: "\"Caveat Brush\", \"Caveat\", cursive",
  fonts: "family=Caveat+Brush&family=Caveat:wght@500;700&family=Lora:ital,wght@0,400;0,500;0,600;1,400&family=JetBrains+Mono:wght@400;500",
  shader: {
    // the sky's three stops top to bottom, then the cream of the stars, streaks and contour lines
    colors: ["#0C1464", "#14219A", "#1B2DB6", "#F1E6CA"], scale: 0.6, onDemand: true, // no clock: motion.ts asks for every frame
    source: `uniform vec2 u_ptr;   // where the streaks radiate from: the pointer, eased, in CSS px (y down)
uniform vec3 u_warp;  // x: streak amount 0..1, y: burst 0..1, z: streak phase (seconds; a burst runs it faster)
uniform float u_cam;  // how far the stars have slid against the walk, in CSS px (a small share of the ground covered)
uniform vec4 u_map;   // the fog map's rectangle (x, y, width, height) in CSS px, y down; width 0 means no map on screen
uniform vec4 u_fog;   // the clearing in the cloud (x, y, radius) in CSS px, and the cloud's own time in w
uniform vec3 u_camp;  // the camp fire's glow (x, y in CSS px, strength 0..1)
const float TAU = 6.2831853;
const mat2 ROT = mat2(.8, .6, -.6, .8);
const vec2 LH = vec2(-.55, -.6); // where the moon stands, for the map's hillshade and the cloud's lit side
float h1(float n){ return fract(sin(n * 91.3458) * 47453.5453); }
float f4(vec2 p){ float s = 0., a = .5; for (int i = 0; i < 4; i++) { s += a * vnoise(p); p = ROT * p * 2.02 + 11.3; a *= .5; } return s / .9375; }
float f3(vec2 p){ float s = 0., a = .5; for (int i = 0; i < 3; i++) { s += a * vnoise(p); p = ROT * p * 2.02 + 11.3; a *= .5; } return s / .875; }
// rivers are the level set of a slow noise field: closed, meandering, never crossing
float river(vec2 p){ return abs(f3(p * .62 + vec2(7.3, 1.9)) - .5); }
float height(vec2 p){
  float b = f4(p * 1.25 + vec2(2.7, 5.1));
  float r = 1. - abs(2. * vnoise(p * 3.1 + vec2(9.1, 3.3)) - 1.);
  float r2 = 1. - abs(2. * vnoise(p * 6.7 + vec2(1.7, 8.2)) - 1.);
  float h = b * .8 + smoothstep(.5, .8, b) * (r * r * .15 + r2 * .055); // ridged detail only on the high ground
  float rv = river(p);
  return h - .05 * exp(-rv * rv * 1100.) * (1. - smoothstep(.5, .7, b)); // rivers cut shallow valleys in the lowlands
}
void main(){
  vec2 fc = gl_FragCoord.xy;
  vec2 css = vec2(fc.x, u_res.y - fc.y) / u_px; // DOM coordinates, so motion.ts can hand over boxes as they are
  vec2 vp = u_res / u_px;                       // the viewport in CSS px
  vec2 uv = css / vp;
  // the night: three stops of ultramarine, a touch brighter toward the horizon
  vec3 col = mix(u_c0, u_c1, smoothstep(0., .46, uv.y));
  col = mix(col, u_c2, smoothstep(.46, .78, uv.y));
  col = mix(col, u_c2 * 1.08, smoothstep(.78, 1., uv.y));
  // a fixed field of stars, one maybe in each cell, thinning out toward the ground; the camera barely moves them
  vec2 gq = (css + vec2(u_cam, 0.)) / 27.;
  vec2 gi = floor(gq), lp = fract(gq);
  float sh = hash21(gi);
  vec2 sp = vec2(hash21(gi + 7.1), hash21(gi + 3.7)) * .76 + .12;
  float thin = smoothstep(.2, .85, uv.y);
  float star = step(.84 + .15 * thin, sh) * (1. - smoothstep(.025, .06 + .06 * hash21(gi + 1.3), length(lp - sp)));
  col += u_c3 * star * (.5 + .5 * hash21(gi + 5.9));
  // the camp: the only warm light, low on the ground
  float fire = u_camp.z * exp(-length((css - u_camp.xy) * vec2(1., 1.7)) / (vp.y * .17));
  col = mix(col, vec3(1., .6, .2), fire * .6); // mixed in, not added: orange light added to blue would turn mauve
  // Warp: dashes travelling outward along rays from the pointer, about a pixel wide, longer and faster in a burst
  float amt = u_warp.x, burst = u_warp.y;
  if (amt + burst > .004) {
    vec2 d = css - u_ptr;
    float r = length(d), ang = atan(d.y, d.x), R = vp.y * .36;
    float eye = smoothstep(R * .12, R * .55, r);          // calm right around the pointer
    float grow = .3 + .7 * smoothstep(0., vp.y * .7, r);  // brighter as they leave
    vec3 sk = vec3(0.);
    for (int j = 0; j < 3; j++) {
      float fl = float(j);
      float n = 70. + fl * 58.;
      float ca = (ang / TAU + .5) * n + fl * .37;
      float id = floor(ca);
      float f = abs(fract(ca) - .5);
      float a1 = h1(id + fl * 131.), a2 = h1(id * 1.37 + fl * 17. + 5.);
      float per = vp.y * (.42 + .5 * a1);
      float q = fract(a1 * 9. + u_warp.z * (.22 + .8 * a2) - r / per);
      float len = .14 + .3 * a2 + .4 * burst;
      float dash = pow(max(0., 1. - q / len), 2.) * smoothstep(0., .02, q);
      float w = max(.7 + .9 * a2, 1.15 / u_px);           // never thinner than the canvas can draw
      float lm = 1. - smoothstep(w * .5, w * 1.2, f * TAU * r / n);
      float on = step(.38, h1(id * 2.11 + fl * 7.));
      sk += mix(vec3(.6, .74, 1.), u_c3, a2) * dash * lm * on;
    }
    col += sk * eye * grow * (.8 * amt + 1.6 * burst);
    col += vec3(.16, .24, .62) * exp(-r / (R * .9)) * (.14 * amt + .7 * burst);
    col += vec3(.75, .85, 1.) * burst * burst * .34 * exp(-r / (R * 1.4));
  }
  // Fog Map: a night survey map seen through a hole in the cloud, where the About places sit
  if (u_map.z > 1.) {
    vec2 mc = u_map.xy + .5 * u_map.zw;
    float rad = min(150., .45 * min(u_map.z, u_map.w));
    vec2 ed = abs(css - mc) - .5 * u_map.zw + rad;
    float edge = length(max(ed, 0.)) + min(max(ed.x, ed.y), 0.) - rad; // distance to a rounded box: under 0 inside
    edge += (f3(css * .0075 + 3.1) - .5) * 160.;                        // a cloud bank has no straight side
    float m = 1. - smoothstep(-110., 0., edge);
    if (m > .003) {
      float wpp = 1. / 420.;                           // world units per CSS px: the land keeps its size at any width
      vec2 p = (css - mc) * wpp;
      p.y += (mc.y - vp.y * .5) * wpp * .16;           // the land slides a little as the section passes: it lies deeper than the tiles
      vec2 pt = p + vec2(-1.3, -.2);
      const float e = .006;
      float h0 = height(pt), hx = height(pt + vec2(e, 0.)), hy = height(pt + vec2(0., e));
      vec2 g = vec2(hx - h0, hy - h0) / e;
      vec3 nrm = normalize(vec3(-g * .9, 1.));
      float lit = clamp(dot(nrm, normalize(vec3(LH, .62))), 0., 1.);
      float can = .5 * vnoise(p * 70.) + .5 * vnoise(p * 141.);
      vec3 land = mix(vec3(.11, .18, .44), vec3(.05, .1, .29) * (.6 + .8 * can), smoothstep(.315, .36, h0 + (can - .5) * .04));
      land = mix(land, vec3(.2, .22, .44) * (.82 + .36 * can), smoothstep(.5, .56, h0 + (can - .5) * .03));
      land = mix(land, vec3(.6, .65, .88), smoothstep(.63, .69, h0 + (can - .5) * .03));
      land *= .5 + .95 * lit;
      // contour lines in cream, kept about a pixel wide by dividing by the slope
      float cl = abs(fract(h0 * 24.) - .5) / 24.;
      float line = 1. - smoothstep(.5, 1.5, cl / (length(g) * wpp * max(1., 1.1 / u_px) + 1e-5));
      land = mix(land, u_c3, .26 * line * smoothstep(.27, .3, h0));
      // water: lakes below the datum and rivers in the lowlands, with a moving glint of moonlight
      float rv = river(pt);
      float riv = (1. - smoothstep(.0028, .0055, rv)) * (1. - smoothstep(.44, .5, h0));
      float wat = max(1. - smoothstep(.25, .262, h0), riv);
      vec3 wc = mix(vec3(.17, .32, .7), vec3(.05, .1, .36), smoothstep(0., .06, .255 - h0));
      wc += u_c3 * pow(vnoise(p * 190. + vec2(u_fog.w * .5, u_fog.w * .21)), 14.) * .35;
      land = mix(land, wc, wat);
      // the cloud deck rides above the ground and drifts; it parts around the clearing and closes toward the edge
      vec2 pc = p + vec2(u_fog.w * .017, u_fog.w * .006);
      vec2 q2 = pc * 1.85;
      q2 += .34 * vec2(vnoise(pc * 3.1 + u_fog.w * .03), vnoise(pc * 3.1 + vec2(5.2, 1.3) - u_fog.w * .03));
      float dn = f4(q2);
      float dl = f4(q2 + LH * .11);
      float fd = length(css - u_fog.xy) / max(u_fog.z, 1.);
      float open = 1. - smoothstep(.42, 1.12, fd + (vnoise(pc * 6.5) - .5) * .55);
      float shut = .7 * smoothstep(-210., -60., edge);
      float a = smoothstep(.45, .63, dn + .13 - open * .8 + shut);
      float rel = clamp((dn - dl) * 5.5, -1., 1.);
      vec3 cc = mix(vec3(.07, .11, .42), vec3(.47, .54, .9), .5 + .5 * rel);   // moonlit: a dark blue underside, a pale lit shoulder
      cc *= .78 + .4 * smoothstep(.3, .85, dn);                                 // thicker cloud catches more light
      float sa = smoothstep(.45, .63, f3(q2 + LH * .2) + .13 - open * .8 + shut);
      land *= 1. - .45 * sa;                                                     // the cloud's shadow on the ground
      land = mix(land, vec3(.2, .26, .6), .12 * (1. - open));                    // thin haze outside the clearing
      col = mix(col, mix(land, cc, a), m * mix(1., smoothstep(.28, .62, dn), smoothstep(-150., -20., edge))); // the bank frays into wisps at its rim
    }
  }
  vec2 v = uv - .5;
  col *= 1. - .36 * dot(v, v);
  col += (hash21(fc) - .5) * .014; // a fixed grain against banding (no time term: a still frame stays still)
  gl_FragColor = vec4(col, 1.);
}`,
  },
  load: () => import("@/designs/nightdunes"),
};
