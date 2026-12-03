import { test } from "node:test";
import assert from "node:assert/strict";
import { BASE_RATE, INVITE, SPEED_MAX, SPEED_MIN, VOICES, VOICE_GROUPS, clampRate, durationOk, elevenTune, openaiVoice, pickStyle, pickVoice, shortHash, sniffAudio, speakable, splitRate, stripPromptEcho } from "./voice.ts";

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
  assert.equal(pickVoice("george"), "george");
  assert.equal(pickVoice("evil\"voice"), "jessica");
  assert.equal(pickStyle("calm"), "upbeat");
  assert.equal(pickStyle("constructor"), "upbeat");
  assert.equal(clampRate(9), 1.75);
  assert.equal(clampRate("fast"), 1);
});

// What both gpt-live and the OpenAI speech model accept: the fallback provider may only send these.
const OPENAI_IDS = ["marin", "coral", "sage", "shimmer", "cedar", "ballad", "verse", "ash", "echo", "alloy"];

test("the voice list: unique ids and ElevenLabs ids, every group used, every fallback valid", () => {
  const ids = VOICES.map((v) => v.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(new Set(VOICES.map((v) => v.el)).size, ids.length);
  for (const v of VOICES) assert.match(v.el, /^[A-Za-z0-9]{20}$/, `${v.id} voice_id`);
  for (const g of VOICE_GROUPS) assert.ok(VOICES.some((v) => v.group === g.id), `${g.id} is empty`);
  for (const v of VOICES) assert.ok(OPENAI_IDS.includes(openaiVoice(v.id)), `${v.id} -> ${v.openai}`);
  assert.equal(openaiVoice("junk"), openaiVoice(VOICES[0].id));
});

test("pickVoice accepts every listed voice and rejects the rest, old OpenAI picks included", () => {
  for (const v of VOICES) assert.equal(pickVoice(v.id), v.id);
  for (const bad of ["marin", "cedar", "Jessica", "", null, 3, {}, "__proto__"]) assert.equal(pickVoice(bad), "jessica");
});

test("ElevenLabs settings stay in range for every voice", () => {
  for (const v of VOICES) {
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
