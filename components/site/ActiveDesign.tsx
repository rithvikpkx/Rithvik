"use client";
import { htmlAttrsFor } from "@/lib/designs/registry";
import { loadedDesign, useDesign } from "./DesignProvider";
import { useSite } from "./SiteProvider";
import Boundary from "./overlays/Boundary";

/** Renders the active design. The server-rendered one arrives as `children` (so first paint is the
 *  right site); any other was loaded by setDesign before it became current. A look switched to that throws shows the
 *  server-rendered one while the page switches back to it, instead of blanking the site. */
export default function ActiveDesign({ initial, children }: { initial: string; children: React.ReactNode }) {
  const { current, setDesign } = useDesign();
  const { content, toast } = useSite();
  const layoutId = htmlAttrsFor(current).design;
  if (layoutId === htmlAttrsFor(initial).design) return children;
  const Design = loadedDesign(layoutId);
  if (!Design) return children;
  return (
    <Boundary key={layoutId} name={`design:${layoutId}`} fallback={children}
      onError={() => { toast("That look hit an error, so the page went back to the one it opened with."); setDesign(initial); }}>
      {/* eslint-disable-next-line react-hooks/static-components -- module-cached, identity is stable per id */}
      <Design content={content} />
    </Boundary>
  );
}
