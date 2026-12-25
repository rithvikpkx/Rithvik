import AdminFrame from "@/components/admin/AdminFrame";
import Editor from "@/components/admin/handbook/Editor";
import { fontVars, labGuard } from "../../look";
import { NAMES, SAMPLE } from "../sample";

async function refuse() { "use server"; return { error: "The lab doesn't save." }; }

/** /lab/dashboard/handbook/new: the editor on a sample document. Saving is refused, as when a save fails. */
export default function EditorLab() {
  labGuard();
  const [doc] = SAMPLE;
  return <div className={fontVars}><AdminFrame tab="handbook" base="/lab/dashboard"><Editor doc={doc} versions={[{ id: 1, title: doc.title, covers: doc.covers, body: "## In 30 seconds\n\nAn earlier lamp.", replaced_at: doc.updated_at }]} links={{ base: "/lab/dashboard", names: NAMES }} save={refuse} remove={refuse} /></AdminFrame></div>;
}
