# Voice agent: next level

Status: plan only, nothing here is built. Written 2026-12-03. Prices and docs were read on that day; sources are numbered at the end.

## Summary (5 lines)

1. Stay on OpenAI GPT-Live 1.1. No provider I could verify is both cheaper and more natural for a full-duplex browser agent, and at today's volume (about 20 voice chats a month) voice costs a few dollars a month on any of them.
2. The cheapest real saving is inside GPT-Live itself: standby bills $0.02/min instead of $0.05/min, and the site does not use it yet. Quiet sessions currently pay the full rate.
3. The biggest quality gaps are ours, not the model's: side-talk handling, turn segmentation, no page context in voice, no retrieval in voice, and no latency numbers at all.
4. The 10 minute cap and 2 minute idle cut are enforced only in the browser. That is the main cost risk and should be fixed before anything else that increases usage.
5. Measure first (time to first audio, minutes, interruptions), then tune. ElevenLabs is worth one blind listening test for naturalness; Gemini Live is the cost fallback if volume ever grows 10x.

## Recommendation

**Keep GPT-Live 1.1 as the voice layer, turn on standby, and spend the effort on the roadmap below.**

Why, in short:

- Price: GPT-Live 1.1 is $0.05/min active and $0.02/min standby, billed per second, backend billed separately [S1][S2]. ElevenLabs Agents is $0.08/min plus LLM pass-through [S6][S7], so it is about 60% more per active minute, not cheaper. Deepgram ($0.065 to $0.075/min [S21]), Vapi (about $0.08 to $0.13/min [S25]) and Retell (from $0.07/min [S26]) are also above $0.05.
- Naturalness: GPT-Live is the only option here that is documented as full duplex (it listens while it speaks and decides for itself when to talk) [S3][S5]. OpenAI reports it 30 points ahead of its own GPT-Realtime-2.1 on Full Duplex Bench [S5]. Every alternative below is a turn-taking pipeline or a turn-based speech model.
- Migration cost: zero. The 1.1 move is a model string change (same events) and is happening on another branch; `gpt-live-1` shuts down June 1, 2027 [S2].
- Anthropic has no voice API to switch to (details in the table).

**Runner-up: ElevenLabs Agents (ElevenAgents)**, for voice quality only. It has the largest voice library (10,000+ voices [S13]), an expressive conversational TTS with its own turn-taking model [S11], a WebRTC React SDK [S9][S12], client tools that map cleanly onto `/api/voice/tool` [S9][S10], and it can run Claude or GPT or a custom LLM as the brain [S8]. It costs more ($0.08/min + LLM), is not full duplex, and moves the agent config into their dashboard. Worth a one day blind listening spike (bigger bet B2), not a switch on faith.

**Cheapest verified option: Gemini 3.1 Flash Live Preview**, at $0.005/min audio in and $0.018/min audio out [S19], roughly $0.013 to $0.023 per connected minute by my arithmetic. It is a preview model, WebSocket only with raw PCM [S20], and the grounding would move into the speech model itself. Keep it on the watch list for when volume makes the difference matter (bigger bet B3).

### How I estimated "per minute"

One reference minute of a connected session: about 25 s of visitor speech, 25 s of agent speech, 10 s of silence, and two delegated backend answers at about 5k input tokens each (the figure in `CLAUDE.md`). Backend on `gpt-6-luna` at $0.10 in / $0.50 out per 1M tokens (`lib/agent/pricing.ts`; same rates quoted in [S28]) is about $0.001/min, so it barely moves any row. Anything marked "est." is my arithmetic from the published unit prices, not a vendor quote.

## Provider comparison

