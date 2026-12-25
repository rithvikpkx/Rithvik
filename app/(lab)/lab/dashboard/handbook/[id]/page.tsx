import { notFound } from "next/navigation";
import AdminFrame from "@/components/admin/AdminFrame";
import Reader from "@/components/admin/handbook/Reader";
import { fontVars, labGuard } from "../../look";
import { NAMES, SAMPLE } from "../sample";

/** /lab/dashboard/handbook/<id>: one sample document. Listening needs the owner's sign-in, so it reports that here. */
export default async function DocumentLab({ params }: { params: Promise<{ id: string }> }) {
  labGuard();
  const { id } = await params, row = SAMPLE.find((r) => r.id === id);
  if (!row) notFound();
  return <div className={fontVars}><AdminFrame tab="handbook" base="/lab/dashboard"><Reader row={row} links={{ base: "/lab/dashboard", names: NAMES }} prev={id === "kettle" ? { id: "lamp", short: "Lamp", minutes: 1 } : null} next={id === "lamp" ? { id: "kettle", short: "Kettle", minutes: 1 } : null} /></AdminFrame></div>;
}
