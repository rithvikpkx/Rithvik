import AdminFrame from "@/components/admin/AdminFrame";
import Music from "@/components/admin/Music";
import { fontVars, labGuard } from "../look";

/** /lab/dashboard/music: the music page on sample songs, with a voice preview as the audio (local only). */
export default function MusicLab() {
  labGuard();
  const songs = [["Night Drive", "Rithvik"], ["Low Tide", null], ["Second Floor", "Rithvik"]].map(([title, artist], i) => ({ id: `${i}23e4567-e89b-12d3-a456-426614174000`, title: title!, artist, url: "/voice-previews/marin.mp3" }));
  return (
    <div className={fontVars}>
      <AdminFrame tab="music" base="/lab/dashboard"><header className="head"><div><h1>Music</h1></div></header><Music songs={songs} /></AdminFrame>
    </div>
  );
}
