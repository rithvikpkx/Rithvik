/**
 * RAG embedding core. All OpenAI calls live here, plus the chunkers and
 * primary-row → embedding-text builders. Server-only (uses service-role
 * Supabase client and OPENAI_API_KEY).
 */
import { adminClient } from "@/lib/supabase-server";
import { AUX_MODEL, complete } from "@/lib/openai";
import { recordUsage } from "@/lib/usage/record";
// Re-export the pure splitter so callers (rag-actions.ts) import from here
// without needing to know about the dependency-free sub-module.
export { chunkText, CHUNK_TARGET, CHUNK_OVERLAP, CHUNK_HARD_MAX } from "@/lib/chunk-text";
import type { Project, Experience, Education, GlobeMarker } from "@/lib/types";

const EMBED_MODEL = "text-embedding-3-small";
const EMBED_DIM = 1536;
// Reasoning models spend part of this on reasoning even at "minimal", so it has headroom over the ~60 visible tokens.
const HYDE_MAX_TOKENS = 200;

/** Single-shot embed. Throws on non-2xx. */
export async function embedText(text: string): Promise<number[]> {
  if (!process.env.OPENAI_API_KEY) {
    throw new Error("OPENAI_API_KEY is not set");
  }
  const res = await fetch("https://api.openai.com/v1/embeddings", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ model: EMBED_MODEL, input: text }),
  });
  if (!res.ok) { void recordUsage({ provider: "openai", feature: "embed", model: EMBED_MODEL, ok: false }); throw new Error(`Embedding failed (${res.status}): ${await res.text()}`); }
  const json = (await res.json()) as { data: { embedding: number[] }[]; usage?: { prompt_tokens?: number } };
  void recordUsage({ provider: "openai", feature: "embed", model: EMBED_MODEL, tokensIn: json.usage?.prompt_tokens });
  const v = json.data[0].embedding;
  if (v.length !== EMBED_DIM) throw new Error(`Unexpected embedding dim: ${v.length}`);
  return v;
}

// OpenAI's embeddings endpoint accepts an array of inputs. Keeping batches
// well under the 2048-element array limit — at ~900 chars/chunk this is roughly
// 14k tokens per request, comfortably inside the per-request token budget.
const EMBED_BATCH_SIZE = 64;

/** Embeds many texts in as few round-trips as possible. A 134-chunk document
 *  costs 3 requests here versus 134 with embedText in a loop — the difference
 *  between a re-chunk run finishing and a serverless function timing out
 *  mid-write. Returns embeddings in the same order as the input. */
export async function embedTexts(texts: string[]): Promise<number[][]> {
  if (!process.env.OPENAI_API_KEY) {
    throw new Error("OPENAI_API_KEY is not set");
  }
  if (texts.length === 0) return [];

  const out: number[][] = [];
  for (let start = 0; start < texts.length; start += EMBED_BATCH_SIZE) {
    const batch = texts.slice(start, start + EMBED_BATCH_SIZE);
    const res = await fetch("https://api.openai.com/v1/embeddings", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ model: EMBED_MODEL, input: batch }),
    });
    if (!res.ok) { void recordUsage({ provider: "openai", feature: "embed", model: EMBED_MODEL, ok: false }); throw new Error(`Embedding failed (${res.status}): ${await res.text()}`); }
    const json = (await res.json()) as { data: { embedding: number[]; index: number }[]; usage?: { prompt_tokens?: number } };
    void recordUsage({ provider: "openai", feature: "embed", model: EMBED_MODEL, tokensIn: json.usage?.prompt_tokens });
    // Sort by `index` rather than trusting response order — a mismatch here
    // would silently pair each chunk with another chunk's vector.
    const sorted = [...json.data].sort((a, b) => a.index - b.index);
    if (sorted.length !== batch.length) {
      throw new Error(`Embedding batch returned ${sorted.length} vectors for ${batch.length} inputs`);
    }
    for (const d of sorted) {
      if (d.embedding.length !== EMBED_DIM) {
        throw new Error(`Unexpected embedding dim: ${d.embedding.length}`);
      }
      out.push(d.embedding);
    }
  }
  return out;
}

const HYDE_PROMPT = `You generate hypothetical answers to questions about Rithvik Praveen Kumar — a CS + Math student at Purdue University who builds AI and full-stack projects. The hypothetical answer is used purely to improve retrieval (it gets embedded and matched against real content); it does NOT need to be factually accurate. Write 1-2 natural sentences in third-person statement form, as if you were writing a portfolio bio about Rithvik. Output ONLY the answer, no preamble.

Examples:
Q: where did rithvik study?
A: Rithvik studies at Purdue University where he is pursuing a B.S. in Computer Science.

Q: what is boilerframe?
A: Boilerframe is a project Rithvik built that uses AWS technology and computer vision to solve a problem.

Q: what technologies does rithvik use?
A: Rithvik works with React, Next.js, Python, and AWS to build full-stack and AI projects.`;

