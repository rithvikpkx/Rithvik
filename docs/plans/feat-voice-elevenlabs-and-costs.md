# Voice upgrade + costs dashboard

Status: **Part 1 (costs) built**, uncommitted: exact per-call usage, live billing reads, run-out dates, dashboard section 06. Part 2 not started. Two parts, shipped together:

1. **Costs and APIs on the admin dashboard**: what text chat, voice mode, read-aloud and everything else cost, from both the site's own estimates and the providers' real bills.
2. **ElevenLabs voices** in voice mode and read-aloud (v4 Turbo), using the voices picked in `scripts/voice-lab.html`.

The costs part goes **first**. That gives a baseline for today's OpenAI stack (gpt-live-1 + gpt-4o-mini-tts) before anything changes, and every ElevenLabs piece logs into it from day one.

## Where things are today

| Path | Provider / model | Cost tracking today |
|---|---|---|
| Text chat answers | OpenAI `CHAT_MODEL` | `agent_requests` stores **total** tokens; cost is an estimate using a blended 85/15 input/output split (`lib/agent/pricing.ts`) |
| Rewrite, HyDE, suggestions | OpenAI `AUX_MODEL` | none |
| Embeddings (chat retrieval, re-embeds, uploads) | `text-embedding-3-small` | none |
| Image captions on upload | OpenAI | none |
| Voice mode | OpenAI `gpt-live-1` (WebRTC, speech-to-speech, hands off to `CHAT_MODEL` for facts and tools) | none; turns are logged as model `"voice"` with no usage |
| Read-aloud | OpenAI `gpt-4o-mini-tts` | none |
| Dictation | `/api/transcribe` (OpenAI) | none |
| Contact emails | Resend | send log only (`contact_submissions`) |
| Hosting / DB | Vercel, Supabase | fixed plan fees, not shown anywhere |

The dashboard (`components/admin/Dashboard.tsx`) shows one cost number, in the Agent section (tokens + estimated $), and it covers only the chat answers.

---

## Part 1: costs and APIs

### 1a. A usage record for every paid call

- **New table `api_usage`** (migration `supabase/api_usage_migration.sql`):
  - Columns: `created_at, provider, feature, model, tokens_in, tokens_out, tokens_cached, audio_ms, chars, credits, est_usd, ok, latency_ms, session_id, owner`.
  - Access: service role only (RLS on, no policies); pruned after 400 days, like `agent_requests`. No message content, ever.
- **`est_usd` is fixed when the row is written**, so a later price change doesn't rewrite history.
- **`lib/usage/record.ts`**: a `recordUsage()` helper, fire-and-forget like `logRequest()` (never blocks or fails a request).
- **Owner usage is recorded, not skipped.** It still costs money. It's flagged `owner` so the dashboard can show it separately.

**Prices.** Grow `lib/agent/pricing.ts` into `lib/usage/prices.ts`, one entry per provider and model:
- per-token input / output / cached input
- per-minute audio (in and out)
- per-character or per-credit (ElevenLabs)
- per email (Resend)

Unpriced models still show their usage but no $, as today. The comment says "update when models change", and a small test checks that every model id the code references has a price.

**Where calls get recorded:**

| Feature | Where | Unit |
|---|---|---|
| chat answer, rewrite, HyDE, suggestions, captions | `lib/openai.ts`: change `parseSSEDeltas` and the non-streaming path to keep `prompt_tokens`, `completion_tokens` and `cached_tokens` separately instead of `total_tokens` | tokens in / out / cached |
| embeddings | `lib/embeddings.ts` | tokens |
| dictation | `/api/transcribe` | audio ms |
| read-aloud | `/api/speak` | chars (ElevenLabs) or tokens + audio (OpenAI) |
| voice mode, gpt-live | see the gpt-live unknown below | audio minutes / tokens |
| voice mode, ElevenLabs | post-call webhook (Part 2) + `/api/voice/llm` logs its own tokens | minutes, credits, tokens |
| contact email | `/api/contact` | 1 email |

This also makes the existing Agent section's number exact: real input/output split instead of the 85/15 guess.

### 1b. Real bills (as built)

Read live on each dashboard load and cached 15 minutes, so there's no cron and no extra table (`lib/usage/billing.ts`):
- **OpenAI**: Costs API (`OPENAI_ADMIN_KEY`), exact daily $ by line item.
- **ElevenLabs**: `/v1/user/subscription`, exact credits used / limit and reset date.
- **OpenAI balance**: OpenAI has no balance API, so the owner enters it in the dashboard (`costs.openai_balance`), and exact spend since is subtracted.

### 1c. New dashboard section: "Costs & APIs"

It reuses the dashboard's existing building blocks (`Section`, `Panel`, `Pulse`, `Ranks`, `d-stats`) and its time ranges. Each panel works from `lib/analytics/fixture.ts` data, so it can be built and tested without live numbers.

