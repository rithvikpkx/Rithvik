import type { DesignMeta, ShaderSpec } from "../../lib/designs/types";

// Kintsugi: celadon stoneware mended in gold. One shader, two places on the page, one WebGL context:
//  - u_mode 0, in the hero: the piece itself. A hand-built slab the glaze ran off and pooled on (thickness is colour),
//    fine craquelure where each shard sits at its own hair of an angle, a bare clay foot, and raised seams of gold
//    lacquer (u_a: up to NOPS segments, host fractions, y up). The pointer is the lamp (u_lamp). The copy column runs
//    thin, pale glaze (u_copy, and the header band) so the iron lettering keeps its contrast.
//  - u_mode 1, in Contact: a suminagashi ink bath. u_a/u_b hold up to NOPS marbling ops (drop, comb, swirl); the
//    shader walks them backwards per pixel until it lands in a drop (designs/kintsugi/bath.ts has the CPU twin).
// motion.ts moves the one canvas between the two hosts (lib/shader rehost) as each scrolls into view and switches the
// mode. No time term anywhere and `onDemand`: a frame is drawn only when a uniform changes, so a still page costs
// nothing. Budget: 2 x 40 vec4 arrays + a few scalars, about 90 fragment uniform vectors; a GPU with fewer fails to
// link and the CSS stills in kintsugi.css stand in.
const SHADER: ShaderSpec = {
  colors: ["#A9C4B6", "#2A1C13", "#C9962E", "#F4EFE2"], scale: 0.7, host: "#kt-glaze", onDemand: true,
  source: `#define NOPS 40
uniform float u_mode;   // 0: the glazed slab (hero); 1: the ink bath (Contact)
uniform vec2 u_lamp;    // the lamp, host fractions, y up
uniform vec4 u_copy;    // the copy column (x0, y0, x1, y1), host fractions, y up; x1 <= x0 = none
uniform float u_n;      // entries in use: seam segments (glaze) or marbling ops (bath)
uniform vec4 u_a[NOPS]; // glaze: segment a.xy b.xy; bath: op (x, y, r | mx | 0, type)
uniform vec4 u_b[NOPS]; // bath: drop (ink, density, fade, -), comb (my, amount, falloff, reach), swirl (angle, falloff, -, -)
vec2 hash22(vec2 p){ float n = hash21(p); return vec2(n, hash21(p + n + 17.3)); }
// the slab was pressed out by hand: slow rises and dips, nothing regular
float slab(vec2 p){ return vnoise(p * .006) * .65 + vnoise(p * .017 + 4.) * .35; }

vec3 glaze(vec2 fc){
  vec2 S = u_res / u_px, p = fc / u_px, uv = fc / u_res;     // p in CSS px of the hero, y up
  float cell = max(18., S.x * .034), sw = max(2.1, S.x * .005), foot = max(36., S.y * .06), lh = S.y * .5;
  float h0 = slab(p);
  float hx = slab(p + vec2(6., 0.)) - h0, hy = slab(p + vec2(0., 6.)) - h0;
  // the copy column: within it (and 60px around, softly) the glaze runs thin and the lamp never drops it into shadow
  vec2 c0 = u_copy.xy * S, c1 = u_copy.zw * S;
  vec2 dq = max(max(c0 - p, p - c1), 0.);
  float rsv = u_copy.z > u_copy.x ? 1. - smoothstep(0., 60., length(dq)) : 0.;
  rsv = max(rsv, smoothstep(S.y - 130., S.y - 70., p.y)); // and under the header band, where the nav sits on the glaze
  // craquelure: a crack runs along the bisector of the two nearest cell centres; (f2 - f1) / (2 |c2 - c1|) is the
  // true distance to it, so the line keeps one width instead of swelling where three shards meet
  vec2 g = p / cell;
  vec2 gi = floor(g), gf = fract(g), k1 = vec2(0.), k2 = vec2(1.); vec2 id = gi; float f1 = 9., f2 = 9.;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 o = vec2(float(x), float(y));
    vec2 c = o + hash22(gi + o) - gf; float d = dot(c, c);
    if (d < f1) { f2 = f1; k2 = k1; f1 = d; k1 = c; id = gi + o; } else if (d < f2) { f2 = d; k2 = c; }
  }
  float crack = 1. - smoothstep(.15 / cell, .95 / cell, (f2 - f1) / (2. * max(length(k2 - k1), .001)));
  vec2 tilt = (hash22(id + 3.1) - .5) * .014;                    // each shard of glaze sits at its own slight angle
  vec3 n = normalize(vec3(-hx * 5. + tilt.x, -hy * 5. + tilt.y, 1.));
  vec2 dl = u_lamp * S - p;
  vec3 L = normalize(vec3(dl, lh));
  vec3 Hh = normalize(L + vec3(0., 0., 1.));
  float pool = 1. / (1. + .6 * dot(dl, dl) / (lh * lh));
  float ndl = max(dot(n, L), 0.), ndh = max(dot(n, Hh), 0.);
  // where the glaze stops: a wavy line above the foot, with a fat bead where it gathered in the kiln
  float line = foot * (1. + .28 * (vnoise(vec2(p.x * .012, 3.)) - .5) + .1 * (vnoise(vec2(p.x * .05, 8.)) - .5));
  float above = p.y - line;
  float bead = exp(-max(above, 0.) / (foot * .16));
  // celadon: the glaze runs off the rises and pools in the dips, so thickness is colour
  float thick = clamp(.5 + (.5 - h0) * 1.3 + (vnoise(p * .04) - .5) * .12 + bead * .5, 0., 1.);
  thick = mix(thick, min(thick, .22), rsv);
  float shade = max(.58 + .28 * ndl + .3 * pool, .9 * rsv);
  vec3 col = mix(u_c0 * 1.13, vec3(.42, .6, .53), thick) * shade;
  col = mix(col, col * vec3(.6, .56, .48), crack * .3);                             // tea-stained craquelure
  col = mix(col, vec3(.3, .22, .15), smoothstep(.955, .985, vnoise(p * .7 + 50.)) * .5 * (1. - .8 * rsv)); // iron specks
  col += pow(ndh, 70.) * .16 + pow(ndh, 900.) * .55 + bead * pow(ndh, 24.) * .25;    // gloss: broad, a pin glint, the bead's roll
  // bare stoneware below the glaze line: toasted, gritty, matte
  float grit = vnoise(p * 1.9) * .5 + vnoise(p * .43 + 7.) * .5;
  vec3 clay = vec3(.56, .42, .31) * (.74 + .5 * grit) * (.5 + .34 * max(L.z, 0.) + .4 * pool);
  clay *= 1. - .4 * smoothstep(-5., 0., above);                                     // the bead shades the clay under it
  col = mix(clay, col, smoothstep(-.7, .7, above));
  // gold lacquer: nearest point on any seam, rounded like a drawn bead, dusted with gold powder
  float best = 1e9; vec2 bv = vec2(0.);
  vec2 pw = p + (vec2(vnoise(p * .045 + 21.), vnoise(p * .045 + 37.)) - .5) * sw * 3.2; // a break is never ruler-straight
  for (int i = 0; i < NOPS; i++) {
    if (float(i) >= u_n) break;
    vec4 s = u_a[i] * vec4(S, S);
    vec2 pa = pw - s.xy, ba = s.zw - s.xy;
    vec2 v = pa - ba * clamp(dot(pa, ba) / max(dot(ba, ba), 1e-5), 0., 1.);
    float dd = dot(v, v);
    if (dd < best) { best = dd; bv = v; }
  }
  float d = sqrt(best), w = sw * (.6 + .8 * vnoise(p * .07 + 9.));
  float gm = 1. - smoothstep(w - .7, w + .7, d);
  col *= 1. - .32 * (1. - smoothstep(w, w + 3.5, d)) * (1. - gm);                   // it stands proud and shades its edge
  vec3 ng = normalize(vec3(bv / max(w, .001) * 1.1, 1.));
  float gdl = max(dot(ng, L), 0.), gdh = max(dot(ng, Hh), 0.);
  float dust = step(.72, hash21(floor(p * 1.3)));                                   // grains that catch the lamp one at a time
  vec3 gold = u_c2 * vec3(1.01, .92, .79) * (.34 + .66 * gdl) * (.7 + .5 * pool) + vec3(1., .86, .5) * (pow(gdh, 28.) * .9 + dust * pow(gdh, 6.) * .22);
  col = mix(col, gold, gm);
  vec2 vv = uv - .5; col *= 1. - .3 * dot(vv, vv) * (1. - rsv);
  return col + (hash21(fc) - .5) / 160.;
}

// ink colours by index: clear water (a touch brighter than the bath), sumi, indigo, beni red, gold lacquer
vec3 inkOf(float k){ return k < .5 ? vec3(.99, .978, .94) : k < 1.5 ? vec3(.09, .09, .11) : k < 2.5 ? vec3(.12, .21, .42) : k < 3.5 ? vec3(.74, .21, .14) : vec3(.72, .52, .16); }
// walks the ops newest-first, undoing each, until the point falls inside a drop (its ink) or through to clean water
vec3 marble(vec2 p){
  for (int i = NOPS - 1; i >= 0; i--) {
    if (float(i) < u_n) {
      vec4 A = u_a[i], B = u_b[i];
      vec2 v = p - A.xy;
      if (A.w < .5) {                                     // drop: pushes everything outward, area-preserving
        float d2 = dot(v, v), r2 = A.z * A.z;
        if (d2 < r2) {
          float k = sqrt(d2 / r2);
          float dens = B.y * B.z * (.7 + .1 * k + .45 * smoothstep(.75, 1., k)); // pigment pools at the rim
          return mix(u_c3, inkOf(B.x), clamp(dens, 0., 1.));
        }
        p = A.xy + v * sqrt(1. - r2 / d2);
      } else if (A.w < 1.5) {                             // comb: shear along m, fading away from the stroke
        vec2 m = vec2(A.z, B.x);
        float along = dot(v, m), perp = abs(v.x * m.y - v.y * m.x);
        p -= m * (B.y * B.z / (perp + B.z) * exp(-along * along / (B.w * B.w)));
      } else {                                            // swirl: a rotation that weakens with radius (exact inverse)
        float th = -B.x * B.y / (length(v) + B.y);
        float c = cos(th), s = sin(th);
        p = A.xy + vec2(c * v.x - s * v.y, s * v.x + c * v.y);
      }
    }
  }
  return u_c3;
}
vec3 bath(vec2 fc){
  vec2 q = fc / u_res.y, o = vec2(.27, -.23) / u_res.y;  // two sub-pixel taps tame the thinnest rings
  vec3 c = .5 * (marble(q + o) + marble(q - o));
  float fib = vnoise(q * vec2(260., 70.)) * .6 + vnoise(q * 5.) * .4; // washi fibre and mottling
  vec2 uv = fc / u_res - .5;
  return c * (.975 + .04 * fib) * (1. - .12 * dot(uv, uv));
}

void main(){
  vec3 c = u_mode < .5 ? glaze(gl_FragCoord.xy) : bath(gl_FragCoord.xy);
  gl_FragColor = vec4(c, 1.);
}`,
};

export const META: DesignMeta = {
  id: "kintsugi", name: "Kintsugi", mood: "celadon glaze, mended in gold", dark: false,
  keywords: ["kintsugi", "celadon", "ceramic", "ceramics", "pottery", "stoneware", "glaze", "crackle", "gold", "mend", "repair", "japanese", "suminagashi", "marbling", "ink", "craft"],
  swatch: ["#A9C4B6", "#2A1C13", "#C9962E", "#C0452F"],
  cardFont: "\"Gloock\", Georgia, serif",
  fonts: "family=Gloock&family=Albert+Sans:wght@400;500;600;700",
  shader: SHADER,
  load: () => import("@/designs/kintsugi"),
};
