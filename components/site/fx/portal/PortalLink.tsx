"use client";
import type { MouseEvent, ReactNode } from "react";
import { openPortal, prefetch, type PortalInfo } from "./portal";
import "./portal.css";

const HREF = "/recruiter";

/** The hero's Recruiter mode link. Still a plain link (it works with no JS, and a modifier-click, middle-click or
 *  "open in new tab" behave as usual); a plain click plays the Portal trip first, then navigates. Lite, reduced
 *  motion and a look's `--fx-portal: off` skip straight to the load. */
export default function PortalLink({ info, className, title, children }: { info: PortalInfo; className: string; title: string; children: ReactNode }) {
  /** Takes over only a plain, unmodified primary click on the same tab. */
  const onClick = (e: MouseEvent<HTMLAnchorElement>) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    if (openPortal(e.currentTarget, HREF, info)) e.preventDefault();
  };
  const warm = () => prefetch(HREF);
  return (
    <a className={className} href={HREF} title={title} onClick={onClick} onPointerEnter={warm} onFocus={warm}>
      {children}
    </a>
  );
}