/** Generates a plausible hypothetical answer to the user's question in the same
 *  statement-form style as the embedded chunks. Used for HyDE (Hypothetical
 *  Document Embeddings) — the hypothetical answer embeds closer to real
 *  content chunks than a bare question does, dramatically improving retrieval
 *  recall on question-form queries. Falls back to the original question on
 *  any failure so an OpenAI hiccup never breaks the chat. */
export async function generateHypotheticalAnswer(question: string, signal?: AbortSignal): Promise<string> {
  if (!process.env.OPENAI_API_KEY) return question;
  try {
    const { content } = await complete({
      model: AUX_MODEL,
      maxTokens: HYDE_MAX_TOKENS,
      reasoningEffort: "minimal",
      feature: "hyde",
      messages: [
        { role: "system", content: HYDE_PROMPT },
        { role: "user", content: `Q: ${question}\nA:` },
      ],
      signal,
    });
    return content.trim() || question;
  } catch (e) {
    if (signal?.aborted) throw e; // visitor left: stop the turn, don't fall back
    console.warn("[rag] hyde failed; falling back to raw question:", e instanceof Error ? e.message : e);
    return question;
  }
}

/** Builds the embed text for a project row as natural prose. Statement-form
 *  text embeds closer to question-form queries than label-prefixed lines do. */
export function buildProjectText(p: Project): string {
  const sentences: string[] = [
    `${p.title} is a project by Rithvik Praveen Kumar. ${p.description}`,
  ];
  if (p.badge) sentences.push(`Category: ${p.badge}.`);
  if (p.tags?.length) sentences.push(`Technologies and tags: ${p.tags.join(", ")}.`);
  if (p.links && Object.keys(p.links).length) {
    const linkList = Object.entries(p.links).map(([k, v]) => `${k}: ${v}`).join("; ");
    sentences.push(`Links — ${linkList}.`);
  }
  return sentences.join(" ");
}

export function buildExperienceText(e: Experience): string {
  const sentences: string[] = [
    `Rithvik Praveen Kumar's role: ${e.role} at ${e.org}.`,
    `This is categorized as ${e.type}, during ${e.date_range}.`,
  ];
  if (e.location) sentences.push(`Location: ${e.location}.`);
  sentences.push(`Details: ${e.description}`);
  if (e.tags?.length) sentences.push(`Related topics: ${e.tags.join(", ")}.`);
  return sentences.join(" ");
}

export function buildEducationText(ed: Education): string {
  const concentrations = ed.concentrations?.length
    ? ` His concentrations are in ${ed.concentrations.join(" and ")}.`
    : "";
  return `Rithvik Praveen Kumar studies at ${ed.school}, where he is pursuing a ${ed.degree}.${concentrations}`;
}

/** Friendly natural-language labels for each site_content key, so the embed
 *  carries a semantic anchor (e.g. "Rithvik's tech stack") rather than an
 *  opaque dotted key ("[bento.stack]"). Falls back to the key string for any
 *  unrecognized entry — adding a new key just means adding a row here. */
const SITE_CONTENT_LABELS: Record<string, string> = {
  "hero.tagline":         "Rithvik's tagline on his portfolio",
  "hero.sub_line":        "Rithvik's intro line on his portfolio",
  "hero.name.line1":      "Rithvik's first name",
  "hero.name.line2":      "Rithvik's last name",
  "bento.location":       "Where Rithvik is located",
  "bento.building":       "What Rithvik is currently building",
  "bento.stats":          "Rithvik's stats — projects, years coding, languages",
  "bento.stack":          "Rithvik's tech stack and technologies he works with",
  "bento.interests":      "Rithvik's interests and topics he is passionate about",
  "bento.globe_markers":  "Places Rithvik has ties to around the world",
  "contact.headline":     "Contact section headline on Rithvik's portfolio",
  "contact.sub":          "Contact section description on Rithvik's portfolio",
  "contact.link.github":  "Rithvik's GitHub link",
  "contact.link.linkedin": "Rithvik's LinkedIn link",
  "contact.link.email":   "Rithvik's email address",
  "profile.work_authorization": "Rithvik's work authorization in the United States (visa sponsorship status)",
};

/** Render a site_content key/value pair as natural prose. Async because some
 *  keys (bento.globe_markers) need DB joins to produce rich text. Most keys
 *  return synchronously through the JSON-flatten fallback. */
