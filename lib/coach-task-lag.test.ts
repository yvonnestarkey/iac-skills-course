import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";
import { addDays, isoDate, today } from "./dates";
import { buildLessonEngagement } from "./lesson-progress";
import type { OutlineChapter } from "./student-lesson";
import type { Student } from "./types";
import {
  coachTaskLagDetail,
  coachTaskLagStudents,
  hasStartedTaskContent,
  numberedTaskFromTitle,
  numberedTaskSpecsFromOutline,
  nextUnsubmittedTask,
  resolveWorkTaskId,
  taskRowHasWork,
} from "./coach-task-lag";

function student(overrides: Partial<Student> = {}): Student {
  return {
    id: "s1",
    name: "Amina",
    email: "amina@test.com",
    cohort: "jan27",
    status: "active",
    courseAccess: "full",
    lastActive: isoDate(addDays(today(), -1)),
    ...overrides,
  };
}

function chapters(): OutlineChapter[] {
  return [
    {
      id: "ch10",
      title: "Task 1 - How to evaluate whether you need revision",
      lessons: [
        { id: "t1-l1", title: "L1 - What will we cover in Task 1?", type: "video" },
        { id: "t1-l2", title: "L2 - BMCR", type: "video" },
        { id: "t1-assign", title: "Task 1 - Question & Submission", type: "assignment", requires_submission: true },
      ],
    },
    {
      id: "ch11",
      title: "Task 2 - Case Study Planning & RTFQ",
      lessons: [
        { id: "t2-l1", title: "L1 - Planning", type: "video" },
        { id: "t2-assign", title: "Task 2 - Question & Submission", type: "assignment", requires_submission: true },
      ],
    },
    {
      id: "ch12",
      title: "Task 3 Extra practice",
      lessons: [{ id: "t3e-assign", title: "Extra submission", type: "assignment", requires_submission: true }],
    },
    {
      id: "ch16",
      title: "Task 6 - Closing the loop",
      lessons: [
        { id: "t6-l1", title: "L1 - Recap", type: "video" },
        { id: "t6-assign", title: "Task 6 - Question & Submission", type: "assignment", requires_submission: true },
      ],
    },
  ];
}

test("numbered tasks 1-6 skip Extra chapters and keep content separate from the assignment", () => {
  const specs = numberedTaskSpecsFromOutline(chapters());
  assert.deepEqual(
    specs.map((item) => item.id),
    ["task-1", "task-2", "task-3", "task-4", "task-5", "task-6"]
  );
  const task1 = specs.find((item) => item.id === "task-1");
  assert.equal(task1?.assignmentLessonId, "t1-assign");
  assert.deepEqual(task1?.assignmentLessonIds, ["t1-assign"]);
  assert.deepEqual(task1?.contentLessonIds, ["t1-l1", "t1-l2"]);
  assert.equal(specs.find((item) => item.id === "task-2")?.assignmentLessonId, "t2-assign");
  assert.equal(specs.find((item) => item.id === "task-6")?.assignmentLessonId, "t6-assign");
  assert.equal(specs.find((item) => item.id === "task-3")?.assignmentLessonId, null);
});

test("a PDF or written body counts as submitted work", () => {
  assert.equal(taskRowHasWork({ body: "Done", link_url: "" }), true);
  assert.equal(taskRowHasWork({ body: "", linkUrl: "https://files.example/task.pdf" }), true);
  assert.equal(taskRowHasWork({ content: "https://files.example/task.pdf" }), true);
  assert.equal(taskRowHasWork({ body: "  ", link_url: "", content: "" }), false);
});

test("content progress is any open or completed lesson in the next task", () => {
  const task1 = numberedTaskSpecsFromOutline(chapters()).find((item) => item.id === "task-1");
  assert.ok(task1);
  assert.equal(hasStartedTaskContent(task1, []), false);
  assert.equal(hasStartedTaskContent(task1, [buildLessonEngagement("t1-l1", { user_id: "s1", lesson_id: "t1-l1" })]), true);
  assert.equal(
    hasStartedTaskContent(task1, [buildLessonEngagement("t1-assign", { user_id: "s1", lesson_id: "t1-assign" })]),
    true
  );
});

