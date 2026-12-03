/** Pure helpers shared by /api/transcribe, /api/speak and the voice hook: no I/O, so they test under plain node. */

export const MAX_AUDIO_BYTES = 2 * 1024 * 1024;
export const MAX_AUDIO_MS = 25_000;
export const MAX_SPEAK_CHARS = 1200;

export type AudioKind = "webm" | "ogg" | "mp4" | "wav";

/** Identifies an audio container from its first bytes (the content-type header is client-supplied and
 *  proves nothing). Returns null for anything that isn't one of the four formats MediaRecorder emits. */
export function sniffAudio(b: Uint8Array): AudioKind | null {
  const at = (o: number, s: string) => [...s].every((c, i) => b[o + i] === c.charCodeAt(0));
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return "webm"; // EBML header
  if (at(0, "OggS")) return "ogg";
  if (at(0, "RIFF") && at(8, "WAVE")) return "wav";
  if (at(4, "ftyp")) return "mp4";
  return null;
}

/** True when a claimed recording length is a sane positive number within the cap (small grace for timer jitter). */
export function durationOk(ms: unknown): boolean {
  return typeof ms === "number" && Number.isFinite(ms) && ms > 0 && ms <= MAX_AUDIO_MS + 1000;
}

/** Turns a markdown answer into something worth hearing: no code, URLs, footnote markers or syntax characters.
 *  Output is clipped at a sentence boundary when it exceeds `max`. */
