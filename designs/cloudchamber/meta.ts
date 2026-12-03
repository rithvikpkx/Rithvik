import type { DesignMeta } from "../../lib/designs/types";

// Cloud Chamber: a diffusion cloud chamber seen from above, lit by one raking lamp from the top-right wall. Particle
// tracks condense out of the supersaturated vapour, bloom, bead into droplets, sag and fade. Cosmic muons fall straight
// through, stray electrons curl in the field, the portrait is a ²¹⁰Po source whose alphas all stop at one range, and the
// pointer is a magnet pole that knocks out electrons which spiral round it. A tap fires an alpha burst from the source
// or an electron-positron pair. Everything is the shared runtime: the background pass is the felt floor, the lamp and
// the vapour; the particle pass draws every track as droplets placed analytically from a lane's clock (no simulation,
// no CPU paths, no second canvas), so the page only feeds a few uniforms when something happens.
//
// Coordinates are "view units" over the hero (the shader host): y -1..1 bottom to top, x -aspect..aspect.

/** Alpha range in view units; the hero's "1 cm" bar is this over 3.9 (chamber.ts cmPx). */
export const ALPHA_RANGE = 0.26;
/** Particle budget (the runtime draws fewer on small screens; motion.ts passes the share as u_dens). */
export const POINTS = 7000;
/** The moment the designed still shows (html.lite, reduced motion). */
const STILL = "66.6";

/** The chamber floor: near-black felt, the lamp's cold pool high on the right, faint vapour drifting through its light,
 *  the magnet's pole ring under a fine pointer, a darker column behind the copy and the glass's own vignette. */
const BACKGROUND = `uniform vec4 u_mag;  // magnet pole: x, y, the time it appeared or left, 1 = present
uniform vec4 u_copy; // the copy column: centre, half size; the floor is a shade darker behind it
uniform float u_calm;
void main(){
  vec2 fc = gl_FragCoord.xy, uv = fc / u_res;
  float asp = u_res.x / u_res.y, T = mix(u_time, ${STILL}, u_calm);
  vec2 p = (uv * 2. - 1.) * vec2(asp, 1.);
  // felt: a little lighter at mid-height, falling to black at the floor's far edge
  vec3 c = mix(u_c0, u_c1, smoothstep(-1.1, .1, p.y) * (1. - .45 * smoothstep(.1, 1.1, p.y)));
  // the lamp: a cold pool from the top-right wall, and its spill lower in the chamber
  vec2 q = (uv - vec2(.98, 1.)) / vec2(.95, .8);
  float r = length(q);
  float lamp = mix(.2, .05, smoothstep(0., .4, r)) * (1. - smoothstep(.4, .66, r));
  vec2 q2 = (uv - vec2(.72, .3)) / vec2(.7, .55);
  float spill = .16 * exp(-dot(q2, q2) * 2.2);
  c = mix(c, u_c2 * .42, spill);
  c = mix(c, u_c2, lamp);
  // supersaturated vapour, only visible where the lamp lights it; it drifts slowly, like the real layer
  float v = vnoise(p * 1.4 + vec2(T * .018, -T * .011)) * .62 + vnoise(p * 3.6 - vec2(T * .027, T * .02)) * .38;
  c += u_c2 * smoothstep(.35, .95, v) * (lamp * .55 + spill * .3 + .012) * (1. + .15 * u_voice.x); // RAG's voice lights the vapour
  // the magnet's pole: a dashed ring and a small cross, fading in and out
  float age = T - u_mag.z, on = u_mag.w > .5 ? clamp(age / .35, 0., 1.) : 1. - clamp(age / .35, 0., 1.);
  on *= 1. - u_calm;
  if (on > 0.) {
    vec2 d = p - u_mag.xy; float dl = length(d), px = 2. / u_res.y;
    float ring = 1. - smoothstep(px * .6, px * 1.6, abs(dl - .34));
    float dash = step(fract(atan(d.y, d.x) * 3.8197), .32);   // 24 dashes round the ring
    float cross = (1. - smoothstep(px * .5, px * 1.5, abs(d.x))) * step(abs(d.y), .022) + (1. - smoothstep(px * .5, px * 1.5, abs(d.y))) * step(abs(d.x), .022);
    c += vec3(.67, .78, .9) * .13 * on * (ring * dash + cross);
  }
  // behind the copy the floor darkens a little more, so the type always sits on black
  if (u_copy.z > 0.) { vec2 b = abs(p - u_copy.xy) - u_copy.zw; c *= 1. - .3 * (1. - smoothstep(-.1, .25, max(b.x, b.y))); }
  // the glass: darker toward its rim
  vec2 e = uv - .5; c *= 1. - .5 * dot(e, e);
  c += (hash21(fc + fract(T * 7.) * 91.) - .5) * (3. / 255.);
  gl_FragColor = vec4(c, 1.);
}`;

