import { requireAuth } from "@/app/admin/auth-helper";
import { addIdea, deleteIdea, saveArea, saveIdea, undoDelete } from "@/app/admin/ideas-actions";
import AdminFrame from "@/components/admin/AdminFrame";
import Ideas from "@/components/admin/ideas/Ideas";
import { readIdeas } from "@/lib/ideas-db";

export const metadata = { title: "Ideas" };

/** /admin/ideas: the owner's private list of ideas for the site. Admin only. */
export default async function IdeasPage() {
  await requireAuth();
  const { areas, ideas } = await readIdeas();
  return <AdminFrame tab="ideas"><Ideas areas={areas} ideas={ideas} links={{ base: "/admin", names: {} }} act={{ add: addIdea, save: saveIdea, remove: deleteIdea, undo: undoDelete, area: saveArea }} /></AdminFrame>;
}
