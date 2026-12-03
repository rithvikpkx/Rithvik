"use client";
import { useSite } from "@/components/site/SiteProvider";
import { startCodeWalk } from "@/components/site/agent/codeWalk";
import { langOf, viewWindow, type CodeWalk } from "@/lib/agent/code";

// A stand-in file, long enough to scroll: the real window only ever shows what the server read from GitHub.
const SAMPLE = `/** Retrieval for one question: embed it, search both stores, keep what clears the floor. */
import { embedTexts } from "./embeddings";
import { adminClient } from "./supabase-server";

const PRIMARY_K = 5;   // live content rows
const SECONDARY_K = 6; // uploaded-document chunks
const FLOOR = 0.25;

export type Hit = { source: string; text: string; similarity: number };

/* A hypothetical answer embeds closer to the records than the bare question does,
   so the search runs on that; the bare question only gates the action buttons. */
export async function retrieve(question: string, hyde: string): Promise<Hit[]> {
  const [vector, gate] = await embedTexts([hyde, question]);
  const db = adminClient();
  const [primary, secondary] = await Promise.all([
    db.rpc("match_primary", { query_embedding: vector, match_count: PRIMARY_K }),
    db.rpc("match_secondary", { query_embedding: vector, match_count: SECONDARY_K }),
  ]);
  if (primary.error) console.warn(\`[rag] match_primary rpc error: \${primary.error.message}\`);
  const hits: Hit[] = [...(primary.data ?? []), ...(secondary.data ?? [])];
  void gate;
  return hits
    .filter((h) => h.similarity >= FLOOR)
    .sort((a, b) => b.similarity - a.similarity);
}
${Array.from({ length: 40 }, (_, i) => `\n/** Filler ${i + 1}, so the window has something to scroll through. */\nexport const filler${i + 1} = ${i + 1};`).join("")}
`;

const PATH = "lib/retrieve.ts";
const WALK: CodeWalk = {
  repo: "Rithvik", path: PATH, lang: langOf(PATH), ...viewWindow(SAMPLE),
  href: `https://github.com/rithvikpkx/Rithvik/blob/HEAD/${PATH}`,
  steps: [
    { from: 5, to: 7, say: "It starts with three knobs: how many records to pull from each store, and the score a match has to clear." },
    { from: 13, to: 19, say: "The question becomes a vector, then both stores are searched at the same time." },
    { from: 23, to: 25, say: "Weak matches are dropped and the rest are sorted, best first." },
    { from: 100, to: 104, say: "Further down there is only filler, to show the window scrolling to a far range." },
  ],
};

/** Lab trigger for the code window: runs a sample walk without a voice session, so its steps are captioned and held
 *  instead of spoken (Prev, Next, Pause, the glow and the bottom sheet can all be tried here). */
export default function CodeLab() {
  const { openCode } = useSite();
  return <button className="ui-btn" onClick={() => startCodeWalk(WALK, openCode)}>Code walk</button>;
}
