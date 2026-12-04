/** Liquid voice blobs: every voice is one soft sphere whose surface moving 3D noise pushes into broad lobes, in its own
 *  material (liquid glass, metals, oil film, pearl, jelly, obsidian, aurora...). This module is pure: per-voice
 *  parameters, the CSS swatch the small spots use, a spring, and the shader source the voice UI's one WebGL2 canvas
 *  compiles (components/site/agent/blob.ts). No DOM, so it tests under plain node. */
import { VOICES } from "./voice.ts";

/** The materials, in shader order (the fragment shader branches on the index). */
export const MATERIALS = ["Liquid glass", "Chrome", "Gold", "Copper", "Bronze", "Mercury", "Oil film", "Pearl", "Frosted glass", "Jelly", "Obsidian", "Brushed aluminium", "Aurora"] as const;

/** One voice's blob: material index, hue (0..1, tints glass, jelly, the rim light and aurora), seed (its own noise),
 *  lobes (2..5: higher is tighter, more lobes) and calm (0.35..0.65: higher is bigger lobes at rest). */
export type Blob = { mat: number; hue: number; seed: number; lobes: number; calm: number };

/** FNV-1a 32-bit. */
function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

const BLOBS = new Map<string, Blob>(VOICES.map((v, i) => {
  const h = hash(v.id);
  // materials step by 7 through the list (coprime with 13), so neighbours in the picker never share one
  return [v.id, { mat: (i * 7) % MATERIALS.length, hue: (h % 360) / 360, seed: ((h >>> 9) % 1000) / 1000, lobes: 2 + (h % 4), calm: 0.35 + ((h >>> 5) % 100) / 330 }];
}));
/** The blob for a voice id (unknown ids get the first voice's). */
export const blobOf = (id: string): Blob => BLOBS.get(id) ?? BLOBS.get(VOICES[0].id)!;
/** The voice's place in the thumbnail sheet (VOICES order). */
export const sheetIndex = (id: string): number => Math.max(0, VOICES.findIndex((v) => v.id === id));
export const SHEET_COLS = 6;

/** A CSS stand-in for the blob where WebGL would be overkill (the voice-mode button, the invite card) or is missing:
 *  a radial gradient in the material's colours. */
export function swatch(id: string): string {
  const b = blobOf(id), h = Math.round(b.hue * 360);
  const pair: Record<string, [string, string, string]> = {
    "Liquid glass": [`hsl(${h} 90% 92%)`, `hsl(${h} 70% 62%)`, `hsl(${h} 60% 30%)`],
    Chrome: ["#ffffff", "#9aa0aa", "#2a2d33"], Gold: ["#fff3c4", "#e0a93a", "#6b4310"], Copper: ["#ffe1d2", "#d0785a", "#5a2414"],
    Bronze: ["#f4dcc0", "#a8713e", "#4a2c12"], Mercury: ["#f2f4f8", "#9298a2", "#33363c"],
    "Oil film": [`hsl(${(h + 40) % 360} 90% 80%)`, `hsl(${h} 80% 55%)`, `hsl(${(h + 200) % 360} 60% 22%)`],
    Pearl: ["#ffffff", "#e9e2da", "#a79e96"], "Frosted glass": [`hsl(${h} 40% 96%)`, `hsl(${h} 25% 78%)`, `hsl(${h} 20% 50%)`],
    Jelly: [`hsl(${h} 95% 80%)`, `hsl(${h} 85% 55%)`, `hsl(${h} 80% 28%)`], Obsidian: ["#9aa0aa", "#1b1c20", "#050506"],
    "Brushed aluminium": ["#f4f6f8", "#b9bec5", "#62676e"],
    Aurora: [`hsl(${(h + 60) % 360} 90% 85%)`, `hsl(${(h + 30) % 360} 85% 65%)`, `hsl(${h} 85% 50%)`],
  };
  const [a, m, z] = pair[MATERIALS[b.mat]];
  return `radial-gradient(circle at 34% 28%, ${a} 0%, ${m} 48%, ${z} 100%)`;
}

/** A damped spring, one step per frame: soft, with a small overshoot. Mutates `s`. */
export function spring(s: { x: number; v: number }, target: number, k: number, damp: number): void {
  s.v = (s.v + (target - s.x) * k) * damp;
  s.x += s.v;
}

