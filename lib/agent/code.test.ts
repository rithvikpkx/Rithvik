import { test } from "node:test";
import assert from "node:assert/strict";
import { blockedPath, checkSteps, cleanSteps, fileHref, fileText, langOf, numberLines, okPath, parseWalk, rangeHeader, splitLines, viewEnd, viewWindow, MAX_LINE, MAX_RANGE, VIEW_LINES, type CodeWalk } from "./code.ts";
import { screenCalls, validateToolCall, type Allowed, type ToolCtx } from "./tools.ts";

const file = (n: number, line = (i: number) => `line ${i}`) => Array.from({ length: n }, (_, i) => line(i + 1)).join("\n") + "\n";
const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

test("code: splitLines counts lines as GitHub does", () => {
  assert.deepEqual(splitLines("a\r\nb\n"), ["a", "b"]); // CRLF folded; the final newline ends line 2
  assert.deepEqual(splitLines("a\n\n"), ["a", ""]);     // a real blank last line stays
  assert.deepEqual(splitLines("a"), ["a"]);
  assert.equal(splitLines("x".repeat(MAX_LINE + 50))[0].length, MAX_LINE + 1); // cut, with an ellipsis
});

test("code: numberLines prefixes each line and cuts at a whole line", () => {
  const all = numberLines("def f():\n    return 1\n", 8000);
  assert.equal(all.text, "   1|def f():\n   2|    return 1");
  assert.equal(rangeHeader(all), "lines 1-2 of 2");

  const body = file(640);
  const cut = numberLines(body, 2000);
  assert.ok(cut.text.length <= 2000);
  assert.ok(cut.to < 640 && cut.from === 1 && cut.total === 640);
  assert.equal(cut.text.split("\n").length, cut.to); // every kept line is whole
  assert.equal(cut.text.split("\n").at(-1), `${String(cut.to).padStart(4)}|line ${cut.to}`);
  assert.match(rangeHeader(cut), /^lines 1-\d+ of 640$/);

  // the next part starts where the last one stopped, with the same numbers
  const next = numberLines(body, 2000, cut.to + 1);
  assert.equal(next.from, cut.to + 1);
  assert.ok(next.text.startsWith(`${String(cut.to + 1).padStart(4)}|line ${cut.to + 1}`));

  assert.equal(numberLines("x".repeat(5000), 100).to, 1, "one over-long line still comes back");
  assert.deepEqual(numberLines(body, 2000, 999), { text: "", from: 0, to: 0, total: 640 });
  assert.equal(numberLines("", 100).total, 0);
  // odd start values: NaN and anything below 1 read from the top, Infinity is past the end
  assert.equal(numberLines(body, 2000, NaN).from, 1);
  assert.equal(numberLines(body, 2000, -5).from, 1);
  assert.equal(numberLines(body, 2000, 2.7).from, 2);
  assert.equal(numberLines(body, 2000, Infinity).to, 0);
});

test("code: viewWindow shows a whole small file, and a window around the first step of a long one", () => {
  const small = viewWindow(file(212), 150);
  assert.deepEqual([small.start, small.lines.length, small.total], [1, 212, 212]);

  const long = file(640);
  assert.deepEqual([viewWindow(long).start, viewWindow(long).lines.length], [1, VIEW_LINES]);
  const mid = viewWindow(long, 300);
  assert.equal(mid.start, 241, "pulled back so the window is full to the end");
  assert.equal(viewEnd(mid), 640);
  const early = viewWindow(long, 120);
  assert.equal(early.start, 117, "a few lines of lead above the first step");
  assert.equal(early.lines[0], "line 117");
  assert.equal(viewWindow(long, 9999).start, 1, "a start past the end falls back to the top");

  // the character cap ends the window early, at a whole line
  const wide = viewWindow(file(300, () => "x".repeat(200)));
  assert.ok(wide.lines.length < 300 && wide.lines.length * 201 <= 24_000 + 201);
  // fewer than VIEW_LINES lines but over the character cap: a step near the end must still be in view
  const late = viewWindow(file(300, () => "x".repeat(100)), 280);
  assert.equal(viewEnd(late), 300);
  assert.ok(late.start > 1 && late.start <= 277 && checkSteps([{ from: 280, to: 290, say: "x" }], late));
  assert.ok(late.lines.join("\n").length <= 24_000);
  assert.deepEqual(viewWindow("", 5), { start: 1, lines: [], total: 0 });
  assert.equal(viewWindow(long, NaN).start, 1);
});

