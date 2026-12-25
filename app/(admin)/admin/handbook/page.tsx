import Link from "next/link";
import { requireAuth } from "@/app/admin/auth-helper";
import AdminFrame from "@/components/admin/AdminFrame";
import Library from "@/components/admin/handbook/Library";
import { Ico, Sq, stamp } from "@/components/admin/ui";
import { readDocs } from "@/lib/handbook-db";
import { TONE } from "@/lib/pixel";

export const metadata = { title: "Handbook" };

/** /admin/handbook: the owner's private documents on how the site works. Admin only. */
export default async function HandbookPage() {
  await requireAuth();
  const docs = await readDocs(), edited = docs.map((d) => d.updated_at).sort().at(-1);
  return (
    <AdminFrame tab="handbook">
      <header className="head">
        <div><h1>Handbook</h1><p className="st"><Sq t={TONE.lime} />{docs.length} document{docs.length === 1 ? "" : "s"}{edited && ` · last edited ${stamp(edited)}`}</p></div>
        <div className="head-r"><Link className="btn" href="/admin/handbook/interview"><Ico name="mic" />Start a mock interview</Link><Link className="btn pri" href="/admin/handbook/new">New document</Link></div>
      </header>
      <Library docs={docs} base="/admin" />
    </AdminFrame>
  );
}
