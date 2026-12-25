import type { DesignMeta } from "../../lib/designs/types";

// White Relief: the hero is a panel of white plaster carved in bas-relief, and the pointer is the lamp. The relief is
// analytic (the shared runtime takes no textures): a moulded frame round the panel, a carved laurel wreath round the
// portrait's medallion (tied with a bow at the foot), and two garlands of leaves and rosettes in the panel's corners.
// One function gives the surface height anywhere; the shader takes normals from it by finite differences, lights it
// with a point lamp low over the plaster (light relative to the flat ground, so open plaster keeps the page's own
// colour), marches a short way toward the lamp so every leaf throws a real shadow, and darkens crevices a touch.
// Pixels far from any carving skip all of that (most of the panel is open plaster), so the cost sits where the
// relief is. Everything is in the hero's own CSS px, y down: motion.ts measures the portrait (`u_med`), the copy
// (`u_keep`, kept flat so the words stay legible) and the panel (`u_frame`), and moves the lamp (`u_light`). No time
// term and `onDemand`: a frame is drawn only when the lamp or the layout changes, so a still hero costs nothing.
export const META: DesignMeta = {
  id: "whiterelief", name: "White Relief", mood: "plaster bas-relief, raking light", dark: false,
  keywords: ["white", "relief", "plaster", "bas-relief", "carved", "carving", "sculpture", "plaster cast", "stucco", "marble", "laurel", "wreath", "classical", "museum", "gesso", "light"],
  swatch: ["#EFEBE4", "#2A2622", "#2B4A9B", "#5E8C3A"],
  cardFont: "\"Cormorant Garamond\", Georgia, serif",
  fonts: "family=Cormorant+Garamond:ital,wght@0,500;0,600;0,700;1,500;1,600&family=Manrope:wght@400;500;600;700&family=DM+Mono:wght@400;500",
  shader: {
    // the plaster (the page's own background), the colour shadows fall to, a cobalt glaze (unused by the relief), the lamp
    colors: ["#EFEBE4", "#86828B", "#2B4A9B", "#FFE6C2"], scale: 0.5, host: "#wr-relief", onDemand: true,
    source: `uniform vec3 u_light; // the lamp: x, y (CSS px of the hero, y down) and its height over the plaster (CSS px)
uniform vec3 u_med;   // the portrait's medallion: centre and radius (r = 0 until measured)
uniform vec4 u_keep;  // the copy's box: centre and half-size; the relief is kept flat under it
uniform vec4 u_frame; // the panel: left, top, right, bottom (right <= left until measured)
uniform float u_a;    // relief depth, CSS px
const float PI = 3.14159265;

float sdBox(vec2 q, vec2 h, float r){ vec2 d = abs(q) - h + r; return length(max(d, 0.)) + min(max(d.x, d.y), 0.) - r; }
// a rounded dome of unit height over an ellipse (bows, knots, rosette hearts)
float dome(vec2 q, vec2 r){ float t = 1. - dot(q / r, q / r); return t > 0. ? sqrt(t) : 0.; }
// one leaf from base b along unit d, length L: a domed lens, fullest near its shoulder, with the midrib cut into it
float leaf(vec2 p, vec2 b, vec2 d, float L, float curl){
  vec2 q = p - b;
  float u = dot(q, d) / L;
  if (u <= 0. || u >= 1.) return 0.;
  float v = dot(q, vec2(-d.y, d.x)) / L - curl * u * u; // a slight curl, like a laurel leaf
  float w = .19 * pow(sin(PI * u), .7) * (1. - .3 * u);
  float t = 1. - v * v / (w * w + 1e-5);
  if (t <= 0.) return 0.;
  float h = sqrt(t) * (.6 + .4 * sin(PI * min(u * 1.3, 1.)));
  float rib = exp(-v * v / (w * w * .03 + 1e-6)) * smoothstep(.04, .14, u) * (1. - u);
  return h * (1. - .3 * rib);
}
// a branch along an arc round c (radius R, wavy by wav), from a0 to a1 radians measured from angle phi0, turning
// by sgn: a stem that thins toward its tip, a pair of leaves at every station, and (berry > 0) a berry now and then
float sprig(vec2 p, vec2 c, float R, float phi0, float sgn, float a0, float a1, float L, float wav, float berry, float seed){
  vec2 q = p - c; float r = length(q);
  if (abs(r - R) > L * 1.1 + wav * R) return 0.;
  float a = mod(sgn * (atan(q.y, q.x) - phi0), 2. * PI);
  float Ra = R * (1. + wav * sin(a * 5. + seed));
  float t = clamp((a - a0) / (a1 - a0), 0., 1.);
  float sw = L * (.07 - .035 * t), dr = r - Ra, h = 0.;
  if (a > a0 - .03 && a < a1 + .02) h = .42 * sqrt(max(0., 1. - dr * dr / (sw * sw)));
  float gap = L * .42 / R, k0 = floor((a - a0) / gap);
  for (int j = 0; j < 3; j++) {
    float k = k0 - float(j), ak = a0 + k * gap;
    if (ak < a0 - 1e-3 || ak > a1 - gap * .5) continue;
    float ph = phi0 + sgn * ak, Rk = R * (1. + wav * sin(ak * 5. + seed));
    vec2 o = vec2(cos(ph), sin(ph)), tg = sgn * vec2(-sin(ph), cos(ph));
    vec2 b = c + o * Rk;
    float s = (1. - .38 * (ak - a0) / (a1 - a0)) * (.9 + .2 * hash21(vec2(k, seed)));
    h = max(h, leaf(p, b + o * sw * .5, normalize(tg + o * .78), L * s, .05));
    h = max(h, leaf(p, b - o * sw * .5, normalize(tg - o * .6), L * s * .9, -.05));
    if (berry > 0. && mod(k, 3.) < .5) h = max(h, .85 * dome(p - b - tg * L * .18 + o * L * .02, vec2(L * .085)));
  }
  return h;
}
// a rosette of six petals with a raised heart
float rosette(vec2 p, vec2 c, float r){
  vec2 q = p - c; float d = length(q);
  if (d > r * 1.05) return 0.;
  float sec = 2. * PI / 6., th = atan(q.y, q.x), k = floor(th / sec + .5);
  float h = 0.;
  for (int j = -1; j <= 1; j++) { float a = (k + float(j)) * sec + .3; h = max(h, .8 * leaf(p, c, vec2(cos(a), sin(a)), r, 0.)); }
  return max(h, dome(q, vec2(r * .3)) * 1.05);
}
// the wreath round the medallion: two mirrored laurel branches rising from a bow at the foot, plus the bead that
// seats the photo
float medal(vec2 p, float keep){
  vec2 c = u_med.xy; float rp = u_med.z;
  float R = rp * 1.25, L = rp * .36;
  vec2 m = vec2(c.x + abs(p.x - c.x), p.y); // one half, mirrored: the wreath is symmetric
  float h = keep * sprig(m, c, R, PI * .5, -1., .34, PI - .3, L, 0., 1., 3.);
  float r = length(p - c), rb = rp + 3. + rp * .035, bw = 2. + rp * .03; // the bead that seats the photo
  h = max(h, .55 * sqrt(max(0., 1. - (r - rb) * (r - rb) / (bw * bw))));
  vec2 k = vec2(c.x, c.y + R), mk = m - k; // the bow: two loops, a knot and two ribbon tails
  h = max(h, keep * .62 * dome(mk - vec2(L * .3, -L * .02), vec2(L * .3, L * .16)));
  h = max(h, keep * .9 * dome(mk, vec2(L * .12, L * .11)));
  h = max(h, keep * .6 * leaf(m, k, normalize(vec2(.45, 1.)), L * .62, .08));
  return h;
}
// the moulded frame round the panel: a round bead with a thin fillet inside it
float frame(vec2 p){
  vec2 lo = u_frame.xy, hi = u_frame.zw;
  float bw = clamp((hi.x - lo.x) * .004, 2.5, 5.);
  float d = sdBox(p - (lo + hi) * .5, (hi - lo) * .5, bw * 3.);
  float h = .5 * sqrt(max(0., 1. - (d + bw) * (d + bw) / (bw * bw)));
  float f = (d + bw * 3.1) / (bw * .45);
  return max(h, .3 * sqrt(max(0., 1. - f * f)));
}
// the two corner garlands: a branch sweeping from the top edge round to the right edge (and, mirrored, from the
// bottom edge up the left), each with a rosette in its bend
float garland(vec2 p, float keep, out float reach){
  vec2 lo = u_frame.xy, hi = u_frame.zw, S = hi - lo;
  float Rc = clamp(min(S.x, S.y) * .25, 80., 240.), L = Rc * .3, h = 0.;
  vec2 k1 = vec2(hi.x, lo.y), k2 = vec2(lo.x, hi.y);
  reach = min(abs(length(p - k1) - Rc), abs(length(p - k2) - Rc)) - L * 1.2 - Rc * .06;
  if (reach > 0. || keep <= 0.) return 0.;
  h = max(h, sprig(p, k1, Rc, PI, -1., .08, PI * .5 - .1, L, .05, 0., 7.));
  h = max(h, sprig(p, k2, Rc, 0., -1., .08, PI * .5 - .1, L, .05, 0., 11.));
  h = max(h, rosette(p, k1 + Rc * (1. + .05 * sin(PI * 1.25 + 7.)) * vec2(-.7071, .7071), L * .78));
  h = max(h, rosette(p, k2 + Rc * (1. + .05 * sin(PI * 1.25 + 11.)) * vec2(.7071, -.7071), L * .78));
  return keep * h;
}
// how far p is from anything carved (CSS px): beyond about three relief depths nothing can shade it
float nearest(vec2 p){
  float d = 1e5;
  if (u_frame.z > u_frame.x) { float g; garland(p, 0., g); d = min(d, g);
    d = min(d, abs(sdBox(p - (u_frame.xy + u_frame.zw) * .5, (u_frame.zw - u_frame.xy) * .5, 0.)) - 24.); }
  if (u_med.z > 1.) d = min(d, abs(length(p - u_med.xy) - u_med.z * 1.25) - u_med.z * .62);
  return d;
}
// the surface height at p, CSS px
float H(vec2 p){
  float keep = smoothstep(0., 30., sdBox(p - u_keep.xy, u_keep.zw, 12.)); // 0 over the copy, 1 clear of it
  float h = 0., g;
  if (u_frame.z > u_frame.x) h = max(frame(p), garland(p, keep, g));
  if (u_med.z > 1.) h = max(h, medal(p, keep));
  return h * u_a;
}
void main(){
  vec2 fc = gl_FragCoord.xy;
  vec2 S = u_res / u_px, p = vec2(fc.x, u_res.y - fc.y) / u_px; // CSS px, y down
  // plaster: the albedo wanders a little, and a fine grain tilts the surface so the lamp finds its tooth
  vec3 alb = u_c0 * (1. + .03 * (vnoise(p * .045) - .5) + .02 * (vnoise(p * .55) - .5));
  float g0 = vnoise(p * .9);
  vec2 grain = vec2(g0 - vnoise(p * .9 + vec2(.7, 0.)), g0 - vnoise(p * .9 + vec2(0., .7))) * .05;
  float A = max(u_a, 1.);
  vec3 Lv = vec3(u_light.xy - p, u_light.z);
  float h = 0., sh = 1., cav = 0.;
  vec3 n = normalize(vec3(grain, 1.));
  if (nearest(p) < A * 3.4 + 2.) {
    h = H(p);
    float hl = H(p - vec2(1., 0.)), hr = H(p + vec2(1., 0.)), hu = H(p - vec2(0., 1.)), hd = H(p + vec2(0., 1.));
    n = normalize(vec3((hl - hr) * .5 + grain.x, (hu - hd) * .5 + grain.y, 1.));
    cav = clamp(((hl + hr + hu + hd) * .25 - h) / A * 7., 0., 1.); // a crevice sits lower than its neighbours
    // a short march toward the lamp: anything above the ray shadows this pixel
    vec2 run2 = u_light.xy - p; float run = length(run2); vec2 dir = run2 / max(run, 1e-3);
    float slope = (u_light.z - h) / max(run, 1.), occ = 0., stp = A * .45;
    float j0 = hash21(fc * .73 + 3.1) * .85; // each pixel starts its march a little further on: banding becomes fine grain
    for (int i = 1; i <= 7; i++) { float s = (float(i) - j0) * stp; if (s > run) break; occ = max(occ, H(p + dir * s) - (h + slope * s)); }
    sh = 1. - smoothstep(0., A * .28, occ);
    Lv.z -= h;
  }
  vec3 L = normalize(Lv);
  float dif = dot(n, L) - L.z; // relative to the flat ground, so open plaster stays exactly the page's colour
  float s = (1. + .66 * dif) * (.72 + .28 * sh) * (1. - .2 * cav);
  vec3 col = mix(alb * u_c1, alb, clamp(s, 0., 1.)) + max(s - 1., 0.) * (u_c3 - alb * .85) * 1.1;
  col += pow(max(dot(n, normalize(L + vec3(0., 0., 1.))), 0.), 28.) * .05 * step(.5, h);
  vec2 lp = (u_light.xy - p) / (min(S.x, S.y) * .4);
  col += (u_c3 - u_c0) * .12 * exp(-dot(lp, lp)); // a warm pool under the lamp
  col += (hash21(fc) - .5) / 255.;               // fixed grain against banding (no time term)
  gl_FragColor = vec4(col, 1.);
}`,
  },
  load: () => import("@/designs/whiterelief"),
};
