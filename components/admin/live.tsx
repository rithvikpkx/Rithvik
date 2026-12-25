"use client";
/** The dashboard's small client islands: the self-refreshing status line, keyboard list navigation, and remote logos with
 *  a fallback. */
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { calm } from "./Px";
import { Sq } from "./ui";

/** The line under a page title: a square, what is going on, and how fresh it is. Every `every` seconds the server data is
 *  fetched again unless the tab is hidden or the owner is typing. `at` is the server's stamp, which resets the count. */
export function Live({ at, tone = "6", every = 60, children }: { at: number; tone?: string; every?: number; children: ReactNode }) {
  const router = useRouter();
  const [age, setAge] = useState(0);
  useEffect(() => {
    const born = Date.now(); // this browser's clock, so a skewed one never shows a negative age
    const reset = setTimeout(() => setAge(0), 0);
    const tick = setInterval(() => setAge(Math.round((Date.now() - born) / 1000)), 1000);
    return () => { clearTimeout(reset); clearInterval(tick); };
  }, [at]);
  useEffect(() => {
    const r = setInterval(() => {
      if (document.visibilityState !== "visible" || /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName ?? "")) return;
      router.refresh();
    }, every * 1000);
    return () => clearInterval(r);
  }, [router, every]);
  return <p className="st"><Sq t={tone} />{children} · updated {age < 60 ? `${age}s` : `${Math.floor(age / 60)}m`} ago</p>;
}

/** Wraps a list: j/k or the arrow keys move focus between its rows (`a[data-row]`), Enter opens (native link),
 *  and "/" focuses the page's search box. Keys are ignored while typing in a field. */
export function KeyNav({ children, className }: { children: ReactNode; className?: string }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (e.metaKey || e.ctrlKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) return;
      if (e.key === "/") { const s = document.querySelector<HTMLInputElement>(".dash input[type=search]"); if (s) { e.preventDefault(); s.focus(); } return; }
      const dir = e.key === "j" || e.key === "ArrowDown" ? 1 : e.key === "k" || e.key === "ArrowUp" ? -1 : 0;
      if (!dir || !box.current) return;
      const rows = [...box.current.querySelectorAll<HTMLAnchorElement>("a[data-row]")];
      if (!rows.length) return;
      e.preventDefault();
      const i = rows.indexOf(document.activeElement as HTMLAnchorElement);
      const next = rows[i < 0 ? (dir > 0 ? 0 : rows.length - 1) : Math.min(rows.length - 1, Math.max(0, i + dir))];
      next.focus();
      next.scrollIntoView({ block: "nearest", behavior: calm() ? "auto" : "smooth" });
    };
    document.addEventListener("keydown", on);
    return () => document.removeEventListener("keydown", on);
  }, []);
  return <div ref={box} className={className}>{children}</div>;
}

const HOST = /^[a-z0-9.-]+\.[a-z]{2,}$/i;

/** A site's favicon (DuckDuckGo's icon service) for a hostname, falling back to `fallback` when the host is not a
 *  plain domain or the icon fails to load. */
export function Logo({ host, fallback, size = 16 }: { host: string | null | undefined; fallback: ReactNode; size?: number }) {
  const [bad, setBad] = useState(false);
  const h = (host ?? "").replace(/^www\./, "").toLowerCase();
  if (bad || !HOST.test(h)) return <>{fallback}</>;
  return (
    // eslint-disable-next-line @next/next/no-img-element -- a 16px remote favicon; next/image would proxy it for nothing
    <img className="logo" src={`https://icons.duckduckgo.com/ip3/${h}.ico`} width={size} height={size} alt="" loading="lazy" onError={() => setBad(true)} />
  );
}