/** One droplet. Populations by a_seed.x: drizzle, alpha lanes, electron lanes, muon lanes (with knock-on delta
 *  electrons), and six event slots the page fires (magnet electrons, pairs, alpha bursts, a muon through the name).
 *  A lane re-arms on its own clock, so idle tracks cost the page nothing. */
const VERTEX = `attribute vec4 a_seed;
uniform vec4 u_src;  // the source (portrait): centre, radius
uniform vec4 u_copy; // the copy column: centre, half size; tracks dim behind it
uniform vec4 u_e0; uniform vec4 u_e1; uniform vec4 u_e2; uniform vec4 u_e3; uniform vec4 u_e4; uniform vec4 u_e5; // x, y, born, kind
uniform float u_dens; // share of the budget actually drawn, so a line keeps its weight when the runtime trims points
uniform float u_calm;
varying vec4 v_c; varying vec3 v_k;
#define N ${POINTS}.
#define RANGE ${ALPHA_RANGE}

float rnd(float a, float b, float k){ return hash21(vec2(a * 1.618 + k * 17.13, b * .7071 + k * 3.31)); }
float gau(float a, float b, float k){ return (rnd(a, b, k) + rnd(a, b, k + 1.) + rnd(a, b, k + 2.) - 1.5) * 1.15; }
vec2 rot(vec2 v, float a){ float c = cos(a), s = sin(a); return vec2(c * v.x - s * v.y, s * v.x + c * v.y); }

// An electron in the field, closed form: a straight lead-in of length l arriving at the spiral, then a logarithmic
// spiral of tightness b about c, radius r0 down to r1, turning with handedness h. Its curvature grows as it slows,
// like a real beta track. Returns the point at fraction s, and the track's whole length in z.
vec3 spiral(vec2 c, float phi0, float r0, float r1, float b, float h, float l, float s){
  float q = sqrt(1. + b * b), L = l + (r0 - r1) * q / b, d = s * L;
  vec2 u = vec2(cos(phi0), sin(phi0));
  if (d < l) { vec2 t0 = (-b * u + h * vec2(-u.y, u.x)) / q; return vec3(c + u * r0 - t0 * (l - d), L); }
  float r = r0 - (d - l) * b / q;
  float a = phi0 + h * log(r0 / r) / b;
  return vec3(c + r * vec2(cos(a), sin(a)), L);
}
// the same electron given where it starts (p) and which way it flies (unit t): the centre its tangent implies
vec3 spiralFrom(vec2 p, vec2 t, float r0, float r1, float b, float h, float l, float s){
  float q = sqrt(1. + b * b);
  vec2 u = vec2(-b * t.x + h * t.y, -h * t.x - b * t.y) / q;
  return spiral(p + t * l - u * r0, atan(u.y, u.x), r0, r1, b, h, l, s);
}
// an alpha from the source's rim: thick, dead straight, one range, a small nuclear kink near its end
vec2 alphaAt(float ang, float kink, float len, float s){
  vec2 d = vec2(cos(ang), sin(ang));
  return u_src.xy + d * u_src.z * .98 + d * min(s, .82) * len + rot(d, kink) * max(0., s - .82) * len;
}
// a cosmic muon falling from above the chamber at x0, crossing all of it
vec3 muonAt(float x0, float ang, float s){
  vec2 d = vec2(cos(ang), sin(ang));
  float len = 2.2 / max(.3, abs(d.y));
  return vec3(vec2(x0, 1.1) + d * len * s, len);
}
// brightness from the side lamp: the far side of the chamber is dimmer
float lampAt(vec2 p, float asp){ float d = length(p - vec2(asp * .96, .96)) / (2. * sqrt(asp * asp + 1.)); return .5 + .5 * exp(-d * d * 2.2); }
float behindCopy(vec2 p){ if (u_copy.z <= 0.) return 0.; vec2 q = abs(p - u_copy.xy) - u_copy.zw; return 1. - smoothstep(-.04, .1, max(q.x, q.y)); }
vec4 ev(float i){ return i < .5 ? u_e0 : i < 1.5 ? u_e1 : i < 2.5 ? u_e2 : i < 3.5 ? u_e3 : i < 4.5 ? u_e4 : u_e5; }

void main(){
  vec4 s = a_seed;
  float asp = u_res.x / u_res.y, T = mix(u_time, ${STILL}, u_calm);
  float cssH = u_res.y / u_px, upv = cssH * .5;     // CSS px per view unit
  float K = clamp(cssH / 560., .7, 1.6);             // line weight follows the chamber's size
  float x = s.x, dens = max(u_dens, .05);
  vec2 P = vec2(0.); float L = 1., age = -1., life = 1., n = 1., sig = .5, A = 0., keepTo = .2;

  if (x < .03) {
    // drizzle: fine droplets raining slowly through the lamp's light
    float sp = .015 + .03 * s.w;
    P = vec2((s.y * 2. - 1.) * asp * 1.02, 1.05 - mod(s.z * 2.1 + T * sp, 2.1));
    float a = (.08 + .16 * s.w) * lampAt(P, asp) * (1. - .6 * behindCopy(P));
    float sc = max(.5, .75 / u_px);
    gl_PointSize = clamp(4.4 * sc * u_px, 1., 8.);
    gl_Position = vec4(P.x / asp, P.y, 0., 1.);
    v_c = vec4(u_c3, a); v_k = vec3(.45, .9, 0.);
    return;
  } else if (x < .10) {
    // alpha lanes (4): the source fires every few seconds, every track the same length
    float ln = floor((x - .03) / .07 * 4.), Pd = 3.6; life = 2.9;
    float tt = T + ln * .9 + .3, c = floor(tt / Pd);
    age = tt - c * Pd - rnd(ln, c, 1.) * (Pd - life);
    L = RANGE * (.97 + .06 * rnd(ln, c, 2.));
    P = alphaAt(rnd(ln, c, 3.) * 6.2832, gau(ln, c, 4.) * .14, L, s.y);
    n = N * .07 / 4. * dens; sig = 1.5; A = .95; keepTo = .3;
    A *= step(.001, u_src.z);
  } else if (x < .27) {
    // electron lanes (3): stray betas anywhere in the chamber, leaning in a weak uniform field
    float ln = floor((x - .10) / .17 * 3.), Pd = 5.5; life = 2.4;
    float tt = T + ln * 1.9 + 1.1, c = floor(tt / Pd) + 40.;
    age = tt - (c - 40.) * Pd - rnd(ln, c, 1.) * (Pd - life);
    vec2 p0 = vec2((rnd(ln, c, 2.) * 2. - 1.) * asp * .95, rnd(ln, c, 3.) * 1.8 - .9);
    float r0 = .16 + .24 * rnd(ln, c, 4.);
    vec3 e = spiralFrom(p0, vec2(cos(rnd(ln, c, 5.) * 6.2832), sin(rnd(ln, c, 5.) * 6.2832)), r0, r0 * (.1 + .06 * rnd(ln, c, 6.)),
      .14 + .16 * rnd(ln, c, 7.), rnd(ln, c, 8.) < .9 ? -1. : 1., .15 + .5 * rnd(ln, c, 9.), s.y);
    P = e.xy; L = e.z;
    // multiple scattering: a slow wander that grows along the track
    P += (vec2(vnoise(vec2(s.y * L * 14., c)), vnoise(vec2(c, s.y * L * 14.))) - .5) * .03 * s.y;
    n = N * .17 / 3. * dens; sig = .55; A = .85;
  } else if (x < .47) {
    // muon lanes (2): a cosmic ray every few seconds; some knock out a short curly delta electron
    float u = (x - .27) / .2 * 2., ln = floor(u), sub = fract(u), Pd = 5.; life = 2.6;
    float tt = T + ln * 2.6 + .7, c = floor(tt / Pd) + 90.;
    age = tt - (c - 90.) * Pd - rnd(ln, c, 1.) * (Pd - life);
    float x0 = (rnd(ln, c, 2.) * 2.2 - 1.1) * asp, ang = -1.5708 + gau(ln, c, 3.) * .3;
    if (sub < .82) {
      vec3 m = muonAt(x0, ang, s.y); P = m.xy; L = m.z;
      n = N * .1 * .82 * dens; sig = .5; A = .8;
    } else {
      vec3 m = muonAt(x0, ang, .3 + .4 * rnd(ln, c, 5.));
      float r0 = .045 + .05 * rnd(ln, c, 6.);
      vec3 e = spiralFrom(m.xy, rot(vec2(cos(ang), sin(ang)), (rnd(ln, c, 7.) < .5 ? -1. : 1.) * (.7 + .6 * rnd(ln, c, 8.))), r0, r0 * .14, .22, -1., .03 + .05 * rnd(ln, c, 9.), s.y);
      P = e.xy; L = e.z;
      n = N * .1 * .18 * dens; sig = .5; A = .8 * step(rnd(ln, c, 10.), .45);
    }
  } else {
    // events (6 slots): kind 1 a magnet electron round the pole, 2 an e- e+ pair, 3 an alpha burst, 4 a muon
    float u = (x - .47) / .53 * 6., si = floor(u), sub = fract(u);
    vec4 E = ev(si);
    float k = E.w, b0 = E.z;
    age = T - b0; n = N * .53 / 6. * dens;
    float q1 = rnd(b0, si, 1.), q2 = rnd(b0, si, 2.), q3 = rnd(b0, si, 3.);
    if (k > .5 && k < 1.5) {
      // knocked out under the pole: it comes in straight and spirals round the magnet
      life = 2.4;
      float R = .12 + .14 * q1;
      vec3 e = spiral(E.xy + (vec2(q2, q3) - .5) * .04, q2 * 6.2832, R, R * .12, .16 + .1 * q3, -1., .2 + .3 * q1, s.y);
      P = e.xy; L = e.z; sig = .6; A = .9;
    } else if (k > 1.5 && k < 2.5) {
      // a gamma converts: electron and positron leave one point and curl opposite ways
      life = 2.6;
      float h = sub < .5 ? -1. : 1., a0 = q1 * 6.2832 + h * .22;
      vec3 e = spiralFrom(E.xy, vec2(cos(a0), sin(a0)), .17 + .1 * q2, .03, .2, h, .04 + .06 * q3, s.y);
      P = e.xy; L = e.z; n *= .5; sig = .6; A = .9;
    } else if (k > 2.5 && k < 3.5) {
      // the source tapped: seven alphas at once, every one the same range
      life = 2.9;
      float j = floor(sub * 7.);
      L = RANGE * (.97 + .06 * rnd(b0, j, 4.));
      P = alphaAt(E.x + j * .9 + rnd(b0, j, 5.) * .3, gau(b0, j, 6.) * .14, L, s.y);
      n /= 7.; sig = 1.5; A = .95 * step(.001, u_src.z); keepTo = .3;
    } else if (k > 3.5) {
      // a muon through the name, from the pointer's x
      life = 2.6;
      vec3 m = muonAt(E.x, -1.5708 + (q1 - .5) * .3, s.y); P = m.xy; L = m.z; sig = .5; A = .85;
    }
    A *= 1. - u_calm;
  }

  float a = age / life;
  float vis = step(0., a) * step(a, 1.);
  float fade = clamp(age / .05, 0., 1.) * pow(clamp(1. - a, 0., 1.), 1.5);
  a = clamp(a, 0., 1.);
  // condense, bead into droplets, sag under gravity, jitter as the droplets drift
  float bead = smoothstep(.2, .55, a);
  float hh = fract(s.w * 91.7 + s.z * 13.1);
  float keep = 1. - smoothstep(mix(1., keepTo, bead) - .04, mix(1., keepTo, bead), hh);
  P.y -= a * a * .07;
  P += (vec2(fract(s.z * 37.1), fract(s.w * 53.7)) - .5) * .006 * a;
  float spacing = max(L * upv / max(n, 1.), .05);       // CSS px between neighbouring droplets on this track
  float sc = max(sig * K * (1. + 1.4 * a), max(.75 / u_px, spacing * .6)); // core width, diffusing outward; never
  // narrower than the gap to the next droplet, so a trimmed budget (phones) still reads as one line until it beads
  sc = mix(sc, max(sig * K * 1.25, .75 / u_px), bead);  // a bead is a tight droplet
  float sh = sc * mix(3.2, 2.2, bead);                  // the vapour halo round it
  float lineA = clamp(A * spacing / (sc * 1.7725), 0., 1.); // sprites overlap into a line of peak A
  float alpha = mix(lineA, A * .9, bead) * keep * fade * vis * lampAt(P, asp) * (1. - .62 * behindCopy(P));
  float R = 2.2 * sh;
  if (alpha < .002) { gl_Position = vec4(2., 2., 0., 1.); gl_PointSize = 1.; v_c = vec4(0.); v_k = vec3(1.); return; }
  gl_PointSize = clamp(2. * R * u_px, 1., 64.);
  gl_Position = vec4(P.x / asp, P.y, 0., 1.);
  v_c = vec4(mix(u_c3, u_c2, .3 * a), alpha * (1. + .15 * u_voice.x)); // and the tracks
  v_k = vec3(sc / R, sh / R, mix(.035, .015, bead));
}`;

