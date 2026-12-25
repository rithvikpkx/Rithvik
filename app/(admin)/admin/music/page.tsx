import { requireAuth } from "@/app/admin/auth-helper";
import AdminFrame from "@/components/admin/AdminFrame";
import Music from "@/components/admin/Music";
import { Sq } from "@/components/admin/ui";
import { TONE } from "@/lib/pixel";
import { getSongs } from "@/lib/songs";

export const metadata = { title: "Music" };

/** /admin/music: the Play deck's record crate. Upload mp3s, name them, preview, delete. Admin only. */
export default async function MusicPage() {
  await requireAuth();
  const songs = await getSongs();
  return (
    <AdminFrame tab="music">
      <header className="head"><div><h1>Music</h1><p className="st"><Sq t={TONE.lime} />{songs.length} song{songs.length === 1 ? "" : "s"}, played in this order on the deck</p></div></header>
      <Music songs={songs} />
    </AdminFrame>
  );
}
