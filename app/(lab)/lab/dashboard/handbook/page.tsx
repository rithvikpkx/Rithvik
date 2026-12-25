import AdminFrame from "@/components/admin/AdminFrame";
import Library from "@/components/admin/handbook/Library";
import { readDoc } from "@/lib/handbook";
import { fontVars, labGuard } from "../look";
import { SAMPLE } from "./sample";

/** /lab/dashboard/handbook: the handbook's list on sample documents (local only). */
export default function HandbookLab() {
  labGuard();
  return <div className={fontVars}><AdminFrame tab="handbook" base="/lab/dashboard"><header className="head"><div><h1>Handbook</h1></div></header><Library docs={SAMPLE.map(readDoc)} base="/lab/dashboard" /></AdminFrame></div>;
}
