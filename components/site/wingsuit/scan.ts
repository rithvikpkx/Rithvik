import { nameAll, sceneText, type Control, type Role, type Seen } from "@/lib/wingsuit/map";

/** The DOM side of Wingsuit's map: reads the page's own roles, labels and states (what a screen reader would use) each
 *  time it is needed, so a control added or renamed later needs nothing here. A scan of the whole site takes a few ms. */

const CONTROLS = 'a[href], button, input:not([type="hidden"]), textarea, select, summary, [role="button"], [role="switch"], [role="slider"], [role="tab"], [role="radio"], [role="option"], [role="checkbox"]';
/** Never RAG's to touch: its own panel, sign-in and editing, anything marked off, and what assistive tech can't reach. */
const OFF = '.agent, .ws-note, .ws-back, .tour-hud, .login-panel-backdrop, .admin-bar, .ctx-launcher, .ew-form, .inline-edit-tag, [data-wing="off"], [aria-hidden="true"], [inert]';
const ROLES: Record<string, Role> = { switch: "switch", checkbox: "switch", slider: "slider", tab: "tab", radio: "option", option: "option", button: "button", link: "link" };

const text = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, " ").trim();
/** An element's words, with a space between separate pieces ("01" + "What kind…"), hidden ones left out. */
function words(el: Element | null, max = 400): string {
  if (!el) return "";
  const walk = el.ownerDocument.createTreeWalker(el, NodeFilter.SHOW_TEXT), out: string[] = [];
  for (let n = walk.nextNode(), len = 0; n && len < max; n = walk.nextNode()) { const p = n.parentElement; if (p?.closest('script, style, [aria-hidden="true"], [inert]')) continue; const t = text(n.textContent); if (t) { out.push(t); len += t.length; } }
  return out.join(" ").slice(0, max);
}
const visible = (el: Element) => el.checkVisibility({ visibilityProperty: true });

function roleOf(el: Element): Role {
  const r = ROLES[el.getAttribute("role") ?? ""];
  if (r) return r;
  if (el instanceof HTMLAnchorElement) return "link";
  if (el instanceof HTMLInputElement) return el.type === "range" ? "slider" : el.type === "checkbox" ? "switch" : el.type === "radio" ? "option" : /^(button|submit|reset)$/.test(el.type) ? "button" : "field";
  return el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement ? "field" : "button";
}
/** What it is called: its own label, else its heading (a card that is one big link), else its words. */
function labelOf(el: Element): string {
  const by = el.getAttribute("aria-labelledby")?.split(/\s+/).map((id) => document.getElementById(id)?.textContent).join(" ");
  const own = text(el.getAttribute("aria-label")) || text(by) || text((el as HTMLInputElement).labels?.[0]?.textContent) || words(el.querySelector("h1, h2, h3, h4, b, strong"), 80) || words(el, 80);
  return (own || text(el.getAttribute("placeholder")) || text(el.getAttribute("title")) || text(el.querySelector("img[alt]")?.getAttribute("alt"))).slice(0, 80);
}
const areaOf = (el: Element) => el.closest<HTMLElement>("[data-win]")?.dataset.win ?? el.closest("section[id]")?.id ?? (el.closest(".theme-dial-aside") ? "look-picker" : el.closest("footer") ? "footer" : el.closest("header, nav") ? "header" : "page");
function stateOf(el: Element, role: Role): string | undefined {
  const is = (a: string) => el.getAttribute(a);
  if (role === "slider") {
    const [v, lo, hi] = el instanceof HTMLInputElement ? [+el.value, +(el.min || 0), +(el.max || 100)] : [Number(is("aria-valuenow")), Number(is("aria-valuemin") ?? 0), Number(is("aria-valuemax") ?? 100)];
    return hi > lo && Number.isFinite(v) ? `${Math.round(((v - lo) / (hi - lo)) * 100)}%` : undefined;
  }
  // a field's words are the visitor's own: only whether there are any
  if (role === "field") return (el as HTMLInputElement).value ? "filled" : "empty";
  if (role === "switch") return (is("aria-checked") ?? String((el as HTMLInputElement).checked)) === "true" ? "on" : "off";
  if (is("aria-selected") === "true" || is("aria-checked") === "true" || (is("aria-current") && is("aria-current") !== "false")) return "selected";
  if (is("aria-expanded")) return is("aria-expanded") === "true" ? "open" : "closed";
  return is("aria-pressed") ? (is("aria-pressed") === "true" ? "on" : "off") : undefined;
}
/** What only the visitor may press: a form's submit (it sends something) unless marked free, a file or password field, the
 *  owner's sign-in, and a link that would leave this page. `data-wing="ask"` marks any other control. */
function theirs(el: Element): boolean {
  if (el.closest('[data-wing="ask"]')) return true;
  if (el.closest('[data-wing="free"]')) return false;
  if (el instanceof HTMLInputElement && /^(file|password|submit)$/.test(el.type)) return true;
  if (el instanceof HTMLButtonElement) return (el.type === "submit" && !!el.form) || /sign-?in|log ?in/i.test(el.getAttribute("aria-label") ?? "");
  if (el instanceof HTMLAnchorElement) return leaves(el);
  return false;
}
/** A link whose click the site doesn't handle itself: another page, another site, or a download. */
const leaves = (a: HTMLAnchorElement) => !(a.matches("[data-case], [data-compose], [data-resume], [data-play], [data-agent], [data-copy], [data-theme-go]") || (a.pathname === location.pathname && a.origin === location.origin && !!a.hash));

