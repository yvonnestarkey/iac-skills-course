"use client";

import { useEffect, useState, type ReactNode } from "react";
import {
  fetchCoachJournalNeedAudit,
  journalNeedAuditLabel,
  type JournalNeedEvent,
} from "@/lib/journal-needs";
import { MONTHS, parseISO } from "@/lib/dates";
import {
  fetchCoachStudyJournal,
  JOURNAL_NEEDS,
  JOURNAL_PLAN,
  JOURNAL_STUDIED,
  JOURNAL_WEEKDAYS,
  JOURNAL_WHERE,
  journalChoiceLabel,
  journalDayFilled,
  journalMood,
  journalWeekDates,
  journalWeekLabel,
  type StudyJournalWeek,
} from "@/lib/study-journal";

function journalDayDateLabel(date: string): string {
  const day = parseISO(date);
  return `${day.getDate()} ${MONTHS[day.getMonth()]}`;
}

function DayField({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="coach-journal-field">
      <p className="kicker">{label}</p>
      {children}
    </div>
  );
}

function DaySummary({ date, weekday, week }: { date: string; weekday: string; week: StudyJournalWeek }) {
  const day = week.days[date];
  if (!journalDayFilled(day)) return null;
  const mood = journalMood(day.mood);
  const studied = journalChoiceLabel(JOURNAL_STUDIED, day.studied);
  const plan = journalChoiceLabel(JOURNAL_PLAN, day.stuckToPlan);
  const studyLine = [studied, day.studiedWhat].filter(Boolean).join(" · ");
  const questions =
    day.questionsDone != null && day.questionsDone > 0
      ? `${day.questionsDone} question${day.questionsDone === 1 ? "" : "s"}`
      : "";
  return (
    <article className="coach-journal-day">
      <h3>
        <span>{weekday}</span>
        <span className="muted small">{journalDayDateLabel(date)}</span>
      </h3>
      {studyLine || questions ? (
        <DayField label="Did they study?">
          {studyLine ? <p>{studyLine}</p> : null}
          {questions ? <p className="muted small">{questions}</p> : null}
        </DayField>
      ) : null}
      {plan ? (
        <DayField label="Stuck to plan">
          <p>{plan}</p>
        </DayField>
      ) : null}
      {mood ? (
        <DayField label="How did today go?">
          <p>
            {mood.emoji} {mood.label}
          </p>
        </DayField>
      ) : null}
      {day.note ? (
        <DayField label="Note">
          <p className="coach-journal-note">{day.note}</p>
        </DayField>
      ) : null}
    </article>
  );
}

export default function CoachStudyJournalPanel({ studentId }: { studentId: string }) {
  const [hidden, setHidden] = useState(false);
  const [weeks, setWeeks] = useState<StudyJournalWeek[]>([]);
  const [needs, setNeeds] = useState<JournalNeedEvent[]>([]);
  const [error, setError] = useState("");
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    Promise.all([fetchCoachStudyJournal(studentId), fetchCoachJournalNeedAudit(studentId)]).then(([result, audit]) => {
      if (cancelled) return;
      setHidden(result.hidden || audit.hidden);
      setWeeks(result.weeks);
      setNeeds(audit.events);
      setError(result.error || audit.error || "");
      setReady(true);
    });
    return () => {
      cancelled = true;
    };
  }, [studentId]);

  return (
    <section className="card">
      <h2>Study journal</h2>
      {!ready ? <p className="muted small">Loading…</p> : null}
      {error ? <p className="muted small">{error}</p> : null}
      {ready && hidden ? <p>This student kept their study journal private.</p> : null}
      {ready && !hidden && !weeks.length && !needs.length ? <p className="muted">No study journal entries yet.</p> : null}
      {ready && !hidden && needs.length ? (
        <div className="coach-journal-need-audit">
          <h3>Needs history</h3>
          <ol>
            {needs.map((event) => (
              <li key={event.id}>
                <strong>{journalNeedAuditLabel(event)}</strong>
                <span className="muted small">
                  Week of {journalWeekLabel(event.weekStart)}
                  {event.contactedAt ? " · contacted" : event.clearedAt ? " · changed" : " · waiting"}
                </span>
              </li>
            ))}
          </ol>
        </div>
      ) : null}
      {weeks.map((week) => {
        const dates = journalWeekDates(week.weekStart);
        return (
          <article key={week.weekStart} className="coach-journal-week">
            <h3>{journalWeekLabel(week.weekStart)}</h3>
            <dl className="fact-list">
              {week.examOn ? (
                <div>
                  <dt>Exam date</dt>
                  <dd>{week.examOn}</dd>
                </div>
              ) : null}
              {week.weekGoals ? (
                <div>
                  <dt>This week’s goals</dt>
                  <dd>{week.weekGoals}</dd>
                </div>
              ) : null}
              {week.lastQuestion ? (
                <div>
                  <dt>Last question</dt>
                  <dd>{week.lastQuestion}</dd>
                </div>
              ) : null}
              {week.questionsPerWeek != null ? (
                <div>
                  <dt>Questions per week</dt>
                  <dd>{week.questionsPerWeek}</dd>
                </div>
              ) : null}
              {week.whereIAm ? (
                <div>
                  <dt>Where they want to be</dt>
                  <dd>{journalChoiceLabel(JOURNAL_WHERE, week.whereIAm)}</dd>
                </div>
              ) : null}
              {week.weekNeed ? (
                <div>
                  <dt>What they need</dt>
                  <dd>
                    {journalChoiceLabel(JOURNAL_NEEDS, week.weekNeed)}
                    {week.weekNeedOther ? ` · ${week.weekNeedOther}` : ""}
                  </dd>
                </div>
              ) : null}
            </dl>
            <div className="coach-journal-days">
              {dates.map((date, index) => (
                <DaySummary key={date} date={date} weekday={JOURNAL_WEEKDAYS[index]} week={week} />
              ))}
            </div>
          </article>
        );
      })}
    </section>
  );
}
