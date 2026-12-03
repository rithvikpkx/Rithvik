import type { DesignMeta } from "../../lib/designs/types";

// Departures: the hero is a station hall's split-flap board. The shader draws the board's housing filled with blank
// flap cards (two halves on a hinge, the top a touch lighter), lit by one warm lamp that hangs top right and follows
// the pointer across the board. Flaps the pointer brushes fall once and land again; a press sends a wave of falling
// flaps out from it (`u_ev`: up to ten flutters, each a centre, a start time and a reach). There is no time term: the
// board draws on demand, and motion.ts advances `u_now` only while a flap is falling, so a still board costs nothing.
// The host is in the hero only; the Rift transition clips the hero (and so this canvas) as the page scrolls on.
export const META: DesignMeta = {
  id: "departures", name: "Departures", mood: "split-flap board, things shipping", dark: true,
  keywords: ["departures", "departure", "split-flap", "split flap", "flap", "solari", "station", "train", "railway", "airport", "board", "timetable", "platform", "amber", "led", "dot matrix", "black"],
  swatch: ["#0E0F12", "#F2EFE6", "#FFC533", "#FF6A1A"],
  cardFont: "\"Barlow Condensed\", \"Arial Narrow\", system-ui, sans-serif",
  fonts: "family=Barlow+Condensed:wght@500;600;700&family=Barlow:wght@400;500;600&family=JetBrains+Mono:wght@400;500",
  shader: {
    // housing, the card's top half, its bottom half, the hall lamp (all sRGB; the shader squares them into linear light)
    colors: ["#0A0A0C", "#2C2D32", "#1F2024", "#FFD9A0"], scale: 0.5, host: "#dp-world", onDemand: true,
    source: `uniform float u_cell;   // the board's card pitch, CSS px
uniform vec3 u_lamp;    // the hall lamp: centre in CSS px of the host (y down), and its strength 0..1
uniform float u_now;    // motion's clock, seconds; it only moves while a flap is falling
uniform vec4 u_ev[10];  // flutters: centre (CSS px), start (on u_now), reach (CSS px)
const float PI = 3.14159265;
vec3 lin(vec3 c){ return c * c; } // close enough to sRGB for a dark board, and cheap
void main(){
  vec2 fc = gl_FragCoord.xy;
  vec2 css = vec2(fc.x, u_res.y - fc.y) / u_px; // DOM coordinates, so motion.ts hands over pointer positions as is
  vec2 size = u_res / u_px;
  float aa = 1. / u_px;                          // one canvas pixel in CSS px: the anti-alias width
  float P = max(u_cell, 10.);
  vec2 id = floor(css / P), cen = (id + .5) * P, lq = css - cen;
  vec2 hs = vec2(P - max(2., P * .1)) * .5;     // the card's half size, a gap of housing round it
  float r = P * .07;
  vec2 cq = abs(lq) - (hs - r);
  float sd = length(max(cq, 0.)) + min(max(cq.x, cq.y), 0.) - r;
  float card = 1. - smoothstep(-aa, aa, sd);
  float v = lq.y / hs.y;                         // -1 at the card's top edge, 1 at its foot
  vec3 top = lin(u_c1), bot = lin(u_c2);
  vec3 c = v < 0. ? top * (1.06 - .14 * (v + 1.)) : bot * (.9 + .14 * v);
  // a falling flap: the latest flutter that has reached this card (a wave spreading at ~820 px/s)
  float ph = -1.;
  for (int i = 0; i < 10; i++) {
    vec4 e = u_ev[i];
    float d = length(cen - e.xy);
    float t = (u_now - e.z - d / 820.) / .36;
    if (d < e.w && t > 0. && t < 1.) ph = max(ph, t);
  }
  if (ph > 0.) {
    float s = cos(ph * PI);
    if (ph < .5) {                               // the top half folds down toward us, turning from the light
      if (v < 0. && v > -s) c = top * (.35 + .65 * s);
      float k = (v + s) * hs.y / 1.5;
      c += vec3(.012) * exp(-k * k) * step(v, 0.); // its edge catches the lamp
    } else if (v > 0. && v < -s) c = bot * (1.5 + .5 * s); // the next card's foot lands, lit on the way down
  }
  // the hinge: a dark split, a lit lip just under it
  float hy = abs(lq.y);
  c *= 1. - .8 * (1. - smoothstep(0., max(.9, P * .03), hy));
  c += lin(u_c3) * .004 * (1. - smoothstep(0., aa + .6, abs(lq.y - max(1.2, P * .045)))) * step(0., lq.y);
  // the hall lamp: a warm pool over the board and a soft sheen on the upper halves facing it
  vec2 dl = css - u_lamp.xy;
  float R = max(260., min(size.x, size.y) * .7);
  float pool = exp(-dot(dl, dl) / (R * R)) * u_lamp.z;
  c *= .5 + 1.25 * pool;
  c += lin(u_c3) * pool * .012 * (1. - smoothstep(-1., .2, v));
  vec3 col = mix(lin(u_c0) * (.85 + .5 * pool), c, card);
  // the hall's corners fall away into the dark
  vec2 uv = css / size - .5;
  col *= 1. - .5 * smoothstep(.32, .95, length(uv * vec2(1., 1.2)));
  col = sqrt(max(col, 0.));
  col += (hash21(fc) - .5) / 255.; // a fixed grain against banding (no time term: a still board stays still)
  gl_FragColor = vec4(col, 1.);
}`,
  },
  load: () => import("@/designs/departures"),
};
