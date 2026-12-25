import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireAuth } from "@/app/admin/auth-helper";
import AdminFrame from "@/components/admin/AdminFrame";
import Reader from "@/components/admin/handbook/Reader";
import { readDoc } from "@/lib/handbook";
import { listDocs } from "@/lib/handbook-db";

export const metadata: Metadata = { title: "Handbook" };

/** /admin/handbook/<id>: one document. Admin only. */
export default async function DocumentPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAuth();
  const { id } = await params, rows = await listDocs(), i = rows.findIndex((r) => r.id === id);
  if (i < 0) notFound();
  const near = (k: number) => { const d = rows[k] && readDoc(rows[k]); return d ? { id: d.id, short: d.short, minutes: d.minutes } : null; };
  return (
    <AdminFrame tab="handbook">
      <Reader key={id + rows[i].updated_at} row={rows[i]} links={{ base: "/admin", names: Object.fromEntries(rows.map((r) => [r.id, r.title.split(":")[0]])) }} prev={near(i - 1)} next={near(i + 1)} />
    </AdminFrame>
  );
}
