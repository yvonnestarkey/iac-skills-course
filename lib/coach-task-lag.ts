import { COACH_STALE_DAYS, heardFromCoachWithinDays, isPaidCourseStudent } from "./coach-dashboard";
import { isDiyLesson } from "./course-phases";
import { lastActiveLabel } from "./course";
import { asDraftFlag } from "./lesson-drafts";
import { asLessonType } from "./lesson-type";
import { engagementByLesson, type LessonEngagement } from "./lesson-progress";
import { DEFAULT_LMS_COURSE_ID, scopeChapterRows } from "./lms-catalog";
import { fetchCoachProgressBundle } from "./profiles";
import { unpackSubmissionContent } from "./student-submissions";
import type { OutlineChapter, OutlineLesson } from "./student-lesson";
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
  assignmentLessonIds: string[];
  contentLessonIds: string[];
};

export type TaskWorkRow = {
  studentId: string;
  lessonId: string;
  lessonTitle?: string | null;
  chapterTitle?: string | null;
  body?: string | null;
  linkUrl?: string | null;
  content?: string | null;
  submittedAt?: string | null;
  updatedAt?: string | null;
};

export type StudentTaskWork = Partial<Record<NumberedTaskId, TaskWorkRow>>;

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

export function numberedTaskIdFromNumber(n: number): NumberedTaskId | null {
  const id = `task-${n}`;
  return isNumberedTaskId(id) ? id : null;
}

/** Task 1–6 from a chapter or lesson title. Extra / DIY practice is ignored. */
export function numberedTaskFromTitle(title: string | null | undefined): NumberedTaskId | null {
  const trimmed = String(title || "").trim();
  if (!trimmed || /\b(Extra|DIY)\b/i.test(trimmed)) return null;
  const match = trimmed.match(/Task\s+([1-6])\b/i);
  return match ? numberedTaskIdFromNumber(Number(match[1])) : null;
}

export function looksLikeTaskSubmitTitle(title: string | null | undefined): boolean {
  const trimmed = String(title || "").trim();
  if (!trimmed || isDiyLesson(trimmed)) return false;
  return /question\s*[&:]\s*submission|question and submission/i.test(trimmed);
}

export function isSubmitEligibleLesson(lesson: Pick<OutlineLesson, "id" | "title" | "type" | "requires_submission">): boolean {
  if (isDiyLesson(lesson.title || "")) return false;
  if (looksLikeTaskSubmitTitle(lesson.title)) return true;
  if (lesson.type === "assignment" || lesson.requires_submission) return true;
  return lesson.type === "upload" && /submission/i.test(lesson.title || "");
}

export function taskRowHasWork(row: {
  body?: string | null;
  link_url?: string | null;
  linkUrl?: string | null;
  content?: string | null;
} | null | undefined): boolean {
  if (!row) return false;
  const unpacked = unpackSubmissionContent({
    body: row.body,
    link_url: row.link_url || row.linkUrl,
    content: row.content,
  });
  if (hasSubmissionContent({ body: unpacked.body, link_url: unpacked.link_url })) return true;
  return Boolean(String(row.content || "").trim());
}

