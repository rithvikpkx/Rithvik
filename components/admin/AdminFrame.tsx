/** The dashboard chrome: a sidebar with the views, the alerts and the brief (a bottom bar on phones). Alerts and the brief
 *  are drawers of the overview, opened by its #hash, so they work as plain links from every page. */
import "./admin.css";
import type { ReactNode } from "react";
import Mark from "@/components/site/mark/Mark";
import { Wave } from "./Px";
import { Ico } from "./ui";

export type Tab = "overview" | "visitors" | "chats" | "music" | "handbook" | "ideas";
const TABS: [Tab, string, string, string][] = [["overview", "Overview", "overview", ""], ["visitors", "Visitors", "people", "/visitors"], ["chats", "Chats", "chat", "/chats"], ["music", "Music", "music", "/music"], ["handbook", "Handbook", "book", "/handbook"], ["ideas", "Ideas", "bulb", "/ideas"]];

export default function AdminFrame({ tab, base = "/admin", alerts, children }: { tab: Tab; base?: string; /** known on the overview only */ alerts?: number; children: ReactNode }) {
  const views = <>
    {TABS.map(([id, label, icon, path]) => <a key={id} href={`${base}${path}`} aria-current={tab === id ? "page" : undefined}><Ico name={icon} /><span>{label}</span></a>)}
    <a href="/status"><Ico name="pulse" /><span>Status</span></a>
  </>;
  // on the overview a bare hash keeps the chosen period; elsewhere it is a link to the overview
  const drawer = (k: string) => `${tab === "overview" ? "" : base}#${k}`;
  return (
    <div className="dash shell">
      <aside className="side">
        <a className="brand" href={base} aria-label="Dashboard home"><span><Mark kind="solid" blink label="" /></span>rithvik.ai</a>
        <nav aria-label="Dashboard">
          {views}
          <a href={drawer("attention")}><Ico name="bell" /><span>Alerts</span>{!!alerts && <b className="badge">{alerts}</b>}</a>
        </nav>
        <div className="brief">
          <Wave />
          <b>Brief</b>
          <p>The numbers in a few sentences.</p>
          <a className="btn pri" href={drawer("brief")}>Write it</a>
        </div>
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- "/" is another root layout: a full page load */}
        <a className="site" href="/">Back to the site ↗</a>
      </aside>
      <main className="main">{children}</main>
      <nav className="tabs" aria-label="Dashboard">{views}</nav>
    </div>
  );
}