let found = new Map<string, Element>();
/** Every control a visitor could use right now, in page order with the open windows first. */
export function scan(): Control[] {
  const els = [...document.querySelectorAll(CONTROLS)].filter((el) => !el.closest(OFF) && visible(el));
  els.sort((a, b) => Number(!!b.closest("[data-win]")) - Number(!!a.closest("[data-win]"))); // stable: page order within each
  const rows = els.map((el) => { const role = roleOf(el), state = stateOf(el, role), t = theirs(el), dead = (el as HTMLButtonElement).disabled; return { area: areaOf(el), role, label: labelOf(el), ...(dead ? { state: "disabled" } : state ? { state } : {}), ...(t ? { theirs: true } : {}) }; });
  const named = nameAll(rows);
  found = new Map(named.map((c, i) => [c.ref, els[i]]));
  return named;
}
/** The control a step names, found again if the page redrew it since. */
export function resolve(ref: string): { el: Element; c: Control } | null {
  const cs = scan(), c = cs.find((x) => x.ref === ref), el = found.get(ref);
  return c && el ? { el, c } : null;
}

/** What a control says and is set to right now, whatever it has been renamed to since ("Play" became "Pause"). */
export const readOf = (el: Element) => ({ label: labelOf(el), state: stateOf(el, roleOf(el)) });
/** Every control that is the chosen one of its group (a tab, an option). */
export const chosen = (): Element[] => { const cs = scan(); return cs.flatMap((c) => (c.state === "selected" ? [found.get(c.ref)!] : [])); };

/** Whether a look switch is sweeping over the page: until it is over every point on screen answers <html>, so nothing
 *  can be said about what covers what. */
export const sweeping = (): boolean => /\bvt-(?:reveal|fade)\b/.test(document.documentElement.className); // DesignProvider's, while it runs
/** Waits (at most 2 s) for that to end. */
export async function swept() { for (let i = 0; i < 40 && sweeping(); i++) await new Promise((r) => setTimeout(r, 50)); }

const GRID = [0.1, 0.3, 0.5, 0.7, 0.9];
/** How much of `el` the visitor can really see: a grid of points, each asked which element is on top there. */
export function share(el: Element): number {
  const r = el.getBoundingClientRect();
  let n = 0;
  for (const fx of GRID) for (const fy of GRID) { const hit = document.elementFromPoint(r.left + r.width * fx, r.top + r.height * fy); if (hit && el.contains(hit)) n++; }
  return n / (GRID.length * GRID.length);
}
/** The open windows, front first, with how much of each can be seen. */
export function windows(): (Seen & { el: HTMLElement })[] {
  const z = (e: HTMLElement) => Number(getComputedStyle(e).zIndex) || 0;
  return [...document.querySelectorAll<HTMLElement>("[data-win]")].filter((w) => w.dataset.open !== "false" && visible(w)).sort((a, b) => z(b) - z(a)).map((el) => ({ name: el.dataset.win!, share: share(el), el }));
}
export const scene = () => sceneText(windows());

/** The words a visitor could read now, for a request to highlight some: the open windows (the resume's own page
 *  included), then the page. Capped. */
export function pageWords(max = 9000): string {
  const parts: string[] = [];
  for (const w of windows()) if (w.name !== "chat") {
    const f = w.el.querySelector("iframe");
    let inner = "";
    try { inner = f ? words(f.contentDocument?.body ?? null, 7000) : ""; } catch { /* another origin */ }
    parts.push(`[${w.name}] ${inner || words(w.el, 3000)}`);
  }
  document.querySelectorAll("section[id]").forEach((s) => { if (visible(s) && !s.closest(".agent, [data-win]")) parts.push(`[${s.id}] ${words(s, 2500)}`); });
  return parts.join("\n").slice(0, max);
}

/** The words on screen that match `quote` (case and spacing aside): the open windows first, then the page, then the
 *  resume's own page. Null when it isn't there. */
export function findText(quote: string): Range | null {
  const want = quote.replace(/\s+/g, " ").trim().toLowerCase();
  if (want.length < 3) return null;
  const roots: Element[] = [...windows().filter((w) => w.name !== "chat").map((w) => w.el), document.querySelector(".stage, main") ?? document.body];
  document.querySelectorAll("iframe").forEach((f) => { try { if (visible(f) && f.contentDocument?.body) roots.unshift(f.contentDocument.body); } catch { /* another origin */ } });
  for (const root of roots) {
    const doc = root.ownerDocument, walk = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let all = "";
    const at: [Text, number][] = []; // each kept character's node and offset
    for (let n = walk.nextNode() as Text | null; n; n = walk.nextNode() as Text | null) {
      const p = n.parentElement;
      if (!p || p.closest("script, style, .agent, [aria-hidden='true']") || !visible(p)) continue;
      if (all && !all.endsWith(" ")) { all += " "; at.push([n, 0]); } // two elements never run together
      for (let i = 0; i < n.data.length; i++) {
        const c = /\s/.test(n.data[i]) ? " " : n.data[i].toLowerCase();
        if (c === " " && (!all || all.endsWith(" "))) continue;
        all += c[0]; at.push([n, i]);
      }
    }
    // words split over elements ("built <b>a</b> console") gain a space each way, so spaces are optional in the match
    const re = new RegExp(want.split(" ").map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("\\s*")), m = re.exec(all);
    if (!m) continue;
    const r = doc.createRange(), a = at[m.index], b = at[m.index + m[0].length - 1];
    r.setStart(a[0], a[1]); r.setEnd(b[0], b[1] + 1);
    return r;
  }
  return null;
}
