import type { DesignMeta, ShaderSpec } from "../../lib/designs/types";

// Chladni: a lathe-turned bronze plate clamped at its centre (the portrait is the bolt), sand scattered on it. The
// plate rings in one square-plate eigenmode f(u, v) = cos(nπu)cos(mπv) ± cos(mπu)cos(nπv); sand is thrown where the
// plate moves and comes to rest on the nodal lines, so the figure draws itself. The canvas is the plate and nothing
// else (hosted behind the hero portrait), so it is small.
//  - Background pass: the turned metal (per-ring tone, the bow-tie highlight of a lathed face pointing at `u_lamp`,
//    a bevel), the ridge of fine sand as a stipple (gathering on the new mode's lines while the last mode's is shaken
//    apart), and its shadow. All analytic in the mode.
//  - Point pass: the grains that move. Each one's resting place is found in the vertex shader (a few Newton steps down
//    |f| to the nearest nodal line, for the last mode and the new one); `u_settle` slides it between the two while it
//    hops in proportion to how hard the plate moves under it. The demo did this for 3,000 grains on the CPU per frame.
// No time term anywhere: motion.ts eases `u_settle` to 1 after a mode change and then stops, and `onDemand` asks the
// runtime for a frame only when a uniform changes, so a plate at rest draws nothing.
const SHADER: ShaderSpec = {
  colors: ["#1A1510", "#43382C", "#FFD696", "#EFE6CC"], scale: 0.8, host: "#ch-plate", onDemand: true,
  source: `uniform vec3 u_mode;    // the mode the plate rings in: (n, m, sign)
uniform vec3 u_prev;    // the mode the sand is leaving; sign 0 = none (a bare plate, or sand long settled)
uniform float u_settle; // 0 = the sand has just been thrown, 1 = at rest on the nodal lines
uniform vec2 u_lamp;    // toward the lamp from the plate's centre, y up
const float PI = 3.14159265;
const vec3 SAND = vec3(.925, .878, .769);
// the plate's displacement f at p (0-1 across the plate) and its gradient
vec3 fg(vec2 p, vec3 k){
  vec2 a = PI * p;
  float cnu = cos(k.x * a.x), snu = sin(k.x * a.x), cmv = cos(k.y * a.y), smv = sin(k.y * a.y);
  float cmu = cos(k.y * a.x), smu = sin(k.y * a.x), cnv = cos(k.x * a.y), snv = sin(k.x * a.y);
  return vec3(cnu * cmv + k.z * cmu * cnv, PI * (-k.x * snu * cmv - k.z * k.y * smu * cnv), PI * (-k.y * cnu * smv - k.z * k.x * cmu * snv));
}
// how much sand mode k gathers at p: 1 on a nodal line, falling off over w (|f| / |grad f| is the distance to the line)
float ridge(vec2 p, vec3 k, float w){
  if (k.z == 0.) return 0.;
  vec3 q = fg(p, k);
  float d = abs(q.x) / (length(q.yz) + .6);
  return exp(-d * d / (2. * w * w));
}
void main(){
  vec2 fc = gl_FragCoord.xy, uv = fc / u_res;
  vec2 c = uv - .5;
  float r = length(c), px = u_px / u_res.x;                    // px: one CSS pixel in plate units
  // bronze, lit from the top left
  vec3 col = mix(u_c0, u_c1, clamp(.5 + (c.y - c.x) * .672, 0., 1.));
  // the lathe's turning marks: every ring a hair lighter or darker
  float k = hash21(vec2(floor(r / (1.35 * px)), 7.));
  col *= 1. + (k - .5) * .16;
  // turned metal answers a lamp with two lobes along the line to it (a bow-tie), sparkling ring by ring
  float al = abs(dot(c / max(r, 1e-4), normalize(u_lamp + vec2(1e-5, 0.))));
  col += u_c2 * (pow(al, 40.) * .2 + pow(al, 6.) * .05) * (.5 + k) * smoothstep(0., .06, r) * (1. + .15 * u_voice.x); // RAG's voice: the glint swells
  // the ridges of fine sand, too fine for the grain pass: the new mode's gathers as the sand settles (s), the last
  // mode's is shaken wider and thinner until it is gone (o)
  float s = u_settle, o = 1. - s;
  // their shadow, cast down and to the right
  vec2 sp = uv + vec2(-.9, 1.4) * px;
  col *= 1. - .26 * max(ridge(sp, u_mode, .010) * s * s, ridge(sp, u_prev, .010 * (1. + 4. * s)) * o * o);
  // the sand itself, stippled a canvas pixel or two at a time
  float g = max(1., floor(u_px * 1.2 + .5));
  vec2 cell = floor(fc / g);
  float lie = step(hash21(cell + vec2(0., 3.)), max(ridge(uv, u_mode, .0075) * s * s * s, ridge(uv, u_prev, .0075 * (1. + 5. * s)) * o * o * o) * .8);
  col = mix(col, SAND * (.62 + .38 * hash21(cell + vec2(9., 0.))), lie);
  // the bevel: lit on the top and left edges, in shade on the others
  vec2 lo = uv / px, hi = (1. - uv) / px;
  col += u_c2 * .3 * max(smoothstep(1.8, 0., hi.y), smoothstep(1.8, 0., lo.x));
  col *= 1. - .55 * max(smoothstep(2.2, 0., lo.y), smoothstep(2.2, 0., hi.x));
  col += (hash21(fc) - .5) * .022;
  gl_FragColor = vec4(col, 1.);
}`,
  points: {
    count: 8000, // the runtime trims by canvas area: about 4,200 grains on a laptop's plate, 2,700 on a phone's
    vertex: `attribute vec4 a_seed;
uniform vec3 u_mode;    // the mode the plate rings in: (n, m, sign)
uniform vec3 u_prev;    // the mode the sand is leaving; sign 0 = none: the grains start from where they fell
uniform float u_settle; // 0 = just thrown, 1 = at rest
uniform float u_vib;    // 0-1: how hard the plate is being bowed
uniform float u_hop;    // changes every frame the sand is moving, so each hop lands somewhere new
varying float v_tone;
const float PI = 3.14159265;
vec3 fg(vec2 p, vec3 k){
  vec2 a = PI * p;
  float cnu = cos(k.x * a.x), snu = sin(k.x * a.x), cmv = cos(k.y * a.y), smv = sin(k.y * a.y);
  float cmu = cos(k.y * a.x), smu = sin(k.y * a.x), cnv = cos(k.x * a.y), snv = sin(k.x * a.y);
  return vec3(cnu * cmv + k.z * cmu * cnv, PI * (-k.x * snu * cmv - k.z * k.y * smu * cnv), PI * (-k.y * cnu * smv - k.z * k.x * cmu * snv));
}
// where a grain thrown at p comes to rest in mode k: Newton steps down |f| to the nearest nodal line (each capped, so
// a grain on an antinode, where the gradient vanishes, is not flung across the plate), then w off the line, so the
// lines have the width of a ridge of sand
vec2 rest(vec2 p, vec3 k, float w){
  if (k.z == 0.) return p;
  vec3 q;
  for (int i = 0; i < 7; i++) {
    q = fg(p, k);
    vec2 d = q.x * q.yz / (dot(q.yz, q.yz) + 4.);
    p = clamp(p - d * min(1., .06 / max(length(d), 1e-5)), .006, .994);
  }
  q = fg(p, k);
  return clamp(p + normalize(q.yz + 1e-4) * w, .004, .996);
}
void main(){
  float w = (a_seed.z + a_seed.w - 1.) * .012;                 // most grains on the line, a few beside it
  vec2 a = rest(a_seed.xy, u_prev, w), b = rest(a_seed.xy, u_mode, w);
  float t = clamp(u_settle * 1.35 - a_seed.z * .35, 0., 1.);  // every grain leaves at its own moment
  t = t * t * (3. - 2. * t);
  vec2 p = mix(a, b, t);
  // a grain hops as far as the plate moves under it: wildly on an antinode, hardly at all near a line
  float amp = abs(fg(p, u_mode).x) * .5;
  vec2 j = vec2(hash21(a_seed.xy * 91.7 + u_hop), hash21(a_seed.yx * 53.3 + u_hop * 1.7)) - .5;
  p = clamp(p + j * (amp * (1. - t) * .05 + (u_vib + .15 * u_voice.x) * (.004 + amp * .03)), .004, .996); // RAG's voice bows the plate, faintly
  v_tone = .72 + .28 * a_seed.w;
  gl_Position = vec4(p * 2. - 1., 0., 1.);
  gl_PointSize = max(1.5, (1.5 + a_seed.z * .8) * u_px);
}`,
    fragment: `varying float v_tone;
void main(){
  float a = smoothstep(.5, .28, length(gl_PointCoord - .5));
  gl_FragColor = vec4(u_c3 * v_tone, a * .9);
}`,
  },
};

export const META: DesignMeta = {
  id: "chladni", name: "Chladni", mood: "bowed bronze, sand finds silence", dark: true,
  keywords: ["chladni", "plate", "sand", "bronze", "resonance", "eigenmode", "vibration", "acoustics", "physics", "nodal", "harmonic", "rake", "garden", "zen", "brass"],
  swatch: ["#17130F", "#ECE0C4", "#8C6B3F", "#E4C68E"],
  cardFont: "\"Fraunces\", Georgia, serif",
  fonts: "family=Fraunces:ital,opsz,wght@0,9..144,400..700;1,9..144,400..700&family=Fragment+Mono&family=Instrument+Sans:wght@400..600",
  shader: SHADER,
  load: () => import("@/designs/chladni"),
};
