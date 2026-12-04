import { test } from "node:test";
import assert from "node:assert/strict";
import { BASE_RATE, INVITE, previewUrl, SPEED_MAX, SPEED_MIN, TTS_FALLBACK, VOICES, VOICE_GROUPS, VOICE_PROVIDERS, clampRate, durationOk, elevenTune, isEleven, openaiVoice, pickStyle, pickVoice, shortHash, sniffAudio, speakable, splitRate, stripPromptEcho, ttsVoice, voiceOf, type Voice } from "./voice.ts";

const bytes = (...n: number[]) => Uint8Array.from([...n, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));

test("sniffAudio recognises the four containers by magic bytes", () => {
  assert.equal(sniffAudio(bytes(0x1a, 0x45, 0xdf, 0xa3)), "webm");
  assert.equal(sniffAudio(bytes(...ascii("OggS"))), "ogg");
  assert.equal(sniffAudio(bytes(...ascii("RIFF"), 0, 0, 0, 0, ...ascii("WAVE"))), "wav");
  assert.equal(sniffAudio(bytes(0, 0, 0, 0x20, ...ascii("ftypisom"))), "mp4");
});

test("sniffAudio rejects non-audio and short input", () => {
  assert.equal(sniffAudio(Uint8Array.from(ascii("<html>not audio"))), null);
  assert.equal(sniffAudio(Uint8Array.from(ascii("RIFF....AVI "))), null);
  assert.equal(sniffAudio(new Uint8Array(0)), null);
});

test("durationOk bounds the claimed length", () => {
  assert.ok(durationOk(2000) && durationOk(25_000));
  for (const bad of [0, -1, 60_000, NaN, Infinity, "5", null, undefined]) assert.equal(durationOk(bad), false);
});

test("speakable strips markdown, links, urls and footnote markers", () => {
  assert.equal(
    speakable("## Hi\n- **Rithvik** built [BoilerFrame](https://x.dev/a) [1] and `code`.\n```js\nx()\n```\nSee https://rithvik.ai now[^2]."),
    "Hi Rithvik built BoilerFrame and code. See now.",
  );
});

test("speakable clips long text at a sentence boundary", () => {
  const s = "First sentence here. ".repeat(100);
  const out = speakable(s, 100);
  assert.ok(out.length <= 100 && out.endsWith("."));
});

test("stripPromptEcho drops a parroted prompt but keeps real speech", () => {
  const p = "Rithvik Praveen Kumar, Purdue, BoilerFrame";
  assert.equal(stripPromptEcho("Rithvik Praveen Kumar, Purdue, BoilerFrame.", p), "");
  assert.equal(stripPromptEcho("Tell me about BoilerFrame", p), "Tell me about BoilerFrame");
});

test("voice prefs from the client are allow-listed and clamped", () => {
  assert.equal(pickVoice("coral"), "coral");
  assert.equal(pickVoice("george"), "george");
  assert.equal(pickVoice("evil\"voice"), "marin");
  assert.equal(pickStyle("calm"), "upbeat");
  assert.equal(pickStyle("constructor"), "upbeat");
  assert.equal(clampRate(9), 1.75);
  assert.equal(clampRate("fast"), 1);
});

// The speech model's documented `voice` enum (audio/speech): read-aloud on OpenAI may only send these.
const TTS_IDS = ["alloy", "ash", "ballad", "coral", "echo", "sage", "shimmer", "verse", "marin", "cedar", "fable", "onyx", "nova"];
const all: readonly Voice[] = VOICES;
const of = (p: string) => all.filter((v) => v.provider === p);

