import { requireAuth } from "@/app/admin/auth-helper";
import { scoreInterview } from "@/app/admin/handbook-actions";
import AdminFrame from "@/components/admin/AdminFrame";
import Interview from "@/components/admin/handbook/Interview";
import { questions } from "@/lib/handbook";
import { listInterviews, readDocs } from "@/lib/handbook-db";

export const metadata = { title: "Mock interview" };

/** /admin/handbook/interview?doc=<id>: a spoken practice interview on the handbook's own questions. Admin only. */
export default async function InterviewPage({ searchParams }: { searchParams: Promise<{ doc?: string | string[] }> }) {
  await requireAuth();
  const { doc: id } = await searchParams, [docs, past] = await Promise.all([readDocs(), listInterviews()]), doc = docs.find((d) => d.id === id);
  return <AdminFrame tab="handbook"><Interview bank={questions(docs)} doc={doc ? { id: doc.id, short: doc.short } : null} past={past} base="/admin" score={scoreInterview} /></AdminFrame>;
}
