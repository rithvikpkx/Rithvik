import { test } from "node:test";
import assert from "node:assert/strict";
import { INVITE, previewUrl, TTS_FALLBACK, VOICES, VOICE_GROUPS, clampRate, durationOk, pickStyle, pickVoice, shortHash, sniffAudio, speakable, stripPromptEcho, ttsVoice, voiceOf, type Voice } from "./voice.ts";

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
  assert.equal(pickVoice("george"), "marin"); // a retired voice still saved in a browser
  assert.equal(pickVoice("evil\"voice"), "marin");
  assert.equal(pickStyle("calm"), "upbeat");
  assert.equal(pickStyle("constructor"), "upbeat");
  assert.equal(clampRate(9), 1.75);
  assert.equal(clampRate("fast"), 1);
});

// The speech model's documented `voice` enum (audio/speech): read-aloud on OpenAI may only send these.
const TTS_IDS = ["alloy", "ash", "ballad", "coral", "echo", "sage", "shimmer", "verse", "marin", "cedar", "fable", "onyx", "nova"];
const all: readonly Voice[] = VOICES;

test("voices: unique ids, marin first, every group used", () => {
  const ids = all.map((v) => v.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(all[0].id, "marin"); // the default leads the list
  for (const g of VOICE_GROUPS) assert.ok(all.some((v) => v.group === g.id), `${g.id} is empty`);
  assert.equal(all.length, 22);
});

test("tts flags match the speech model's enum, and read-aloud always gets a voice it accepts", () => {
  for (const v of all) {
    assert.equal(v.tts, TTS_IDS.includes(v.id), `${v.id} tts flag`);
    assert.equal(ttsVoice(v.id), v.tts ? v.id : TTS_FALLBACK[v.group]);
  }
  assert.equal(ttsVoice("halo"), "marin");
  assert.equal(ttsVoice("vesper"), "cedar");
  assert.equal(voiceOf("junk").id, "marin");
});

test("pickVoice accepts every listed voice and rejects the rest", () => {
  for (const v of all) assert.equal(pickVoice(v.id), v.id);
  for (const bad of ["nira", "fable", "Marin", "Jessica", "", null, 3, {}, "__proto__"]) assert.equal(pickVoice(bad), "marin");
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
  assert.match(previewUrl("coral"), /^\/voice-previews\/coral\.mp3\?v=[0-9a-z]+$/);
  assert.match(previewUrl("junk"), /^\/voice-previews\/marin\.mp3/);
});