/** A droplet: a gaussian core inside a faint, wider halo of vapour. */
const FRAGMENT = `varying vec4 v_c; varying vec3 v_k;
void main(){
  vec2 d = gl_PointCoord * 2. - 1.; float r2 = dot(d, d);
  if (r2 > 1.) discard;
  float g = exp(-r2 / (v_k.x * v_k.x)) + v_k.z * exp(-r2 / (v_k.y * v_k.y));
  gl_FragColor = vec4(v_c.rgb, v_c.a * g * (1. - r2));
}`;

export const META: DesignMeta = {
  id: "cloudchamber", name: "Cloud Chamber", mood: "vapour trails, cosmic rays, side-lit", dark: true,
  keywords: ["chamber", "cloudchamber", "wilson", "vapour", "vapor", "condensation", "muon", "muons", "electron", "alpha", "cosmic", "radiation", "physics", "detector", "tracks"],
  swatch: ["#06080B", "#F4F8FC", "#9DB8D2", "#F2B36B"],
  cardFont: "\"Instrument Serif\", Georgia, serif",
  fonts: "family=Instrument+Serif:ital@0;1&family=IBM+Plex+Sans:wght@400;500;600&family=IBM+Plex+Mono:wght@400;500",
  shader: {
    colors: ["#06080B", "#0C1016", "#96B4D2", "#F4F8FC"], scale: 0.6, host: "#cc-gl",
    source: BACKGROUND,
    points: { count: POINTS, vertex: VERTEX, fragment: FRAGMENT },
  },
  load: () => import("@/designs/cloudchamber"),
};