/** What one blob needs each frame: its voice's blob, the audio energy (0..1), spring outputs (scale, lift, squash along
 *  `ax`), `spike` (a syllable's swell), and `clock` (its noise time; runs faster while talking). */
export type BlobFrame = Blob & { amp: number; scale: number; lift: number; sq: number; clock: number; spike: number; ax: number;
  /** The voice's fine bands (lib/voice-audio FINE, 0..1), shaping the surface of a live blob; absent or zero is the idle blob. */
  bands?: readonly number[] };
/** A blob at rest. */
export const still = (id: string, clock = 0): BlobFrame => ({ ...blobOf(id), amp: 0.08, scale: 1, lift: 0, sq: 0, clock, spike: 0, ax: 0 });

const fx = (v: number) => (Math.round(v * 10) / 10).toString();
/** A filled ribbon from a midline: `vals` (0..1, oldest first) rise up (dir -1) or hang down (dir 1) by up to `amp`
 *  across width `w`, smoothed with quadratic segments. The voice stage draws RAG above the line and the visitor below. */
export function ribbon(vals: readonly number[], dir: 1 | -1, w: number, mid: number, amp: number): string {
  const n = vals.length, step = w / Math.max(1, n - 1), y = (v: number) => mid + dir * (1 + Math.min(1, Math.max(0, v)) * amp);
  let d = `M0 ${fx(mid)}L0 ${fx(y(vals[0] ?? 0))}`;
  for (let i = 1; i < n; i++) d += `Q${fx((i - 0.5) * step)} ${fx(y(vals[i - 1]))} ${fx(i * step)} ${fx(y(vals[i]))}`;
  return `${d}L${fx(w)} ${fx(mid)}Z`;
}

