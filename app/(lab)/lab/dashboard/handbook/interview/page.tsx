import AdminFrame from "@/components/admin/AdminFrame";
import Interview from "@/components/admin/handbook/Interview";
import { questions, readDoc } from "@/lib/handbook";
import { fontVars, labGuard } from "../../look";
import { SAMPLE } from "../sample";

async function refuse() { "use server"; return { error: "The lab doesn't score." }; }

/** /lab/dashboard/handbook/interview: the interview's setup and an earlier score, on sample questions. */
export default function InterviewLab() {
  labGuard();
  const bank = questions(SAMPLE.map(readDoc)), [q] = bank;
  const score = { tip: "Say why before you say how.", items: [{ key: q.key, doc: q.doc, short: q.short, sec: q.sec, q: q.q, covered: ["A switch does the job well"], missed: ["The light goes out when the app or server is down"] }] };
  return <div className={fontVars}><AdminFrame tab="handbook" base="/lab/dashboard"><Interview bank={bank} doc={{ id: "lamp", short: "Lamp" }} past={[{ id: "1", created_at: "2026-12-25T12:00:00Z", scope: "Lamp", interviewer: "Senior engineer", seconds: 200, made: 1, total: 2, score }]} base="/lab/dashboard" score={refuse} /></AdminFrame></div>;
}
