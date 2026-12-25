"use client";
import dynamic from "next/dynamic";
import { useCallback, useEffect } from "react";
import { useSite, type LayerKind } from "../SiteProvider";
import Boundary from "./Boundary";

// Each layer is its own lazy chunk; nothing loads until it is first opened.
const CaseSheet = dynamic(() => import("./CaseSheet"), { ssr: false });
const ComposerWindow = dynamic(() => import("./ComposerWindow"), { ssr: false });
const ResumeWindow = dynamic(() => import("./ResumeWindow"), { ssr: false });
const PlayWindow = dynamic(() => import("./PlayWindow"), { ssr: false });
const CodeWindow = dynamic(() => import("./CodeWindow"), { ssr: false });
const AgentDock = dynamic(() => import("./AgentDock"), { ssr: false });
const Toasts = dynamic(() => import("./Toasts"), { ssr: false });

/** Renders every open layer plus the toast stack; the windows float over the page together. The agent dock is
 *  always present (it is the bottom-centre prompt); it expands when the agent layer is open. A key per opening
 *  remounts a window when it is opened again with new content (another project, a new draft). Each layer sits in its
 *  own error boundary, so a failing window closes with a toast and the page stays up.
 *  `resumeAnchor`: a page that shows the resume inline (/recruiter) scrolls to that id instead of opening the window. */
export default function Overlays({ resumeAnchor }: { resumeAnchor?: string }) {
  const { layers: l, close, toast } = useSite();
  /** A layer threw: close it and say so, rather than leave a blank window. */
  const failed = useCallback((kind: LayerKind) => { close(kind); toast("That window hit an error and was closed."); }, [close, toast]);

  // Inline resume: "Open resume" (agent button, /resume, data-resume) jumps to the section and drops the layer again.
  const wantResume = !!(resumeAnchor && l.resume && !l.resume.window); // a walk asks for the window itself
  useEffect(() => {
    if (!wantResume) return;
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    document.getElementById(resumeAnchor!)?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
    close("resume");
  }, [wantResume, resumeAnchor, close]);

  return (
    <>
      {l.case && <Boundary name="case" onError={() => failed("case")}><CaseSheet slug={l.case.slug} /></Boundary>}{/* no key: Next swaps the project in the same window */}
      {l.composer && (
        <Boundary key={`${l.composer.subject}\u0000${l.composer.body ?? ""}`} name="composer" onError={() => failed("composer")}>
          <ComposerWindow subject={l.composer.subject} body={l.composer.body} agentSessionId={l.composer.meta?.agentSessionId} />
        </Boundary>
      )}
      {l.resume && (!resumeAnchor || l.resume.window) && <Boundary name="resume" onError={() => failed("resume")}><ResumeWindow /></Boundary>}
      {l.play && <Boundary key={l.play.id ?? ""} name="play" onError={() => failed("play")}><PlayWindow initialId={l.play.id} /></Boundary>}
      {l.code && <Boundary name="code" onError={() => failed("code")}><CodeWindow walk={l.code.walk} /></Boundary>}{/* no key: a new walk swaps the file in the same window */}
      <Boundary name="agent"><AgentDock /></Boundary>
      <Boundary name="toasts"><Toasts /></Boundary>
    </>
  );
}
