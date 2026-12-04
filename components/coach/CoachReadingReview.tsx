"use client";

import { useState } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import { READING_CHECK, type AnswerPoint, type DrillAttempt, type DrillExercise, type ReadingCheckResult } from "@/lib/reading-drills";
import {
  accuracyLabel,
  checkNotes,
  followLabel,
  phaseLabel,
  reviewAttempt,
  reviewCheck,
  type CoachNoteReview,
} from "@/lib/reading-review";

function NoteList({ notes }: { notes: CoachNoteReview[] }) {
  if (!notes.length) return <p className="empty">No notes on this attempt.</p>;
  return (
    <ul className="reading-note-list">
      {notes.map((note, index) => (
        <li key={`${note.sentence}-${index}`} className={note.crossed ? "reading-note-crossed" : ""}>
          <p className="reading-note-text">{note.text || "(blank note)"}</p>
          <p className="muted small">
            {note.accuracyLabel}
            {note.wordText ? ` · on “${note.wordText}”` : ""}
            {note.sentenceText ? ` · “${note.sentenceText}”` : ""}
            {` · ${phaseLabel(note.phase)}`}
            {note.crossed ? " · crossed out" : ""}
          </p>
        </li>
      ))}
    </ul>
  );
}

const readLabel = (key: "shape" | "dir" | "lens", value: number | undefined) =>
  value === 1 ? "right" : key === "dir" && (value || 0) >= 0.6 ? "partly" : "missed";

