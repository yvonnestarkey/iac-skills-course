import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { test } from "node:test";
import { withDiagnostics } from "./bmcr";

test("loaded BMCR rows drop generated columns before a later save", () => {
  const next = withDiagnostics({
    basic_my_marks: 10,
    basic_markplan: 20,
    average_my_marks: 0,
    average_markplan: 0,
    higher_my_marks: 0,
    higher_markplan: 0,
    question_total_my_marks: 10,
    question_total_markplan: 50,
    basic_mark_pct: 40,
    bmcr_conversion_pct: 50,
    id: "abc",
    student_id: "stu",
  } as Parameters<typeof withDiagnostics>[0]);
  assert.equal(next.basic_my_marks, 10);
  assert.equal(next.basic_markplan, 20);
  assert.equal("basic_mark_pct" in next, false);
  assert.equal("bmcr_conversion_pct" in next, false);
  assert.equal("id" in next, false);
  const source = readFileSync(resolve("lib/bmcr.ts"), "utf8");
  assert.match(source, /writableBmcrMarks/);
  assert.doesNotMatch(source, /Paste supabase\/assignment-bmcr\.sql/);
  assert.match(source, /Your PDFs are still uploaded/);
});
