# Time machine (idea, not started)

Visitors click through earlier versions of the site. The source of truth is git, not Vercel: on Hobby, Vercel deletes
deployments after 30 days, and on 2026-12-25 nothing older than 2026-11-14 was left there.

## Milestones

| When | Commit | What it was |
|---|---|---|
| 2026-05-12 | tag `v0` | Basic static page |
| 2026-05-13 | `ac28038` | Theme system and inline editing |
| 2026-05-14 | `c55a72d` | RAG chatbot |
| 2026-05-15 | `c88c1f4` | Hero refresh, mobile polish |
| 2026-05-26 | `3144bb8` | GitHub Light default, `/buffett`, email composer |
| 2026-08-14 | `15c27eb` | Last version before the v7 redesign (chat actions, security hardening) |
| 2026-11-13 | `4e12f6f` | v7: design systems, Play, voice mode, recruiter mode |
| 2026-11-14 | `0051f66` | v7 after its first polish round |
| 2026-12-25 | `356e1fe` | Voice upgrade, visitor memory, Design Lab looks, pixel dashboard |

Tag `v0` predates a history rewrite, so it is not an ancestor of `main`; it still checks out. The other early tags were
removed from GitHub on 2026-12-25; the owner keeps a copy of the old history on their computer.

## Things to settle when building it

- Rebuild a milestone from its commit, and give it a custom domain or alias (say `2026-05.rithvik.ai`). Vercel never
  expires a preview deployment that has a custom alias, and the site's login protection skips custom domains.
- Old code must not run with today's secrets: early versions lack the chat rate limits and the contact form's CC fix.
  Static snapshots (HTML, CSS, images) avoid that, cost little storage and cannot break when the database changes.
