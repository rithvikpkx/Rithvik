/** Inline Markdown for agent answers (code, links, bold, italic), as plain tokens so the rules are testable;
 *  components/SimpleMarkdown.tsx turns them into React elements. Pure. */

export type InlineToken =
  | { t: "text"; v: string }
  | { t: "code"; v: string }
  /** `href` is the raw target: the renderer decides whether it is safe to link. */
  | { t: "link"; v: string; href: string }
  | { t: "strong"; v: string }
  | { t: "em"; v: string };

/** code | link | bold | *em* | _em_. Emphasis needs word boundaries, so snake_case names, URLs with underscores and
 *  "5 * 3" stay plain: the opening mark must follow a non-word character (captured, since lookbehind breaks older
 *  Safari) and touch the text, the closing one must touch the text and not run into a word. */
const INLINE = /(`[^`]+`)|(\[[^\]]+\]\([^)]+\))|(\*\*[^*]+\*\*)|(^|[^\w*])(\*(?![\s*])[^*\n]*?[^\s*]\*)(?![\w*])|(^|[^\w])(_(?![\s_])[^_\n]*?[^\s_]_)(?!\w)/;

/** Splits one line into inline tokens, in order. */
export function inlineTokens(text: string): InlineToken[] {
  const out: InlineToken[] = [];
  let rest = text;
  while (rest) {
    const m = INLINE.exec(rest);
    if (!m) { out.push({ t: "text", v: rest }); break; }
    const pre = m[4] ?? m[6] ?? ""; // the boundary character before an emphasis mark stays text
    const token = m[1] ?? m[2] ?? m[3] ?? m[5] ?? m[7];
    const start = m.index + pre.length;
    if (start > 0) out.push({ t: "text", v: rest.slice(0, start) });
    if (m[1]) out.push({ t: "code", v: token.slice(1, -1) });
    else if (m[2]) {
      const l = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(token)!;
      out.push({ t: "link", v: l[1], href: l[2] });
    } else if (m[3]) out.push({ t: "strong", v: token.slice(2, -2) });
    else out.push({ t: "em", v: token.slice(1, -1) });
    rest = rest.slice(start + token.length);
  }
  return out;
}
