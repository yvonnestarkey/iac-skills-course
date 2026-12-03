import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { test } from "node:test";
import {
  appendFeedbackEntry,
  nextFeedbackLog,
  parseFeedbackLog,
  preservedGradedAt,
  removeFeedbackEntry,
  replaceFeedbackEntry,
} from "./feedback-log";

test("plain feedback becomes one log entry and later notes append", () => {
  const multiline = "Tighten the required.\n\nTag the bleed on the next script.";
  assert.deepEqual(parseFeedbackLog(multiline), [{ at: "", text: multiline }]);
  const first = appendFeedbackEntry("", { at: "2026-10-25T14:14:00.000Z", text: "Tighten the required." });
  const second = appendFeedbackEntry(first, { at: "2026-11-02T08:02:00.000Z", text: "Better. Tag the bleed." });
  assert.deepEqual(parseFeedbackLog(second), [
    { at: "2026-10-25T14:14:00.000Z", text: "Tighten the required." },
    { at: "2026-11-02T08:02:00.000Z", text: "Better. Tag the bleed." },
  ]);
  assert.equal(nextFeedbackLog(first, { note: "" }), first);
  assert.match(nextFeedbackLog(first, { note: "", statusChanged: true, statusLabel: "Rejected" }), /Status changed to Rejected/);
});

test("coach review logs earlier comments and keeps the composer empty", () => {
  const review = readFileSync(resolve("components/coach/SubmissionReview.tsx"), "utf8");
  const profile = readFileSync(resolve("components/coach/StudentProfile.tsx"), "utf8");
  const log = readFileSync(resolve("components/feedback/FeedbackLog.tsx"), "utf8");
  const css = readFileSync(resolve("app/globals.css"), "utf8");
  assert.match(review, /Comments/);
  assert.match(review, /setFeedback\(""\)/);
  assert.match(review, /Change status/);
  assert.match(review, /Add notes/);
  assert.match(profile, /Hide feedback/);
  assert.match(profile, /aria-expanded/);
  assert.match(profile, /lessonQueuePath/);
  assert.match(log, /feedback-log-body/);
  assert.match(log, /onChangeLog/);
  assert.match(log, /Remove this comment/);
  assert.doesNotMatch(log, /Earlier feedback/);
  assert.match(css, /white-space:\s*pre-wrap/);
  assert.match(review, /replaceLessonReviewFeedback/);
  assert.match(review, /editable/);
});

test("review notes can be edited or removed without adding a new log entry", () => {
  const first = appendFeedbackEntry("", { at: "2026-10-25T14:14:00.000Z", text: "Tighten the required." });
  const second = appendFeedbackEntry(first, { at: "2026-11-02T08:02:00.000Z", text: "Better. Tag the bleed." });
  assert.deepEqual(parseFeedbackLog(replaceFeedbackEntry(second, 0, "Name the required.")), [
    { at: "2026-10-25T14:14:00.000Z", text: "Name the required." },
    { at: "2026-11-02T08:02:00.000Z", text: "Better. Tag the bleed." },
  ]);
  assert.deepEqual(parseFeedbackLog(removeFeedbackEntry(second, 1)), [
    { at: "2026-10-25T14:14:00.000Z", text: "Tighten the required." },
  ]);
  assert.equal(removeFeedbackEntry(first, 0), "");
});

test("later status changes keep the first feedback date", () => {
  const log = appendFeedbackEntry("", { at: "2026-10-25T14:14:00.000Z", text: "Tighten the required." });
  assert.equal(preservedGradedAt("", log, "2026-11-28T12:00:00.000Z"), "2026-10-25T14:14:00.000Z");
});
