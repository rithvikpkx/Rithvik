import type { DesignMeta } from "../../lib/designs/types";

// Photoelastic: the hero is a polariscope. A clear polycarbonate disc, the portrait set at its centre, is squeezed
// between two steel jaws and seen through crossed circular polarisers, so its stress comes out as isochromatic
// fringes (black, grey, white, straw, the red-violet tint of passage, blue, green, then pastels). The stress field is
// the exact superposition of two Flamant point loads; the colour sums sin²(πNλ0/λ) over 12 wavelengths, and the
// analytic stress gradient washes sub-pixel fringes to their mean instead of letting them moiré. The canvas lives in the
// hero only (it stops once the hero scrolls away) and has no time term: it only changes when motion.ts moves the
// jaws (`u_ax`), the load (`u_load`) or the light (`u_lamp`). `u_disc` places the disc on the real portrait.
export const META: DesignMeta = {
  id: "photoelastic", name: "Photoelastic", mood: "stress fringes, crossed polarisers, black field", dark: true,
  keywords: ["photoelastic", "photoelasticity", "polariscope", "polariser", "polarizer", "polarized", "stress", "strain", "fringe", "fringes", "birefringence", "optics", "physics", "engineering", "rainbow", "black", "lab"],
  swatch: ["#050506", "#ECEFF4", "#F1C94D", "#4F60E6"],
  cardFont: "\"Archivo\", system-ui, sans-serif",
  fonts: "family=Archivo:wdth,wght@62..125,100..900&family=JetBrains+Mono:wght@400;500;600",
  shader: {
    // field, steel, polished rim light, the light box behind the specimen (all sRGB; the shader works in linear light)
    colors: ["#0B0C0F", "#5A5F67", "#BAC4D4", "#1A2030"], scale: 0.55, host: "#pe-field", onDemand: true, // no time term: draw only when motion.ts moves a uniform
    source: `uniform vec3 u_disc;   // the disc: centre and radius in CSS px of the host, y down (r = 0 until measured)
uniform vec2 u_ax;     // the load axis, unit, y down: the jaws bear on the rim at +u_ax and -u_ax
uniform vec2 u_lamp;   // the side the light comes from (unit, y down); it leans toward the pointer
uniform float u_load;  // the load: 1 at rest, about 2 while pressed
uniform float u_reach; // how far the jaws run out, in disc radii (shorter on a phone, where the copy sits above)
const float PI = 3.14159265;
float gs(float x, float m, float s){ float d = (x - m) / s; return exp(-d * d); }
// rough RGB response at wavelength l (um); optics.ts carries the same curves for the CSS ramps
vec3 spec(float l){ return vec3(gs(l, .6, .055) + .22 * gs(l, .43, .03), gs(l, .545, .05), gs(l, .455, .045)); }
vec3 lin(vec3 c){ return pow(c, vec3(2.2)); }
// a Flamant point load at contact c pushing along d: purely radial stress, compressive in front of the load
void flamant(vec2 q, vec2 c, vec2 d, float P, inout vec3 S, inout float g){
  vec2 r = q - c; float rl = max(length(r), .012); vec2 h = r / rl;
  float sr = -2. * P * max(dot(h, d), 0.) / (PI * rl);
  S += sr * vec3(h.x * h.x, h.y * h.y, h.x * h.y); g += abs(sr) / rl;
}
void main(){
  vec2 fc = gl_FragCoord.xy;
  vec2 css = vec2(fc.x, u_res.y - fc.y) / u_px; // DOM coordinates, so motion.ts can hand over the portrait's box as is
  float on = step(1., u_disc.z);                 // nothing but the dark field until the disc has been measured
  float R = max(u_disc.z, 1.);
  vec2 q = (css - u_disc.xy) / R; float rr = length(q);
  float px = 1. / (R * u_px);                    // one canvas pixel in disc units: the anti-alias width
  // the field: crossed polarisers pass almost nothing; a dim light box glows behind the specimen
  vec3 col = lin(u_c0) * (.75 + .45 * fc.y / u_res.y) + lin(u_c3) * exp(-dot(q, q) * .25) * .4 * on;
  // the stress tensor (xx, yy, xy) from the two jaws; the disc's uniform tension changes no fringe, so it is left out
  vec3 S = vec3(0.); float g = 0.;
  float load = u_load * (1. + .1 * u_voice.x); // RAG's voice leans on the jaws: the fringes breathe
  flamant(q, u_ax, -u_ax, load, S, g);
  flamant(q, -u_ax, u_ax, load, S, g);
  float N = sqrt((S.x - S.y) * (S.x - S.y) + 4. * S.z * S.z) * 1.6;
  vec3 c = vec3(0.), n = vec3(0.);
  for (int i = 0; i < 12; i++) { float l = .4 + .025 * (float(i) + .5); float s = sin(PI * N * .55 / l); vec3 w = spec(l); c += s * s * w; n += w; }
  c /= n;
  // where fringes crowd finer than a pixel (near the jaws) they average to a pale pastel instead of aliasing
  c = mix(c, vec3(.5), smoothstep(.3, 1.1, g * 1.6 * px * 1.6));
  float m = dot(c, vec3(.3333)); c = max(vec3(m) + (c - m) * 1.25, 0.);
  float inside = (1. - smoothstep(1. - px, 1. + px, rr)) * on;
  col = mix(col, c * .94 + vec3(.004, .005, .008), inside);
  // the polished rim refracts stray light, brightest on the side facing the lamp
  float re = (rr - 1.) / (2.2 * px + .005);
  float face = .25 + .75 * pow(max(dot(q / max(rr, 1e-4), u_lamp), 0.), 2.);
  col += exp(-re * re) * face * lin(u_c2) * .7 * on;
  // two brushed steel jaws along the axis, indenting the rim a touch under load and fading out toward their ends
  float u = dot(q, u_ax), v = dot(q, vec2(-u_ax.y, u_ax.x)), au = abs(u), f0 = 1. - .014 * u_load;
  float jaw = (1. - smoothstep(.2 - px, .2 + px, abs(v))) * smoothstep(f0 - px, f0 + px, au) * on;
  float fall = 1. - smoothstep(1.08, max(u_reach, 1.1), au);
  float lit = .6 + .4 * dot(sign(u) * u_ax, u_lamp); // the jaw on the lamp's side catches more light
  float brush = .88 + .24 * vnoise(vec2(u * 60., v * 4.));
  vec3 steel = lin(u_c1) * (1. + .5 * (v / .2)) * lit * brush + exp(-(au - f0) * (au - f0) * 1e4) * vec3(.32);
  col = mix(col, steel, jaw * fall); // fade into the field, not into a black bar
  col = pow(max(col, 0.), vec3(1. / 2.2));
  col += (hash21(fc) - .5) / 255.; // a fixed grain against banding (no time term: a still frame stays still)
  gl_FragColor = vec4(col, 1.);
}`,
  },
  load: () => import("@/designs/photoelastic"),
};
