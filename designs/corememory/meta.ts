import type { DesignMeta, ShaderSpec } from "../../lib/designs/types";

// Core Memory: a 16 x 11 plane of magnetic-core memory, photographed like a museum specimen under one raking lamp.
// One shader in the hero, one WebGL context, three jobs:
//  - the plane itself: a cream mount, the FR4 frame and its cast shadow, the ivory window, solder pads, copper X/Y
//    drive wires, the enamelled sense wire on the diagonal, and 176 ferrite cores, each a shaded ring with a cast
//    shadow. `u_mem` holds the real bytes (the owner's name in ASCII, two per row); a core storing a 1 glows in its
//    hole. `u_read` is the read pulse on one word's X wire and the bracket under it; `u_flip` is a core turning over.
//  - the loupe (`u_loupe`): the same scene sampled 2.25x closer inside a brass rim, so it is crisp at any size
//    (the prototype redrew vectors into a 2D canvas; here it is one changed coordinate).
//  - the Pinscreen portrait effect (`u_pt`, `u_lean`, `u_pin`): while the portrait is pressed, the photo is masked
//    away (fx.css) and this pass draws a pin-art relief in its disc: a hex grid of steel pins whose heights and tones
//    portrait-fx.tsx computes from the photo's own brightness and packs into `u_pin`.
// No time term and `onDemand`: a frame is drawn only when motion.ts or the pinscreen changes a uniform, so a resting
// hero costs nothing. Everything is in CSS px of the hero, y down. Budget: 136 + 11 uniform vectors for the arrays
// plus a handful of scalars, about 160; a GPU that offers fewer fails to link and the CSS still stands in.
const SHADER: ShaderSpec = {
  colors: ["#EEE8DD", "#2E2722", "#A9622A", "#26302A"], scale: 0.8, host: "#cm-plane", onDemand: true,
  source: `#define COLS 16.
#define ROWS 11.
#define NV 136
#define PCOL 31.
#define PROW 35.
uniform vec4 u_plane;   // core (0,0)'s cell: its top-left (x, y) and the pitch; pitch 0 = not laid out yet
uniform vec2 u_mem[11]; // the stored bytes, one row each: (left, right)
uniform vec4 u_read;    // the read pulse: (row, 0 = left byte or 1 = right, travel 0..1, strength)
uniform vec4 u_flip;    // a core turning over: (col, row, progress 0..1, the bit it held); progress 0 = none
uniform vec4 u_loupe;   // the loupe: (x, y, radius, presence 0..1)
uniform vec4 u_pt;      // pinscreen: the photo's disc (cx, cy, r), and 1 while its pins are up
uniform vec2 u_lean;    // pinscreen: how far a full-height pin's head leans, in pin pitches
uniform vec4 u_pin[NV]; // pinscreen: per pin 6 bits of height + 6 of tone; two pins a float, eight a vec4
const vec3 LAMP = vec3(-.52, -.6, .61); // the museum lamp: raking in from the upper left

float box(vec2 q, vec2 h, float r){ vec2 d = abs(q) - h + r; return length(max(d, 0.)) + min(max(d.x, d.y), 0.) - r; }
// signed distance to an ellipse's outline (first order: exact enough within a ring's width)
float ell(vec2 q, vec2 ab){ q += 1e-4; float f = length(q / ab), g = length(q / (ab * ab)); return f * (f - 1.) / g; }
// the bit a core stores: its row's byte from u_mem, most significant bit on the left
float bitAt(float row, float col){
  vec2 m = vec2(0.);
  for (int i = 0; i < 11; i++) if (abs(float(i) - row) < .5) m = u_mem[i];
  float b = col < 7.5 ? m.x : m.y, k = mod(col, 8.);
  float w = k < .5 ? 128. : k < 1.5 ? 64. : k < 2.5 ? 32. : k < 3.5 ? 16. : k < 4.5 ? 8. : k < 5.5 ? 4. : k < 6.5 ? 2. : 1.;
  return mod(floor(b / w + .001), 2.);
}

// the mount and the plane at scene point sp; aa = scene px per canvas pixel (smaller inside the loupe)
vec3 scene(vec2 sp, float aa, vec2 S, vec2 fc){
  vec2 uv = sp / S;
  // the mount: cream card, bright under the lamp, warmer and darker toward the far corner
  vec3 c = mix(vec3(.949, .929, .894), vec3(.898, .867, .812), clamp(uv.x * .34 + uv.y * .78, 0., 1.));
  c = mix(c, vec3(.98, .965, .937), max(0., 1. - length(uv / vec2(.9, .8)) / .62));
  c = mix(c, vec3(.549, .412, .255), .2 * max(0., 1. - length((1. - uv) / vec2(.8, .75)) / .7));
  c *= 1. - .028 * hash21(fc) - .014 * vnoise(sp * vec2(.7, .06));
  float P = u_plane.z;
  if (P < 1.) return c;
  vec2 g = (sp - u_plane.xy) / P, cb = vec2(COLS, ROWS) * .5, q = g - cb, hb = cb + .8;
  float w = aa / P; // one canvas pixel, in pitches
  float sdB = box(q, hb, .22);
  if (sdB > 60. / P) return c;
  // the board's shadow on the card
  c = mix(c, vec3(.235, .157, .059), .32 * (1. - smoothstep(-10. / P, 26. / P, box(q - vec2(8., 14.) / P, hb, .22))));
  float inB = 1. - smoothstep(-w, w, sdB);
  if (inB <= 0.) return c;

  // the frame: dark green laminate, a little weave, its lamp-side edges catching light
  vec3 b = vec3(.149, .188, .165) * (1. - .09 * (q.x / hb.x + q.y / hb.y) + .06 * (vnoise(sp * .8) - .5));
  vec2 de = hb - abs(q);
  b += smoothstep(-3.5 / P, -.5 / P, sdB) * (de.x < de.y ? -sign(q.x) : -sign(q.y)) * .06;
  // solder pads where every wire leaves the window
  float pr = max(1.2 / P, .13);
  vec2 pq = vec2(9.);
  if (g.y > 0. && g.y < ROWS) pq = vec2(g.x < cb.x ? g.x + .4 : g.x - COLS - .4, fract(g.y) - .5);
  if (g.x > 0. && g.x < COLS) { vec2 t = vec2(fract(g.x) - .5, g.y < cb.y ? g.y + .4 : g.y - ROWS - .4); if (dot(t, t) < dot(pq, pq)) pq = t; }
  float pd = length(pq);
  vec3 pc = vec3(.722, .478, .251) * (1. - .4 * smoothstep(.3, 1., pd / pr));
  pc = mix(pc, vec3(1., .84, .63), .8 * (1. - smoothstep(.38 * pr - w, .38 * pr + w, length(pq + pr * .3))));
  b = mix(b, vec3(.06, .08, .07), .5 * (1. - smoothstep(pr, pr + .07, length(pq - vec2(.03, .04)))));
  b = mix(b, pc, 1. - smoothstep(pr - w, pr + w, pd));

  // the window: ivory backing; the frame stands proud of it, so its top and left edges shade the backing
  float sdW = box(q, cb + .2, 0.), inW = 1. - smoothstep(-w, w, sdW);
  vec3 wc = mix(vec3(.957, .937, .902), vec3(.867, .831, .765), clamp(((g.x + .2) / (COLS + .4) + (g.y + .2) / (ROWS + .4)) * .5, 0., 1.));
  wc *= 1. - .2 * exp(-max(g.x + .2, 0.) / .2) - .24 * exp(-max(g.y + .2, 0.) / .26);
  b = mix(b, wc, inW);
  b = mix(b, vec3(.118, .078, .039), .35 * (1. - smoothstep(.6 / P - w, .6 / P + w, abs(sdW))));

  // copper X and Y drive wires (round: a thin bright line on the lamp side), each with a soft shadow on the backing
  float lw = max(.6 / P, .045), hl = lw * .5;
  vec2 f = fract(g) - .5;
  float inX = step(-.4, g.x) * step(g.x, COLS + .4) * step(0., g.y) * step(g.y, ROWS);
  float inY = step(-.4, g.y) * step(g.y, ROWS + .4) * step(0., g.x) * step(g.x, COLS);
  b *= 1. - .16 * inW * max(inX * (1. - smoothstep(hl, hl + .04, abs(f.y - .05))), inY * (1. - smoothstep(hl, hl + .04, abs(f.x - .035))));
  vec3 cu = vec3(.663, .384, .165), cuL = vec3(1., .84, .63);
  vec2 hi2 = (f + hl * .5) / (hl * .5); hi2 *= hi2; // squared by hand: pow() of a negative base is undefined
  b = mix(b, mix(cu, cuL, .7 * exp(-hi2.y)), inX * (1. - smoothstep(hl - w, hl + w, abs(f.y))));
  b = mix(b, mix(cu, cuL, .7 * exp(-hi2.x)), inY * (1. - smoothstep(hl - w, hl + w, abs(f.x))));
  // the enamelled sense wire, threading every core on the diagonal
  float sd = abs(fract(g.x - g.y + .5) - .5) * .7071;
  b = mix(b, vec3(.463, .173, .078), .55 * inW * step(0., g.y) * step(g.y, ROWS) * (1. - smoothstep(lw * .33 - w, lw * .33 + w, sd)));

  // the read pulse: current on one word's X wire, brightest where it is now
  float pst = u_read.w, onRow = step(abs(floor(g.y) - u_read.x), .5), xl = g.x - u_read.y * 8.;
  if (pst > 0. && onRow > .5 && xl > -.15 && xl < 8.15) {
    float dd = (xl - u_read.z * 8.) / 1.3, i = (.18 + .82 * exp(-dd * dd)) * pst, hz = max(3. / P, .06);
    float line = 1. - smoothstep(lw * .95 - w, lw * .95 + w, abs(f.y));
    b = mix(b, vec3(1., (150. + 70. * i) / 255., (60. + 60. * i) / 255.), max(line, .5 * exp(-f.y * f.y / (2. * hz * hz))) * i);
  }

  // the cores: a ferrite ring on every crossing, tilted 45 degrees one way or the other, lit as a torus
  if (g.x > 0. && g.x < COLS && g.y > 0. && g.y < ROWS) {
    vec2 id = floor(g);
    float s = mod(id.x + id.y, 2.) > .5 ? 1. : -1., bit = bitAt(id.y, id.x), sy = 1., glint = 0.;
    if (u_flip.z > 0. && u_flip.z < 1. && abs(id.x - u_flip.x) < .5 && abs(id.y - u_flip.y) < .5) {
      // turning over: the ring passes through edge-on, showing the old bit until halfway
      sy = max(abs(cos(3.14159 * u_flip.z)), .05); glint = sin(3.14159 * u_flip.z) * .9;
      if (u_flip.z < .5) bit = u_flip.w;
    }
    vec2 ab = vec2(.295, .1656 * sy);
    float hw = .0648;
    vec2 qs = f - vec2(.08, .11), es = .7071 * vec2(qs.x + s * qs.y, qs.y - s * qs.x);
    b = mix(b, vec3(.216, .137, .059), .42 * (1. - smoothstep(-.03, .12, abs(ell(es, ab)) - hw)));
    // a magnetised core (a 1) glows in its hole, a little brighter while RAG speaks
    vec2 e = .7071 * vec2(f.x + s * f.y, f.y - s * f.x);
    float rho = length(f) / .306;
    float glow = rho < .5 ? mix(.95, .38, rho * 2.) : mix(.38, 0., clamp(rho * 2. - 1., 0., 1.));
    b = mix(b, vec3(.949, .502, .125), min(1., bit * glow * (1. + .15 * u_voice.x)) * (1. - smoothstep(1. - w * 4., 1. + w * 4., length(e / vec2(.324, .27 * sy)))));
    float d = ell(e, ab), t = clamp(d / hw, -1., 1.);
    vec2 ne = normalize(e / (ab * ab) + 1e-5), n2 = .7071 * vec2(ne.x - s * ne.y, s * ne.x + ne.y);
    vec3 n = normalize(vec3(n2 * t, sqrt(1. - t * t) + .15)), L = normalize(LAMP);
    float dif = max(dot(n, L), 0.), spc = pow(max(dot(n, normalize(L + vec3(0., 0., 1.))), 0.), 22.);
    vec3 rc = vec3(.2, .168, .145) * (.3 + 1.75 * dif) + vec3(1., .93, .84) * spc * .5;
    rc = mix(rc, vec3(1., .745, .431), glint * (1. - smoothstep(hw * .5 - w, hw * .5 + w, abs(d))));
    b = mix(b, rc, 1. - smoothstep(hw - w, hw + w, abs(d)));
  }

  // the bracket under the word being read
  if (pst > 0. && onRow > .5) {
    float by = u_read.x + 1. - 1.5 / P, bx0 = u_read.y * 8. + .12, bx1 = bx0 + 7.76, hp = .5 / P;
    float bl = (1. - smoothstep(hp - w, hp + w, abs(g.y - by))) * step(bx0 - hp, g.x) * step(g.x, bx1 + hp);
    float tk = (1. - smoothstep(hp - w, hp + w, min(abs(g.x - bx0), abs(g.x - bx1)))) * step(by - 3.5 / P, g.y) * step(g.y, by + hp);
    b = mix(b, vec3(.478, .267, .086), max(bl, tk) * .9 * pst);
  }
  return mix(c, b, inB);
}

vec3 steel(float b){
  vec3 lo = vec3(.078, .094, .118), mid = vec3(.463, .51, .565), hi = vec3(.839, .871, .91);
  return b < .5 ? mix(lo, mid, b * 2.) : b < .82 ? mix(mid, hi, (b - .5) / .32) : mix(hi, vec3(1.), (b - .82) / .18);
}
// the pinscreen at x (px from the disc's top-left; D = its diameter): a hex grid of pins, 30 pitches across. A pin's
// head leans by its height, so the seven pins around a pixel are tested and the tallest head over it wins.
vec3 pins(vec2 x, float D, float aa){
  float pitch = D / 30., w = aa / pitch;
  vec2 u = x / pitch;
  float j0 = floor(u.y / .866), odd = mod(j0, 2.), i0 = floor(u.x - odd * .5 + .5);
  float shaft = 0., top = -1., ta = 0., tb = 0.;
  vec2 tq = vec2(0.);
  for (int k = 0; k < 7; k++) {
    float dj = k < 3 ? 0. : k < 5 ? -1. : 1.;
    float di = k == 0 ? 0. : k == 1 ? -1. : k == 2 ? 1. : (k == 3 || k == 5) ? odd - 1. : odd;
    float cj = j0 + dj, ci = i0 + di;
    if (cj < 0. || cj > PROW - .5 || ci < 0. || ci > PCOL - .5) continue;
    float idx = cj * PCOL + ci, vi = floor(idx / 8.), sl = idx - vi * 8., f = 0.;
    // WebGL1 only indexes a uniform array by a loop counter in a fragment shader, hence the scan
    for (int i = 0; i < NV; i++) if (abs(float(i) - vi) < .5) {
      vec4 e = u_pin[i];
      float cc = floor(sl * .5);
      f = cc < .5 ? e.x : cc < 1.5 ? e.y : cc < 2.5 ? e.z : e.w;
    }
    float v = mod(sl, 2.) < .5 ? mod(f, 4096.) : floor(f / 4096.);
    float h = mod(v, 64.) / 63., tn = floor(v / 64.) / 63.;
    vec2 base = vec2(ci + mod(cj, 2.) * .5, (cj + .5) * .866), ba = u_lean * h, pa = u - base;
    if (h > .12) shaft = max(shaft, 1. - smoothstep(.18 - w, .18 + w, length(pa - ba * clamp(dot(pa, ba) / max(dot(ba, ba), 1e-5), 0., 1.))));
    float a = 1. - smoothstep(.45 - w, .45 + w, length(pa - ba));
    if (a > 0. && h > top) { top = h; ta = a; tb = tn; tq = (pa - ba) / .45; }
  }
  vec3 col = mix(vec3(.039, .051, .067), vec3(.224, .263, .31), shaft * step(.03, length(u_lean)));
  if (top >= 0.) {
    // a domed steel head, its highlight toward the upper left
    float tt = clamp(length(tq + vec2(.32, .36) * (1. - length(tq))), 0., 1.);
    vec3 hc = tt < .55 ? mix(steel(min(1., tb * 1.25 + .14)), steel(tb), tt / .55) : mix(steel(tb), steel(tb * .42), (tt - .55) / .45);
    col = mix(col, hc, ta);
  }
  return col;
}

void main(){
  vec2 fc = gl_FragCoord.xy, S = u_res / u_px, p = vec2(fc.x, u_res.y - fc.y) / u_px;
  float a1 = 1. / u_px, aa = a1;
  vec2 dl = p - u_loupe.xy;
  float LR = u_loupe.z, la = u_loupe.w, rl = length(dl);
  bool lens = la > .01 && rl < LR;
  vec2 sp = p;
  // inside the loupe the same scene is sampled 2.25x closer (a touch less toward the rim, as a real lens does)
  if (lens) { float m = 2.25 * (1. - .1 * rl * rl / (LR * LR)); sp = u_loupe.xy + dl / m; aa /= m; }
  vec3 c = scene(sp, aa, S, fc);
  if (la > .01) {
    vec3 L = normalize(LAMP);
    if (lens) c = mix(c, vec3(.275, .176, .078), .28 * smoothstep(.55, 1., rl / LR));
    else c = mix(c, vec3(.196, .118, .039), .38 * la * (1. - smoothstep(-14., 26., length(dl - vec2(12., 18.) * la) - LR)));
    // the brass rim: a turned tube, pale where it faces the lamp, dark on the far side
    float rw = max(3., LR * .085), tg = clamp((dl.x + dl.y) / (4. * LR) + .5, 0., 1.), tt = clamp((rl - LR) / (rw * .5), -1., 1.);
    vec3 br = tg < .45 ? mix(vec3(.945, .867, .702), vec3(.663, .518, .306), tg / .45) : mix(vec3(.663, .518, .306), vec3(.231, .173, .102), (tg - .45) / .55);
    vec3 nr = normalize(vec3(dl / max(rl, .001) * tt, sqrt(1. - tt * tt) + .2));
    br = br * (.8 + .45 * max(dot(nr, L), 0.)) + vec3(1., .95, .8) * pow(max(dot(nr, normalize(L + vec3(0., 0., 1.))), 0.), 30.) * .45;
    c = mix(c, vec3(.118, .078, .039), .5 * la * (1. - smoothstep(.5, .5 + a1, abs(rl - LR + rw * .5))));
    c = mix(c, br, la * (1. - smoothstep(rw * .5 - a1, rw * .5 + a1, abs(rl - LR))));
    // a glare on the glass, upper left
    float ga = acos(clamp(dot(dl / max(rl, .001), vec2(-.771, -.637)), -1., 1.)), gw = max(1.5, LR * .03) * .5;
    c = mix(c, vec3(1.), .65 * la * (1. - smoothstep(gw - a1, gw + a1, max(abs(rl - LR * .8), (ga - .44) * LR * .8))));
  }
  // the pinscreen, in the portrait's disc (the photo above it is masked away while it shows)
  if (u_pt.w > .5) {
    vec2 dp = p - u_pt.xy;
    if (length(dp) < u_pt.z + 2.) c = pins(dp + u_pt.z, u_pt.z * 2., a1);
  }
  gl_FragColor = vec4(c, 1.);
}`,
};

export const META: DesignMeta = {
  id: "corememory", name: "Core Memory", mood: "ferrite rings, copper, museum light", dark: false,
  keywords: ["core", "memory", "corememory", "ferrite", "magnetic", "copper", "museum", "archive", "specimen", "loupe", "bits", "binary", "computing", "history", "pinscreen", "pins"],
  swatch: ["#EEE8DD", "#2E2722", "#A9622A", "#26302A"],
  cardFont: "\"Jost\", \"Futura\", \"Century Gothic\", system-ui, sans-serif",
  fonts: "family=Jost:wght@400;500;600&family=Space+Mono:wght@400;700",
  shader: SHADER,
  load: () => import("@/designs/corememory"),
};