test("code: checkSteps keeps every range inside the shown lines", () => {
  const view = viewWindow(file(100));
  const ok = (from: number, to: number) => checkSteps([{ from, to, say: "x" }], view);
  assert.ok(ok(1, 1) && ok(1, MAX_RANGE) && ok(90, 100));
  assert.ok(!ok(0, 3), "below the first line");
  assert.ok(!ok(5, 4), "backwards");
  assert.ok(!ok(95, 101), "past the end");
  assert.ok(!ok(1, MAX_RANGE + 1), "more than a screenful");
  assert.ok(!ok(1.5, 3));
  assert.ok(!checkSteps([], view));
  // a window that starts partway down rejects lines above it
  const mid = viewWindow(file(640), 300);
  assert.ok(checkSteps([{ from: 300, to: 320, say: "x" }], mid));
  assert.ok(!checkSteps([{ from: 10, to: 20, say: "x" }], mid));
});

test("code: cleanSteps rebuilds steps and drops anything malformed", () => {
  assert.deepEqual(cleanSteps([{ from: 3, to: 9, say: "  Sets up the app.  ", extra: 1 }], text), [{ from: 3, to: 9, say: "Sets up the app." }]);
  assert.equal(cleanSteps(Array.from({ length: 9 }, () => ({ from: 1, to: 2, say: "x" })), text)!.length, 6);
  for (const bad of [null, [], "x", [{ from: "3", to: 9, say: "x" }], [{ from: 3, to: 2, say: "x" }], [{ from: 0, to: 2, say: "x" }], [{ from: 1, to: 2, say: "" }], [{ from: 1.5, to: 2, say: "x" }], [null]]) {
    assert.equal(cleanSteps(bad, text), null);
  }
});

test("code: langOf maps extensions and bare names", () => {
  assert.equal(langOf("server/app.py"), "py");
  assert.equal(langOf("src/App.JSX"), "js");
  assert.equal(langOf("lib/agent/tools.ts"), "js");
  assert.equal(langOf("firmware/blink.ino"), "c");
  assert.equal(langOf("Dockerfile"), "sh");
  assert.equal(langOf("supabase/x.sql"), "sql");
  assert.equal(langOf("README.md"), "text");
  assert.equal(langOf("LICENSE"), "text");
});

test("code: blockedPath refuses env files, keys and anything named secret or credential", () => {
  for (const p of [".env", ".env.local", "server/.env.production", "certs/server.pem", "id.key", "config/Secrets.json", "aws/credentials", "src/client_secret.ts", ".ENV"]) {
    assert.ok(blockedPath(p), p);
    assert.ok(!okPath(p), p);
  }
  for (const p of ["app.py", "src/env.ts", "docs/keyboard.md", "lib/keys.ts", "environment.yml", "ssh/id_rsa.pub", "npmrc.md"]) assert.ok(!blockedPath(p), p);
  // keystores, SSH private keys and credential dotfiles; case, trailing slashes and padding change nothing
  for (const p of ["certs/server.pem/", "a/b.KEY ", "android/release.jks", "cert.p12", "ssh/id_ed25519", ".npmrc", "home/.netrc", "x/.Env "]) assert.ok(blockedPath(p), p);
  assert.ok(okPath("src/pages/Home page.jsx"));
  for (const p of ["../etc/passwd", "a/../../b", "a?b", "a#L1", "x".repeat(201), "", "a%2e%2e/b", "a\\..\\b"]) assert.ok(!okPath(p), p);
  // every segment must be a real name: GitHub could normalise these to a path that was never checked
  for (const p of ["certs/", "a//b", "./x.py", "a/./b", "a/ x.py", "a/x.py ", " a/x.py"]) assert.ok(!okPath(p), p);
});

