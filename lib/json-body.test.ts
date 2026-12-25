import { test } from "node:test";
import assert from "node:assert/strict";
import { isObject, readJsonObject, str } from "./json-body.ts";

const post = (body: string) => new Request("http://x/api", { method: "POST", body });

test("readJsonObject: objects pass; bad JSON, null, arrays and scalars are null (a 400, not a 500)", async () => {
  assert.deepEqual(await readJsonObject(post('{"a":1}')), { a: 1 });
  for (const b of ["null", "[]", "1", '"x"', "not json", ""]) assert.equal(await readJsonObject(post(b)), null, b);
});

test("isObject and str narrow wrong-typed input", () => {
  assert.equal(isObject({}), true);
  assert.equal(isObject(null), false);
  assert.equal(isObject([1]), false);
  assert.equal(str("a"), "a");
  assert.equal(str(1), "");
  assert.equal(str(null), "");
});
