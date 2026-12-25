import type { HandbookRow } from "@/lib/handbook";

/** Stand-ins for the private handbook, which must never be committed. They use every kind of block. */
const lamp = `> Checked against nothing: this is a sample. See [kettle.md](kettle.md).

## In 30 seconds

A lamp turns electricity into light. This one has **one switch**, *no* app and a bulb you can replace.

## How it works

Press the switch and the \`circuit\` closes.

\`\`\`
 SWITCH ──► WIRE ──► BULB
    │                  │
    └── you            └── light, and some heat
\`\`\`

1. The switch closes the circuit.
2. Current flows through the bulb.

### The switch (built)

- It clicks, so you know it worked.
- It is on the cord, where your hand already is.

### A dimmer (planned)

> "It would go here, next to the switch."

## Design decisions

| Decision | Instead of | Why |
|---|---|---|
| A real switch | An app | It works when the wifi doesn't |
| A standard bulb | A sealed one | You can replace it |

## What went wrong

**The first one was too bright.** It had a 100 watt bulb.

A smaller one fixed it.

**It fell over.** The base was too light. It is heavier now.

## Limits

- One brightness.

## Likely questions

**Why not a smart bulb?** It adds an app and a server to something a switch does well. When either is down, the light is too.

**How do you know it is safe?** The cord is rated for twice the current it carries. The base was tipped forty times.

## Where to look

| File | What is there |
|---|---|
| \`package.json\` | Not a lamp |
`;
const row = (id: string, title: string, covers: string, body: string, pos: number): HandbookRow => ({ id, title, covers, body, pos, updated_at: "2026-12-25T12:00:00Z" });
export const SAMPLE = [
  row("lamp", "Lamp: light on demand", "The switch, the bulb and why there is no app", lamp, 1),
  row("kettle", "Kettle", "Water, hot", "Text before any heading.\n\n## Likely questions\n\n**Why does it whistle?** Steam leaves through a small hole. The hole is the whistle.\n", 2),
];
export const NAMES = { lamp: "Lamp", kettle: "Kettle" };