export const BLOB_VS = "#version 300 es\nin vec2 a;void main(){gl_Position=vec4(a,0.,1.);}";
/** Raymarches up to 36 blobs in a grid of cells on one canvas (1 for a live blob, 36 for the thumbnail sheet). */
export const BLOB_FS = `#version 300 es
precision highp float;
out vec4 o;
uniform vec2 uRes;uniform float uT;uniform int uN;uniform float uCols;uniform vec2 uCell;uniform float uBlob;uniform float uTop;
uniform vec4 uA[36];uniform vec4 uB[36];uniform vec4 uC[36];uniform float uBand[12];
float gN,gK,gSeed,gAmp,gScale,gT,gLift,gSq,gSpike,gAx,A_hue;vec3 gTint;
mat2 rot(float a){float c=cos(a),s=sin(a);return mat2(c,-s,s,c);}
vec3 hash3(vec3 p){p=vec3(dot(p,vec3(127.1,311.7,74.7)),dot(p,vec3(269.5,183.3,246.1)),dot(p,vec3(113.5,271.9,124.6)));return -1.+2.*fract(sin(p)*43758.5453);}
float gnoise(vec3 p){vec3 i=floor(p),f=fract(p),u=f*f*f*(f*(f*6.-15.)+10.);
  return mix(mix(mix(dot(hash3(i),f),dot(hash3(i+vec3(1,0,0)),f-vec3(1,0,0)),u.x),mix(dot(hash3(i+vec3(0,1,0)),f-vec3(0,1,0)),dot(hash3(i+vec3(1,1,0)),f-vec3(1,1,0)),u.x),u.y),
             mix(mix(dot(hash3(i+vec3(0,0,1)),f-vec3(0,0,1)),dot(hash3(i+vec3(1,0,1)),f-vec3(1,0,1)),u.x),mix(dot(hash3(i+vec3(0,1,1)),f-vec3(0,1,1)),dot(hash3(i+vec3(1,1,1)),f-vec3(1,1,1)),u.x),u.y),u.z);}
// one sphere pushed around by slowly moving 3D noise: broad lobes at rest, bigger churning bulges as the voice talks
float map(vec3 p){
  p.y-=gLift;
  p/=gScale;
  vec3 ax=normalize(vec3(cos(gAx)*.9,sin(gAx*1.7)*.8,sin(gAx)*.9));
  float sq=1.+gSq,par=dot(p,ax);
  p=(p-par*ax)*sqrt(sq)+ax*(par/sq);
  float freq=1.+gN*.32, amp=.05+(gK-.35)*.3+gAmp*.18+gSpike*.55;
  vec3 q=p*freq+vec3(gSeed*17.,gSeed*9.,gT*.32);
  float disp=amp*gnoise(q);
  if(gAmp+gSpike>.08)disp+=(gAmp+gSpike)*.03*gnoise(q*1.9+5.3); // a faint second layer: lively, never rocky
  // the voice's own spectrum carves the surface (a live blob only): each of the 12 fine bands owns a patch of the
  // surface (a direction that drifts slowly) and a kind of feature, so specific sounds move specific places:
  // 90-190 Hz (voicing) swells the whole blob, 190-580 Hz (vowel body) raises broad peaks and valleys,
  // 580-2600 Hz (formants) bumps and divots, 2.6-8 kHz (consonants, sibilants) fine spikes and texture
  float carve=0.;
  if(uN==1){
    vec3 dn=normalize(p+1e-5);
    float sw=(uBand[0]+uBand[1])*.5,lm=0.,md=0.,hi=0.;
    for(int b=2;b<12;b++){
      float fb=float(b),y=1.-2.*(fb+.5)/12.,rr=sqrt(1.-y*y),ph=fb*2.39996+gT*.06+gSeed*6.2831;
      float w=smoothstep(-.35,1.,dot(dn,vec3(cos(ph)*rr,y,sin(ph)*rr)))*uBand[b];
      if(b<5)lm+=w;else if(b<9)md+=w;else hi+=w;
    }
    float rg=1.-abs(gnoise(q*5.2+37.));
    disp+=sw*.1+lm*.3*gnoise(q*.8+11.)+md*.14*gnoise(q*2.4+23.)+hi*.09*rg*rg*rg;
    carve=lm*.45+md*.7+hi*1.1; // smaller march steps while carved, so peaks and spikes stay clean
  }
  return (length(p)-1.-disp)*gScale*min(sq,1./sqrt(sq))*.5/(1.+amp*freq*.9+carve);
}
vec3 nrm(vec3 p){vec2 e=vec2(.004,-.004);return normalize(e.xyy*map(p+e.xyy)+e.yyx*map(p+e.yyx)+e.yxy*map(p+e.yxy)+e.xxx*map(p+e.xxx));}
float box(float v,float w,float s){return 1.-smoothstep(w,w+s,abs(v));}
vec3 env(vec3 d){
  d.xz=rot(uT*.06+gSeed*6.)*d.xz;
  float y=d.y;
  vec3 c=mix(vec3(.05,.055,.065),vec3(.32,.34,.38),smoothstep(-.5,.7,y));
  c+=vec3(1.)*smoothstep(.55,.98,y)*.8;
  c+=vec3(1.5)*box(d.x-.5,.14,.2)*box(d.y-.2,.2,.22)*smoothstep(-.2,.3,d.z);
  c+=vec3(.9)*box(d.x+.72,.05,.16)*box(d.y-.05,.4,.2)*smoothstep(-.2,.3,d.z);
  c+=vec3(.7)*box(d.z+.6,.08,.2)*box(d.y-.3,.28,.2);
  c+=gTint*.75*smoothstep(.2,1.,-d.z)*smoothstep(-.3,.4,y);
  c+=vec3(.22,.2,.18)*box(y+.04,.0,.1);
  return c;
}
vec3 envSoft(vec3 d){return .55*env(d)+.45*env(normalize(d+vec3(.25,.3,0.)));}
vec3 hsv(float h){return clamp(abs(mod(h*6.+vec3(0,4,2),6.)-3.)-1.,0.,1.);}
vec3 shade(vec3 n,vec3 rd,float m){
  float ndv=max(dot(n,-rd),0.),fr=pow(1.-ndv,5.);
  vec3 R=reflect(rd,n),refl=env(R);
  vec3 L=normalize(vec3(.6,.8,.5));float spec=pow(max(dot(R,L),0.),60.)*1.6;
  if(m<.5){vec3 t=vec3(envSoft(refract(rd,n,.69)).r,envSoft(refract(rd,n,.68)).g,envSoft(refract(rd,n,.67)).b);return mix(t*mix(vec3(1),gTint,.45)*.9+gTint*.18+.05,refl,.1+.9*fr)+spec;}
  if(m<5.5){vec3 F0=m<1.5?vec3(.96):m<2.5?vec3(1.,.77,.34):m<3.5?vec3(.97,.6,.47):m<4.5?vec3(.78,.52,.3):vec3(.72,.74,.78);
    vec3 e=refl;if(m>3.5&&m<4.5)e=mix(refl,envSoft(R),.5);if(m>4.5)e*=1.15;return e*mix(F0,vec3(1.),fr)+spec*mix(F0,vec3(1),.5);}
  if(m<6.5){vec3 f=.5+.5*cos(6.2831*(vec3(0,.33,.67)+ndv*1.6+fr*2.+uT*.05));return refl*.35+f*refl*1.1+f*.12+spec;}
  if(m<7.5){float dif=max(dot(n,L),0.)*.6+.4;vec3 f=.5+.5*cos(6.2831*(vec3(0,.33,.67)+ndv*.9));return vec3(.92,.89,.86)*dif*.8+f*.18+envSoft(R)*.35*(.3+fr)+spec*.6;}
  if(m<8.5){vec3 t=envSoft(refract(rd,n,.7));return mix(t*.85+gTint*.12+.06,refl,fr*.7)+spec*.5;}
  if(m<9.5){float th=pow(ndv,1.5);return gTint*(.15+1.1*th)+refl*(.12+.88*fr)+spec;}
  if(m<10.5){return vec3(.012)+refl*(.05+.95*fr)+spec;}
  if(m<11.5)return mix(refl,envSoft(R),.6)*mix(vec3(.88,.9,.92),vec3(1),fr)+spec*.6;
  // aurora: a soft matte gradient across the surface (blue, violet, pink, an icy rim), shifted per voice
  vec3 c1=hsv(A_hue),c2=hsv(fract(A_hue+.1)),c3=hsv(fract(A_hue+.24)),c4=mix(hsv(fract(A_hue-.08)),vec3(1),.55);
  vec3 col=mix(c1,c2,smoothstep(-.7,.5,n.y));
  col=mix(col,c3,smoothstep(.05,.95,n.x)*.85);
  col=mix(col,c4,smoothstep(.35,1.,-n.y)*.7);
  float dif=.62+.38*max(dot(n,L),0.);
  return col*dif*.95+vec3(1)*fr*.35+spec*.25;
}
void main(){
  vec2 fc=vec2(gl_FragCoord.x,uRes.y-gl_FragCoord.y);
  vec2 cell=floor(fc/uCell);
  int idx=int(cell.y*uCols+cell.x);
  if(cell.x>=uCols||idx>=uN){o=vec4(0);return;}
  vec4 A=uA[idx],B=uB[idx],C=uC[idx];
  vec2 lp=fc-cell*uCell;
  vec2 uv=(lp-vec2(uCell.x*.5,uTop))/(uBlob*.5);uv.y=-uv.y;
  if(abs(uv.x)>1.08||abs(uv.y)>1.08){o=vec4(0);return;}
  gN=B.y;gK=B.z;gSeed=A.z;gAmp=A.w;gScale=B.x;gLift=B.w;gSq=C.x;gT=C.y+A.z*40.;gSpike=C.z;gAx=C.w;gTint=hsv(A.y);A_hue=A.y;
  vec3 ro=vec3(0,0,4.2),rd=normalize(vec3(uv*.47,-1.));
  float t=2.2,dm=1e9,tm=t;bool hit=false;
  for(int i=0;i<110;i++){vec3 p=ro+rd*t;float d=map(p);if(d<dm){dm=d;tm=t;}if(d<.001){hit=true;break;}t+=d;if(t>6.5)break;}
  vec3 p=ro+rd*(hit?t:tm);
  vec3 c=shade(nrm(p),rd,A.x);
  c=c/(1.+c)*1.15;c=pow(c,vec3(.8));
  float a=hit?1.:1.-smoothstep(0.,3.6/uBlob,dm);
  o=vec4(c*a,a);
}`;
