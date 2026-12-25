/** The mock interview's rules: what the interviewer is told, which question is on now, and reading the scorecard.
 *  Pure, no "@/" imports, so node:test can load it. */
import type { Question } from "./handbook.ts";

export const INTERVIEWERS = [
  { id: "recruiter", name: "Friendly recruiter", note: "Plain questions, little jargon, encouraging", how: "a friendly, encouraging recruiter who is not deeply technical. Use plain words, and when an answer gets technical ask what it meant for the project or the people using it." },
  { id: "engineer", name: "Senior engineer", note: "Asks why, then asks why again", how: "a senior engineer: calm, curious and precise. Follow the reasoning: ask why that choice, what the alternative was, and how they know it works." },
  { id: "skeptic", name: "Skeptic", note: "Challenges every choice, politely", how: "a skeptical but polite interviewer. Doubt the choices: ask whether it was needed, what it cost, and what would break it. Never be rude." },
] as const;
export type InterviewerId = (typeof INTERVIEWERS)[number]["id"];
export const pickInterviewer = (v: unknown) => INTERVIEWERS.find((x) => x.id === v) ?? INTERVIEWERS[1];
/** Interview lengths in minutes, and how many questions fit. Voice mode itself stops at 10 minutes. */
export const LENGTHS = [{ minutes: 5, count: 3 }, { minutes: 10, count: 6 }] as const;
export const MAX_QUESTIONS = 6;

/** The whole brief for one interview. The written answers are there to judge by and to pick follow-ups from. */
export function interviewerPrompt(o: { who: unknown; each: boolean; pace: string; questions: Question[] }): string {
  const who = pickInterviewer(o.who);
  return `You are interviewing Rithvik Praveen Kumar out loud about his website, rithvik.ai, as practice for real interviews. You are ${who.how} Speak at ${o.pace}. Stay in this role: you are the interviewer, never his assistant or a guide to the site.

How to run it:
- Ask the questions below in order, one at a time, close to their wording. Say nothing about the list or its numbers.
- After each question, stop and let him answer. He may pause to think: wait, and don't fill the silence. Never answer for him.
- Ask at most one short follow-up per question, about something he said or left out. Then move on.
- ${o.each ? "After each answer, tell him in one or two sentences what was strong and the most useful thing he left out, then ask the next question." : "Give no feedback, hints or judgement during the interview. A neutral word such as \"okay\" or \"thanks\" is fine."}
- The notes under each question are his own written answer. Use them to judge and to choose follow-ups. Never read them out${o.each ? " in full" : " or hint that they exist"}.
- Keep every turn short, like speech. No lists.
- After the last question, thank him, say that is the end, and stop.
- Messages marked as instructions come from the page (a hint, skipping ahead, the time). Follow them at once and don't mention them.

Questions:
${o.questions.map((q, i) => `${i + 1}. ${q.q}\n   His notes: ${q.answer.slice(0, 900)}`).join("\n")}`;
}
/** What the page tells the interviewer mid-conversation. */
export const CUES = {
  start: "Start now: greet him in one short sentence and ask the first question.",
  next: "Leave this question and ask the next one from your list now. If there is none left, thank him and end.",
  hint: "He asked for a hint on the current question. Give one short nudge towards something in his notes, without giving the answer away, then wait.",
  wrap: "About one minute is left. Let him finish, ask nothing new, then thank him and end.",
} as const;

const bag = (s: string) => new Set((s.toLowerCase().match(/[a-z0-9']+/g) ?? []).filter((w) => w.length > 2));
/** Which question the interviewer has got to, from the end of what they said: the furthest one, at or after `now`, most
 *  of whose words appear there. They rephrase, so it is a matter of overlap, not equality. */
export function askedNow(spoken: string, list: Question[], now: number): number {
  const heard = bag(spoken.slice(-400));
  for (let i = list.length - 1; i > now; i--) {
    const w = [...bag(list[i].q)];
    if (w.length && w.filter((x) => heard.has(x)).length / w.length >= (w.length < 4 ? 1 : 0.7)) return i;
  }
  return now;
}

/** One question's result; `said` is false when he skipped it. */
export type Scored = Pick<Question, "key" | "doc" | "short" | "sec" | "q"> & { covered: string[]; missed: string[] };
export type Score = { items: Scored[]; tip: string };

export const GRADE_SYSTEM = `You score a practice interview. For each question you get the candidate's own written answer (the reference) and the interview's transcript, made by speech recognition, so forgive misheard words.
Split each reference into 2 to 4 key points, each a short plain sentence of at most 20 words. Put a point in "covered" if he made it in his own words anywhere in his answer, otherwise in "missed". Only the lines marked "Candidate" count: what the interviewer said is never his. Be fair and strict: vague words do not cover a specific point.
Set "asked" to false for a question the interviewer never asked.
"tip" is one or two sentences, spoken to him as "you": the single most useful thing to change next time. If he hardly spoke, say so plainly.
Answer with JSON only: {"items":[{"n":1,"asked":true,"covered":["…"],"missed":["…"]}],"tip":"…"}`;
export const gradeInput = (list: Question[], transcript: string): string =>
  `${list.map((q, i) => `Question ${i + 1}: ${q.q}\nReference: ${q.answer}`).join("\n\n")}\n\nTranscript:\n${transcript.slice(-24_000)}`;

/** The scorecard from the model's JSON, with anything malformed dropped; null when it can't be read at all. */
export function readScore(raw: string, list: Question[]): Score | null {
  let j: { items?: unknown; tip?: unknown };
  try { j = JSON.parse(raw) as typeof j; } catch { return null; }
  if (!j || !Array.isArray(j.items)) return null;
  const points = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && !!x.trim()).map((x) => x.trim().slice(0, 300)).slice(0, 5) : []);
  const items = list.flatMap((q, i): Scored[] => {
    const it = (j.items as { n?: unknown; asked?: unknown; covered?: unknown; missed?: unknown }[]).find((x) => x?.n === i + 1);
    if (!it || it.asked === false) return [];
    const covered = points(it.covered), missed = points(it.missed);
    return covered.length + missed.length ? [{ key: q.key, doc: q.doc, short: q.short, sec: q.sec, q: q.q, covered, missed }] : [];
  });
  return { items, tip: typeof j.tip === "string" ? j.tip.trim().slice(0, 600) : "" };
}
export const tally = (s: Score) => ({ made: s.items.reduce((n, x) => n + x.covered.length, 0), total: s.items.reduce((n, x) => n + x.covered.length + x.missed.length, 0) });