export function numberedTaskSpecsFromOutline(chapters: OutlineChapter[] | null | undefined): NumberedTaskSpec[] {
  const list = chapters || [];
  return TASK_DUE_DEFINITIONS.filter((definition) => isNumberedTaskId(definition.id)).map((definition) => {
    const matched = list.filter((chapter) => definition.match(chapter.title || ""));
    const assignment = matched.map(findTaskSubmitLesson).find(Boolean) || null;
    const assignmentLessonIds = [
      ...new Set(
        matched.flatMap((chapter) =>
          (chapter.lessons || []).filter(isSubmitEligibleLesson).map((lesson) => lesson.id)
        )
      ),
    ];
    if (assignment?.id && !assignmentLessonIds.includes(assignment.id)) assignmentLessonIds.unshift(assignment.id);
    const skip = new Set(assignmentLessonIds);
    const contentLessonIds = matched.flatMap((chapter) =>
      (chapter.lessons || [])
        .filter((lesson) => {
          if (skip.has(lesson.id)) return false;
          if (isDiyLesson(lesson.title || "")) return false;
          return true;
        })
        .map((lesson) => lesson.id)
    );
    return {
      id: definition.id as NumberedTaskId,
      label: definition.label,
      number: Number(definition.id.replace("task-", "")),
      assignmentLessonId: assignment?.id || assignmentLessonIds[0] || null,
      assignmentLessonIds,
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

export function resolveWorkTaskId(row: TaskWorkRow, tasks: NumberedTaskSpec[]): NumberedTaskId | null {
  for (const task of tasks) {
    if (task.assignmentLessonIds.includes(row.lessonId) || task.assignmentLessonId === row.lessonId) return task.id;
  }
  return numberedTaskFromTitle(row.lessonTitle) || numberedTaskFromTitle(row.chapterTitle);
}

export function indexStudentTaskWork(rows: TaskWorkRow[], tasks: NumberedTaskSpec[]): Record<string, StudentTaskWork> {
  const map: Record<string, StudentTaskWork> = {};
  for (const row of rows) {
    if (!row.studentId || !taskRowHasWork(row)) continue;
    const taskId = resolveWorkTaskId(row, tasks);
    if (!taskId) continue;
    if (!map[row.studentId]) map[row.studentId] = {};
    const current = map[row.studentId][taskId];
    const nextAt = stampAt(row) || "";
    const currentAt = current ? stampAt(current) || "" : "";
    if (!current || nextAt >= currentAt) map[row.studentId][taskId] = row;
  }
  return map;
}

export function latestNumberedTaskStamp(work: StudentTaskWork): string | null {
  let latest: string | null = null;
  for (const id of NUMBERED_TASK_IDS) {
    const at = stampAt(work[id]);
    if (!at) continue;
    if (!latest || at > latest) latest = at;
  }
  return latest;
}

export function highestSubmittedTask(tasks: NumberedTaskSpec[], work: StudentTaskWork): NumberedTaskSpec | null {
  let found: NumberedTaskSpec | null = null;
  for (const task of tasks) {
    if (!taskIsSubmitted(work[task.id])) continue;
    found = task;
  }
  return found;
}

export function nextUnsubmittedTask(tasks: NumberedTaskSpec[], work: StudentTaskWork): NumberedTaskSpec | null {
  return tasks.find((task) => !taskIsSubmitted(work[task.id])) || null;
}

export function lessonHasProgress(item?: LessonEngagement | null): boolean {
  return Boolean(item?.opened || item?.completed || item?.submitted);
}

export function hasStartedTaskContent(task: NumberedTaskSpec, lessons: LessonEngagement[] | undefined): boolean {
  const byLesson = engagementByLesson(lessons);
  const ids = [...task.contentLessonIds, ...task.assignmentLessonIds, task.assignmentLessonId].filter(Boolean) as string[];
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
  const byStudent = indexStudentTaskWork(rows, tasks);
  const content: CoachTaskLagStudent[] = [];
  const idle: CoachTaskLagStudent[] = [];

  for (const student of students) {
    if (!isPaidCourseStudent(student)) continue;
    const work = byStudent[student.id] || {};
    if (highestSubmittedTask(tasks, work)?.id === "task-6") continue;
    const latest = latestNumberedTaskStamp(work);
    if (heardFromCoachWithinDays(latest, COACH_STALE_DAYS, now)) continue;
    const next = nextUnsubmittedTask(tasks, work);
    if (!next) continue;
    const last = highestSubmittedTask(tasks, work);
    const kind: CoachTaskLagKind = hasStartedTaskContent(next, progressByUser[student.id]?.lessons)
      ? "content"
      : "idle";
    const item: CoachTaskLagStudent = {
      id: student.id,
      name: student.name,
      kind,
      nextTaskLabel: next.label,
      lastTaskLabel: last?.label || null,
      lastSubmittedAt: last ? stampAt(work[last.id]) : latest,
    };
    if (kind === "content") content.push(item);
    else idle.push(item);
  }

  content.sort((a, b) => a.name.localeCompare(b.name));
  idle.sort((a, b) => a.name.localeCompare(b.name));
  return { content, idle };
}

function asTaskWorkRow(
  row: Record<string, unknown>,
  lessons: Map<string, { title: string; chapterTitle: string }>
): TaskWorkRow {
  const lessonId = String(row.lesson_id || row.surveyId || "");
  const meta = lessons.get(lessonId);
  const unpacked = unpackSubmissionContent({
    body: row.body != null ? String(row.body) : null,
    link_url: row.link_url != null ? String(row.link_url) : row.linkUrl != null ? String(row.linkUrl) : null,
    content: row.content != null ? String(row.content) : null,
    submitted_at: row.submitted_at != null ? String(row.submitted_at) : row.submittedAt != null ? String(row.submittedAt) : null,
    updated_at: row.updated_at != null ? String(row.updated_at) : row.updatedAt != null ? String(row.updatedAt) : null,
  });
  return {
    studentId: String(row.student_id || row.studentId || ""),
    lessonId,
    lessonTitle: meta?.title || (row.surveyTitle != null ? String(row.surveyTitle) : null) || (row.lessonTitle != null ? String(row.lessonTitle) : null),
    chapterTitle: meta?.chapterTitle || (row.chapterTitle != null ? String(row.chapterTitle) : null),
    body: unpacked.body || (row.body != null ? String(row.body) : null),
    linkUrl: unpacked.link_url || (row.link_url != null ? String(row.link_url) : null),
    content: row.content != null ? String(row.content) : null,
    submittedAt:
      row.submitted_at != null
        ? String(row.submitted_at)
        : row.submittedAt != null
          ? String(row.submittedAt)
          : unpacked.updated_at || null,
    updatedAt: unpacked.updated_at || (row.updated_at != null ? String(row.updated_at) : null),
  };
}

async function fetchAllRows(
  table: string,
  columns: string
): Promise<{ data: Array<Record<string, unknown>>; error: { message?: string } | null }> {
  const client = getSupabase();
  if (!client) return { data: [], error: { message: "Supabase is not configured." } };
  const page = 1000;
  const all: Array<Record<string, unknown>> = [];
  let from = 0;
  while (from < 20000) {
    const result = await client.from(table).select(columns).range(from, from + page - 1);
    if (result.error) return { data: all, error: result.error };
    const rows = ((result.data || []) as unknown) as Array<Record<string, unknown>>;
    all.push(...rows);
    if (rows.length < page) return { data: all, error: null };
    from += page;
  }
  return { data: all, error: null };
}

function liveLessonFromRow(row: Record<string, unknown>): OutlineLesson {
  const title = String(row.title || "");
  let type = asLessonType(row.type != null ? String(row.type) : "");
  if (looksLikeTaskSubmitTitle(title) && type !== "assignment" && type !== "upload") type = "assignment";
  return {
    id: String(row.id || ""),
    title,
    type,
    requires_submission: row.requires_submission === true || looksLikeTaskSubmitTitle(title),
    is_draft: asDraftFlag(row.is_draft),
  };
}

export async function fetchLiveTaskOutline(): Promise<OutlineChapter[]> {
  const client = getSupabase();
  if (!client) return [];
  const withCourse = await client.from("chapters").select("id, title, summary, position, course_id").order("position", { ascending: true });
  const scoped = withCourse.error
    ? scopeChapterRows(
        ((await client.from("chapters").select("id, title, summary, position")).data || []) as Array<{
          id: string;
          title: string;
          summary?: string | null;
          position?: number;
        }>,
        DEFAULT_LMS_COURSE_ID,
        false
      )
    : scopeChapterRows(
        (withCourse.data || []) as Array<{ id: string; title: string; summary?: string | null; position?: number; course_id?: string | null }>,
        DEFAULT_LMS_COURSE_ID,
        true
      );
  const full = await client
    .from("lessons")
    .select("id, title, type, chapter_id, position, requires_submission, is_draft")
    .order("position", { ascending: true });
  const lessons = full.error
    ? await client.from("lessons").select("id, title, type, chapter_id, position").order("position", { ascending: true })
    : full;
  if (lessons.error || !lessons.data?.length) return [];
  const grouped = new Map<string, OutlineLesson[]>();
  for (const raw of lessons.data as Array<Record<string, unknown>>) {
    if (asDraftFlag(raw.is_draft)) continue;
    const lesson = liveLessonFromRow(raw);
    if (!lesson.id) continue;
    const chapterId = String(raw.chapter_id || "");
    const list = grouped.get(chapterId) || [];
    list.push(lesson);
    grouped.set(chapterId, list);
  }
  return scoped.rows
    .map((chapter) => ({
      id: String(chapter.id),
      title: String(chapter.title || chapter.id),
      summary: chapter.summary ? String(chapter.summary) : undefined,
      lessons: grouped.get(String(chapter.id)) || [],
    }))
    .filter((chapter) => chapter.lessons.length);
}

async function fetchLessonMeta(): Promise<Map<string, { title: string; chapterTitle: string }>> {
  const client = getSupabase();
  const map = new Map<string, { title: string; chapterTitle: string }>();
  if (!client) return map;
  const [lessons, chapters] = await Promise.all([
    client.from("lessons").select("id, title, chapter_id"),
    client.from("chapters").select("id, title"),
  ]);
  const titles = new Map((chapters.data || []).map((row) => [String(row.id), String(row.title || "")]));
  for (const row of lessons.data || []) {
    map.set(String(row.id), {
      title: String(row.title || ""),
      chapterTitle: titles.get(String(row.chapter_id || "")) || "",
    });
  }
  return map;
}

export async function fetchNumberedTaskWorkRows(): Promise<TaskWorkRow[]> {
  const meta = await fetchLessonMeta();
  const full = await fetchAllRows("student_submissions", "*");
  const rows = full.error
    ? (await fetchAllRows("student_submissions", "student_id, lesson_id, content, submitted_at, updated_at")).data
    : full.data;
  return rows.map((row) => asTaskWorkRow(row, meta)).filter((row) => row.studentId && row.lessonId);
}

export async function fetchCoachTaskLagStudents(students: Student[], now: Date = new Date()): Promise<CoachTaskLagLists> {
  const empty: CoachTaskLagLists = { content: [], idle: [] };
  if (!students.length) return empty;
  const [outline, progress, rows] = await Promise.all([
    fetchLiveTaskOutline(),
    fetchCoachProgressBundle(),
    fetchNumberedTaskWorkRows(),
  ]);
  const tasks = numberedTaskSpecsFromOutline(outline);
  if (!tasks.length) return empty;
  return coachTaskLagStudents(students, tasks, rows, progress.byUser, now);
}
