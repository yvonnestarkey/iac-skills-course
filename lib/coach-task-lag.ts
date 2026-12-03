import { COACH_STALE_DAYS, heardFromCoachWithinDays, isPaidCourseStudent } from "./coach-dashboard";
import { isDiyLesson } from "./course-phases";
import { lastActiveLabel } from "./course";
import { engagementByLesson, type LessonEngagement } from "./lesson-progress";
import { fetchCoachProgressBundle } from "./profiles";
import { fetchCourseOutline, type OutlineChapter } from "./student-lesson";
import { getSupabase } from "./supabase";
import { findTaskSubmitLesson, TASK_DUE_DEFINITIONS } from "./student-task-due-dates";
import { hasSubmissionContent } from "./task1-gate";
import type { Student } from "./types";

export const NUMBERED_TASK_IDS = ["task-1", "task-2", "task-3", "task-4", "task-5", "task-6"] as const;

export type NumberedTaskId = (typeof NUMBERED_TASK_IDS)[number];

export type CoachTaskLagKind = "content" | "idle";

export type NumberedTaskSpec = {
  id: NumberedTaskId;
  label: string;
  number: number;
  assignmentLessonId: string | null;
  contentLessonIds: string[];
};

export type TaskWorkRow = {
  studentId: string;
  lessonId: string;
  body?: string | null;
  linkUrl?: string | null;
  content?: string | null;
  submittedAt?: string | null;
  updatedAt?: string | null;
};

export type CoachTaskLagStudent = {
  id: string;
  name: string;
  kind: CoachTaskLagKind;
  nextTaskLabel: string;
  lastTaskLabel: string | null;
  lastSubmittedAt: string | null;
};

export type CoachTaskLagLists = {
  content: CoachTaskLagStudent[];
  idle: CoachTaskLagStudent[];
};

export function isNumberedTaskId(id: string): id is NumberedTaskId {
  return (NUMBERED_TASK_IDS as readonly string[]).includes(id);
}

export function taskRowHasWork(row: {
  body?: string | null;
  link_url?: string | null;
  linkUrl?: string | null;
  content?: string | null;
} | null | undefined): boolean {
  if (!row) return false;
  if (hasSubmissionContent({ body: row.body, link_url: row.link_url || row.linkUrl })) return true;
  return Boolean(String(row.content || "").trim());
}

export function numberedTaskSpecsFromOutline(chapters: OutlineChapter[] | null | undefined): NumberedTaskSpec[] {
  const list = chapters || [];
  return TASK_DUE_DEFINITIONS.filter((definition) => isNumberedTaskId(definition.id)).map((definition) => {
    const matched = list.filter((chapter) => definition.match(chapter.title || ""));
    const assignment = matched.map(findTaskSubmitLesson).find(Boolean) || null;
    const contentLessonIds = matched.flatMap((chapter) =>
      (chapter.lessons || [])
        .filter((lesson) => {
          if (assignment && lesson.id === assignment.id) return false;
          if (isDiyLesson(lesson.title || "")) return false;
          return true;
        })
        .map((lesson) => lesson.id)
    );
    return {
      id: definition.id as NumberedTaskId,
      label: definition.label,
      number: Number(definition.id.replace("task-", "")),
      assignmentLessonId: assignment?.id || null,
      contentLessonIds,
    };
  });
}

function taskIsSubmitted(row: TaskWorkRow | undefined): boolean {
  return taskRowHasWork(row);
}

function stampAt(row: TaskWorkRow | undefined): string | null {
  if (!taskIsSubmitted(row)) return null;
  return String(row.submittedAt || row.updatedAt || "").trim() || null;
}

export function submissionsByStudentLesson(rows: TaskWorkRow[]): Record<string, Record<string, TaskWorkRow>> {
  const map: Record<string, Record<string, TaskWorkRow>> = {};
  for (const row of rows) {
    if (!row.studentId || !row.lessonId) continue;
    if (!map[row.studentId]) map[row.studentId] = {};
    const current = map[row.studentId][row.lessonId];
    const nextAt = stampAt(row) || "";
    const currentAt = current ? stampAt(current) || "" : "";
    if (!current || nextAt > currentAt) map[row.studentId][row.lessonId] = row;
  }
  return map;
}

export function latestNumberedTaskStamp(
  tasks: NumberedTaskSpec[],
  stamps: Record<string, TaskWorkRow | undefined>
): string | null {
  let latest: string | null = null;
  for (const task of tasks) {
    if (!task.assignmentLessonId) continue;
    const at = stampAt(stamps[task.assignmentLessonId]);
    if (!at) continue;
    if (!latest || at > latest) latest = at;
  }
  return latest;
}

export function highestSubmittedTask(
  tasks: NumberedTaskSpec[],
  stamps: Record<string, TaskWorkRow | undefined>
): NumberedTaskSpec | null {
  let found: NumberedTaskSpec | null = null;
  for (const task of tasks) {
    if (!task.assignmentLessonId) continue;
    if (!taskIsSubmitted(stamps[task.assignmentLessonId])) continue;
    found = task;
  }
  return found;
}

