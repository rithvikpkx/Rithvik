"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { addSong, deleteSong, renameSong, songUploadUrl } from "@/app/admin/music-actions";
import { grid, TONE } from "@/lib/pixel";
import type { Song } from "@/lib/songs";
import Px, { Meter } from "./Px";
import Trash from "./Trash";
import { Card, Empty, Ico } from "./ui";

const SQUARES = 40;
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

/** The deck's songs in play order: play and seek on a row of squares, rename in place, delete, and add an mp3. */
export default function Music({ songs }: { songs: Song[] }) {
  const audio = useRef<HTMLAudioElement>(null);
  const [cur, setCur] = useState<string | null>(null); // the song in the player, playing or paused
  const [playing, setPlaying] = useState(false);
  const [pos, setPos] = useState(0); // 0-1
  const [length, setLength] = useState<Record<string, number>>({});
  const [failed, setFailed] = useState<string | null>(null);

  /** Loads a song if needed, optionally from a point (0-1), and plays it. */
  const play = (s: Song, from?: number) => {
    const a = audio.current!;
    setFailed(null);
    if (cur !== s.id) { a.src = s.url; setCur(s.id); setPos(from ?? 0); }
    const go = () => { if (from !== undefined && Number.isFinite(a.duration)) a.currentTime = from * a.duration; };
    if (a.readyState >= 1 && cur === s.id) go(); else a.addEventListener("loadedmetadata", go, { once: true });
    a.play().catch((e: unknown) => { if ((e as Error).name !== "AbortError") setFailed(s.id); }); // AbortError = another song was picked first
  };
  // a deleted song must not keep playing
  useEffect(() => { if (cur && !songs.some((s) => s.id === cur)) audio.current?.pause(); }, [songs, cur]);

  return (
    <div className="grid">
      <audio ref={audio} preload="none" onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => { setPlaying(false); setPos(0); }} onError={() => setFailed(cur)}
        onTimeUpdate={(e) => { const a = e.currentTarget; if (a.duration) setPos(a.currentTime / a.duration); }}
        onLoadedMetadata={(e) => { const d = e.currentTarget.duration; if (cur) setLength((x) => ({ ...x, [cur]: d })); }} />
      <Card span={8}>
        {songs.length ? (
          <ul className="list">
            {songs.map((s) => {
              const on = cur === s.id, at = on ? Math.min(SQUARES - 1, Math.floor(pos * SQUARES)) : -1;
              return (
                <li key={s.id}>
                  <div className="line song">
                    <button type="button" className="play" aria-label={`${on && playing ? "Pause" : "Play"} ${s.title}`} onClick={() => (on && playing ? audio.current?.pause() : play(s))}>
                      <svg viewBox="0 0 12 12" aria-hidden="true"><path d={on && playing ? "M2 1h3v10H2zM7 1h3v10H7z" : "M2 1l9 5-9 5z"} /></svg>
                    </button>
                    {/* renames save themselves: on Enter, or on leaving a field that changed */}
                    <form action={renameSong} className="rename" onBlur={(e) => { const i = e.target as unknown as HTMLInputElement; if (i.value !== i.defaultValue) e.currentTarget.requestSubmit(); }}>
                      <input type="hidden" name="id" value={s.id} />
                      <input key={`t-${s.title}`} name="title" defaultValue={s.title} aria-label="Title" required maxLength={120} />
                      <input key={`a-${s.artist}`} name="artist" defaultValue={s.artist ?? ""} aria-label="Artist" placeholder="Artist" maxLength={120} className="mut" />
                      <button type="submit" className="sr">Save</button>
                    </form>
                    {failed === s.id ? <span className="bad sm">This file would not play.</span> : (
                      <Px cols={SQUARES} rows={1} instant label={`Progress of ${s.title}`} cells={grid(SQUARES, 1, (c) => (c === at ? TONE.lime : c < at ? TONE.high : TONE.faint))} onPick={(c) => play(s, c / SQUARES)} />
                    )}
                    <span className="dim num">{on && length[s.id] ? mmss(length[s.id]) : ""}</span>
                  </div>
                  <Trash id={s.id} action={deleteSong} what="song" />
                </li>
              );
            })}
          </ul>
        ) : <Empty>No songs yet. The deck stays silent until you add one.</Empty>}
      </Card>
      <Card span={4}><SongUpload playing={playing} /></Card>
    </div>
  );
}

/** Guesses title and artist from a file name like "Smooth Operator - Sade.mp3" (either half may be missing). */
function guess(name: string) {
  const [title = "", artist = ""] = name.replace(/\.mp3$/i, "").split(/\s+-\s+/);
  return { title: title.trim(), artist: artist.trim() };
}

/** Takes an mp3 by picker or drop, names it, and uploads it straight to the `music` bucket through a server-signed URL, then adds it to the crate. */
function SongUpload({ playing }: { playing: boolean }) {
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState("");
  const [artist, setArtist] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  const upload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file || !title.trim()) return;
    setBusy(true); setMsg("Uploading…");
    try {
      const { path, token } = await songUploadUrl();
      const { supabase } = await import("@/lib/supabase-browser");
      const { error } = await supabase.storage.from("music").uploadToSignedUrl(path, token, file, { contentType: "audio/mpeg" });
      if (error) throw new Error(error.message);
      await addSong({ path, title, artist });
      setFile(null); setTitle(""); setArtist(""); setMsg("Added.");
      (e.target as HTMLFormElement).reset();
      router.refresh();
    } catch (err) {
      setMsg(err instanceof Error ? err.message : "Upload failed.");
    } finally {
      setBusy(false);
    }
  };

  /** Takes the chosen file and fills both names in from it. */
  const pick = (f: File | null) => {
    if (f && !/\.mp3$/i.test(f.name) && f.type !== "audio/mpeg") { setMsg("That is not an mp3."); return; }
    setFile(f); setMsg("");
    if (f) { const g = guess(f.name); setTitle(g.title); setArtist(g.artist); }
  };
  const [over, setOver] = useState(false);

  return (
    <form className="stack" onSubmit={upload}>
      <label className={`drop${over ? " on" : ""}`} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); pick(e.dataTransfer.files[0] ?? null); }}>
        <Meter on={playing} />
        <span>{file ? file.name : "Drop an mp3 or choose a file"}</span>
        <input type="file" className="sr" accept="audio/mpeg,.mp3" aria-label="MP3 file" onChange={(e) => pick(e.target.files?.[0] ?? null)} />
      </label>
      {file ? <>
        <input className="field" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Title" aria-label="Title" required maxLength={120} />
        <input className="field" value={artist} onChange={(e) => setArtist(e.target.value)} placeholder="Artist" aria-label="Artist" maxLength={120} />
        <button type="submit" className="btn pri" disabled={busy}><Ico name="music" />{busy ? "Uploading…" : "Add to the deck"}</button>
      </> : <p className="dim sm">Name files “Title - Artist” and both fields fill in.</p>}
      <p className="mut sm" role="status">{msg}</p>
    </form>
  );
}
