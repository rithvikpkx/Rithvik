import type { DesignMeta } from "../../lib/designs/types";

// Dev Board: the whole site laid out on a matte-black circuit board. The shader is the board itself (fixed, full
// screen, travelling with the page through `u_sy`): solder mask, the routing grid under it, and a gold via every
// fourth crossing. Three things happen on it:
//  - Warped Grid: the pointer is a lamp held over the board, and a lens. Every point of the grid is pulled toward
//    it (strongest one lens radius out, nothing at the centre or far away), so the lines crowd into a well; the
//    copper only shows near the lamp, and the vias under it turn from dull to bright gold.
//  - Soft pulses: up to four rings (`u_ring`: centre, radius, strength) travel outward from a click, pushing the
//    grid aside and lighting the lines they pass.
//  - Dolly: `u_zoom` (in doublings) zooms the grid about `u_vp`, the point the camera flies at. The grid is drawn
//    as two levels, each line set twice as fine as the last and faded in as the zoom passes it, so the line density
//    on screen never changes and after a whole number of octaves the board is exactly as it was.
// No time term: with `onDemand` a frame is drawn only when motion.ts moves the lamp, a ring, the page or the camera.
// A still board costs nothing.
export const META: DesignMeta = {
  id: "devboard", name: "Dev Board", mood: "matte black board, gold pads", dark: true,
  keywords: ["devboard", "dev board", "board", "pcb", "circuit", "chip", "microcontroller", "hardware", "embedded", "electronics", "solder", "copper", "gold", "silkscreen", "tinyml", "arduino", "trace"],
  swatch: ["#0C0F0E", "#F2F4EE", "#F0CF6E", "#7DF0C0"],
  cardFont: "\"Space Grotesk\", system-ui, sans-serif",
  fonts: "family=Space+Grotesk:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500",
  shader: {
    // solder mask, copper seen through it, gold, the mint of a signal
    colors: ["#0C0F0E", "#4A5E56", "#F0CF6E", "#7DF0C0"], scale: 0.66, onDemand: true,
    source: `uniform vec2 u_lamp;    // the lamp, in CSS px of the screen, y down
uniform float u_lens;   // how hard the lens pulls: about .5 at rest, 1 with the pointer on the board
uniform float u_sy;     // how far the board has travelled with the page, CSS px
uniform float u_zoom;   // the dolly: the grid's zoom in doublings (0 to 3)
uniform vec2 u_vp;      // the point the dolly flies at, on the board (CSS px, y down the board)
uniform vec4 u_ring[4]; // travelling rings: centre (screen CSS px), radius, strength
const float G = 28.;    // the grid's pitch in CSS px (depth.ts GRID)
// distance to the nearest line of a square grid of pitch g, per axis
vec2 toLine(vec2 b, float g){ return abs(fract(b / g + .5) - .5) * g; }
void main(){
  vec2 fc = gl_FragCoord.xy;
  vec2 css = vec2(fc.x, u_res.y - fc.y) / u_px;  // DOM coordinates, so motion.ts can hand over pointer positions as is
  vec2 view = u_res / u_px;
  float rl = min(view.x, view.y) * .24;          // the lens radius
  // the lens: sample from a little farther out, so the picture is drawn in toward the lamp
  vec2 d = u_lamp - css; float r2 = dot(d, d);
  vec2 p = css - d * (u_lens * .8 * rl * rl / (r2 + rl * rl));
  float glow = u_lens * exp(-r2 / (rl * rl * .9)) * .55;
  // rings: a soft wall of displacement moving outward, bright where it stands
  for (int i = 0; i < 4; i++) {
    vec4 q = u_ring[i];
    vec2 e = css - q.xy; float dl = length(e) + .001;
    float z = (dl - q.z) / (G * 1.4);
    float env = exp(-z * z) * q.w;
    p -= e / dl * env * G * .75;
    glow += env * .9;
  }
  // onto the board, through the dolly's zoom
  float z2 = exp2(u_zoom), fl = floor(u_zoom), fr = u_zoom - fl;
  vec2 b = (vec2(p.x, p.y + u_sy) - u_vp) / z2 + u_vp;
  float gA = G / exp2(fl), gB = gA * .5;         // this octave's pitch and the next one's, on the board
  float k = z2 * u_px;                           // board px to canvas px
  vec2 dA = toLine(b, gA) * k, dB = toLine(b, gB) * k;
  float line = max(1. - smoothstep(0., 1.3, min(dA.x, dA.y)), (1. - smoothstep(0., 1.3, min(dB.x, dB.y))) * fr);
  // a via at every fourth crossing (and the next octave's, fading in)
  float rv = 2.1 * u_px;
  float vA = 1. - smoothstep(rv - .8, rv + .8, length(toLine(b, gA * 4.)) * k);
  float vB = 1. - smoothstep(rv - .8, rv + .8, length(toLine(b, gB * 4.)) * k);
  float via = max(vA, vB * fr);
  // light: the lamp's pool on the mask, the copper it shows, the gold it catches
  float lr2 = dot(css - u_lamp, css - u_lamp);
  float pool = exp(-lr2 / (view.x * view.x * .14 + 1.));
  float lit = clamp(pool * (.55 + .45 * u_lens) + glow, 0., 1.);
  vec3 col = u_c0 * (.9 + .2 * fc.y / u_res.y);
  col += vec3(.035, .044, .04) * pool * (.4 + .6 * u_lens);
  col = mix(col, u_c1, line * (.2 + .8 * lit) * .85);
  col += u_c3 * line * max(glow - u_lens * .55, 0.) * .1; // a ring leaves a trace of signal green on the lines
  vec3 gold = mix(u_c2 * .26, u_c2, lit) + vec3(1., .95, .8) * exp(-lr2 / (rl * rl * .18)) * .35 * u_lens;
  col = mix(col, gold, via * (.6 + .4 * lit));
  // the corners fall away from the lamp's reach
  vec2 v = fc / u_res - .5;
  col *= 1. - .34 * dot(v, v);
  col += (hash21(fc) - .5) / 255.; // a fixed grain against banding (no time term: a still frame stays still)
  gl_FragColor = vec4(col, 1.);
}`,
  },
  load: () => import("@/designs/devboard"),
};