| Option | Price per minute (this site) | Latency (published) | Naturalness and turn handling | Tools | What changes in our code | Key risk |
|---|---|---|---|---|---|---|
| **OpenAI GPT-Live 1.1** (baseline) | $0.05 active, $0.02 standby, per second; WebRTC session create bills 15 s up front (credited); backend extra, about $0.001 est. Total about $0.051 active [S1][S2][S4] | No ms figure published [S5] | Full duplex, model decides when to speak, "smooth interruption handling"; Speak saw about 80% fewer interruptions vs turn-based [S5] | Delegation to a Responses backend with function tools; client runs them [S3] | Nothing (model string on the other branch) | Transcript deltas have no item id or turn end [S3], so segmentation is our job; no diarization documented |
| OpenAI gpt-realtime-2.1-mini | Token billed: audio $10 in / $20 out per 1M, text $0.60 / $2.40, cached $0.30 audio / $0.06 text [S1]; user audio is 600 tokens/min, assistant 1,200 tokens/min, and the whole conversation is re-sent each response [S4]. About $0.015 to $0.025 est. | No ms figure found | Turn based (not full duplex); OpenAI says mini is "typically weaker at instruction following and function calling" [S4] | Native function calling, no delegation | Rewrite `app/api/voice/live/route.ts` (Realtime session, profile in instructions) and the event handling in `live.ts`; `/api/voice/tool`, logging, limits survive | Weaker grounding on the cheapest tier; cost grows with conversation length |
| OpenAI gpt-realtime-2.1 | Audio $32 in / $64 out per 1M, text $4 / $24, cached $0.40 [S1]. About $0.045 to $0.08 est. | No ms figure found | Turn based; 30 points behind GPT-Live on Full Duplex Bench [S5] | Native function calling | Same as mini | Costs as much as GPT-Live and is less natural: no reason to pick it |
| **ElevenLabs Agents** (runner-up) | $0.08/min on every plan (Free 15 min, Creator $22 with 275 min), burst $0.16; LLM passed through separately; 95% off silence longer than 10 s [S6][S7]. About $0.081 est. (The Feb 2025 note that they absorb LLM cost [S29] is superseded by [S7].) | Vendor claim: "sub-100ms turnaround on internal benchmarks"; Flash v2.5 TTS about 75 ms model inference only [S11]. Not independently verified | STT + LLM + TTS + proprietary turn-taking model [S13]; v3 Conversational with speculative turn-taking and expressive tags [S11]; final per-turn transcripts and a correction event after an interruption [S10]. Not full duplex | Client tools (`client_tool_call` / `client_tool_result`), server tools, knowledge base; Claude, GPT, Gemini or custom LLM [S8][S9][S10] | New `live.ts` on `@elevenlabs/react` (WebRTC by default for voice, conversation token minted server side [S9]); `app/api/voice/live/route.ts` becomes a token mint with the profile sent as a prompt override; tools must also be declared in the ElevenLabs agent config; CSP `connect-src` needs their hosts. Survive: `/api/voice/tool`, `/api/voice/log`, `lib/agent-limit.ts`, the `LiveHandlers` seam in `useAgent.ts`, the orb (SDK exposes input/output volume [S9]) | 60% dearer; an SDK dependency in a fetch-only codebase; dynamic tool enums (project slugs, looks) live in their dashboard, not our code |
| Anthropic / Claude | No voice price exists. Claude as the LLM behind another stack: Haiku 5.5 $0.10 in / $0.50 out per 1M, Haiku 4.5 $1 / $5 [S14] | n/a | Anthropic ships voice mode only inside the Claude apps (iOS, Android, desktop, web), on all plans, with Opus / Sonnet / Haiku selectable since July 2026 [S16][S17]. The developer docs index lists no audio, speech or realtime pages [S15] and the pricing page has no audio pricing [S14] | n/a for voice; normal tool use as an LLM | Only as a brain: via ElevenLabs [S8], Retell [S26], Vapi [S18], LiveKit, or GPT-Live delegation to a third-party model [S5] (bigger bet B4) | There is no Claude voice endpoint to call today. Do not plan around one |
| Google Gemini 3.1 Flash Live Preview | $0.005/min audio in, $0.018/min audio out, text $0.75 in / $4.50 out per 1M; free tier exists [S19]. About $0.013 to $0.023 est. | "Low-latency", no ms figure [S20] | Native audio, barge-in, affective dialog, proactive audio; 70 languages [S20]. Turn based with VAD, not documented as full duplex | Function calling in the speech model [S20] | Biggest rewrite: WebSocket + raw 16 kHz PCM in / 24 kHz PCM out [S20], so `live.ts` needs AudioWorklet capture and playback; route mints ephemeral tokens [S20]; profile and tools go straight to the speech model; CSP `connect-src` for the socket. Survive: `/api/voice/tool`, logging, limits | Preview model; grounding by a Flash-class audio model (this repo already rolled back one model for ignoring grounding rules); how session context is billed per turn was not stated on the page |
| Deepgram Voice Agent API | $0.075/min standard (managed LLM), $0.065 bring-your-own LLM, $0.05 BYO LLM and TTS, billed on WebSocket connection time; $200 free credit [S21] | No figures; vendor says "fast enough" [S22] | STT (Flux, tuned for turn-taking) + LLM + TTS pipeline [S22] | Function calling exists per the product docs, not confirmed on the pages I read | WebSocket + PCM rewrite like Gemini | Not cheaper than GPT-Live at list; pipeline voice |
| Cartesia agents | $0.03/min, LLM billed separately [S23]. About $0.031 est. | None on the pricing pages [S23] | Sonic TTS pipeline | Not verified | Agents are deployed on their platform; browser SDK and client tools not verified | I could not confirm it fits a browser widget with client-side tools |
| Hume EVI | About $0.06 to $0.07/min overage per a third-party summary [S24]; the official pricing page did not show EVI prices when read | Not found | Emotion-aware speech to speech | Not verified | n/a | Price unverified; not cheaper |
| Vapi | $0.05 hosting + STT $0.0095 to $0.0099 + LLM $0.0077 to $0.0452 + voice $0.0146 to $0.0238; their own estimate is $0.082 to $0.129/min [S25] | Not read | Orchestrator over other vendors | Yes (not detailed here) | Their web SDK replaces `live.ts` | Pays a platform fee for telephony features this site does not need |
| Retell | $0.055 infra + TTS from $0.015 + LLM (Claude 5.5 Haiku $0.0032, GPT 5 nano $0.0016); "from $0.07", typical $0.11/min [S26] | Not read | Orchestrator | Yes (not detailed here) | Same as Vapi | Same as Vapi |
| LiveKit Agents | $0.01/min agent session + STT (Nova-3 $0.0048/min) + TTS (Aura-2 $30 per 1M chars) + LLM tokens [S27]. About $0.027 est. | Not read | Whatever models you wire in | Yes, in your worker code | A long-running agent worker to deploy and operate, plus their client SDK | A second service to run for a portfolio site; quality depends on the parts chosen |