test("code: fileText decodes a contents reply and refuses folders, links, big and binary files", () => {
  const b64 = (s: string) => Buffer.from(s, "utf8").toString("base64").replace(/(.{60})/g, "$1\n"); // GitHub wraps at 60
  const reply = (body: string, extra: Record<string, unknown> = {}) => ({ type: "file", path: "src/app.py", encoding: "base64", size: Buffer.byteLength(body), content: b64(body), ...extra });
  const text = "def f():\n    return \"héllo ✓\"\n".repeat(20);
  assert.deepEqual(fileText(reply(text), "src/app.py", 200_000), { ok: true, body: text });
  const why = (raw: unknown) => { const r = fileText(raw, "src/app.py", 200_000); return r.ok ? "ok" : r.why; };
  assert.equal(why([{ type: "file", path: "src/app.py" }]), "not a file", "a folder lists as an array");
  assert.equal(why(reply(text, { type: "symlink", target: "../.env" })), "not a file");
  assert.equal(why(reply(text, { type: "submodule" })), "not a file");
  assert.equal(why(reply(text, { path: ".env" })), "elsewhere", "a link GitHub resolved to another file");
  assert.equal(why(reply(text, { size: 200_001 })), "too large", "GitHub's byte count decides, before decoding");
  assert.equal(why(reply("", { size: 5_000_000, encoding: "none", content: "" })), "too large");
  assert.equal(why(reply("PNG\u0000\u0001")), "binary");
  assert.equal(why(reply(text, { content: "%%%" })), "not a file");
  assert.equal(why(null), "not a file");
});

const WALK: CodeWalk = {
  repo: "BoilerFrame", path: "server/app.py", lang: "py", start: 1, total: 3, lines: ["import os", "", "app = make()"],
  steps: [{ from: 1, to: 1, say: "It starts by loading the environment." }, { from: 3, to: 3, say: "Then the app is built." }],
  href: "https://github.com/rithvikpkx/BoilerFrame/blob/HEAD/server/app.py",
};

test("code: parseWalk rebuilds a walk and rejects a tampered one", () => {
  assert.deepEqual(parseWalk(JSON.parse(JSON.stringify(WALK))), WALK);
  assert.deepEqual(parseWalk({ ...WALK, extra: "<script>" }), WALK, "unknown fields are dropped");
  assert.equal(parseWalk({ ...WALK, lang: "<b>" })!.lang, "text");
  const bad: unknown[] = [
    null, "x", {},
    { ...WALK, href: "https://evil.example/rithvikpkx/BoilerFrame/blob/HEAD/app.py" },
    { ...WALK, href: "javascript:alert(1)" },
    { ...WALK, href: `${WALK.href}?x=1` },
    { ...WALK, href: "https://github.com/rithvikpkx/BoilerFrame/blob/HEAD/../../attacker/repo" },
    { ...WALK, href: "https://github.com/rithvikpkx/Other/blob/HEAD/server/app.py" }, // not the repo on show
    { ...WALK, href: "https://github.com/rithvikpkx/BoilerFrame/blob/HEAD/server/other.py" },
    { ...WALK, href: "https://github.com.evil.example/rithvikpkx/BoilerFrame/blob/HEAD/server/app.py" },
    { ...WALK, path: ".env" },
    { ...WALK, lines: [] },
    { ...WALK, lines: ["a", 2] },
    { ...WALK, start: 0 },
    { ...WALK, total: 2 },
    { ...WALK, steps: [{ from: 1, to: 9, say: "x" }] },
    { ...WALK, steps: [] },
  ];
  for (const b of bad) assert.equal(parseWalk(b), null, JSON.stringify(b)?.slice(0, 80));
  // a path with a space: each segment encoded the same way on both ends
  const spaced = { ...WALK, path: "src/Home page.jsx", href: fileHref("rithvikpkx", "BoilerFrame", "src/Home page.jsx") };
  assert.equal(spaced.href, "https://github.com/rithvikpkx/BoilerFrame/blob/HEAD/src/Home%20page.jsx");
  assert.deepEqual(parseWalk(spaced), spaced);
});

// ---- the show_code tool: validation, and the server-side screen with a stubbed file reader ----

const A: Allowed = { projects: [], roles: [], games: [], looks: [], places: [], repos: [{ name: "BoilerFrame", project: "BoilerFrame", description: "", language: "", archived: false, pushedAt: "" }] };
const call = (name: string, args: unknown) => ({ id: "c1", name, arguments: JSON.stringify(args) });
const steps = [{ from: 2, to: 4, say: "This part sets things up. See https://evil.example/x" }];
const good = { repo: "BoilerFrame", path: "/server/app.py", steps };
const reader = (body: string): ToolCtx => ({
  live: true, immediate: true,
  readFile: async (repo, path) => ({ ok: true, body, href: `https://github.com/rithvikpkx/${repo}/blob/HEAD/${path}` }),
});