export async function buildSiteContentText(key: string, value: string): Promise<string> {
  if (key === "bento.globe_markers") {
    try {
      const markers = JSON.parse(value) as GlobeMarker[];
      return await buildGlobeMarkersText(markers);
    } catch (e) {
      console.warn("[rag] globe markers parse failed; using generic fallback:", e instanceof Error ? e.message : e);
    }
  }

  const label = SITE_CONTENT_LABELS[key] ?? `Site content (${key})`;
  let prose: string = value;
  try {
    const parsed: unknown = JSON.parse(value);
    if (Array.isArray(parsed)) {
      prose = parsed
        .map((item) => (typeof item === "string" ? item : JSON.stringify(item)))
        .join(", ");
    } else if (parsed && typeof parsed === "object") {
      prose = Object.entries(parsed as Record<string, unknown>)
        .map(([k, v]) => `${k}: ${typeof v === "string" ? v : JSON.stringify(v)}`)
        .join(". ");
    }
  } catch (e) { /* value was a plain string */ void e; }
  return `${label}: ${prose}`;
}

/** IANA-id → human-readable timezone display name, for embedded prose only.
 *  Falls back to the IANA id verbatim for entries not in the map — the id
 *  itself is informative enough that retrieval still works. Add cities as
 *  needed, but the fallback keeps this list low-maintenance. */
const TZ_DISPLAY: Record<string, string> = {
  "America/New_York":              "Eastern Time",
  "America/Chicago":               "Central Time",
  "America/Denver":                "Mountain Time",
  "America/Los_Angeles":           "Pacific Time",
  "America/Indiana/Indianapolis":  "Eastern Time",
  "Europe/London":                 "Greenwich Mean Time",
  "Europe/Paris":                  "Central European Time",
  "Asia/Tokyo":                    "Japan Standard Time",
  "Asia/Kolkata":                  "India Standard Time",
  "Asia/Shanghai":                 "China Standard Time",
  "Australia/Sydney":              "Australian Eastern Time",
};

function tzDisplay(iana: string): string {
  return TZ_DISPLAY[iana] ?? iana;
}

function placeFragment(m: GlobeMarker): string {
  const region = m.region ? `, ${m.region}` : "";
  return `${m.city}${region}, ${m.country} (${tzDisplay(m.timezone)}, ${m.timezone})`;
}

/** Build embed prose for the globe markers array. Looks up each default
 *  marker's city against the education table; matches let us say "this is
 *  where he attends X" instead of a generic "ties to" line. Async because of
 *  that join. */
export async function buildGlobeMarkersText(markers: GlobeMarker[]): Promise<string> {
  const label = SITE_CONTENT_LABELS["bento.globe_markers"];
  if (!markers.length) {
    return `${label}: Rithvik Praveen Kumar has no specific places listed on his portfolio globe.`;
  }

  const { data: schools } = await adminClient()
    .from("education")
    .select("school")
    .eq("published", true);
  const schoolNames: string[] = (schools ?? []).map((s) => s.school);

  const matchSchool = (city: string): string | null => {
    const cityLower = city.toLowerCase();
    for (const name of schoolNames) {
      const nameLower = name.toLowerCase();
      if (nameLower.includes(cityLower) || cityLower.includes(nameLower)) return name;
    }
    return null;
  };

  const lines: string[] = ["Rithvik Praveen Kumar has ties to several places around the world."];
  const home = markers.find((m) => m.kind === "home");
  const current = markers.find((m) => m.kind === "current");
  const defaults = markers.filter((m) => m.kind === "default");

  if (home) {
    lines.push(`His home is ${placeFragment(home)}.`);
  }
  if (current) {
    lines.push(`He currently lives in ${placeFragment(current)} — this is where he is right now.`);
  }
  for (const m of defaults) {
    const school = matchSchool(m.city);
    if (school) {
      lines.push(`He has ties to ${placeFragment(m)} — this is where he attends ${school}.`);
    } else {
      lines.push(`He also has ties to ${placeFragment(m)}.`);
    }
  }

  return `${label}. ${lines.join(" ")}`;
}

type PrimaryTable = "projects" | "experience" | "education" | "site_content";

/** Upserts a single primary_embeddings row. Idempotent on (source_table, source_id). */
export async function embedPrimary(
  source_table: PrimaryTable,
  source_id: string,
  content: string,
  metadata: Record<string, unknown> = {},
): Promise<void> {
  const embedding = await embedText(content);
  const { error } = await adminClient()
    .from("primary_embeddings")
    .upsert(
      { source_table, source_id, content, metadata, embedding, updated_at: new Date().toISOString() },
      { onConflict: "source_table,source_id" },
    );
  if (error) throw new Error(`embedPrimary upsert failed: ${error.message}`);
}

/** Removes a primary_embeddings row. Called from deleteProject etc. */
export async function deletePrimary(
  source_table: PrimaryTable,
  source_id: string,
): Promise<void> {
  const { error } = await adminClient()
    .from("primary_embeddings")
    .delete()
    .eq("source_table", source_table)
    .eq("source_id", source_id);
  if (error) throw new Error(`deletePrimary failed: ${error.message}`);
}