export function DrillReview({
  attempt,
  exercise,
  alwaysOpen = false,
}: {
  attempt: DrillAttempt & { points?: AnswerPoint[] };
  exercise: DrillExercise | null;
  alwaysOpen?: boolean;
}) {
  const [toggled, setOpen] = useState(false);
  const open = alwaysOpen || toggled;
  const review = reviewAttempt(exercise, attempt);
  const noteCount = review.liveNotes.length;
  const notesBySentence = new Map<string, typeof review.notes>();
  for (const note of review.notes) notesBySentence.set(note.sentence, [...(notesBySentence.get(note.sentence) || []), note]);
  const f = review.follow;
  const points = Array.isArray(attempt.points) ? attempt.points : [];
  return (
    <div className="reading-review">
      {alwaysOpen ? null : (
        <button
          className="ghost assignment-feedback-toggle"
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((value) => !value)}
        >
          {open ? "Hide notes" : "Notes & review"}
          {open ? <ChevronUp size={16} aria-hidden="true" /> : <ChevronDown size={16} aria-hidden="true" />}
        </button>
      )}
      {open ? (
        <div className="reading-review-body">
          <section>
            <h3>The attempt at a glance</h3>
            <p className="small">
              Reading {attempt.wpm} words a minute ({Math.round(attempt.read_sec || 0)}s) · recall {attempt.recall}/{attempt.recall_n} ·{" "}
              {noteCount} note{noteCount === 1 ? "" : "s"} in use{review.crossedNotes.length ? `, ${review.crossedNotes.length} crossed out` : ""} ·
              answer time {Math.round((attempt.answer_sec || 0) / 60)} min
            </p>
            <p className="small">
              <b>RTFQ, reading the required:</b> Shape {readLabel("shape", attempt.rtfq_read?.shape)}, Directions{" "}
              {readLabel("dir", attempt.rtfq_read?.dir)}, Lens {readLabel("lens", attempt.rtfq_read?.lens)}.{" "}
              <b>Delivered in the answer:</b> Shape {attempt.rtfq_delivered?.shape || "?"}, Directions {attempt.rtfq_delivered?.dir || "?"}, Lens{" "}
              {attempt.rtfq_delivered?.lens || "?"}.
            </p>
            {attempt.fix ? <p className="rd-note small"><b>Fix this first:</b> {attempt.fix}</p> : null}
          </section>

          {exercise ? (
            <section>
              <h3>From plan to answer</h3>
              <p>
                Of the {f["planned-used"] + f["planned-not-used"] + f["unplanned-used"] + f.missed} points in the case:{" "}
                <span className="rd-ok">{f["planned-used"]} planned and used</span> ·{" "}
                <span className="rd-miss">{f["planned-not-used"]} planned, not used</span> · {f["unplanned-used"]} not planned, but used ·{" "}
                <span className="rd-miss">{f.missed} not planned, missed</span>.
              </p>
              {review.trapNotes.length ? (
                <p className="small">
                  <b>Notes on trap sentences</b> (excluded or not needed by the required):{" "}
                  {review.trapNotes.map((n) => `“${n.text}” on “${n.sentenceText}”`).join(" · ")}
                </p>
              ) : null}
              <div className="rd-table-wrap">
                <table className="rd-table">
                  <thead>
                    <tr>
                      <th>Point the marker rewards</th>
                      <th>Type</th>
                      <th>Their note</th>
                      <th>Earned</th>
                      <th>Follow-through</th>
                    </tr>
                  </thead>
                  <tbody>
                    {review.rows.map((row) => (
                      <tr key={row.id}>
                        <td>
                          {row.point}
                          {row.clueTexts.length ? <div className="muted small">Case: “{row.clueTexts.join(" ")}”</div> : null}
                        </td>
                        <td className="c">
                          <span className={`rd-prox ${row.proximity}`}>{row.proximity}</span>
                        </td>
                        <td>
                          {row.rowNotes.length ? (
                            row.rowNotes.map((n, i) => (
                              <span key={i} className={`coach-note-chip${n.phase === "post" ? " post" : ""}`}>{n.text || "(blank)"}</span>
                            ))
                          ) : (
                            <span className="muted small">none</span>
                          )}
                        </td>
                        <td className="c">
                          <span className={row.earned ? "rd-ok" : "rd-miss"}>{row.earned ? "Yes" : "No"}</span>
                        </td>
                        <td>
                          <span className={row.follow === "planned-used" ? "rd-ok" : row.follow === "unplanned-used" ? "" : "rd-miss"}>
                            {followLabel(row.follow)}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          ) : (
            <p className="muted small">This exercise is no longer in the bank, so the notes cannot be compared to the required.</p>
          )}

          {exercise ? (
            <section>
              <h3>Their case, with their notes</h3>
              <p className="muted small">Blue notes were made while reading, red ones after reading the required. Crossed-out notes are struck through.</p>
              <div className="coach-annotated-case">
                {exercise.case.map((section) => (
                  <div key={section.heading}>
                    <h4>{section.heading}</h4>
                    <p>
                      {section.sentences.map((sentence) => {
                        const on = notesBySentence.get(sentence.id) || [];
                        const tag = sentence.kind === "direct" || sentence.kind === "indirect" ? sentence.kind : sentence.kind ? "trap" : "";
                        return (
                          <span key={sentence.id} className={`coach-sent${tag ? ` ${tag}` : ""}${on.length ? " noted" : ""}`}>
                            {sentence.text}{" "}
                            {on.map((n, i) => (
                              <span key={i} className={`coach-note-chip${n.phase === "post" ? " post" : ""}${n.crossed ? " crossed" : ""}`}>
                                {n.wordText ? `${n.wordText}: ` : ""}{n.text || "(blank)"}
                              </span>
                            ))}{" "}
                          </span>
                        );
                      })}
                    </p>
                  </div>
                ))}
              </div>
              <p className="muted small">Underlined: direct clue (solid), indirect clue (dotted), trap (struck grey).</p>
            </section>
          ) : (
            <section>
              <h3>Notes they made</h3>
              <NoteList notes={review.notes} />
            </section>
          )}

          <section>
            <h3>Their answer</h3>
            {points.length ? (
              <div className="rd-table-wrap">
                <table className="rd-table">
                  <thead>
                    <tr><th>#</th><th>Their point</th><th>Mark?</th><th>What it is missing</th></tr>
                  </thead>
                  <tbody>
                    {points.map((p, i) => (
                      <tr key={i}>
                        <td className="c">{i + 1}</td>
                        <td>{p.text}</td>
                        <td className="c"><span className={p.earned ? "rd-ok" : "rd-miss"}>{p.earned ? `1 mark${p.row ? ` (${p.row})` : ""}` : "No mark"}</span></td>
                        <td>{p.missing}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
            {review.answer ? (
              <details open={!points.length}>
                <summary className="small">Answer as they wrote it</summary>
                <div className="reading-answer">{review.answer}</div>
              </details>
            ) : (
              <p className="empty">No written answer saved.</p>
            )}
          </section>
        </div>
      ) : null}
    </div>
  );
}

export function CheckReview({ check, alwaysOpen = false }: { check: ReadingCheckResult; alwaysOpen?: boolean }) {
  const [toggled, setOpen] = useState(false);
  const open = alwaysOpen || toggled;
  const review = reviewCheck(check, READING_CHECK);
  const notes = checkNotes(check);
  return (
    <div className="reading-review">
      {alwaysOpen ? null : (
        <button
          className="ghost assignment-feedback-toggle"
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((value) => !value)}
        >
          {open ? "Hide notes" : "Notes & review"}
          {open ? <ChevronUp size={16} aria-hidden="true" /> : <ChevronDown size={16} aria-hidden="true" />}
        </button>
      )}
      {open ? (
        <div className="reading-review-body">
          <section>
            <h3>Notes they made</h3>
            {notes.length ? (
              <NoteList
                notes={notes.map((note) => ({
                  ...note,
                  sentenceText: "",
                  accuracy: "unknown" as const,
                  accuracyLabel: accuracyLabel("unknown"),
                }))}
              />
            ) : (
              <p className="empty">
                {check.notes
                  ? `${check.notes} notes were counted, but the wording was not stored on this older attempt.`
                  : "No notes were saved."}
              </p>
            )}
          </section>
          <section>
            <h3>What did not stick</h3>
            {review.missed.length ? (
              review.missed.map((item) => (
                <p key={item.question}>
                  <b>{item.question}</b>
                  <br />
                  Needed: {item.options[item.correct]}
                </p>
              ))
            ) : (
              <p className="muted small">They absorbed every recall point.</p>
            )}
          </section>
        </div>
      ) : null}
    </div>
  );
}
