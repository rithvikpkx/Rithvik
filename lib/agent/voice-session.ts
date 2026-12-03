import "server-only";
import { getContent } from "@/lib/content";
import { renderProfile, scrubPrivate } from "@/lib/agent/profile";
import { liveBackendInstructions, liveInstructions } from "@/lib/agent/live-prompt";
import { allowedFor, githubRepos, songCount } from "@/lib/agent/allowed";
import { repoPrompt } from "@/lib/agent/repos";
import { capabilityManifest } from "@/lib/agent/capabilities";
import { looksPrompt } from "@/lib/designs/about";
import { SECTION_IDS, toolDefs } from "@/lib/agent/tools";
import { contextPrompt, sanitizeContext } from "@/lib/agent/context";
import { calendarPromptContext } from "@/lib/calendar/tools";
import { getPalettes } from "@/lib/designs/server";
import { getResumeText } from "@/lib/resume/sync";
import { numberResume, resumeLines } from "@/lib/agent/resume-walk";
import { STYLES, clampRate, paceOf, pickStyle } from "@/lib/voice";
import type { ToolDef } from "@/lib/openai";

/** The visitor-specific parts of a voice session's prompt: the swap note, the Known visitor line, the conversation so
 *  far, and either the raw page context (allow-listed here) or an already-allow-listed `onScreen` block. */
export type VoiceBits = { style: unknown; rate: unknown; swapped: string; known: string | null; carry: string } & ({ context: unknown } | { onScreen: string });

/** Builds one voice session's prompts and tools from the published profile, the live resume and the visitor's bits:
 *  `instructions` for the voice layer, `backend` for the model that holds the grounding and the tools (the same
 *  definitions as /api/chat, voice extras included), and `onScreen`, the allow-listed page block that went into both.
 *  Shared by gpt-live (/api/voice/live) and ElevenLabs' custom LLM (/api/voice/llm). */
export async function voicePrompts(b: VoiceBits): Promise<{ instructions: string; backend: string; tools: ToolDef[]; onScreen: string }> {
  const [content, palettes, calendar, resume] = await Promise.all([getContent(), getPalettes(), calendarPromptContext(), getResumeText()]);
  // the resume goes in scrubbed and with numbered lines: show_resume's steps name them, and /api/voice/tool checks each
  // step against the same lines (resumeLines), so the line that glows is the line the backend read
  const profile = scrubPrivate(renderProfile(content)) + (resume ? `\n\nResume (live, synced from Google Docs; the most current source; the line numbers are for show_resume only, never say one):\n${numberResume(resumeLines(resume))}` : "");
  const [songs, listed] = await Promise.all([songCount(), githubRepos(content)]);
  const allowed = allowedFor(content, palettes, songs, listed);
  let onScreen: string;
  if ("onScreen" in b) onScreen = b.onScreen;
  else {
    // what the visitor is looking at as voice starts (the page feed updates it from then on), allow-listed like /api/chat's
    // (never the selection: voice sends allow-listed ids only, and a selection here would sit in the instructions all session)
    const page = { ...sanitizeContext(b.context, {
      looks: allowed.looks.map((l) => l.id),
      sections: [...SECTION_IDS, ...allowed.projects.map((p) => `project-${p.slug}`), ...allowed.roles.map((r) => `experience-${r}`)],
      projects: allowed.projects.map((p) => p.slug),
    }), selection: undefined };
    const shown = contextPrompt(page);
    onScreen = shown ? `\n\n${shown}` : "";
  }
  const { known, carry, swapped } = b;
  return {
    instructions: liveInstructions(STYLES[pickStyle(b.style)], paceOf(clampRate(b.rate))) + swapped + (known ? `\n${known}` : "") + carry + onScreen,
    backend: liveBackendInstructions(profile, calendar, looksPrompt(allowed.looks), capabilityManifest(allowed), repoPrompt(allowed.repos ?? [], undefined, !allowed.reposPartial)) + (known ? `\n\nVisitor:\n${known}` : "") + carry + onScreen,
    tools: toolDefs(allowed, { live: true }),
    onScreen,
  };
}
