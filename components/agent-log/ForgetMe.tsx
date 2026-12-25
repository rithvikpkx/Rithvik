"use client";
import { useState } from "react";

/** The /privacy "Forget me" button: erases this browser's conversation memory and the details it shared with RAG
 *  (POST /api/agent/forget, keyed on the browser's own cookie), then says what happened. */
export default function ForgetMe() {
  const [state, setState] = useState<"idle" | "busy" | "done" | "none" | "error">("idle");
  /** Sends the request once; the button stays disabled after it worked. */
  const run = async () => {
    setState("busy");
    try {
      const r = await fetch("/api/agent/forget", { method: "POST" });
      const j = r.ok ? ((await r.json()) as { forgotten?: boolean }) : null;
      setState(!j ? "error" : j.forgotten ? "done" : "none");
    } catch {
      setState("error");
    }
  };
  const said = { idle: "", busy: "Forgetting…", done: "Done: RAG no longer remembers this browser.", none: "There was nothing to forget on this browser.", error: "That didn't work; try again, or email the address below." }[state];
  return (
    <p>
      <button type="button" onClick={run} disabled={state === "busy" || state === "done"}>Forget me</button>{" "}
      <span className="alog-muted" role="status">{said}</span>
    </p>
  );
}