Takeaways:

- "Cheaper" exists (Gemini Live, Cartesia, LiveKit, realtime-mini) but each one trades away full duplex and adds a rewrite. At 60 to 100 voice minutes a month the saving is under $5.
- "More natural sounding" is a listening judgment no pricing page settles. ElevenLabs is the only candidate with a credible claim on voice timbre; GPT-Live has the stronger claim on conversational flow.
- Nobody published a time-to-first-audio number I could verify. We have to measure our own (roadmap P0.1).

## Where voice stands today

- `app/api/voice/live/route.ts` creates a `gpt-live-1` session over WebRTC with delegation type `responses` to `CHAT_MODEL` (default `gpt-6-luna`), passing the scrubbed profile, the live resume, calendar context, looks, and the same tool definitions as chat. Limits: 3 sessions per IP per hour, 30 global.
- `components/site/agent/live.ts` holds the peer connection, reads `session.input_transcript.delta` / `session.output_transcript.delta`, runs tool calls through `/api/voice/tool`, and ends the session after 10 minutes or 2 quiet minutes. Those two timers live only in the browser.
- `useAgent.ts` turns deltas into panel rows and posts each turn to `/api/voice/log` (stored with model `voice`).
- Not used yet: `wake_policy`, `idle_timeout_s`, `session.input_audio.mute`, the `*.append` context events, the `input` history field, `session.usage.updated`, `session.paused` / `session.resumed`.
- Done in this PR: the transcript fix (`lib/voice-turns.ts`: one open row per speaker, turns closed after an 800 ms quiet gap, one logged turn per agent answer) for the bug where overlapping speech produced a row and a logged turn per word. Everything below builds on it.
- Separate paths that stay as they are: hold-to-talk dictation (`/api/transcribe`) and read-aloud (`/api/speak`).

## Roadmap

Effort: S = under half a day, M = half a day to two days, L = three days or more.

### P0: quick wins (do in this order)

