---
paths:
  - "components/site/overlays/Composer*"
  - "app/api/contact/**"
  - "lib/sanitize-html*"
  - "lib/contact-context*"
---

# Email composer

### Email composer (`components/site/overlays/ComposerWindow.tsx`, `app/api/contact/route.ts`, `lib/sanitize-html.ts`)

Visitors email Rithvik from a draggable, non-modal floating window (`components/site/windows/Window.tsx`; full-screen sheet ≤640px), opened by any `data-compose` hook. The body is a plain textarea converted to escaped `<p>`/`<br>` HTML; the payload is `{ from, subject, bodyHtml, honeypot }`.

- **`lib/sanitize-html.ts`** — allowlist sanitizer (`sanitizeEmailHtml`, `htmlToText`). Reconstructs each kept tag from scratch so raw attributes (`onclick`/`style`/`javascript:`) never survive; drops `<script>`/`<style>` entirely. Allowlist: `b, strong, i, em, u, s, strike, ul, ol, li, p, br, a[safe href]`. Unit-tested via `node:test` (`node --experimental-strip-types --test lib/sanitize-html.test.ts`), which needed `allowImportingTsExtensions: true` in `tsconfig.json` (valid under `noEmit`).
- **`app/api/contact/route.ts`** — POST handler. **Honeypot**: hidden field filled → fake 200, dropped. Validates email/subject/body, **re-sanitizes body server-side** (server is the gate). **Rate limit**: 3 sends/hr per IP (IPv6 /64) + 50/hr global via `lib/rate-limit.ts` → `rate_limit_hit` RPC (atomic, fails closed); `contact_submissions` stays the send log. Sends via Resend HTTP API (`fetch`) from `CONTACT_FROM` to `CONTACT_TO`, visitor address in `reply_to` only (never `from` — SPF/DKIM). Sender display name HTML-escaped before header interpolation. Logs each send.
- **Owner-only context footer** — `lib/contact-context.ts` (pure, tested) appends a "Context" block to the email that goes to `CONTACT_TO` only: source (RAG agent draft / contact composer), page URL + design, `https://<origin>/admin/chats/<agent session id>` (only when the posted `agentSessionId` is a uuid that exists in `agent_sessions`), visitor geo (Vercel headers), user agent, referrer, time. Everything is escaped; page and referrer are plain text, never links. `openComposer(subject, body, { agentSessionId })` carries the id from `draft_email` / `/contact`. `contact_submissions.agent_session_id` needs `supabase/contact_agent_session_migration.sql`; the route retries the insert without it until applied. The footer sits in the email body, so a reply quotes it: it says "delete before replying".
- **No CC to sender** — `/api/contact` sets `reply_to: sender` only. It used to `cc: [sender]`, but `from` is unverified visitor input, so cc'ing it made the route a small open relay. Don't reinstate the CC without verifying the address first.

**DB:** `contact_submissions` table (id, created_at, ip, from_email, subject, status) — service-role only, RLS enabled with no anon policies. Migration: `supabase/contact_submissions_migration.sql`.

**Env (server-only):** `RESEND_API_KEY`, `CONTACT_FROM`, `CONTACT_TO`.
