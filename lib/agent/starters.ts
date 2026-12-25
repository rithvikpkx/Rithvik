/** Instant answers for the welcome chips: built from Content at call time (never stored text), so a
 *  content edit changes the answer with no code change. Pure; no model, no network. */
import type { Content } from "@/lib/content/types";

/** The chip questions, in display order. */
export const STARTER_QUESTIONS = ["What has he built?", "Where does he study?", "Is he open to internships?", "How do I reach him?"];

/** The welcome chip that starts the quick tour (no answer text: the site narrates it). */
export const TOUR_CHIP = "60-second tour";
/** The welcome chip that starts the full tour: the highlights plus everything RAG can do. */
export const FULL_TOUR_CHIP = "Full tour: what can RAG do?";

/** Lowercase and strip punctuation so a chip's text matches however it is typed. */
const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, "").replace(/\s+/g, " ").trim();
/** A chip's text compared with hyphens as spaces ("60-second" typed "60 second"). */
const same = (q: string, chip: string) => norm(q.replace(/-/g, " ")) === norm(chip.replace(/-/g, " "));

/** True when `q` is the quick-tour chip (clicked, or typed exactly). */
export const isTourChip = (q: string): boolean => same(q, TOUR_CHIP);

/** The tour a tour chip starts (clicked, or typed exactly), or null when `q` is not one. */
export const tourChip = (q: string): "quick" | "full" | null => (same(q, TOUR_CHIP) ? "quick" : same(q, FULL_TOUR_CHIP) ? "full" : null);

/** The answer (Markdown) for a starter question, or null when `q` is not one of them. */
export function starterAnswer(c: Content, q: string): string | null {
  switch (norm(q)) {
    case norm(STARTER_QUESTIONS[0]):
      return `${c.first} has built ${c.projects.length} project${c.projects.length === 1 ? "" : "s"}:\n\n${c.projects.map((p) => `- **${p.title}**: ${p.headline}`).join("\n")}`;
    case norm(STARTER_QUESTIONS[1]): {
      const e = c.education;
      return `${c.first} studies ${e.degree} at ${e.school}${e.focus ? `, with a focus on ${e.focus}` : ""}.`;
    }
    case norm(STARTER_QUESTIONS[2]):
      return `Yes. ${c.faq[0]?.[1] ?? c.status}`;
    case norm(STARTER_QUESTIONS[3]): {
      const l = c.links;
      // The address is only shown inside the message window; `/contact` jumps to the buttons that open it.
      return `Email is best. Type /contact to jump to the message buttons. He is also on [GitHub](${l.github}) and [LinkedIn](${l.linkedin}).`;
    }
    default:
      return null;
  }
}