**P0.1 Measure before tuning** (M)
- What: record per session: connect time (click to `session.started`), seconds billed (final `usage.seconds` from `session.closed`; `session.usage.updated` is cumulative, never sum it [S4]), active vs standby seconds, end reason (user, idle, cap, error, disconnect, mic denied), turns, tool calls, interruptions. Per turn: response latency (end of the visitor's last delta to the first agent delta or first output level above the orb threshold). The transcript deltas carry `start_ms` / `end_ms` on the session timeline [S3]; use those rather than wall clock.
- Why: there is no latency or minutes data today, and no vendor number to borrow.
- Files: `components/site/agent/live.ts` (timestamps, usage events), `app/api/voice/log/route.ts` (accept `ttfbMs`, `totalMs`, and a `kind: "session"` summary; `TurnRow` already has both fields), one small migration for a `voice_sessions` table (session id, started, ended, seconds, standby seconds, connect ms, end reason, interruptions, turns).
- Measure: p50 / p95 response latency and connect time visible on the dashboard within a day of traffic.

**P0.2 Enforce the caps on the server** (M)
- What: store the Live session id returned by `POST /v1/live/sessions` with its start time; a cron (there is an `app/api/cron` folder) closes anything older than 10 minutes. Add a daily minute budget: `/api/voice/live` refuses new sessions once today's recorded seconds pass `VOICE_DAILY_BUDGET_MIN`.
- Why: `MAX_MS` and `IDLE_MS` run in the visitor's browser. A client that never calls `stopLive` keeps billing at $0.05/min. The route's "worst case about $15/hr" comment assumes the cap holds.
- Files: `app/api/voice/live/route.ts`, new `app/api/cron/voice-reaper/route.ts`, `lib/agent-limit.ts`.
- Open point: I did not find the server-side close call in the part of the guide I could read (it mentions a sideband connection and `session.close`). Confirm the exact call before building.
- Measure: zero sessions over 10 minutes in `voice_sessions`; a test with a tab that skips `stopLive` gets closed.

**P0.3 Standby** (S)
- What: start sessions with `wake_policy: { type: "speech", vad_threshold: 0.6 }` and `idle_timeout_s` of about 20. Handle `session.paused` / `session.resumed` in `live.ts` with a new "resting, say something" phase. Keep the mic track live during standby [S3].
- Why: silence then bills $0.02/min instead of $0.05/min [S1], and a higher VAD threshold stops room noise from waking the agent. Caveat from the docs: the first reply after a short utterance can be slower [S3].
- Files: `app/api/voice/live/route.ts`, `components/site/agent/live.ts`, `components/site/agent/Voice.tsx` (phase text), `voice.css`.
- Measure: share of billed seconds in standby; false wakes per session; first-reply latency after resume.

**P0.4 Turn segmentation v2** (M, builds on the in-progress fix)
- What: move the grouping into a pure, tested module (`lib/agent/voice-turns.ts`): group by `start_ms` / `end_ms` instead of arrival time; merge visitor fragments separated by less than about 1.2 s; close an agent turn after about 1.5 s of no agent deltas; count an interruption when visitor speech starts while agent speech is open; strip non-speech tags (`[laugh]`, `[music]`, `[noise]`) from displayed and logged text and never open a row for a tag alone.
- Why: real logs show per-word rows under overlap and tags such as `[laugh]` logged as questions.
- Files: new `lib/agent/voice-turns.ts` + test, `components/site/agent/useAgent.ts` (the `liveText` / `liveTurnEnd` block), `components/site/agent/live.ts`.
- Measure: replay recorded delta fixtures (including a three-person overlap) in `node:test`; rows per minute and logged turns per session drop to roughly one per exchange.

**P0.5 Side conversations and "wasn't talking to you"** (S for the prompt, M with the controls)
- What, prompt: add an ADDRESSEE rule to `liveInstructions`: answer only speech meant for you; when people talk to each other, to a phone, or a TV, stay silent and do not apologise; if told "not talking to you", say at most "No problem" once and wait; never answer laughter or noise.
- What, controls: a mute button and `M` key using `session.input_audio.mute` / `unmute` [S3]; a "group" toggle that makes voice mode push-to-talk (mic muted unless Space is held) and raises `vad_threshold`.
- What, logging: a visitor fragment that got no agent answer is counted, not stored as a question.
- Why: GPT-Live has no turn detection setting and no documented diarization, so the model's judgment plus a deterministic mute are the only levers.
- Files: `lib/agent/live-prompt.ts`, `components/site/agent/live.ts`, `Voice.tsx`, `useAgent.ts`.
- Measure: "wasn't talking to you" occurrences per 100 sessions in the log (the voice eval this once named is dropped).

**P0.6 Cache-friendly backend prompt** (S)
- What: in `liveBackendInstructions`, move `Calendar:` below `Profile:`. The calendar block starts with the current time to the millisecond (`lib/calendar/tools.ts`), and it sits above the profile, so the largest block can never be served from the prompt cache. Order should be: rules, tools, site facts, looks, profile and resume, then calendar, visitor, carried history.
- Why: faster and cheaper backend answers on every delegated turn.
- Files: `lib/agent/live-prompt.ts` (and its test).
- Measure: cached input tokens on backend calls if the usage events expose them; otherwise response latency before and after.

**P0.7 Give voice the page context** (S)
- What: when a case sheet opens, the section in view changes, or the design switches, send `session.thinking.append` with the same sanitised context typed chat sends (`lib/agent/context.ts`), under the 500 token limit [S3].
- Why: "what is this?" works in chat and fails in voice.
- Files: `components/site/agent/live.ts` (export `appendContext`), `useAgent.ts` or `SiteProvider`.
- Measure: deictic cases in the voice eval.

**P0.8 Small polish** (S each)
- Carry prior conversation through the session `input` field (up to 128 messages / 8,192 tokens [S3]) instead of appending it to the instructions; keeps instructions static.
- A short local chime at `session.started` and a one-line spoken greeting on fresh sessions (not on resume); a spoken one-minute warning before the cap via `session.commentary.append`.
- A timeout on tool calls in `onCall` (about 8 s, then "Rejected: timed out") so a stalled `/api/voice/tool` cannot freeze the conversation; reset the `answered` set per session.
- Try `acknowledgement_delay_ms` on the delegation so fast answers skip the "let me check" filler and slow ones get it. (This field is in the task brief; I did not see it in the part of the guide I could read.)

### P1: one to two weeks

**P1.1 Retrieval in voice, without HyDE** (M)
- What: keep the full profile and resume in the backend prompt (it is the cacheable prefix), and add a server-run tool `search_site(query)` that embeds the bare question and calls `match_primary` (5) + `match_secondary` (6), returning numbered records as short text. Backend rule: if the profile does not answer it, call `search_site` once before saying you do not have it.
- Why: uploaded documents are reachable only through retrieval, so voice cannot answer from them today. HyDE costs an extra model call on every turn; in voice that delay is audible, so use the bare question and only when needed.
- Files: `lib/agent/tools.ts` (definition, voice-only), `app/api/voice/tool/route.ts` (run it server side like the calendar tools), `lib/agent/live-prompt.ts`.
- Measure: voice eval cases whose answer lives only in a secondary document; added latency on turns that call it.

**P1.2 Tool use that feels spoken** (M)
- What: one-phrase confirmations after each action, voice undo ("go back" reverses the last design switch through the existing undo map), read back a drafted email's subject and offer edits by voice, keep `request_meeting` behind its button, and log tool latency. Check whether the backend may run independent calls in parallel.
- Files: `lib/agent/live-prompt.ts`, `components/site/agent/useAgent.ts` (`liveTool`, undo), `app/api/voice/tool/route.ts`.
- Measure: tool success rate, "Rejected" rate, median tool round trip, per session.

**P1.3 One persona across read-aloud and live** (S to M)
- What: a single `lib/agent/persona.ts` (name, greeting, pronunciation notes for "Rithvik", "BoilerFrame", "OpenBCI", style lines) used by `/api/speak`, `liveInstructions`, and the preview. The Live voice is fixed at session start [S3], so the picker should say "applies to the next conversation" or restart the session with history. Re-check that every id in `VOICES` works on both GPT-Live 1.1 and the TTS snapshot.
- Also: read-aloud waits for the whole mp3 (`await res.blob()` in `speech.ts`) although the route already streams. Play it as it arrives (MediaSource, or sentence-sized requests) to cut time to first audio.
- Files: new `lib/agent/persona.ts`, `lib/voice.ts`, `app/api/speak/route.ts`, `components/site/agent/speech.ts`, `Voice.tsx`.
- Measure: read-aloud time to first audio; a listening pass that the two modes sound like the same character.

**P1.4 Evals for voice** (M). **Dropped** (Rithvik, 2026-12-03: no spending on extra testing). Kept below for reference only; not to be built.
- Text layer: run `evals/agent.jsonl` against the voice backend prompt and tools (`npm run eval -- --voice`), checking grounding, privacy (no phone number, no graduation date), tool choice, and spoken style (no markdown, links, or citation numbers; at most four sentences).
- Segmentation layer: the fixtures from P0.4.
- Audio layer: about a dozen synthesized clips (made with `/api/speak`) streamed into a real session over the WebSocket transport: plain questions, a tool request, a barge-in, two people talking to each other, "wasn't talking to you", laughter. Assert on silence vs answer, tool called, and latency. Costs well under a dollar per run; run before a merge that touches voice.
- Listening layer: a 10-prompt blind A/B sheet, reused for any provider spike.
- Files: `evals/` (new `voice.jsonl`, runner flag), `package.json` script.

**P1.5 Observability on the dashboard** (M)
- What to add to `app/(lab)/lab/dashboard`: voice sessions per day, minutes (active and standby), estimated cost (seconds times rate plus backend tokens; add voice rates to `lib/agent/pricing.ts`), p50 / p95 response latency and connect time, interruptions per session, end reasons, tool calls per session, mic-denied rate, budget used today. In `app/(admin)/admin/chats/[id]`: a per-session header (duration, minutes, interruptions, end reason) and timestamps on voice rows.
- Files: `lib/agent/metrics.ts`, `lib/agent/chats.ts`, the two dashboard pages, `components/agent-log/Messages.tsx`.

**P1.6 Accessibility** (S to M)
- Captions already exist (the transcript); make sure streaming voice rows are not announced by `aria-live` while the agent is also speaking.
- Keyboard: Esc ends (exists), add `M` to mute and a visible, focusable mute button; push-to-talk from P0.5 helps noisy rooms and people who cannot rely on voice activity.
- Announce the time limit and the reason a session ended in text, not only by voice.
- Reduced motion: confirm the orb is a still in every phase.
- Clear recovery text when the mic is denied or missing, and keep typed chat usable while voice is on.

**P1.7 Privacy** (S to M)
- Consent: before the first session, one line by the orb: voice mode sends microphone audio to the voice provider to answer; a transcript is saved so Rithvik can follow up; audio is not stored. Remember the acceptance in `localStorage`.
- Bystanders: side-talk is the sensitive part. With P0.5, fragments that were not addressed to the agent are counted, not stored.
- Retention: set a retention period for voice rows in `agent_messages` and run `redactPII` (already in `lib/agent/obs.ts`) on them. Share links include voice turns, so a bystander's words could end up in one.
- `store`: leave it at the default `false`. `store: true` keeps a downloadable stereo recording for 30 days and enables forking [S3]; if it is ever wanted for debugging, limit it to owner sessions and say so in the notice.
- Update `SITE_PRIVACY` in `lib/agent/site-facts.ts` so the agent can describe voice handling accurately, and check what the session replay captures while the transcript is on screen.

### P2: bigger bets

**B1 A provider seam** (S, only when a spike starts). Extract a small `LiveProvider` interface (start, stop, mute, append context, levels, events) from `live.ts`. `LiveHandlers` in `useAgent.ts` is already most of it.

**B2 ElevenLabs listening spike** (M). Owner-only flag, same profile and tools, 10 prompts, blind. Switch only if listeners prefer it clearly (say 7 of 10), response latency is within about 150 ms of GPT-Live, and the monthly cost at current volume stays under the Creator plan. Otherwise close the question.

**B3 Gemini Live cost spike** (L). Only if voice passes roughly 1,000 minutes a month, where $0.05 vs about $0.015 is $35 or more a month.

**B4 One brain for chat and voice** (L). Switch delegation to type `client` and answer delegated requests from a new `/api/voice/answer` that runs the chat pipeline (rewrite, retrieval, semantic cache, tools), returning spoken-style text. Voice then inherits chat's evals and cache, and the brain can be any model, including Claude (Haiku 5.5 is priced the same as `gpt-6-luna` [S14]). Cost: one extra hop per answer; measure it against P1.1 before committing.

**B5 Real speaker separation** (L, probably skip). Nothing in the Live docs I read offers diarization. A parallel diarizing transcriber would add cost and a second audio path. Prompt-level addressee rules plus the group toggle (P0.5) should cover a portfolio site; revisit only if the logs still show confusion.

**Not recommended:** a cloned owner voice (already judged past diminishing returns in `agent-recruiter-upgrades.md`, and it needs a disclosure), and `store: true` forking for cross-session memory (the carried history is enough and keeps audio off anyone's disk).

## Could not verify

- Any published time-to-first-audio figure for GPT-Live, Gemini Live or Deepgram. ElevenLabs' "sub-100ms" is their internal benchmark [S11].
- Hume EVI prices on Hume's own site (the pricing page showed none when read); the numbers come from a third-party article [S24].
- Cartesia's browser SDK and client-tool support, and Deepgram's function calling details.
- How Gemini Live bills accumulated session context per turn.
- GPT-Live voice count: the guide listed 28 voices when read, the launch post named 12, and the task brief says about 36. The site allow-lists 8 either way.
- `delegation` type `decisions` and `acknowledgement_delay_ms`: from the task brief; the guide text I could read showed only `client` and `responses`.
- The server-side call to close a Live session (needed for P0.2).
- Whether ElevenLabs custom LLM endpoints must be OpenAI-compatible, and whether its WebRTC path can be used without their SDK.
- The gpt-realtime per-minute figures are my estimates from token prices, not OpenAI quotes.

## Sources

- [S1] OpenAI API pricing: https://developers.openai.com/api/docs/pricing
- [S2] GPT-Live 1 model page (deprecation, per-minute rates, concurrency): https://developers.openai.com/api/docs/models/gpt-live-1
- [S3] Live conversations guide: https://developers.openai.com/api/docs/guides/live-conversations
- [S4] Voice latency and cost guide: https://developers.openai.com/api/docs/guides/voice-latency-cost
- [S5] Introducing GPT-Live-1 in the API: https://openai.com/index/introducing-gpt-live-1-in-the-api/
- [S6] ElevenAgents pricing: https://elevenlabs.io/pricing/agents
- [S7] How much does ElevenAgents cost: https://elevenlabs.io/docs/help-center/product/conversational-agents/eleven-labs-agents-formerly-conversational-ai/how-much-does-eleven-agents-cost
- [S8] ElevenAgents LLM options: https://elevenlabs.io/docs/eleven-agents/customization/llm
- [S9] ElevenAgents React SDK: https://elevenlabs.io/docs/eleven-agents/libraries/react
- [S10] ElevenAgents client events: https://elevenlabs.io/docs/eleven-agents/customization/events/client-events
- [S11] ElevenLabs interaction models post: https://elevenlabs.io/blog/interaction-models-for-natural-human-ai-communication
- [S12] ElevenLabs WebRTC post: https://elevenlabs.io/blog/conversational-ai-webrtc
- [S13] ElevenAgents overview: https://elevenlabs.io/docs/eleven-agents/overview
- [S14] Claude API pricing: https://platform.claude.com/docs/en/about-claude/pricing
- [S15] Claude developer docs index: https://platform.claude.com/llms.txt
- [S16] Claude voice mode help article: https://support.claude.com/en/articles/11101966-using-voice-mode
- [S17] TechCrunch, Claude voice mode update: https://techcrunch.com/2026/07/23/anthropic-updates-claude-voice-mode-with-more-capable-models/
- [S18] Claude and Vapi webinar: https://claude.com/resources/webinars/voice-and-intelligence-building-the-human-interface-for-customer-experience
- [S19] Gemini API pricing: https://ai.google.dev/gemini-api/docs/pricing
- [S20] Gemini Live API docs: https://ai.google.dev/gemini-api/docs/live-api
- [S21] Deepgram pricing: https://deepgram.com/pricing
- [S22] Deepgram, Voice Agent API vs OpenAI Realtime (vendor post): https://deepgram.com/learn/deepgram-voice-agent-api-vs-openai-realtime-api
- [S23] Cartesia pricing: https://cartesia.ai/pricing and https://docs.cartesia.ai/pricing
- [S24] Hume pricing, third-party summary: https://www.activepieces.com/blog/hume-ai-pricing-free-tier-plans-and-costs-2026 (official page read without EVI prices: https://hume.ai/pricing)
- [S25] Vapi pricing: https://vapi.ai/pricing
- [S26] Retell pricing: https://retellai.com/pricing
- [S27] LiveKit pricing: https://livekit.com/pricing
- [S28] Apidog, GPT-Live-1.1 pricing explainer (third party): https://apidog.com/blog/gpt-live-1-1-pricing/
- [S29] ElevenLabs, pricing cut post (Feb 2025): https://elevenlabs.io/blog/we-cut-our-pricing-for-conversational-ai
