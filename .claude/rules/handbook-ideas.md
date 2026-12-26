---
paths:
  - "components/admin/{handbook,ideas}/**"
  - "app/**/handbook/**"
  - "app/**/ideas/**"
  - "lib/{handbook,ideas}*"
  - "scripts/{handbook,ideas}*"
---

# The private handbook and ideas list

### Handbook (`/admin/handbook`)

The owner's private documents on how the site works, for interview revision. **The text lives only in Supabase: this repo is public, so never commit a handbook document, quote one in a commit or PR, or paste one into `docs/`.** Samples for `/lab/dashboard/handbook` are made up.

- **Asked to write or change a handbook document?** Write Markdown to a temporary file starting `# Title`, then `npm run handbook -- put <file> [--id x] [--covers "one line"] [--pos n]`. Same id = replace; it shows on the site at once, with no deploy. Also `list`, `get <id>`, `rm <id>`, `versions <id>`, `restore <version>`. Needs `.env.local` in the folder you run it from (in a worktree, link the main one). Read a neighbour with `get` first and keep its shape: `## In 30 seconds`, `## How it works`, `## Design decisions` (table), `## What went wrong` and `## Likely questions` (each entry a paragraph opening with a **bold** phrase), `## Limits`, `## Where to look`. Facts come from the code; never invent numbers or what the owner thought. Link others as `[data.md](data.md)`.
- **Tables** (`handbook_docs`, `handbook_versions`, `handbook_interviews`; service role only). A trigger files the old text on every update or delete, whoever writes.
- **Reading**: `lib/handbook.ts` (pure, tested) is the Markdown reader and derives everything from section titles: kinds, squares, `passages()` to read aloud, `questions()` for the interview. `components/admin/handbook/Blocks.tsx` renders it; an element's `data-at` must match its passage's `at`.
- **Listen** (`Player.tsx`, `/api/admin/handbook/speak`): the page names a passage by key, never sends text; clips are made once and kept in the private `handbook` bucket.
- **Mock interview** (`Interview.tsx`, `/api/admin/handbook/interview`, `lib/handbook-interview.ts`): voice mode's own session (`live.ts`, `LiveHandlers.start` points it at another endpoint) with an interviewer's brief and no tools. The page steers it with `direct(CUES.…)`; `askedNow` works out the current question from the transcript. Its orb and bars are the chat bar's own `LiveStage` inside a `.live-host`, in the accent of the look last used on the site (`ACCENT_KEY`, written by `DesignProvider`): never restyle them there. Scored by `CHAT_MODEL` against the written answers; only the score is stored. About $0.05 a minute.

### Ideas (`/admin/ideas`)

The owner's private list of ideas for the site (it replaced a local `ideas.md`; don't recreate one). Same rule as the handbook: **the list lives only in Supabase; never commit an idea, or copy the list into `docs/`, a commit or a PR.**

- **From here**: `npm run ideas -- list` (`--all` adds done ones), `get <id>`, `add "title" [--area X] [--notes "…"]`, `edit <id> [--title --area --notes --status idea|building|done]`, `rm <id>`, `restore <id>`. Add one only when the owner asks to note something down. When they ask you to build idea N, read it with `get`, set `--status building`, and `done` once it is live.
- **Tables** (`ideas`, `idea_areas` for the groups and their notes, `idea_versions`; service role only). A trigger keeps the old text on every change or delete, which is what Undo and `restore` use. `cleanIdea` (`lib/ideas.ts`, tested) is the one set of rules for the page and the script.
- **Page**: `components/admin/ideas/Ideas.tsx`. Notes are the handbook's Markdown (`Notes` in `Blocks.tsx`), including `- [ ]` checkboxes. Harness: `/lab/dashboard/ideas`, on made-up ideas.
