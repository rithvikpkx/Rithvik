/** Turns Wingsuit's step results (written for the model) into a line for the visitor: "Opened the resume. Set "Volume" to
 *  30%." Pure (no "@/" imports) so node:test can load it. */
const PAST: [RegExp, string][] = [
  [/^Open /, "Opened "], [/^Close /, "Closed "], [/^Go to /, "Went to "], [/^Play /, "Opened "], [/^Switch to /, "Switched to "], [/^Draft email$/, "Opened an email draft"], [/^Arrange /, "Move "],
];
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const past = (s: string) => { for (const [re, to] of PAST) if (re.test(s)) return s.replace(re, to); return s; };
const end = (s: string) => (/[.!?]$/.test(s) ? s : `${s}.`);

/** One result line in the visitor's words, or "" for lines that aren't for them. */
function line(l: string): string {
  if (!l.trim() || l.startsWith("On screen now")) return "";
  const page = l.match(/^Done, and checked on the visitor's page: (.*?)\. Say so/); // the agent's own tools
  if (page) return end(cap(past(page[1])));
  const failed = l.match(/^Rejected: "(.*?)" did not happen \((.*?)\)/);
  if (failed) return `I couldn't ${failed[1].charAt(0).toLowerCase()}${failed[1].slice(1)}: ${failed[2]}.`;
  const theirs = l.match(/^Waiting for the visitor: "(.*?)" is theirs to (press|fill in)/);
  if (theirs) return theirs[2] === "press" ? `Over to you: press "${theirs[1]}" when you're ready.` : `Over to you: fill in "${theirs[1]}" and I'll carry on.`;
  if (l.startsWith("Nothing to change: ")) return end(l.slice(19).replace(/ Tell the visitor\.$/, ""));
  if (l.startsWith("Rejected: ")) return end(`I couldn't do that: ${l.slice(10)}`);
  return end(cap(l.replace(/^Done: /, "")));
}
export const sayOutcome = (text: string): string => text.split("\n").map(line).filter((l, i, all) => l && all.findIndex((x) => x.toLowerCase() === l.toLowerCase()) === i).join(" ") || "Done.";
