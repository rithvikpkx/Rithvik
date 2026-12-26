import test from "node:test";
import assert from "node:assert/strict";
import { MAX_PROOF, claims, findProof, words } from "./proof.ts";

const LINES = [
  "Built a full-stack, AI-powered RAG learning platform for a non-profit serving 500+ underserved learners studying personal finance.",
  "Wired the RAG pipeline, LLM workflow, and vector retrieval that grounds chatbot answers in actual lesson content.",
  "Optimizing and deploying small ML models onto low-power embedded hardware via Edge Impulse.",
  "Rebuilding admin workflows, report generation, bulk export, and user administration, on a Python & PostgreSQL backend with a Vue front end",
  "Taught programming through game development to 40 students aged 5–12, covering JavaScript, C#, MakeCode, and 3D modeling/printing.",
  "Analyzed company revenue, costs, and margins to surface historical trends and key financial insights.",
  "Languages: Python, Java, C, C++, JavaScript/TypeScript, SQL, Go, Rust",
  "Purdue University, College of Science",
];

test("finds the line each statement rests on", () => {
  assert.deepEqual(findProof("He built a RAG-based personal-finance learning platform for a nonprofit serving 500+ learners [1]. He also deploys small models on low-power hardware.", LINES).sort(), [0, 2]);
  assert.deepEqual(findProof("In 2025 he analyzed revenue, costs, and margins and shared quarterly reports. [2]", LINES), [5]);
  assert.deepEqual(findProof("His resume also lists Java, C, Go, and Rust.", LINES), [6]);
});

test("shows nothing rather than a guess", () => {
  for (const a of ["", "Yes, he is open to relocating.", "I don’t see Google listed among his employers.", "He has not deployed small models on low-power hardware.",
    "Did he build a RAG learning platform serving 500+ learners?", "He likes learning Python at university."]) assert.deepEqual(findProof(a, LINES), [], a);
  assert.deepEqual(findProof("He built a RAG learning platform.", []), []);
});

test("one line per fact: a repeat adds nothing, and there are never more than the limit", () => {
  const twice = [LINES[0], `${LINES[0]} Again.`];
  assert.equal(findProof("He built a RAG learning platform for a non-profit serving 500+ learners.", twice).length, 1);
  assert.deepEqual(findProof("He built a RAG learning platform for a non-profit serving 500+ learners.", twice, (i) => (i ? 2 : 1)), [1]); // the favoured copy wins
  assert.ok(findProof(LINES.join(" "), LINES).length <= MAX_PROOF);
});

test("reads words and statements the way answers write them", () => {
  assert.deepEqual([...words("C++, C# and **rebuilding** the RAG")], ["c++", "c#", "rebuild", "rag"]);
  assert.deepEqual(claims("FieldWatch 2.0 is a console [2]. It isn’t public. **C#** too.\nAre you hiring?"), ["FieldWatch 2.0 is a console.", "C# too."]);
});