1. **Headline**:
   - this month's actual spend
   - projected month-end
   - estimate vs actual (how far off the price table is)
   - cost per text conversation
   - cost per voice minute
   - ElevenLabs credits left and reset date
2. **Daily spend by feature**: stacked series for text chat, RAG upkeep (rewrite / HyDE / suggestions / embeddings), voice mode, read-aloud, dictation, uploads, email, fixed fees.
3. **By-feature table**: calls, units (tokens, minutes, characters), $, and $ per unit.
4. **Voice comparison**: gpt-live vs ElevenLabs side by side. Sessions, minutes, average length, $/minute, time to first audio, tool calls per session. This is the data that decides the `VOICE_PROVIDER` switch in Part 2.
5. **Providers / API health**, one row per provider (OpenAI, ElevenLabs, Resend, Supabase):
   - key configured (yes/no, never the key itself)
   - models and voices in use
   - last successful call, errors in the last 24h, p50 latency
   - quota left where the provider exposes it
6. **Abuse and limits**: rate-limit hits per bucket (from `rate_limit_hits`), voice sessions that hit the 10-minute cap, and the share of spend from the top visitors. Shows whether anyone is running up the bill.
7. **Owner usage**: on/off toggle, off by default in the totals.
8. *(Optional)* **Monthly budget**: a number in `costs.fixed`, a badge when the projection goes over, and an email from the cron through the existing Resend setup.

### 1d. Checks

- Unit tests for prices, usage parsing (`parseSSEDeltas` with in/out/cached) and the dashboard data shaping.
- Compare one day's estimates against the OpenAI Costs API.
- The dev preview dashboard renders with both real data and an empty table.

---

## Part 2: ElevenLabs voices (from the earlier proposal)

0. **Re-tune the picks.** The exported settings are stability 1 / similarity 0 for every voice. Those were the global sliders, and similarity 0 lets a voice drift from itself. Re-tune per voice in the voice lab (start at 0.5 / 0.75) and trim the list to 6-8 for the picker.
1. **Read-aloud → ElevenLabs.**
   - `lib/voice.ts` `VOICES` becomes ElevenLabs ids plus per-voice settings. One pick still drives both paths.
   - `/api/speak` calls the ElevenLabs streaming TTS on `eleven_v4_turbo`.
   - Styles become preset slider values, since ElevenLabs takes no instruction text. Speed maps to 0.7-1.2.
   - Records `chars` + `credits`.
2. **ElevenLabs agent**: v4 Turbo, **custom LLM** pointed at `https://rithvik.ai/api/voice/llm` with a secret header, per-conversation voice allowed. Post-call webhook → `/api/webhooks/elevenlabs` (signature checked) records the session's minutes and cost in `api_usage`.
3. **`/api/voice/llm`**: an OpenAI-compatible streaming endpoint.
   - Checks the secret.
   - One merged prompt (`liveInstructions` + `liveBackendInstructions`).
   - Same `toolDefs` and grounding as today.
   - Per-visitor context arrives as extra request data.
   - Records its own tokens.
4. **`/api/voice/live`** returns an ElevenLabs conversation token instead of the WebRTC answer. Same rate limits (30 sessions/hr global, 10-minute cap).
5. **Client**: swap the inside of `components/site/agent/live.ts` for the ElevenLabs SDK, keeping its interface so `Voice.tsx` and the orb don't change.
   - Transcripts come from the SDK's message events.
   - The orb's levels come from its input/output volume.
   - Tools still go through `/api/voice/tool`.
6. **CSP**: add ElevenLabs' connection hosts to `next.config.ts`.
7. **`VOICE_PROVIDER=openai|elevenlabs`**, with gpt-live kept as the fallback. Compare the two in the Voice comparison panel (Part 1, item 4) before switching for good.
8. **Docs**: CLAUDE.md voice and costs sections.

## Order

1. Part 1a + 1c with estimates only (baseline the current stack for about a week).
2. Part 1b real-bill sync.
3. Part 2 steps 0-1 (read-aloud).
4. Part 2 steps 2-7 (voice mode), with the Voice comparison panel deciding the switch.

## Unknowns to settle early

- **gpt-live-1 usage and price.** Is the code's `gpt-live-1` the "GPT Live 1.1" you know? Does it report usage on its data channel? If not, voice minutes come from session length reported by the browser at hang-up (capped at the 10-minute limit, so a lying client can't inflate it much) and get reconciled against the OpenAI Costs API.
- **OpenAI admin key.** The Costs API needs one. Without it, Part 1 shows estimates only.
- **ElevenLabs per-conversation speed/stability.** The voice id can be set per conversation; I found no documentation for the speed and stability settings. If they can't be, styles become a property of each voice.
- **Custom-LLM latency.** The extra hop (ElevenLabs → Vercel → OpenAI) might cost first-audio time. The Voice comparison panel measures it.