test("students who have not submitted a task in a week split into content vs idle, and drop off after Task 6", () => {
  const now = new Date("2026-11-12T10:00:00.000Z");
  const tasks = numberedTaskSpecsFromOutline(chapters());
  const amina = student({ id: "content", name: "Amina" });
  const lebo = student({ id: "idle", name: "Lebo" });
  const fresh = student({ id: "fresh", name: "Fresh" });
  const done = student({ id: "done", name: "Done" });
  const free = student({ id: "free", name: "Free", courseAccess: "free_preview" });
  const never = student({ id: "never", name: "Naledi" });
  const started = student({ id: "started", name: "Sipho" });
  const paused = student({ id: "paused", name: "Paused", status: "paused" });

  const lists = coachTaskLagStudents(
    [amina, lebo, fresh, done, free, never, started, paused],
    tasks,
    [
      {
        studentId: "content",
        lessonId: "t1-assign",
        body: "Task 1 script",
        submittedAt: "2026-11-01T08:00:00.000Z",
      },
      {
        studentId: "idle",
        lessonId: "t1-assign",
        content: "https://files.example/t1.pdf",
        submittedAt: "2026-10-30T08:00:00.000Z",
      },
      {
        studentId: "fresh",
        lessonId: "t1-assign",
        body: "Just in",
        submittedAt: "2026-11-11T08:00:00.000Z",
      },
      {
        studentId: "done",
        lessonId: "t6-assign",
        body: "Finished the course tasks",
        submittedAt: "2026-10-01T08:00:00.000Z",
      },
    ],
    {
      content: { lessons: [buildLessonEngagement("t2-l1", { user_id: "content", lesson_id: "t2-l1", completed: true })] },
      idle: { lessons: [] },
      never: { lessons: [] },
      started: { lessons: [buildLessonEngagement("t1-l2", { user_id: "started", lesson_id: "t1-l2", video_percent: 90 })] },
    },
    now
  );

  assert.deepEqual(
    lists.content.map((item) => item.id),
    ["content", "started"]
  );
  assert.equal(lists.content[0].nextTaskLabel, "Task 2");
  assert.equal(lists.content[0].lastTaskLabel, "Task 1");
  assert.match(coachTaskLagDetail(lists.content[0]), /On Task 2/);
  assert.equal(lists.content[1].nextTaskLabel, "Task 1");
  assert.deepEqual(
    lists.idle.map((item) => item.id),
    ["idle", "never"]
  );
  assert.equal(lists.idle.find((item) => item.id === "idle")?.nextTaskLabel, "Task 2");
  assert.equal(lists.idle.find((item) => item.id === "never")?.nextTaskLabel, "Task 1");
  assert.match(coachTaskLagDetail(lists.idle.find((item) => item.id === "never")!), /Has not started Task 1/);
  assert.equal(
    nextUnsubmittedTask(tasks, {
      "task-1": { studentId: "x", lessonId: "t1-assign", body: "x" },
    })?.id,
    "task-2"
  );
});

test("a live lesson id still counts when the title is Task N Question & Submission", () => {
  assert.equal(numberedTaskFromTitle("L8 - Task 1 - Question & Submission"), "task-1");
  assert.equal(numberedTaskFromTitle("Task 3 Extra practice"), null);
  const tasks = numberedTaskSpecsFromOutline(chapters());
  assert.equal(
    resolveWorkTaskId(
      {
        studentId: "s1",
        lessonId: "live-uuid-t2",
        lessonTitle: "L15 - Task 2 - Question & Submission",
        content: "https://files.example/t2.pdf",
      },
      tasks
    ),
    "task-2"
  );
  const now = new Date("2026-11-12T10:00:00.000Z");
  const lists = coachTaskLagStudents(
    [student({ id: "uuid-student", name: "Amina" })],
    tasks,
    [
      {
        studentId: "uuid-student",
        lessonId: "live-uuid-t1",
        lessonTitle: "L8 - Task 1 - Question & Submission",
        chapterTitle: "Task 1 - How to evaluate whether you need revision",
        content: "https://files.example/t1.pdf",
        submittedAt: "2026-11-01T08:00:00.000Z",
      },
    ],
    {},
    now
  );
  assert.equal(lists.idle.length, 1);
  assert.equal(lists.idle[0].lastTaskLabel, "Task 1");
  assert.equal(lists.idle[0].nextTaskLabel, "Task 2");
});

test("the coach dashboard shows the no-task block and both subsets", () => {
  const dash = readFileSync(resolve("components/coach/CoachHomeDashboard.tsx"), "utf8");
  assert.match(dash, /No task this week/);
  assert.match(dash, /Did the content, not submitted/);
  assert.match(dash, /Nothing since last task/);
  assert.match(dash, /fetchCoachTaskLagStudents/);
});
