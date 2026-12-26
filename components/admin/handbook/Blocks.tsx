/** A handbook document as React elements (never innerHTML). Elements that are read aloud carry `data-at`, the passage ids
 *  from lib/handbook passages(), so the player can mark what it is reading. */
import { Fragment, type ReactNode } from "react";
import { TASK, blocks, docLink, inline, plain, slug, type Block, type Doc, type Entry, type Inline, type Section } from "@/lib/handbook";
import { Ico } from "../ui";

const REPO = "https://github.com/rithvikpkx/Rithvik/blob/main/";
/** What links need: where the handbook lives, and each document's short name. */
export type Links = { base: string; names: Record<string, string> };

function Text({ of, links }: { of: Inline[]; links: Links }): ReactNode {
  return of.map((x, i) => {
    if (x.t === "text") return x.s;
    if (x.t === "code") return <code key={i}>{x.s}</code>;
    const kids = <Text of={x.kids} links={links} />;
    if (x.t === "b") return <strong key={i}>{kids}</strong>;
    if (x.t === "i") return <em key={i}>{kids}</em>;
    const id = docLink(x.href), named = x.kids.length === 1 && x.kids[0].t === "text" && x.kids[0].s === x.href; // "[data.md](data.md)" shows the document's name
    if (id && links.names[id]) return <a key={i} href={`${links.base}/handbook/${id}`}>{named ? links.names[id] : kids}</a>;
    return /^https?:\/\//.test(x.href) ? <a key={i} href={x.href}>{kids}</a> : <Fragment key={i}>{kids}</Fragment>;
  });
}
/** One line of Markdown. */
export const Line = ({ children, links }: { children: string; links: Links }) => <Text of={inline(children)} links={links} />;

/** A text diagram: its lines and arrows recede, words in capitals step forward. Arrowheads are held to one character's
 *  width, since the dashboard's font has none and a borrowed glyph would push the drawing out of line. */
function Figure({ text, at }: { text: string; at: string }) {
  const parts = text.split(/([▲▼►◄]|[│─┌┐└┘├┤┬┴┼═║╔╗╚╝]+|(?<!\w)[A-Z][A-Z0-9'?.+-]{2,}(?: [A-Z][A-Z0-9'?+-]+)*)/);
  return <div className="hb-fig" data-at={at} tabIndex={0} role="group" aria-label="Diagram"><pre>{parts.map((s, i) => (i % 2 === 0 ? s : /^[A-Z]/.test(s) ? <em key={i}>{s}</em> : <i key={i} className={/[▲-◄]/.test(s) ? "tip" : undefined}>{s}</i>))}</pre></div>;
}

/** A table; on phones each row stacks, its cells labelled. In a file list, paths link to the public repo. */
function Table({ b, at, links, files }: { b: Extract<Block, { t: "table" }>; at: string; links: Links; files: boolean }) {
  const path = (c: string) => (files ? /^`([\w().[\]/-]+\.\w+)`$/.exec(c)?.[1] : undefined);
  return (
    <div className="hb-table"><table>
      {b.head.some(Boolean) && <thead><tr>{b.head.map((h, i) => <th key={i} scope="col"><Line links={links}>{h}</Line></th>)}</tr></thead>}
      <tbody>{b.rows.map((r, k) => <tr key={k} data-at={`${at}.${k}`}>{r.map((c, i) => {
        const p = i ? undefined : path(c);
        return <td key={i} data-l={plain(b.head[i] ?? "") || undefined}>{p ? <a href={REPO + p.split("/").map(encodeURIComponent).join("/")}><code>{p}</code></a> : <Line links={links}>{c}</Line>}</td>;
      })}</tr>)}</tbody>
    </table></div>
  );
}

function One({ b, at, links, files, sec }: { b: Block | Entry; at: string; links: Links; files: boolean; sec: Section }): ReactNode {
  switch (b.t) {
    case "entry": {
      const body = b.body.map((x, i) => <One key={i} b={x} at={`${at}.${i}`} links={links} files={files} sec={sec} />);
      return sec.kind === "questions"
        ? <details className="hb-q"><summary data-at={at}><span><Line links={links}>{b.title}</Line></span></summary><div>{body}</div></details>
        : <div className="hb-bug"><i className="sq" aria-hidden="true" /><div><p data-at={at}><strong><Line links={links}>{b.title}</Line></strong></p>{body}</div></div>;
    }
    case "h": {
      const m = /^(.*?)(?: \((built|planned)\))?$/.exec(b.text)!;
      return <h3 id={`${sec.id}--${slug(plain(b.text))}`} data-at={at}><Line links={links}>{m[1]}</Line>{m[2] && <span className="chip row"><i className="sq" style={{ background: m[2] === "built" ? "var(--lime)" : "#45454d" }} />{m[2] === "built" ? "Built" : "Planned"}</span>}</h3>;
    }
    case "fig": return <Figure text={b.text} at={at} />;
    case "table": return <Table b={b} at={at} links={links} files={files} />;
    case "quote": return <blockquote className="hb-say" data-at={at}><header><Ico name="say" />Say it aloud</header>{b.text.split(/\n\s*\n/).map((p, i) => <p key={i}><Line links={links}>{p}</Line></p>)}</blockquote>;
    case "p": return <p data-at={at}><Line links={links}>{b.text}</Line></p>;
    default: {
      const items = b.items.map((x, k) => { const box = TASK.exec(x); return <li key={k} data-at={`${at}.${k}`} className={box ? (box[1] === " " ? "todo" : "done") : undefined}><Line links={links}>{x.replace(TASK, "")}</Line></li>; });
      return b.t === "ul" ? <ul className="md">{items}</ul> : <ol className="md" style={{ counterReset: `n ${b.from - 1}` }}>{items}</ol>;
    }
  }
}

const NOTES: Section = { id: "", title: "", kind: "body", items: [], text: "", words: 0 };
/** A short piece of Markdown with no sections of its own, such as an idea's notes. `id` keeps its headings' ids apart. */
export const Notes = ({ md, links, id }: { md: string; links: Links; id: string }) =>
  <div className="hb-body notes">{blocks(md).map((b, i) => <One key={i} b={b.t === "quote" ? { t: "p", text: b.text } : b} at={`${id}.${i}`} links={links} files={false} sec={{ ...NOTES, id }} />)}</div>;

/** The whole document, a section at a time. `aside` puts something at the right of a section's title. */
export function Body({ doc, links, aside }: { doc: Doc; links: Links; aside?: (s: Section) => ReactNode }) {
  return doc.sections.map((s) => (
    <section key={s.id} id={s.id} data-sec={s.id} className={s.kind === "lead" ? "hb-lead" : undefined}>
      {s.title && <h2><span data-at={s.id}><Line links={links}>{s.title}</Line></span>{aside?.(s)}</h2>}
      {/* files on a branch that isn't merged yet would be dead links */}
      {s.items.map((b, i) => <One key={i} b={b} at={`${s.id}.${i}`} links={links} files={s.kind === "files" && !doc.planned} sec={s} />)}
    </section>
  ));
}
