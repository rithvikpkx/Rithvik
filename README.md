<div align="center">

# [Rithvik.ai](https://rithvik.ai)

**A personal portfolio you can talk to, restyle and watch being operated by its own AI agent.**

[![Next.js](https://img.shields.io/badge/Next.js-16-black?logo=next.js)](https://nextjs.org/)
[![React](https://img.shields.io/badge/React-19-149ECA?logo=react&logoColor=white)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Supabase](https://img.shields.io/badge/Supabase-Postgres%20%2B%20Auth-3FCF8E?logo=supabase&logoColor=white)](https://supabase.com/)
[![Deployed on Vercel](https://img.shields.io/badge/Deployed-Vercel-black?logo=vercel)](https://vercel.com/)

[**Visit the live site →**](https://rithvik.ai)

![The home page](docs/assets/home.jpg)

</div>

## What it does

- **RAG, the agent.** Press ⌘K and ask about my work. Answers stream in, cite their sources, and are grounded in the site's own content and my resume.
- **Voice mode.** The same agent, spoken: a live conversation that can be interrupted.
- **Wingsuit.** The agent uses the page the way a visitor would: it opens windows, moves sliders, fills in forms and checks that each step really happened. "Undo" takes back the last request and "stop" ends everything. Only the visitor ever presses Send.
- **Guided walks.** Tours of the site, my resume line by line, my code on GitHub, and whiteboard sketches, all on one engine.
- **Many looks, one page.** A picker switches between full designs (several with hand-written shaders) and a set of colour palettes, without a reload.
- **Play.** A record player, a darkroom of image effects, a drawing board and a few games.
- **Edit in place.** Signed in with an emailed code, I edit any text on the page. A save updates the database and the agent's knowledge together.
- **Private dashboards** for visits, conversations, costs and uptime, and a public [status page](https://rithvik.ai/status).

## How it is built

| Layer | Technology |
|---|---|
| Framework | Next.js 16 (App Router), React 19, TypeScript, plain CSS |
| Data and sign-in | Supabase: Postgres, pgvector, Storage, passwordless email codes |
| Models | OpenAI over plain `fetch`, no SDK: chat and planning, GPT-Live for voice, `text-embedding-3-small` |
| Graphics | One hand-written WebGL runtime; three.js for a single design |
| Animation | Motion |
| Email | Resend |
| Hosting | Vercel: a pull request merged into `dev` deploys a preview, into `main` deploys the site |

```mermaid
graph LR
    V["Visitor<br/>typing or talking"] --> P["Page<br/>agent · Wingsuit · walks"]
    P <-->|voice| L["GPT-Live"]
    P <--> S["Next.js on Vercel<br/>chat · planner · tools"]
    S <--> D["Supabase<br/>content · vectors"]
    S <--> O["OpenAI models"]
```

**A question** is rewritten if it is a follow-up, searched against two vector stores, and answered from the published profile, the resume and the numbered records found. The model can call tools; the server checks every call, and no tool accepts or returns a URL.

**A request to do something** goes to a small planner. The browser lists the controls on screen by role and label, the planner streams back one short step per line, and the page runs each step and checks the result before the agent may say it is done.

More: [`docs/explanations/rag-pipeline.md`](docs/explanations/rag-pipeline.md) for retrieval, [`CLAUDE.md`](CLAUDE.md) for the full engineering notes.

## Run it

Needs Node 22 and a Supabase project.

```bash
npm install
cp .env.local.example .env.local   # then fill in the keys
npm run dev
```

The database setup is in `supabase/*.sql`; `CLAUDE.md` lists the files and what each one does.

```
app/          routes: the site, admin, API
designs/      one folder per look
components/   the page, the agent, Wingsuit, windows, toys
lib/          logic without the DOM, with tests beside it
evals/        question sets for the agent and the planner
supabase/     SQL migrations
```

---

<div align="center">

Built by **Rithvik Praveen Kumar** · [rithvik.ai](https://rithvik.ai)

</div>