test("both voice sets: unique ids, marin first, every provider and group used", () => {
  const ids = all.map((v) => v.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(all[0].id, "marin"); // the default leads the list
  for (const p of VOICE_PROVIDERS) for (const g of VOICE_GROUPS) assert.ok(all.some((v) => v.provider === p.id && v.group === g.id), `${p.id} ${g.id} is empty`);
  assert.equal(of("openai").length, 22);
  assert.equal(of("elevenlabs").length, 14);
});

test("OpenAI voices: tts flags match the speech model's enum, and read-aloud always gets a voice it accepts", () => {
  for (const v of of("openai")) {
    assert.equal(!!v.tts, TTS_IDS.includes(v.id), `${v.id} tts flag`);
    assert.equal(openaiVoice(v.id), v.id); // GPT-Live takes every one of them
    assert.equal(ttsVoice(v.id), v.tts ? v.id : TTS_FALLBACK[v.group]);
  }
  assert.equal(ttsVoice("halo"), "marin");
  assert.equal(ttsVoice("vesper"), "cedar");
});

test("ElevenLabs voices: valid unique voice_ids and an OpenAI fallback both GPT-Live and the speech model accept", () => {
  const el = of("elevenlabs");
  assert.equal(new Set(el.map((v) => v.el)).size, el.length);
  for (const v of el) {
    assert.match(v.el ?? "", /^[A-Za-z0-9]{20}$/, `${v.id} voice_id`);
    assert.ok(isEleven(v.id));
    assert.ok(TTS_IDS.includes(openaiVoice(v.id)) && ttsVoice(v.id) === v.openai, `${v.id} -> ${v.openai}`);
  }
  assert.equal(isEleven("marin"), false);
  assert.equal(voiceOf("junk").id, "marin");
});

test("pickVoice accepts every listed voice and rejects the rest", () => {
  for (const v of all) assert.equal(pickVoice(v.id), v.id);
  for (const bad of ["nira", "fable", "Marin", "Jessica", "", null, 3, {}, "__proto__"]) assert.equal(pickVoice(bad), "marin");
});

test("ElevenLabs settings stay in range for every voice", () => {
  for (const v of of("elevenlabs")) {
    const t = elevenTune(v.id, "upbeat");
    for (const k of ["stability", "similarity_boost", "style"] as const) assert.ok(t[k] >= 0 && t[k] <= 1, `${v.id} ${k}`);
    assert.ok(t.similarity_boost >= 0.5, `${v.id} would drift`);
  }
});

test("splitRate: native speed inside ElevenLabs' band, and speed x rest is the visitor's rate", () => {
  for (const r of [0.75, 1, 1.3, 1.75, 9, "x"]) {
    const { speed, rest } = splitRate(r);
    assert.ok(speed >= SPEED_MIN && speed <= SPEED_MAX, `speed ${speed}`);
    assert.ok(Math.abs(speed * rest - clampRate(r) * BASE_RATE) < 1e-9);
  }
  assert.deepEqual(splitRate(1), { speed: 1.1, rest: 1 });
});

test("the invite line is short, goes to TTS unchanged, and its version follows the text", () => {
  assert.ok(INVITE.text.split(/\s+/).length <= 25, "a few seconds of audio, not a speech");
  assert.equal(speakable(INVITE.text), INVITE.text);
  assert.equal(INVITE.v, shortHash(`${INVITE.voice}|${INVITE.style}|${INVITE.text}`));
  assert.notEqual(shortHash(INVITE.text), shortHash(`${INVITE.text} `));
  assert.match(INVITE.v, /^[0-9a-z]+$/); // safe in a URL and a cache key as is
});

test("every voice has a stored preview clip, versioned by the line", async () => {
  const { existsSync } = await import("node:fs");
  for (const v of VOICES) assert.ok(existsSync(new URL(`../public/voice-previews/${v.id}.mp3`, import.meta.url)), `${v.id}.mp3 missing: run scripts/voice-previews.ts`);
  assert.match(previewUrl("george"), /^\/voice-previews\/george\.mp3\?v=[0-9a-z]+$/);
  assert.match(previewUrl("junk"), /^\/voice-previews\/marin\.mp3/);
});