export function nextUnsubmittedTask(
  tasks: NumberedTaskSpec[],
  stamps: Record<string, TaskWorkRow | undefined>
): NumberedTaskSpec | null {
  return (
    tasks.find((task) => {
      if (!task.assignmentLessonId) return false;
      return !taskIsSubmitted(stamps[task.assignmentLessonId]);
    }) || null
  );
}

export function lessonHasProgress(item?: LessonEngagement | null): boolean {
  return Boolean(item?.opened || item?.completed || item?.submitted);
}

export function hasStartedTaskContent(task: NumberedTaskSpec, lessons: LessonEngagement[] | undefined): boolean {
  const byLesson = engagementByLesson(lessons);
  const ids = [...task.contentLessonIds, task.assignmentLessonId].filter(Boolean) as string[];
  return ids.some((id) => lessonHasProgress(byLesson[id]));
}

export function coachTaskLagDetail(student: CoachTaskLagStudent): string {
  const lastWhen = student.lastSubmittedAt ? lastActiveLabel({ lastActive: student.lastSubmittedAt }) : "";
  if (student.kind === "content") {
    if (!student.lastTaskLabel) return `On ${student.nextTaskLabel} · no submission yet`;
    return `On ${student.nextTaskLabel} · last task ${lastWhen}`;
  }
  if (!student.lastTaskLabel) return `Has not started ${student.nextTaskLabel}`;
  return `Nothing on ${student.nextTaskLabel} since ${student.lastTaskLabel}`;
}

export function coachTaskLagStudents(
  students: Student[],
  tasks: NumberedTaskSpec[],
  rows: TaskWorkRow[],
  progressByUser: Record<string, { lessons?: LessonEngagement[] } | undefined>,
  now: Date = new Date()
): CoachTaskLagLists {
  const byStudent = submissionsByStudentLesson(rows);
  const content: CoachTaskLagStudent[] = [];
  const idle: CoachTaskLagStudent[] = [];
  const liveTasks = tasks.filter((task) => task.assignmentLessonId);

  for (const student of students) {
    if (!isPaidCourseStudent(student)) continue;
    const stamps = byStudent[student.id] || {};
    if (highestSubmittedTask(liveTasks, stamps)?.id === "task-6") continue;
    const latest = latestNumberedTaskStamp(liveTasks, stamps);
    if (heardFromCoachWithinDays(latest, COACH_STALE_DAYS, now)) continue;
    const next = nextUnsubmittedTask(liveTasks, stamps);
    if (!next) continue;
    const last = highestSubmittedTask(liveTasks, stamps);
    const kind: CoachTaskLagKind = hasStartedTaskContent(next, progressByUser[student.id]?.lessons)
      ? "content"
      : "idle";
    const item: CoachTaskLagStudent = {
      id: student.id,
      name: student.name,
      kind,
      nextTaskLabel: next.label,
      lastTaskLabel: last?.label || null,
      lastSubmittedAt: last && last.assignmentLessonId ? stampAt(stamps[last.assignmentLessonId]) : latest,
    };
    if (kind === "content") content.push(item);
    else idle.push(item);
  }

  content.sort((a, b) => a.name.localeCompare(b.name));
  idle.sort((a, b) => a.name.localeCompare(b.name));
  return { content, idle };
}

function asTaskWorkRow(row: Record<string, unknown>): TaskWorkRow {
  return {
    studentId: String(row.student_id || ""),
    lessonId: String(row.lesson_id || ""),
    body: row.body != null ? String(row.body) : null,
    linkUrl: row.link_url != null ? String(row.link_url) : null,
    content: row.content != null ? String(row.content) : null,
    submittedAt: row.submitted_at != null ? String(row.submitted_at) : null,
    updatedAt: row.updated_at != null ? String(row.updated_at) : null,
  };
}

export async function fetchNumberedTaskWorkRows(): Promise<TaskWorkRow[]> {
  const client = getSupabase();
  if (!client) return [];
  const full = await client
    .from("student_submissions")
    .select("student_id, lesson_id, body, link_url, content, submitted_at, updated_at");
  if (!full.error && full.data) return (full.data as Array<Record<string, unknown>>).map(asTaskWorkRow);
  const basic = await client
    .from("student_submissions")
    .select("student_id, lesson_id, body, link_url, submitted_at, updated_at");
  if (basic.error || !basic.data) return [];
  return (basic.data as Array<Record<string, unknown>>).map(asTaskWorkRow);
}

export async function fetchCoachTaskLagStudents(students: Student[], now: Date = new Date()): Promise<CoachTaskLagLists> {
  const empty: CoachTaskLagLists = { content: [], idle: [] };
  if (!students.length) return empty;
  const [outline, progress, rows] = await Promise.all([
    fetchCourseOutline(),
    fetchCoachProgressBundle(),
    fetchNumberedTaskWorkRows(),
  ]);
  const tasks = numberedTaskSpecsFromOutline(outline);
  if (!tasks.some((task) => task.assignmentLessonId)) return empty;
  return coachTaskLagStudents(students, tasks, rows, progress.byUser, now);
}
