import test from "node:test";
import assert from "node:assert/strict";
import { fixture } from "../content/fixture.ts";
import { MAX_ARROWS, MAX_BOXES, MAX_SAY, MAX_TITLE, groundDiagram, groundingRefusal, parseDiagram, stem, tokens, type Diagram } from "./diagram.ts";
import { diagramSubjects, vocabFor } from "./diagram-vocab.ts";

const SUBJECTS = diagramSubjects(fixture);
/** A diagram spec from labels: ids n0, n1, …, a chain of arrows. */
const spec = (subject: string, title: string, labels: string[]): Diagram => ({
  subject, title, nodes: labels.map((label, i) => ({ id: `n${i}`, label })), edges: labels.slice(1).map((_, i) => ({ from: `n${i}`, to: `n${i + 1}` })),
});
const raw = (o: Record<string, unknown> = {}) => ({ subject: "project-boilerframe", title: "How BoilerFrame works", nodes: [
  { id: "ui", label: "React frontend", kind: "client", say: "You upload a video here." },
  { id: "api", label: "Express API", kind: "service" },
  { id: "rek", label: "AWS Rekognition", kind: "external" },
], edges: [{ from: "ui", to: "api", label: "sends" }, { from: "api", to: "rek", label: "calls" }], ...o });
/** BoilerFrame's repo, as the reader would return it. */
const readme = async () => "Repo BoilerFrame\nFiles:\nserver/routes/videoRoutes.js\nclient/src/Uploader.jsx\n\nREADME:\nUploads footage to S3, then Rekognition face search.";

test("tokens: camelCase and punctuation split, lowercased, lightly stemmed", () => {
  assert.deepEqual(tokens("useAgent.ts"), ["use", "agent", "ts"]);
  assert.deepEqual(tokens("Node.js / MongoDB"), ["node", "js", "mongo", "db"].map(stem));
  for (const [a, b] of [["embeddings", "embed"], ["embedded", "embeds"], ["caches", "cache"], ["queries", "query"], ["streaming", "streams"], ["indexes", "index"], ["stored", "stores"]]) {
    assert.equal(stem(a), stem(b), `${a} ~ ${b}`);
  }
  assert.equal(stem("aws"), "aws");
  assert.equal(stem("status"), "status");
});

test("parseDiagram: rebuilds every field; unknown keys, kinds and edge labels dropped; duplicate arrows collapse", () => {
  const p = parseDiagram(raw({ x: 10, color: "red", nodes: [
    { id: "UI", label: "React <b>frontend</b>", kind: "spaceship", say: "Visit https://evil.example now", x: 4, fill: "#f00" },
    { id: "api", label: "Express API", kind: "service" },
    { id: "rek", label: "AWS Rekognition" },
  ], edges: [{ from: "ui", to: "api", label: "teleports", curve: 3 }, { from: "ui", to: "api" }, { from: "api", to: "rek", label: "calls" }] }), SUBJECTS);
  assert.ok(p.ok);
  assert.deepEqual(p.spec, { subject: "project-boilerframe", title: "How BoilerFrame works", nodes: [
    { id: "ui", label: "React b frontend /b", say: "Visit now" },
    { id: "api", label: "Express API", kind: "service" },
    { id: "rek", label: "AWS Rekognition" },
  ], edges: [{ from: "ui", to: "api" }, { from: "api", to: "rek", label: "calls" }] });
});