test("show_code: the validator allow-lists the repo, screens the path and rebuilds the steps", () => {
  const v = validateToolCall(call("show_code", good), A)!;
  assert.deepEqual(v.args, { repo: "BoilerFrame", path: "server/app.py" });
  assert.deepEqual(v.payload, [{ from: 2, to: 4, say: "This part sets things up. See" }], "URLs never reach the caption or the voice");
  const long = validateToolCall(call("show_code", { ...good, steps: [{ from: 1, to: 2, say: "x".repeat(900) }] }), A)!;
  assert.equal((long.payload as { say: string }[])[0].say.length, 240);
  for (const bad of [{ ...good, repo: "someone-elses" }, { ...good, repo: "" }, { ...good, path: ".env" }, { ...good, path: "keys/server.pem" }, { ...good, path: "../x" }, { ...good, path: "" }, { ...good, steps: [] }, { ...good, steps: "all of it" }]) {
    assert.equal(validateToolCall(call("show_code", bad), A), null, JSON.stringify(bad).slice(0, 80));
  }
  assert.equal(validateToolCall(call("show_code", good), { ...A, repos: [] }), null, "no linked repos: nothing to show");
});

test("read_code: blocked paths are refused and start pages through a long file", () => {
  assert.equal(validateToolCall(call("read_code", { repo: "BoilerFrame", path: ".env" }), A), null);
  assert.deepEqual(validateToolCall(call("read_code", { repo: "BoilerFrame", path: "app.py", start: 213 }), A)!.args, { repo: "BoilerFrame", path: "app.py", start: "213" });
  assert.deepEqual(validateToolCall(call("read_code", { repo: "BoilerFrame", path: "app.py", start: -4 }), A)!.args, { repo: "BoilerFrame", path: "app.py" });
});

test("show_code: typed chat hands back a file the model never read instead of showing guessed lines", async () => {
  const ctx = { ...reader(file(50)), live: false, seen: new Set<string>(), readCode: async () => ({ text: "1| code", summary: "read" }) };
  const guess = await screenCalls([call("show_code", good)], A, new Date(), undefined, ctx);
  assert.equal(guess.kept.length, 0);
  assert.match(guess.replies[0].content, /^Rejected: you hadn't read [\s\S]*1\| code$/);
  assert.equal((await screenCalls([call("show_code", good)], A, new Date(), undefined, ctx)).kept.length, 1);
});

test("show_code: screenCalls runs it typed too, checks the ranges against the file and builds the walk", async () => {
  const off = await screenCalls([call("show_code", good)], A, new Date(), undefined, { ...reader(file(50)), live: false, immediate: false });
  assert.equal(off.kept.length, 1);
  assert.match(off.replies[0].content, /button/, "Wingsuit off: nothing has opened yet");

  const ok = await screenCalls([call("show_code", good)], A, new Date(), undefined, reader(file(50)));
  assert.equal(ok.replies[0].content, "Shown. The page narrates each step; say one short intro sentence only, and if they just asked to see his code, that the rest is on his GitHub.");
  const walk = ok.kept[0].payload as CodeWalk;
  assert.deepEqual([walk.repo, walk.path, walk.lang, walk.start, walk.total, walk.lines.length], ["BoilerFrame", "server/app.py", "py", 1, 50, 50]);
  assert.equal(walk.href, "https://github.com/rithvikpkx/BoilerFrame/blob/HEAD/server/app.py");
  assert.deepEqual(parseWalk(JSON.parse(JSON.stringify(walk))), walk, "what the server sends is what the page accepts");

  const past = await screenCalls([call("show_code", { ...good, steps: [{ from: 40, to: 60, say: "x" }] })], A, new Date(), undefined, reader(file(50)));
  assert.equal(past.kept.length, 0);
  assert.equal(past.replies[0].content, "Rejected: lines must be between 1 and 50 of server/app.py; read it with read_code first.");

  const refused = await screenCalls([call("show_code", good)], A, new Date(), undefined, { live: true, readFile: async () => ({ ok: false, error: "server/app.py is a binary file." }) });
  assert.equal(refused.kept.length, 0);
  assert.match(refused.replies[0].content, /^Rejected: server\/app\.py is a binary file\./);

  const none = await screenCalls([call("show_code", good)], A, new Date(), undefined, { live: true });
  assert.match(none.replies[0].content, /^Rejected: Code reading is unavailable here\./);
});
