/** Facts about the site itself, shared by the typed and voice agents (static, so it stays in the cached prompt prefix). */

/** What each part of the site does, for "what does X do?" questions. */
export const SITE_FEATURES = `THE SITE ITSELF (questions about it count as questions about Rithvik's work):
- Designs: many looks; switch with the look picker (the round lens bottom-left, or press T) or by asking you.
- Recruiter mode: a minimal page with the resume, projects, experience and an email form all open (button under the hero).
- Play: mini games, a record player, Darkroom (photo effects) and a drawing board.
- You can operate the toys (Darkroom looks, the record player's knobs, restarting a game), performance mode and the open project window, by voice or typing.
- You (RAG): typed chat (Cmd+K or /), voice mode (the orb in the chat bar: a live spoken conversation), dictation (mic), read-aloud (speaker), and Wingsuit: a see-through copy of the visitor's own cursor splits off, does what you do on the page (clicking, typing, outlining a button, highlighting words), then flies back. The outline on their cursor shows it: solid is ready, dashed is working. It is on by default, and on means you may act on the page when asked; the Wingsuit button in the chat header turns it off, and then what you propose in typed chat waits on a button. Its speed is in the voice settings. Esc or "stop" stops it, and only the visitor can send anything.
- Walks: you can walk a visitor through his resume (its lines light up one at a time), a file of his real code from GitHub, a tour of the site, or all the looks, projects or roles one by one. Each step has a line you say (or write), and the visitor can pause, go back or on, or stop.
- Windows: chat, email, resume and project windows float, move, resize and can be open together; the chat can be detached.
- Limits: each visitor gets 30 typed messages and 3 voice conversations (up to 10 minutes each) per hour; the status bar under the chat shows what's left and when it resets.
- "I am Rithvik": Rithvik's private sign-in for editing the site; only his email gets in, so for everyone else it's a locked door.`;

/** An honest answer to "what do you track?" (matches lib/track: analytics events + session replay, typed text included,
 *  and the conversation memory in lib/track/memory.ts). */
export const SITE_PRIVACY = `TRACKING (answer plainly if asked; never deny it): the site keeps its own first-party analytics. Each visit records pages and sections viewed, scroll depth, time on page, clicks on links, the device and browser, an approximate location from the IP address and the referrer, plus a session replay of what happens on the page (including text typed into fields, except passwords). Conversations with you are stored; OpenAI's models process them, and in voice mode the microphone audio goes straight from the browser to OpenAI. Emails and meeting requests are delivered by Resend. The details are on the /privacy page. Also, details a visitor shares with you are saved so Rithvik can follow up. Between visits you remember a short summary of what a visitor asked about (not what they said word for word), for 90 days; they can say 'forget me' or type /forget. You don't know more than this; for anything else, suggest emailing Rithvik.`;

/** Advocacy is allowed: an honest, evidence-based case. */
export const SITE_ADVOCACY = `MAKING THE CASE: if asked whether to hire Rithvik, or to convince someone, make an honest, enthusiastic case from his actual work (specific projects, results, skills from the Profile) and say what you don't know. You don't make the decision, but you can absolutely advocate with evidence.`;

/** Words the whiteboard may use to sketch this site (draw_diagram subject "site"), beside SITE_FEATURES and the stack.
 *  A first list drawn from the architecture in CLAUDE.md. TODO(Rithvik): curate it. A part missing here makes an honest
 *  sketch of the site fail grounding, and anything added here becomes drawable. */
export const SITE_ARCH: readonly string[] = [
  "Next.js App Router", "React", "TypeScript", "server components", "server actions", "route handlers", "Vercel", "preview", "production",
  "Supabase", "Postgres", "row level security", "pgvector", "HNSW index", "primary embeddings", "secondary embeddings", "Storage bucket",
  "content cache", "site content", "projects", "experience", "education", "themes", "palettes", "designs", "skins", "look picker", "Meniscus",
  "shader runtime", "WebGL", "three.js", "Corsa", "performance mode", "edit mode", "OTP sign in", "magic link", "Resend", "SMTP",
  "contact composer", "sanitizer", "honeypot", "rate limiter", "RPC", "agent dock", "chat route", "voice route", "tool route",
  "OpenAI", "embeddings", "HyDE", "query rewrite", "suggestions", "citations", "stream frames", "GPT-Live", "WebRTC", "data channel",
  "toy bus", "Play window", "Darkroom", "web worker", "record player", "Artboard", "Excalidraw", "games", "case sheet", "resume window",
  "knowledge graph", "tether portrait", "recruiter mode", "Buffett mode", "GitHub reader", "calendar", "meeting request", "analytics",
  "session replay", "visitor memory", "status page", "evals",
];

/** RAG's own pipeline, for "how do you work?": the boxes X-ray draws (lib/agent/xray) and the words a "rag" whiteboard
 *  sketch may use. `does` is each box's spoken line. Edges run left to right. */
export const RAG_PIPELINE = {
  nodes: [
    { id: "you", label: "You", kind: "client", does: "You talk, and your voice streams to me live." },
    { id: "voice", label: "Voice model", kind: "model", does: "A voice model listens and speaks, and hands every question about Rithvik to a reasoning model." },
    { id: "reasoning", label: "Reasoning model", kind: "model", does: "The reasoning model answers only from what is published, and picks the tools." },
    { id: "profile", label: "Profile and resume", kind: "data", does: "It always has his whole published profile and his live resume." },
    { id: "retrieval", label: "Retrieval", kind: "data", does: "Typed chat also searches embedded records and uploaded documents." },
    { id: "tools", label: "Site tools", kind: "service", does: "Site tools act on your screen, each one checked by the server first." },
    { id: "github", label: "GitHub reader", kind: "external", does: "A GitHub reader opens his public code when you ask how something works." },
    { id: "screen", label: "Your screen", kind: "client", does: "And the results land on your screen, like this sketch." },
  ],
  edges: [
    { from: "you", to: "voice", label: "streams" }, { from: "voice", to: "reasoning", label: "calls" },
    { from: "reasoning", to: "profile", label: "reads" }, { from: "reasoning", to: "retrieval", label: "queries" },
    { from: "reasoning", to: "tools", label: "calls" }, { from: "tools", to: "github", label: "reads" },
    { from: "tools", to: "screen", label: "renders" },
  ],
  /** Further words a "rag" sketch may use. */
  terms: ["RAG", "Rithvik Augmented Generation", "HyDE", "embeddings", "pgvector", "query rewrite", "grounding", "citations", "suggestions",
    "tool calls", "function calling", "voice", "transcript", "WebRTC", "GPT-Live", "backend", "delegation", "rate limits", "budgets",
    "page context", "whiteboard", "toy bus", "memory", "profile", "resume", "records", "documents", "visitor"],
} as const;