export function speakable(md: string, max = MAX_SPEAK_CHARS): string {
  const t = md
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")       // [label](url) -> label
    .replace(/https?:\/\/\S+|www\.\S+/g, " ")
    .replace(/\[\^?\d+\]|【\d+】|[¹²³⁴⁵⁶⁷⁸⁹⁰]+/g, "") // footnote markers
    .replace(/^\s{0,3}(#{1,6}|>|[-*+]|\d+[.)])\s+/gm, "")
    .replace(/[*_~#|]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("? "), cut.lastIndexOf("! "));
  return end > max / 2 ? cut.slice(0, end + 1) : cut;
}

/** Removes an echoed bias prompt from a transcript. On silence or noise the model parrots the prompt
 *  back as if it were speech, which would otherwise land in the visitor's input box. */
export function stripPromptEcho(text: string, prompt: string): string {
  const i = text.toLowerCase().indexOf(prompt.toLowerCase());
  return (i < 0 ? text : text.slice(0, i) + text.slice(i + prompt.length)).replace(/^[\s.,]+|[\s,]+$/g, "");
}

/** How a voice presents, which is how the picker groups them. */
export type VoiceGroup = "feminine" | "masculine" | "neutral";
/** ElevenLabs `voice_settings` (speed is separate: it comes from the visitor's slider). */
export type ElevenTune = { stability: number; similarity_boost: number; style: number; use_speaker_boost: boolean };
/** The OpenAI voices that both gpt-live and the speech model accept: the fallback path's voices. */
export type OpenAIVoice = "marin" | "coral" | "sage" | "shimmer" | "cedar" | "ballad" | "verse" | "ash" | "echo" | "alloy";
/** A pickable voice: `el` is its ElevenLabs voice_id, `openai` what it speaks as when VOICE_PROVIDER=openai,
 *  `tune` its own overrides of VOICE_BASE (set after listening to it in scripts/voice-lab.html). */
export type Voice = { id: string; note: string; group: VoiceGroup; el: string; openai: OpenAIVoice; tune?: Partial<ElevenTune> };

/** The voices a visitor can pick: the owner's picks from scripts/voice-lab.html, all ElevenLabs premade voices.
 *  One pick drives voice mode and read-aloud. Groups and notes follow ElevenLabs' own labels (gender, accent,
 *  description); within a group they keep the owner's order, and the first one is the default. */
export const VOICES = [
  { id: "jessica", el: "cgSgspJ2msm6clMCkdW9", note: "playful, bright, warm", group: "feminine", openai: "coral" },
  { id: "laura", el: "FGY2WhTYpPnrIDTdsKH5", note: "sunny, quirky", group: "feminine", openai: "shimmer" },
  { id: "lily", el: "pFZP5JQG7iQjIQuC4Bku", note: "velvety, British", group: "feminine", openai: "sage" },
  { id: "sarah", el: "EXAVITQu4vr4xnSDxMaL", note: "reassuring, confident", group: "feminine", openai: "marin" },
  { id: "matilda", el: "XrExE9yKIg1WjnnlVkGX", note: "knowledgeable alto", group: "feminine", openai: "marin" },
  { id: "bella", el: "hpp4J3VqNfWAUOO0d1Us", note: "bright, professional", group: "feminine", openai: "coral" },
  { id: "siren", el: "eXpIbVcVbLo8ZJQDlDnl", note: "natural, laid-back", group: "feminine", openai: "marin" },
  { id: "liam", el: "TX3LPaxmHKxFdv7VOQHJ", note: "energetic, confident", group: "masculine", openai: "verse" },
  { id: "will", el: "bIHbv24MWmeRgasZH58o", note: "relaxed optimist", group: "masculine", openai: "ballad" },
  { id: "george", el: "JBFqnCBsd6RMkjVDRZzb", note: "warm storyteller, British", group: "masculine", openai: "ballad" },
  { id: "eric", el: "cjVigY5qzO86Huf0OWal", note: "smooth, trustworthy", group: "masculine", openai: "cedar" },
  { id: "chris", el: "iP95p4xoKVk53GoZ742B", note: "charming, down-to-earth", group: "masculine", openai: "cedar" },
  { id: "daniel", el: "onwK4e9ZLuTAKqWW03F9", note: "steady broadcaster, British", group: "masculine", openai: "ash" },
  { id: "river", el: "SAz9YHcvj6GT2YYXdXww", note: "relaxed, calm", group: "neutral", openai: "alloy" },
] as const satisfies readonly Voice[];
export type VoiceId = (typeof VOICES)[number]["id"];

/** The picker's groups, in display order. */
export const VOICE_GROUPS: readonly { id: VoiceGroup; label: string }[] = [
  { id: "feminine", label: "Feminine" }, { id: "masculine", label: "Masculine" }, { id: "neutral", label: "Neutral" },
];
/** The one delivery style, sent as speaking instructions to voice mode and read-aloud alike (the owner chose upbeat and
 *  expressive for every visitor, so there is no style picker). Kept as a map so `StyleId` stays a named type. */
export const STYLES = {
  upbeat: "Talk with bright, genuine energy and expressive delivery, like a friend excited to share good news: lively rhythm, varied intonation, a smiling tone, still natural and conversational. Never sound like you are reading a script.",
} as const;
export type StyleId = keyof typeof STYLES;
export const RATE_MIN = 0.75, RATE_MAX = 1.75;
/** The picker's "1x" plays at this real rate: the voices read a touch slow, so 1x is 10% brisker. */
export const BASE_RATE = 1.1;

/** ElevenLabs settings every voice starts from. The voice-lab export had stability 1 / similarity 0 for all of them,
 *  which were untouched global sliders (similarity 0 lets a voice drift from itself), so these are ElevenLabs' own
 *  middle-of-the-road values instead. */
export const VOICE_BASE: ElevenTune = { stability: 0.5, similarity_boost: 0.75, style: 0, use_speaker_boost: true };
/** ElevenLabs takes no speaking instructions, so each style becomes slider values: upbeat = a little less stable
 *  (livelier intonation) with some style exaggeration. */
export const STYLE_TUNE: Record<StyleId, Partial<ElevenTune>> = { upbeat: { stability: 0.4, style: 0.2 } };
/** ElevenLabs' supported speed band. */
export const SPEED_MIN = 0.7, SPEED_MAX = 1.2;

/** An allow-listed voice id (anything else, including an older OpenAI pick, falls back to the default). */
export const pickVoice = (v: unknown): VoiceId => VOICES.find((x) => x.id === v)?.id ?? VOICES[0].id;
/** The full entry for a pick (allow-listed). */
export const voiceOf = (v: unknown): Voice => VOICES.find((x) => x.id === pickVoice(v)) ?? VOICES[0];
/** The OpenAI voice a pick speaks as on the fallback provider. */
export const openaiVoice = (v: unknown): OpenAIVoice => voiceOf(v).openai;
/** The ElevenLabs voice_settings for a pick and style: base, then the style preset, then the voice's own tuning. */
export const elevenTune = (v: unknown, style: StyleId): ElevenTune => ({ ...VOICE_BASE, ...STYLE_TUNE[style], ...voiceOf(v).tune });
/** Splits the visitor's speed (slider rate x BASE_RATE) into ElevenLabs' native `speed`, as much as its band allows,
 *  and the rest, which the player applies as playbackRate. Native speed sounds better; the player covers the range. */
export function splitRate(rate: unknown): { speed: number; rest: number } {
  const total = clampRate(rate) * BASE_RATE;
  const speed = Math.round(Math.min(SPEED_MAX, Math.max(SPEED_MIN, total)) * 100) / 100;
  return { speed, rest: total / speed };
}
/** The pace to ask for in words (voice mode has no speed control, so the same slider becomes an instruction). */
export const paceOf = (rate: number): string => (rate < 0.95 ? "a relaxed, unhurried pace" : rate < 1.15 ? "a natural, brisk conversational pace" : rate < 1.4 ? "a quick, energetic pace" : "a fast pace");
/** The style to use: always upbeat (an older saved pick or a client-sent id is ignored). */
export const pickStyle = (s?: unknown): StyleId => (void s, "upbeat");
/** A playback rate inside the supported band (non-numbers become 1). */
export const clampRate = (r: unknown): number => (typeof r === "number" && Number.isFinite(r) ? Math.min(RATE_MAX, Math.max(RATE_MIN, r)) : 1);

/** A short, stable hash (FNV-1a, 32-bit, base 36) of a string: names a piece of content in a URL or cache key. */
export function shortHash(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(36);
}

const INVITE_TEXT = "Hey, I'm RAG, Rithvik's agent. Skip the typing: tap Talk and just ask me out loud. I'll show you around.";
const INVITE_VOICE: VoiceId = "jessica", INVITE_STYLE: StyleId = "upbeat";
/** The voice-mode invite: the line the dock's "Hear RAG" button plays (and shows as its caption), the voice and style it
 *  is spoken in, and `v`, a hash of all three. /api/voice/invite caches the clip under `v` and the client asks for it as
 *  `?v=`, so editing the line gives every cache layer (data cache, CDN, browser) a fresh entry with no manual bump. */
export const INVITE = { text: INVITE_TEXT, voice: INVITE_VOICE, style: INVITE_STYLE, v: shortHash(`${INVITE_VOICE}|${INVITE_STYLE}|${INVITE_TEXT}`) } as const;
