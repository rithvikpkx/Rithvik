import { requireAuth } from "@/app/admin/auth-helper";
import { deleteDoc, saveDoc } from "@/app/admin/handbook-actions";
import AdminFrame from "@/components/admin/AdminFrame";
import Editor from "@/components/admin/handbook/Editor";
import { listDocs } from "@/lib/handbook-db";

export const metadata = { title: "New document" };

/** /admin/handbook/new: writes a document. Admin only. */
export default async function NewDocumentPage() {
  await requireAuth();
  const names = Object.fromEntries((await listDocs()).map((r) => [r.id, r.title.split(":")[0]]));
  return <AdminFrame tab="handbook"><Editor doc={null} versions={[]} links={{ base: "/admin", names }} save={saveDoc} remove={deleteDoc} /></AdminFrame>;
}
