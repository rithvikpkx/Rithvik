import { test } from "node:test";
import assert from "node:assert/strict";
import { INVITE, TTS_FALLBACK, VOICES, VOICE_GROUPS, clampRate, durationOk, pickStyle, pickVoice, shortHash, sniffAudio, speakable, stripPromptEcho, ttsVoice } from "./voice.ts";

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
  assert.equal(pickVoice("evil\"voice"), "marin");
  assert.equal(pickStyle("calm"), "upbeat");
  assert.equal(pickStyle("constructor"), "upbeat");
  assert.equal(clampRate(9), 1.75);
  assert.equal(clampRate("fast"), 1);
});

// The speech model's documented `voice` enum (audio/speech); read-aloud may only send these.
const TTS_IDS = ["alloy", "ash", "ballad", "coral", "echo", "sage", "shimmer", "verse", "marin", "cedar", "fable", "onyx", "nova"];

test("the voice list: unique ids, every group used, tts flags match the speech model's enum", () => {
  const ids = VOICES.map((v) => v.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const g of VOICE_GROUPS) assert.ok(VOICES.some((v) => v.group === g.id), `${g.id} is empty`);
  for (const v of VOICES) assert.equal(v.tts, TTS_IDS.includes(v.id), `${v.id} tts flag`);
  assert.equal(VOICES[0].id, "marin"); // the default leads the list
  assert.equal(VOICES.find((v) => v.group === "masculine")?.id, "cedar");
});

test("read-aloud always gets a TTS voice: the pick itself, or its group's fallback", () => {
  for (const g of VOICE_GROUPS) {
    const fb = VOICES.find((v) => v.id === TTS_FALLBACK[g.id]);
    assert.ok(fb?.tts && fb.group === g.id, `${g.id} fallback`);
  }
  for (const v of VOICES) {
    const t = ttsVoice(v.id);
    assert.ok(TTS_IDS.includes(t), `${v.id} -> ${t}`);
    assert.equal(t, v.tts ? v.id : TTS_FALLBACK[v.group]);
  }
  assert.equal(ttsVoice("halo"), "marin");
  assert.equal(ttsVoice("vesper"), "cedar");
  assert.equal(ttsVoice("junk"), "marin");
});

test("pickVoice accepts every listed voice and rejects the rest", () => {
  for (const v of VOICES) assert.equal(pickVoice(v.id), v.id);
  for (const bad of ["nira", "fable", "Marin", "", null, 3, {}, "__proto__"]) assert.equal(pickVoice(bad), "marin");
});

test("the invite line is short, goes to TTS unchanged, and its version follows the text", () => {
  assert.ok(INVITE.text.split(/\s+/).length <= 25, "a few seconds of audio, not a speech");
  assert.equal(speakable(INVITE.text), INVITE.text);
  assert.equal(INVITE.v, shortHash(`${INVITE.voice}|${INVITE.style}|${INVITE.text}`));
  assert.notEqual(shortHash(INVITE.text), shortHash(`${INVITE.text} `));
  assert.match(INVITE.v, /^[0-9a-z]+$/); // safe in a URL and a cache key as is
});