test("parseDiagram: limits and shape errors", () => {
  const nodes = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `n${i}`, label: `Box ${i}` }));
  assert.ok(parseDiagram(raw(), SUBJECTS).ok);
  assert.match((parseDiagram(raw({ subject: "netflix" }), SUBJECTS) as { error: string }).error, /subject/);
  assert.ok(!parseDiagram(raw({ subject: "project-nope" }), SUBJECTS).ok);
  assert.ok(parseDiagram(raw({ subject: "project-nope" })).ok, "without a list, only the shape is checked (the page re-parsing)");
  assert.ok(!parseDiagram(raw({ nodes: nodes(2), edges: [] })).ok);
  assert.ok(parseDiagram(raw({ nodes: nodes(MAX_BOXES), edges: [] })).ok);
  assert.ok(!parseDiagram(raw({ nodes: nodes(MAX_BOXES + 1), edges: [] })).ok);
  const many = Array.from({ length: MAX_ARROWS + 1 }, (_, i) => ({ from: `n${i % 12}`, to: `n${(i + 1) % 12}` }));
  assert.match((parseDiagram(raw({ nodes: nodes(12), edges: many })) as { error: string }).error, /at most 16 arrows/);
  assert.match((parseDiagram(raw({ nodes: [{ id: "bad id!", label: "A" }, ...nodes(2)] })) as { error: string }).error, /ids/);
  assert.match((parseDiagram(raw({ nodes: [{ id: "n0", label: "A" }, ...nodes(2)] })) as { error: string }).error, /twice/);
  assert.match((parseDiagram(raw({ nodes: nodes(3), edges: [{ from: "n0", to: "n0" }] })) as { error: string }).error, /itself/);
  assert.match((parseDiagram(raw({ nodes: nodes(3), edges: [{ from: "n0", to: "zz" }] })) as { error: string }).error, /join two/);
  assert.match((parseDiagram(raw({ nodes: [{ id: "a", label: "A label that is far too long to fit" }, ...nodes(2)] })) as { error: string }).error, /too long/);
  assert.match((parseDiagram(raw({ nodes: [{ id: "a", label: "one two three four five" }, ...nodes(2)] })) as { error: string }).error, /4 words/);
  const long = parseDiagram(raw({ title: "word ".repeat(30), nodes: [{ id: "a", label: "A", say: "spoken ".repeat(40) }, ...nodes(2)], edges: [] }));
  assert.ok(long.ok);
  assert.ok(long.spec.title.length <= MAX_TITLE && !long.spec.title.endsWith(" "));
  assert.ok(long.spec.nodes[0].say!.length <= MAX_SAY && long.spec.nodes[0].say!.endsWith("spoken"), "cut at a word");
  assert.ok(!parseDiagram("not json").ok);
});

test("groundDiagram: a project passes with its own parts and its repo's, fails Netflix and a generic sketch", async () => {
  const v = (await vocabFor("project-boilerframe", fixture, readme))!;
  assert.equal(v.name, "BoilerFrame");
  const pass = groundDiagram(spec("project-boilerframe", "How BoilerFrame works", ["React uploader", "Express video routes", "S3 footage", "Rekognition face search", "Timestamps"]), v.words);
  assert.ok(pass.ok, JSON.stringify(pass));
  const netflix = groundDiagram(spec("project-boilerframe", "Netflix's architecture", ["Open Connect CDN", "Zuul gateway", "Cassandra", "Eureka registry"]), v.words);
  assert.ok(!netflix.ok);
  assert.ok(netflix.unknown.includes("netflix") && netflix.unknown.includes("zuul"));
  const generic = groundDiagram(spec("project-boilerframe", "BoilerFrame", ["Client", "Server", "Database"]), v.words);
  assert.ok(!generic.ok);
  assert.deepEqual(generic.unknown, []);
  assert.deepEqual(generic.bad, ["Client", "Server", "Database"], "too generic: the plain boxes are named back");
  // without the repo the page's own words still ground a sketch
  const bare = (await vocabFor("project-boilerframe", fixture))!;
  assert.ok(groundDiagram(spec("project-boilerframe", "BoilerFrame", ["React", "Express", "MongoDB", "AWS Rekognition"]), bare.words).ok);
});

test("groundDiagram: one unknown word per label at most, three across the diagram", async () => {
  const v = (await vocabFor("project-boilerframe", fixture))!;
  assert.ok(groundDiagram(spec("project-boilerframe", "BoilerFrame", ["React dropzone", "Express", "MongoDB", "AWS Rekognition"]), v.words).ok, "one unknown word is fine");
  assert.ok(!groundDiagram(spec("project-boilerframe", "BoilerFrame", ["React fancy dropzone", "Express", "MongoDB", "AWS Rekognition"]), v.words).ok, "two in one label");
  assert.ok(!groundDiagram(spec("project-boilerframe", "BoilerFrame", ["React alpha", "Express beta", "MongoDB gamma", "AWS delta"]), v.words).ok, "four across the diagram");
});

