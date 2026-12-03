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
export type Voice = { id: string; note: string; group: VoiceGroup; tts: boolean };

/** The voices a visitor can pick: every built-in GPT-Live voice that speaks English. One pick drives both voice mode
 *  and read-aloud; `tts` marks the ids the speech model also accepts (the others read aloud in `TTS_FALLBACK`).
 *  Grouped by presentation, best first within a group.
 *  - The 12 regional voices (gleam … cinder) and their notes come from OpenAI's "Voice options" table
 *    (developers.openai.com/api/docs/guides/live-conversations): English, "Regional influence" as the note,
 *    "Presentation" as the group. quartz, beacon, delta and cinder are its "Generated" voices, so they sit last.
 *    Its non-English voices (Portuguese, Spanish, German, French, Hindi, Japanese, Korean) are left out.
 *  - The 10 older voices (marin … alloy) are the speech model's voices too (audio/speech `voice` enum). OpenAI documents
 *    no presentation for them: their groups follow the common community characterization, not from OpenAI docs. */
export const VOICES = [
  { id: "marin", note: "natural, warm", group: "feminine", tts: true },
  { id: "coral", note: "bright, friendly", group: "feminine", tts: true },
  { id: "sage", note: "calm, gentle", group: "feminine", tts: true },
  { id: "shimmer", note: "light, airy", group: "feminine", tts: true },
  { id: "gleam", note: "North American", group: "feminine", tts: false },
  { id: "halo", note: "British", group: "feminine", tts: false },
  { id: "pearl", note: "Australian", group: "feminine", tts: false },
  { id: "willow", note: "Irish", group: "feminine", tts: false },
  { id: "quartz", note: "Australian", group: "feminine", tts: false },
  { id: "delta", note: "Southern U.S.", group: "feminine", tts: false },
  { id: "cedar", note: "natural, grounded", group: "masculine", tts: true },
  { id: "ballad", note: "soft storyteller", group: "masculine", tts: true },
  { id: "verse", note: "expressive", group: "masculine", tts: true },
  { id: "ash", note: "low, steady", group: "masculine", tts: true },
  { id: "echo", note: "clear, even", group: "masculine", tts: true },
  { id: "meridian", note: "North American", group: "masculine", tts: false },
  { id: "vesper", note: "British", group: "masculine", tts: false },
  { id: "ripple", note: "Australian", group: "masculine", tts: false },
  { id: "stone", note: "Irish", group: "masculine", tts: false },
  { id: "beacon", note: "Filipino", group: "masculine", tts: false },
  { id: "cinder", note: "Southern U.S.", group: "masculine", tts: false },
  { id: "alloy", note: "balanced, neutral", group: "neutral", tts: true },
] as const satisfies readonly Voice[];
export type VoiceId = (typeof VOICES)[number]["id"];

/** The picker's groups, in display order. */
export const VOICE_GROUPS: readonly { id: VoiceGroup; label: string }[] = [
  { id: "feminine", label: "Feminine" }, { id: "masculine", label: "Masculine" }, { id: "neutral", label: "Neutral" },
];
/** The read-aloud voice for a pick in this group that the speech model doesn't accept. */
export const TTS_FALLBACK: Record<VoiceGroup, VoiceId> = { feminine: "marin", masculine: "cedar", neutral: "alloy" };
/** Delivery styles, sent as speaking instructions; the client only ever names one by id. All aim at sounding like a
 *  person talking, never someone reading a script. */
export const STYLES = {
  natural: "Talk like a friendly person in a relaxed conversation: natural rhythm, light emphasis on what matters, small pauses between thoughts, warm and easy. Never sound like you are reading a script.",
  upbeat: "Talk with bright, genuine energy, like a friend excited to share good news: lively rhythm, smiling tone, still natural and conversational.",
  calm: "Talk in a calm, unhurried, reassuring way, like a thoughtful friend: soft emphasis, gentle pauses, never flat or robotic.",
} as const;
export type StyleId = keyof typeof STYLES;
export const RATE_MIN = 0.75, RATE_MAX = 1.75;
/** The picker's "1x" plays at this real rate: the voices read a touch slow, so 1x is 10% brisker. */
export const BASE_RATE = 1.1;

/** An allow-listed voice id (anything else falls back to the default). */
export const pickVoice = (v: unknown): VoiceId => VOICES.find((x) => x.id === v)?.id ?? "marin";
/** The voice read-aloud speaks a pick in: the pick itself when the speech model accepts it, else its group's
 *  fallback, so the speech endpoint never receives a voice it rejects. */
export function ttsVoice(v: unknown): VoiceId {
  const x: Voice = VOICES.find((y) => y.id === pickVoice(v)) ?? VOICES[0];
  return x.tts ? pickVoice(x.id) : TTS_FALLBACK[x.group];
}
/** An allow-listed style id (anything else falls back to natural). */
/** The pace to ask for in words (voice mode has no speed control, so the same slider becomes an instruction). */
export const paceOf = (rate: number): string => (rate < 0.95 ? "a relaxed, unhurried pace" : rate < 1.15 ? "a natural, brisk conversational pace" : rate < 1.4 ? "a quick, energetic pace" : "a fast pace");
export const pickStyle = (s: unknown): StyleId => (typeof s === "string" && Object.hasOwn(STYLES, s) ? (s as StyleId) : "natural");
/** A playback rate inside the supported band (non-numbers become 1). */
export const clampRate = (r: unknown): number => (typeof r === "number" && Number.isFinite(r) ? Math.min(RATE_MAX, Math.max(RATE_MIN, r)) : 1);

/** A short, stable hash (FNV-1a, 32-bit, base 36) of a string: names a piece of content in a URL or cache key. */
export function shortHash(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(36);
}

const INVITE_TEXT = "Hey, I'm RAG, Rithvik's agent. Skip the typing: tap Talk and just ask me out loud. I'll show you around.";
const INVITE_VOICE = "marin", INVITE_STYLE: StyleId = "upbeat";
/** The voice-mode invite: the line the dock's "Hear RAG" button plays (and shows as its caption), the voice and style it
 *  is spoken in, and `v`, a hash of all three. /api/voice/invite caches the clip under `v` and the client asks for it as
 *  `?v=`, so editing the line gives every cache layer (data cache, CDN, browser) a fresh entry with no manual bump. */
export const INVITE = { text: INVITE_TEXT, voice: INVITE_VOICE, style: INVITE_STYLE, v: shortHash(`${INVITE_VOICE}|${INVITE_STYLE}|${INVITE_TEXT}`) } as const;
