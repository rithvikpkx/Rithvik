import AdminFrame from "@/components/admin/AdminFrame";
import Ideas from "@/components/admin/ideas/Ideas";
import type { Idea } from "@/lib/ideas";
import { fontVars, labGuard } from "../look";

async function refuse() { "use server"; return { error: "The lab doesn't save." }; }
const idea = (id: number, area: string, title: string, status: Idea["status"] = "idea", notes = ""): Idea => ({ id, area, title, status, notes, pos: id, updated_at: "2026-12-25T12:00:00Z" });

/** /lab/dashboard/ideas: the ideas page on made-up ones (the real list is private). Saves are refused, as when one fails. */
export default function IdeasLab() {
  labGuard();
  const areas = [{ name: "Kitchen", note: "Nothing here may beep.", pos: 1 }, { name: "Garden", note: "", pos: 2 }];
  const ideas = [
    idea(1, "Kitchen", "A kettle that whistles in tune", "building", "It starts **low**.\n\n- [x] Pick a key\n- [ ] Tune the spout\n\nSee `package.json`."),
    idea(2, "Kitchen", "A drawer for lids only"), idea(3, "Kitchen", "Sharper knives", "done"),
    idea(4, "Garden", "Tomatoes along the south wall, in the corner that gets the sun first and keeps it the longest through the afternoon", "idea", "Six plants."),
  ];
  return <div className={fontVars}><AdminFrame tab="ideas" base="/lab/dashboard"><Ideas areas={areas} ideas={ideas} links={{ base: "/lab/dashboard", names: {} }} act={{ add: refuse, save: refuse, remove: refuse, undo: refuse, area: refuse }} /></AdminFrame></div>;
}
