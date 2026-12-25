import { notFound } from "next/navigation";
import { requireAuth } from "@/app/admin/auth-helper";
import { deleteDoc, saveDoc } from "@/app/admin/handbook-actions";
import AdminFrame from "@/components/admin/AdminFrame";
import Editor from "@/components/admin/handbook/Editor";
import { listDocs, listVersions } from "@/lib/handbook-db";

export const metadata = { title: "Edit document" };

/** /admin/handbook/<id>/edit: edits or deletes a document, and loads its earlier versions. Admin only. */
export default async function EditDocumentPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAuth();
  const { id } = await params, [rows, versions] = await Promise.all([listDocs(), listVersions(id)]), doc = rows.find((r) => r.id === id);
  if (!doc) notFound();
  const names = Object.fromEntries(rows.map((r) => [r.id, r.title.split(":")[0]]));
  return <AdminFrame tab="handbook"><Editor key={doc.updated_at} doc={doc} versions={versions} links={{ base: "/admin", names }} save={saveDoc} remove={deleteDoc} /></AdminFrame>;
}