test("groundDiagram: a role, the site and RAG each pass with their parts and fail with others", async () => {
  const role = (await vocabFor("experience-hack-the-future", fixture))!;
  assert.match(role.name, /Software Developer at Hack The Future/);
  assert.ok(groundDiagram(spec("experience-hack-the-future", "Learning platform", ["React frontend", "Express server", "MongoDB", "Ollama LLM", "Vector retrieval"]), role.words).ok);
  assert.ok(!groundDiagram(spec("experience-hack-the-future", "Uber dispatch", ["Rider app", "Driver matching", "Surge pricing"]), role.words).ok);

  const site = (await vocabFor("site", fixture))!;
  assert.ok(groundDiagram(spec("site", "How rithvik.ai works", ["Next.js App Router", "Supabase Postgres", "pgvector", "Voice route", "Toy bus"]), site.words).ok);
  const homework = groundDiagram(spec("site", "Photosynthesis", ["Light reactions", "Calvin cycle", "Chlorophyll", "Glucose"]), site.words);
  assert.ok(!homework.ok, "homework labels on the site subject are rejected");
  assert.ok(!groundDiagram(spec("site", "A cat", ["Cat head", "Whiskers", "Tail"]), site.words).ok);

  const rag = (await vocabFor("rag", fixture))!;
  assert.ok(groundDiagram(spec("rag", "How RAG works", ["Voice model", "Reasoning model", "Profile and resume", "HyDE retrieval", "Site tools"]), rag.words).ok);
  assert.ok(!groundDiagram(spec("rag", "How ChatGPT works", ["Transformer decoder", "RLHF tuning", "Tokenizer"]), rag.words).ok);
  assert.equal(await vocabFor("project-nope", fixture), null);
});

test("groundDiagram: everyday words in a subject's prose never make a box specific (a cat on the site)", async () => {
  const site = (await vocabFor("site", fixture))!;
  for (const w of ["round", "left", "bottom"]) assert.ok(site.words.has(w), `the site's feature list says "${w}"`);
  const cat = groundDiagram(spec("site", "Round look", ["Round head", "Left ear", "Bottom tail"]), site.words);
  assert.ok(!cat.ok);
  assert.equal(cat.specific, 0);
  assert.ok(groundDiagram(spec("site", "How the site works", ["Look picker", "Shader runtime", "Chat route", "Supabase", "Open project window"]), site.words).ok, "an honest sketch still passes");
});

test("groundDiagram and parseDiagram: other scripts, emoji, invisible characters and empty labels can't dodge the vocabulary", async () => {
  const site = (await vocabFor("site", fixture))!;
  const parsed = (labels: string[], title = "Supabase") => parseDiagram(spec("site", title, labels), SUBJECTS);
  const grounded = (labels: string[]) => { const p = parsed(labels); assert.ok(p.ok, labels.join("|")); return groundDiagram(p.spec, site.words); };
  // a run of CJK is one token however much it says; Cyrillic is not the Latin word it imitates
  assert.ok(!grounded(["Supabase", "pgvector", "Toy bus", "猫の耳がかわいい"]).ok);
  assert.ok(!grounded(["Supabase", "pgvector", "Нетфликс", "Toy bus"]).ok);
  assert.ok(!grounded(["Supabase", "pgvector", "Toy bus", "Supabаse"]).ok, "a Cyrillic а inside a known word");
  // boxes that name nothing: numbers, stop words, bare punctuation
  assert.deepEqual(grounded(["Supabase", "pgvector", "144", "1728"]).bad, ["144", "1728"]);
  assert.ok(!grounded(["Supabase", "pgvector", "Toy bus", "of the"]).ok);
  assert.ok(!grounded(["Supabase", "pgvector", "Toy bus", "(-.-)"]).ok);
  // drawn characters: no emoji, symbols or box drawing, in labels or the title
  for (const bad of ["🐱", "/\\_/\\", "Supabase ★", "─┼─", "→ pgvector"]) assert.match((parsed(["Supabase", "pgvector", bad]) as { error: string }).error, /letters, digits/);
  assert.match((parsed(["Supabase", "pgvector", "Toy bus"], "Supabase 🐱") as { error: string }).error, /title/);
  // zero-width characters vanish and fullwidth letters fold, so what is drawn is what was checked
  const p = parsed(["Ｓｕｐａｂａｓｅ", "pg​vector", "Toy‍ bus"]);
  assert.ok(p.ok);
  assert.deepEqual(p.spec.nodes.map((n) => n.label), ["Supabase", "pgvector", "Toy bus"]);
  assert.deepEqual(tokens("Net​flix"), ["netflix"], "a zero-width space can't split a word into known pieces");
});

test("groundingRefusal names the subject and the labels", () => {
  assert.equal(groundingRefusal("BoilerFrame", ["Zuul gateway", "Cassandra"]),
    "Rejected: the whiteboard only draws Rithvik's projects, this site and his work. These labels are not in what is published about BoilerFrame: Zuul gateway, Cassandra. Redraw with parts named in the Profile or the code you read, or explain in words.");
});

test("diagramSubjects: every published project and role, the site and RAG", () => {
  assert.equal(SUBJECTS.length, fixture.projects.length + fixture.experience.length + 2);
  assert.ok(SUBJECTS.includes("project-boilerframe") && SUBJECTS.includes("experience-tinyml-research") && SUBJECTS.includes("site") && SUBJECTS.includes("rag"));
});
