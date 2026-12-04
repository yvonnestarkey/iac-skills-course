"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import AnnotatedCase from "@/components/reading/AnnotatedCase";
import { Choice, Pill, ResultRange, StepStrip, Tile, fmt } from "@/components/reading/parts";
import {
  attemptForExercise,
  buildAttempt,
  caseWords,
  examReadMinutes,
  EXAM,
  markingFromAttempt,
  notedNotUsed,
  paceBand,
  paceWindow,
  proximityTable,
  readingNote,
  READING_ONCE_COPY,
  cleanLiveEmail,
  recommendUnused,
  rtfqRead,
  sentencesOf,
  type Delivered,
  type DrillAttempt,
  type DrillExercise,
  type DrillNote,
  type Marking,
} from "@/lib/reading-drills";
import CoachReadingReset from "@/components/reading/CoachReadingReset";
import { fetchReadingHistory, saveDrillAttempt } from "@/lib/reading-drills-store";
import { useStudentSession } from "@/lib/student-session";

/** A random id kept in this browser, so the live link's daily marking limit is per student, not per shared wifi. */
function liveBrowserId(): string {
  try {
    const key = "rd-live-browser";
    const found = window.localStorage.getItem(key);
    if (found) return found;
    const id = crypto.randomUUID();
    window.localStorage.setItem(key, id);
    return id;
  } catch {
    return "";
  }
}

const STEPS = ["Read", "Recall", "RTFQ", "Index", "Answer", "Feedback"];
type Stage = "intro" | "read" | "recall" | "rtfq" | "index" | "answer" | "marking" | "self" | "feedback";
const STEP_OF: Record<Stage, number> = { intro: 0, read: 0, recall: 1, rtfq: 2, index: 3, answer: 4, marking: 5, self: 5, feedback: 5 };

/**
 * One practice exercise. `embedded` = shown inside a course lesson, which completes when the feedback appears.
 * `live` = the open live-session link (/live/<id>): no sign-in, no once-only rule, nothing saved, its own marking route.
 */
export default function DrillFlow({ exercise: ex, embedded = false, live: liveSession = false, liveClosesLabel = "", onComplete }: {
  exercise: DrillExercise;
  embedded?: boolean;
  live?: boolean;
  /** Set when the live link has a closing time, e.g. "20:00 SAST, 4 December". */
  liveClosesLabel?: string;
  onComplete?: () => void;
}) {
  const { user } = useStudentSession();
  const [pool, setPool] = useState<DrillExercise[]>([]);
  const [session, setSession] = useState(0);
  const seed = useMemo(() => Math.floor(Math.random() * 100000), [session]);
  const [stage, setStage] = useState<Stage>("intro");
  const [t0, setT0] = useState<number | null>(null);
  const [readSec, setReadSec] = useState(0);
  const [recall, setRecall] = useState<(number | null)[]>(ex.recall.map(() => null));
  const [pick, setPick] = useState<{ shape: number | null; lens: number | null; dir: number[] }>({ shape: null, lens: null, dir: [] });
  const [notes, setNotes] = useState<DrillNote[]>([]);
  const [answer, setAnswer] = useState("");
  const [answerStart, setAnswerStart] = useState<number | null>(null);
  const [answerSec, setAnswerSec] = useState(0);
  const [marking, setMarking] = useState<Marking | null>(null);
  const [selfReason, setSelfReason] = useState("");
  const [attempt, setAttempt] = useState<DrillAttempt | null>(null);
  const [saveMsg, setSaveMsg] = useState("");
  const [history, setHistory] = useState<DrillAttempt[]>([]);
  const [ready, setReady] = useState(!user || liveSession);
  const [liveEmail, setLiveEmail] = useState("");
  const [liveUsedMsg, setLiveUsedMsg] = useState("");
  const [liveChecking, setLiveChecking] = useState(false);
  useEffect(() => {
    if (!liveSession) return;
    let saved = "";
    try {
      saved = window.localStorage.getItem("rd-live-email") || "";
    } catch {}
    setLiveEmail((cur) => cur || saved || user?.email || "");
  }, [liveSession, user?.email]);

  useEffect(() => {
    if (liveSession) return;
    if (!user?.id) {
      setReady(true);
      return;
    }
    fetchReadingHistory(user.id).then((h) => {
      setHistory(h.attempts);
      const prior = attemptForExercise(h.attempts, ex.id);
      if (prior) {
        setAttempt(prior);
        setMarking(markingFromAttempt(ex, prior));
        setStage("feedback");
        setSaveMsg(READING_ONCE_COPY);
      }
      setReady(true);
    });
  }, [user?.id, ex, liveSession]);
  useEffect(() => {
    if (embedded || liveSession) return;
    fetch("/api/reading/exercises")
      .then((response) => response.json().catch(() => ({})))
      .then((payload) => {
        const extras = Array.isArray(payload.exercises) ? payload.exercises : [];
        setPool(extras.filter((item: DrillExercise) => item?.id && item?.title && item?.required));
      });
  }, [embedded, liveSession]);
  const top = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!embedded) window.scrollTo({ top: 0 });
    else if (stage !== "intro") top.current?.scrollIntoView({ block: "start" });
  }, [stage, embedded]);

  const words = caseWords(ex);
  const [lo, hi] = paceWindow(words);
  /**
   * Time to set aside on the live link: at least 30 minutes (Yvonne's choice: better to overestimate). Longer exercises get
   * a slow read, about 8 minutes for recall, RTFQ and notes, the answer, and 10 to read the results, rounded up to 5.
   */
  const liveMinutes = Math.max(30, Math.ceil((hi / 60 + 8 + ex.answer_minutes + 10) / 5) * 5);
  const phase = stage === "read" ? "read" : "post";
  const addNote = (n: Omit<DrillNote, "id" | "crossed" | "phase">) =>
    setNotes((cur) => [...cur, { ...n, id: (cur.at(-1)?.id || 0) + 1, crossed: false, phase }]);
  const crossNote = (id: number) => setNotes((cur) => cur.map((n) => (n.id === id ? { ...n, crossed: true } : n)));
  const live = notes.filter((n) => !n.crossed).length;
  const caseView = (
    <AnnotatedCase sections={ex.case} notes={notes} phase={phase} onAdd={addNote} onCross={crossNote} />
  );
  const required = (
    <div className="rd-required">
      <b>Required</b>
      <span>{ex.required}</span>
      <span className="rd-marks">({ex.marks} marks)</span>
    </div>
  );

  const finish = async (m: Marking, by: "model" | "self", callId?: string | null) => {
    const a = buildAttempt({
      ex,
      readSec,
      answerSec,
      totalSec: t0 ? (Date.now() - t0) / 1000 : 0,
      recallPicks: recall.map((r) => (r == null ? -1 : r)),
      read: rtfqRead(ex, { shape: pick.shape ?? -1, lens: pick.lens ?? -1, dir: pick.dir }),
      notes,
      answer,
      marking: m,
      markedBy: by,
      markCallId: callId,
    });
    setMarking(m);
    setAttempt(a);
    setStage("feedback");
    onComplete?.();
    if (liveSession) {
      setSaveMsg("Saving your attempt…");
      try {
        const res = await fetch("/api/reading/live-attempt", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email: liveEmail, browserId: liveBrowserId(), attempt: { ...a, points: m.points || [] }, liveCallId: callId ?? null }),
        });
        const data = await res.json().catch(() => ({}));
        setSaveMsg(res.ok ? `Saved under ${cleanLiveEmail(liveEmail)}.` : `Not saved: ${data.error || "please tell your coach."}`);
      } catch {
        setSaveMsg("Not saved: the connection dropped. Please tell your coach.");
      }
      return;
    }
    if (!user?.id) return setSaveMsg("Sign in to keep your results.");
    const res = await saveDrillAttempt(user.id, a);
    setSaveMsg(res.ok ? "Saved to your record." : `Not saved: ${res.error}`);
    if (res.ok) setHistory((h) => [...h, a]);
  };

  const submit = async () => {
    setAnswerSec(answerStart ? (Date.now() - answerStart) / 1000 : 0);
    setStage("marking");
    try {
      const res = await fetch(liveSession ? "/api/reading/live-mark" : "/api/reading/mark", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ exerciseId: ex.id, answer, ...(liveSession ? { browserId: liveBrowserId() } : {}) }),
      });
      const data = await res.json();
      if (res.ok && data.marking) return finish(data.marking as Marking, "model", data.markCallId);
      setSelfReason(data.reason || data.error || "Automatic marking is not available.");
    } catch {
      setSelfReason("Automatic marking is not available.");
    }
    setStage("self");
  };

  if (!ready) {
    return <p className="muted">Loading your reading record…</p>;
  }

  return (
    <article ref={top} className={embedded ? "rd-page rd-embedded" : "lesson-body wide rd-page"}>
      {embedded ? null : liveSession ? (
        <p className="muted small">Live session · {ex.title} · {ex.area}</p>
      ) : (
        <p className="muted small">
          <Link href="/student/reading">Reading & RTFQ Tool</Link> · {ex.title} · {ex.area}
        </p>
      )}
      <div className="rd-tool-top">
        <StepStrip names={STEPS} step={STEP_OF[stage]} t0={t0} countdownFrom={stage === "answer" ? ex.answer_minutes * 60 : undefined} countdownStart={answerStart} />
        {liveSession ? null : <CoachReadingReset
          kind="exercise"
          taskKey={ex.id}
          onReset={() => {
            setStage("intro");
            setT0(null);
            setReadSec(0);
            setRecall(ex.recall.map(() => null));
            setPick({ shape: null, lens: null, dir: [] });
            setNotes([]);
            setAnswer("");
            setAnswerStart(null);
            setAnswerSec(0);
            setMarking(null);
            setSelfReason("");
            setAttempt(null);
            setSaveMsg("");
            setHistory((current) => current.filter((row) => row.exercise_id !== ex.id));
            setSession((n) => n + 1);
          }}
        />}
      </div>

      {stage === "intro" ? (
        <div className="rd-stack">
          {embedded ? <h2>{ex.title} · {ex.area}</h2> : <h1>{ex.title}</h1>}
          {liveSession ? (
            <>
              <p className="rd-note">
                You need about <b>{liveMinutes} minutes</b> to complete this task. Once you start it, you need to complete it: you cannot come back
                to it later, so make sure you set this time aside.
              </p>
              <h2>How the task works</h2>
              <ul className="rd-live-steps">
                <li>
                  The case study and the required will appear. The clock runs while you read.
                  <ul>
                    <li>You can make notes on the case study by clicking on any word and adding a note. (There is NO highlight function.)</li>
                  </ul>
                </li>
                <li>After you&apos;ve read it, you&apos;ll answer a few multiple-choice questions about the information you&apos;ve read. The case is hidden while you answer them.</li>
                <li>Then you&apos;ll break down the required using the tools I&apos;ve given you (shape, direction and lens).</li>
                <li>You&apos;ll get back to the case study, and you can make more notes, now that you&apos;ve broken down the required.</li>
                <li>Once you&apos;re done, you need to answer the question. You have {ex.answer_minutes} minutes.</li>
                <li>
                  After submitting, you&apos;ll get a results page. This will not be emailed to you, so please read it and take the details you need,
                  or use the <b>Download my results (PDF)</b> button on that page. (I will get these results from your attempt as well.)
                </li>
              </ul>
            </>
          ) : null}
          {liveSession ? null : <p>
            Read the case and the required once, at exam pace, and index it as you go: click any word to write a short note in the margin,
            the way you would on a printed case. When you finish, the case is hidden and you answer {ex.recall.length} questions on what
            the case is about. Then it opens again, with your notes, for the rest of the exercise.
          </p>}
          {liveSession ? null : <p className="rd-note">
            Exam pace for this case, reading and making notes: <b>{fmt(lo)} to {fmt(hi)}</b> (100 to 150 words a minute). The clock runs while you read.
          </p>}
          {liveSession ? (
            <div className="rd-sheet rd-stack rd-live-email">
              <label className="rd-eyebrow" htmlFor="rd-live-email">Your email address</label>
              <input
                id="rd-live-email"
                type="email"
                autoComplete="email"
                value={liveEmail}
                onChange={(e) => setLiveEmail(e.target.value)}
                placeholder="you@example.com"
              />
              <span className="muted small">
                Use the email address that you&apos;ve used to register for the Skills course. Each email address can do this task once.
              </span>
              {liveUsedMsg ? <span className="rd-miss small">{liveUsedMsg}</span> : null}
              {liveClosesLabel ? <span className="small"><b>This exercise closes at {liveClosesLabel}.</b></span> : null}
            </div>
          ) : (
            <p className="muted small">{READING_ONCE_COPY}</p>
          )}
          <div>
            <button
              className="primary"
              disabled={liveSession && (!cleanLiveEmail(liveEmail) || liveChecking)}
              onClick={async () => {
                if (liveSession) {
                  setLiveUsedMsg("");
                  setLiveChecking(true);
                  const used = await fetch("/api/reading/live-used", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ email: liveEmail, exerciseId: ex.id }),
                  })
                    .then((r) => r.json())
                    .then((d) => Boolean(d.used))
                    .catch(() => false);
                  setLiveChecking(false);
                  if (used) {
                    setLiveUsedMsg("This email address has already done this task, so it can't be started again. If you think this is a mistake, contact your coach.");
                    return;
                  }
                  try {
                    window.localStorage.setItem("rd-live-email", cleanLiveEmail(liveEmail));
                  } catch {}
                }
                setT0(Date.now());
                setStage("read");
              }}
            >
              Start reading
            </button>
          </div>
        </div>
      ) : null}

      {stage === "read" ? (
        <div className="rd-stack">
          <p className="muted">Click a word to add a note. Keep notes short: an index, not a summary. Notes you make now are blue.</p>
          {required}
          <div className="rd-sheet">{caseView}</div>
          <div className="rd-row">
            <button className="primary" onClick={() => { setReadSec(t0 ? (Date.now() - t0) / 1000 : 0); setStage("recall"); }}>
              I&apos;ve finished reading
            </button>
            <span className="muted small">
              {live} notes · exam pace {fmt(lo)}–{fmt(hi)} · the case is hidden next
            </span>
          </div>
        </div>
      ) : null}

      {stage === "recall" ? (
        <div className="rd-stack">
          <h2>What is this case about?</h2>
          <p className="muted">No looking back. These are the things you should carry in your head after one read, not figures.</p>
          {ex.recall.map((q, qi) => (
            <fieldset key={qi} className="rd-sheet rd-q">
              <legend>{q.question}</legend>
              <Choice name={`rc${qi}`} options={q.options} seed={seed + qi} value={recall[qi]} onChange={(v) => setRecall((r) => r.map((x, i) => (i === qi ? (v as number) : x)))} />
            </fieldset>
          ))}
          <div>
            <button className="primary" disabled={recall.some((r) => r == null)} onClick={() => setStage("rtfq")}>
              Next: RTFQ
            </button>
          </div>
        </div>
      ) : null}

      {stage === "rtfq" ? (
        <div className="rd-stack">
          <h2>What is the required asking for?</h2>
          <p className="muted">Break it down before you answer it. Your case and notes are below.</p>
          {required}
          <fieldset className="rd-sheet rd-q">
            <legend>Shape: what kind of answer does it want?</legend>
            <Choice name="shape" options={ex.rtfq.shape.options} seed={seed + 11} value={pick.shape} onChange={(v) => setPick((p) => ({ ...p, shape: v as number }))} />
          </fieldset>
          <fieldset className="rd-sheet rd-q">
            <legend>Directions: tick every condition the required sets</legend>
            <p className="muted small">Look for exclusions, named items, the level, and decision rules. Tick all that apply.</p>
            <Choice name="dir" multi options={ex.rtfq.directions.options.map((o) => o.text)} seed={seed + 12} value={pick.dir} onChange={(v) => setPick((p) => ({ ...p, dir: v as number[] }))} />
          </fieldset>
          <fieldset className="rd-sheet rd-q">
            <legend>Lens: from whose point of view, or at what angle?</legend>
            <Choice name="lens" options={ex.rtfq.lens.options} seed={seed + 13} value={pick.lens} onChange={(v) => setPick((p) => ({ ...p, lens: v as number }))} />
          </fieldset>
          <div>
            <button className="primary" disabled={pick.shape == null || pick.lens == null} onClick={() => setStage("index")}>
              Next: index for marks
            </button>
          </div>
          <details className="rd-sheet" open>
            <summary className="rd-eyebrow">The case and your notes</summary>
            {caseView}
          </details>
        </div>
      ) : null}

      {stage === "index" ? (
        <div className="rd-stack">
          <h2>Index the case for this required</h2>
          <p className="muted">
            Now you know what is asked, go back over the case. Add a note wherever there is a mark to earn; these notes are red. Cross out
            notes that no longer fit: click a note to cross it out. Nothing is erased, just as on paper.
          </p>
          {required}
          <div className="rd-sheet">{caseView}</div>
          <div className="rd-row">
            <button className="primary" onClick={() => { setAnswerStart(Date.now()); setStage("answer"); }}>
              Next: answer
            </button>
            <span className="muted small">{live} notes in use</span>
          </div>
        </div>
      ) : null}

      {stage === "answer" ? (
        <div className="rd-stack">
          <h2>Answer the required · {ex.answer_minutes} minutes</h2>
          <p className="muted">Short points are fine, as long as each one ties a case fact to what the required asks. The clock counts down; you can run over, but it is recorded.</p>
          {required}
          <details className="rd-sheet" open>
            <summary className="rd-eyebrow">The case and your notes</summary>
            {caseView}
          </details>
          <label className="rd-eyebrow" htmlFor="rd-answer">Your answer</label>
          <textarea id="rd-answer" className="rd-answer" value={answer} onChange={(e) => setAnswer(e.target.value)} placeholder="Type your answer here." />
          <div className="rd-row">
            <button className="primary" disabled={answer.trim().split(/\s+/).length < 15} onClick={submit}>
              Submit for feedback
            </button>
            <span className="muted small">{answer.trim() ? answer.trim().split(/\s+/).length : 0} words</span>
          </div>
        </div>
      ) : null}

      {stage === "marking" ? <p className="rd-stack">Marking your answer against the marker&apos;s rows…</p> : null}

      {stage === "self" ? <SelfMark ex={ex} answer={answer} reason={selfReason} onDone={(m) => finish(m, "self")} /> : null}

      {stage === "feedback" && attempt && marking ? (
        <Feedback ex={ex} a={attempt} marking={marking} notes={notes} pick={pick} saveMsg={saveMsg} history={history} pool={pool} embedded={embedded} live={liveSession} liveEmail={cleanLiveEmail(liveEmail)} />
      ) : null}
    </article>
  );
}

function SelfMark({ ex, answer, reason, onDone }: { ex: DrillExercise; answer: string; reason: string; onDone: (m: Marking) => void }) {
  const [rows, setRows] = useState<Set<string>>(new Set());
  const [rt, setRt] = useState<Record<"shape" | "dir" | "lens", Delivered | null>>({ shape: null, dir: null, lens: null });
  const asks = {
    shape: ex.rtfq.shape.options[ex.rtfq.shape.correct],
    dir: ex.rtfq.directions.options.filter((o) => o.required).map((o) => o.text).join("; "),
    lens: ex.rtfq.lens.options[ex.rtfq.lens.correct],
  };
  return (
    <div className="rd-stack">
      <h2>Mark your own answer</h2>
      <p className="muted">{reason} Compare your answer with the marker&apos;s rows, and tick a row only if you made that point and tied it to the case.</p>
      <div className="rd-sheet rd-answer-view">{answer}</div>
      <fieldset className="rd-sheet rd-q">
        <legend>The marker&apos;s rows</legend>
        <div className="rd-opts">
          {ex.rows.map((r) => (
            <label key={r.id} className={`rd-opt${rows.has(r.id) ? " on" : ""}`}>
              <input type="checkbox" checked={rows.has(r.id)} onChange={() => setRows((cur) => { const n = new Set(cur); if (n.has(r.id)) n.delete(r.id); else n.add(r.id); return n; })} />
              <span>
                {r.point} <span className={`rd-prox ${r.skill || r.proximity}`}>{r.skill || r.proximity}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      {(["shape", "dir", "lens"] as const).map((k) => (
        <fieldset key={k} className="rd-sheet rd-q">
          <legend>{k === "dir" ? "Directions" : k[0].toUpperCase() + k.slice(1)}: did your answer deliver this?</legend>
          <p className="muted small">{asks[k]}</p>
          <div className="rd-row">
            {(["yes", "partly", "no"] as Delivered[]).map((v) => (
              <label key={v} className={`rd-opt${rt[k] === v ? " on" : ""}`}>
                <input type="radio" name={`self-${k}`} checked={rt[k] === v} onChange={() => setRt((c) => ({ ...c, [k]: v }))} />
                <span>{v[0].toUpperCase() + v.slice(1)}</span>
              </label>
            ))}
          </div>
        </fieldset>
      ))}
      <div>
        <button
          className="primary"
          disabled={!rt.shape || !rt.dir || !rt.lens}
          onClick={() =>
            onDone({
              rtfq: { shape: { delivered: rt.shape!, note: "" }, dir: { delivered: rt.dir!, note: "" }, lens: { delivered: rt.lens!, note: "" } },
              rows: Object.fromEntries(ex.rows.map((r) => [r.id, { earned: rows.has(r.id), evidence: "" }])),
              traps: [],
              fix: "",
            })
          }
        >
          See my feedback
        </button>
      </div>
    </div>
  );
}

function Feedback({ ex, a, marking, notes, pick, saveMsg, history, pool, embedded, live = false, liveEmail = "" }: {
  ex: DrillExercise;
  a: DrillAttempt;
  marking: Marking;
  notes: DrillNote[];
  pick: { shape: number | null; lens: number | null; dir: number[] };
  saveMsg: string;
  history: DrillAttempt[];
  pool: DrillExercise[];
  embedded: boolean;
  live?: boolean;
  liveEmail?: string;
}) {
  const words = caseWords(ex);
  const [lo, hi] = paceWindow(words);
  const band = paceBand(a.wpm);
  const noted = new Set(notes.filter((n) => !n.crossed).map((n) => n.sentence));
  const notUsed = notedNotUsed(ex, marking, noted);
  const sents = Object.fromEntries(sentencesOf(ex.case).map((s) => [s.id, s.text]));
  const next = recommendUnused(history, pool);
  const ticked = new Set(pick.dir);
  const misread = ex.rtfq.directions.options.filter((o, i) => o.required !== ticked.has(i));
  const readPill = (k: "shape" | "dir" | "lens") => {
    const v = a.rtfq_read[k];
    return <Pill value={v === 1 ? "yes" : k === "dir" && v >= 0.6 ? "partly" : "no"} />;
  };
  const dims = [
    { k: "shape" as const, name: "Shape", asked: ex.rtfq.shape.options[ex.rtfq.shape.correct], why: ex.rtfq.shape.why },
    { k: "dir" as const, name: "Directions", asked: ex.rtfq.directions.options.filter((o) => o.required).map((o) => o.text).join("; "), why: ex.rtfq.directions.why },
    { k: "lens" as const, name: "Lens", asked: ex.rtfq.lens.options[ex.rtfq.lens.correct], why: ex.rtfq.lens.why },
  ];
  return (
    <div className="rd-stack rd-results">
      {live ? (
        <div className="rd-row rd-no-print">
          <button type="button" className="primary" onClick={() => window.print()}>Download my results (PDF)</button>
          <span className="muted small">In the window that opens, choose &quot;Save as PDF&quot; as the printer.</span>
        </div>
      ) : null}
      {live ? (
        <p className="rd-print-only small">
          {ex.title} · {liveEmail} · {new Date().toLocaleDateString("en-ZA", { day: "numeric", month: "long", year: "numeric" })}
        </p>
      ) : null}
      <div>
        <h1>{a.signals.length ? "Here is where the marks went" : "Clean on both skills"}</h1>
        <p className="muted small">
          Total time {fmt(a.total_sec)}. {a.marked_by === "model" ? "Marked automatically against the marker's rows." : "Self-marked against the marker's rows."} {saveMsg}
        </p>
      </div>
      <ResultRange pct={a.grade.pct} potPct={a.grade.potPct} />
      {a.signals.length ? <p className="rd-signal"><b>Signals:</b> {a.signals.join(" · ")}</p> : null}
      {a.fix ? <p className="rd-note"><b>Fix this first:</b> {a.fix}</p> : null}

      <div className="rd-tiles">
        <Tile label="Reading pace" big={<>{a.wpm} <small>words / min</small></>} sub={<><b>{band.label}</b> · {fmt(a.read_sec)} (exam pace {fmt(lo)}–{fmt(hi)}) · a full exam case would take you about {examReadMinutes(a.wpm)} min (budget {EXAM.readMin}–{EXAM.readMax})</>} />
        <Tile label="Absorption" big={`${a.recall} / ${a.recall_n}`} sub="core points absorbed, with the case hidden" />
        <Tile label="Direct treasure" big={`${a.buried_treasure.dEarn} / ${a.buried_treasure.dRows}`} sub={`rows earned · you noted ${a.buried_treasure.dSpot} of ${a.buried_treasure.dTot} clues`} />
        <Tile label="Indirect treasure" big={`${a.buried_treasure.iEarn} / ${a.buried_treasure.iRows}`} sub={`rows earned · you noted ${a.buried_treasure.iSpot} of ${a.buried_treasure.iTot} clues`} />
      </div>
      <p className="muted small">{readingNote(a.wpm, a.recall / a.recall_n)}</p>

      <section className="rd-sheet rd-stack">
        <h2>RTFQ: what you were supposed to see, and how it should have shaped your answer</h2>
        <div className="rd-table-wrap">
          <table className="rd-table">
            <thead>
              <tr><th>Dimension</th><th>Read it?</th><th>Delivered it?</th><th>What the required asked for</th></tr>
            </thead>
            <tbody>
              {dims.map((d) => (
                <tr key={d.k}>
                  <td><b>{d.name}</b></td>
                  <td className="c">{readPill(d.k)}</td>
                  <td className="c"><Pill value={a.rtfq_delivered[d.k]} /></td>
                  <td>
                    {d.asked}
                    {marking.rtfq[d.k].note ? <div className="muted small">On your page: {marking.rtfq[d.k].note}</div> : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {misread.length ? (
          <p className="muted small">
            <b>Directions you misread:</b> {misread.map((o) => `${o.required ? "missed" : "wrongly ticked"} “${o.text}”`).join("; ")}.
          </p>
        ) : null}
        <p className="muted small">Read it but did not deliver it means you knew what was asked and still drifted. Not read means the reading itself is the problem.</p>
        {dims.map((d) => (
          <p key={d.k}><b>{d.name}.</b> {d.why}</p>
        ))}
      </section>

      <AnswerMarked ex={ex} answer={a.answer} marking={marking} />

      <section className="rd-sheet rd-stack">
        <h2>Buried Treasure: the marker&apos;s rows</h2>
        {notUsed.length ? (
          <p className="rd-note">
            You made a note on the clue for {notUsed.length} row{notUsed.length === 1 ? "" : "s"} but did not turn it into a point. You saw the treasure and left it in the ground.
          </p>
        ) : null}
        {marking.traps.length ? (
          <p className="rd-signal">You used information the required rules out: {marking.traps.map((id) => `“${sents[id] || id}”`).join(" ")}</p>
        ) : null}
        <div className="rd-table-wrap">
          <table className="rd-table">
            <thead>
              <tr><th>Point the marker rewards</th><th>Type</th><th>Clue noted</th><th>Earned</th></tr>
            </thead>
            <tbody>
              {ex.rows.map((r) => {
                const m = marking.rows[r.id];
                const sp = r.clues.length ? r.clues.some((c) => noted.has(c)) : null;
                return (
                  <tr key={r.id}>
                    <td>
                      {r.point}
                      {m?.evidence ? <div className="muted small">You wrote: “{m.evidence}”</div> : null}
                    </td>
                    <td className="c"><span className={`rd-prox ${r.skill || r.proximity}`}>{r.skill || r.proximity}</span></td>
                    <td className="c">{sp == null ? "–" : sp ? <span className="rd-ok">Yes</span> : <span className="rd-miss">No</span>}</td>
                    <td className="c">{m?.earned ? <span className="rd-ok">Yes</span> : <span className="rd-miss">No</span>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="muted small">Direct: the case states it, you only need to spot it and use it. Indirect: the case gives a clue and you take one step (apply a rule, draw the conclusion).</p>
        {ex.caps?.length ? (
          <p className="muted small">The marker caps some groups: {ex.caps.map((c) => c.label || `${c.rows.join(", ")} max ${c.max}`).join(" · ")}. Your result range already applies these.</p>
        ) : null}
      </section>

      <ProximityLesson ex={ex} marking={marking} noted={noted} />

      {live ? (
        <section className="rd-sheet rd-stack">
          <h2>Keep this page open</h2>
          <p>We will go through the marker&apos;s rows together in the session. Look at the Direct rows you missed first: the case handed you those.</p>
          <p className="muted small">
            Want more practice like this? It is part of the <a href="https://iac.accountingstudyadvice.com/">IAC Skills Course</a>.
          </p>
        </section>
      ) : embedded ? (
        <p className="muted small">This lesson is now marked complete. Your result is saved to your record.</p>
      ) : (
      <section className="rd-sheet rd-row">
        <div>
          <span className="rd-eyebrow">Next</span>
          <h2>{next ? next.exercise.title : "All exercises used"}</h2>
          <p className="muted small">{next ? next.reason : READING_ONCE_COPY}</p>
        </div>
        <div className="rd-row rd-push">
          <Link href="/student/reading">Back to Reading & RTFQ Tool</Link>
          {next ? <a className="primary" href={`/student/reading/${next.exercise.id}`}>Start</a> : null}
        </div>
      </section>
      )}
    </div>
  );
}

/** The student's own answer, point by point: would each point get a mark, and what is that point missing? */
function AnswerMarked({ ex, answer, marking }: { ex: DrillExercise; answer: string; marking: Marking }) {
  const points = marking.points || [];
  const rowPoint = Object.fromEntries(ex.rows.map((r) => [r.id, r.point]));
  const earned = points.filter((p) => p.earned).length;
  return (
    <section className="rd-sheet rd-stack">
      <h2>Your answer, marked point by point</h2>
      {points.length ? (
        <>
          <p className="muted">
            {earned} of your {points.length} point{points.length === 1 ? "" : "s"} would earn a mark. For each one that doesn&apos;t, the right-hand column says what that point is missing.
          </p>
          <div className="rd-table-wrap">
            <table className="rd-table rd-points">
              <thead>
                <tr><th>#</th><th>What you wrote</th><th>Mark?</th><th>Why, or what it is missing</th></tr>
              </thead>
              <tbody>
                {points.map((p, i) => (
                  <tr key={i} className={p.earned ? "earned" : "missed"}>
                    <td className="c">{i + 1}</td>
                    <td className="rd-quote">{p.text}</td>
                    <td className="c">{p.earned ? <span className="rd-ok">1 mark</span> : <span className="rd-miss">No mark</span>}</td>
                    <td>{p.earned ? <span className="muted">Earns: {rowPoint[p.row || ""] || p.row}</span> : p.missing || "This point does not match anything the marker rewards."}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="muted small">A point that earns nothing is time spent in the exam with no return. Compare it with the marker&apos;s rows below to see the version that would have scored.</p>
        </>
      ) : (
        <>
          <p className="muted">
            This answer was not marked point by point (it was self-marked, or marked before this was added). Here it is as you wrote it, to read next to the marker&apos;s rows below.
          </p>
          <div className="rd-answer-view">{answer}</div>
        </>
      )}
    </section>
  );
}

/** After the marking: every mark with the case wording that held it, and why it is Direct, Indirect or Thinking. */
function ProximityLesson({ ex, marking, noted }: { ex: DrillExercise; marking: Marking; noted: Set<string> }) {
  const t = proximityTable(ex);
  const groups = [
    { key: "direct", title: "Direct: the case states it", items: t.direct },
    { key: "indirect", title: "Indirect: a clue in the case, plus one step", items: t.indirect },
    { key: "thinking", title: "Thinking: no clue in the case", items: t.thinking },
  ].filter((g) => g.items.length);
  return (
    <section className="rd-sheet rd-stack">
      <h2>Direct or Indirect? How the case hid the marks</h2>
      <p className="muted">
        Read across each row: what the case said, the point the marker rewarded, and why it counts as Direct or Indirect. Next time, look
        for the same kind of wording while you read.
      </p>
      {groups.map((g) => (
        <div key={g.key} className="rd-stack rd-prox-group">
          <h3><span className={`rd-prox ${g.key}`}>{g.key}</span> {g.title}</h3>
          <div className="rd-table-wrap">
            <table className="rd-table rd-prox-table">
              <thead>
                <tr><th>What the case said</th><th>The point it gives</th><th>Why it is {g.key}</th><th>You</th></tr>
              </thead>
              <tbody>
                {g.items.map(({ row, caseText, why }) => {
                  const wasNoted = row.clues.some((c) => noted.has(c));
                  const earned = Boolean(marking.rows[row.id]?.earned);
                  return (
                    <tr key={row.id}>
                      <td className="rd-quote">{caseText.length ? caseText.map((q, i) => <div key={i}>“{q}”</div>) : <span className="muted">Nothing in the case</span>}</td>
                      <td>{row.point}</td>
                      <td className="muted">{why}</td>
                      <td className="c">
                        {row.clues.length ? <div className={wasNoted ? "rd-ok" : "rd-miss"}>{wasNoted ? "Noted" : "Not noted"}</div> : null}
                        <div className={earned ? "rd-ok" : "rd-miss"}>{earned ? "Earned" : "Not earned"}</div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ))}
      {t.traps.length ? (
        <div className="rd-stack rd-prox-group">
          <h3>Traps: in the case, but no marks</h3>
          <div className="rd-table-wrap">
            <table className="rd-table rd-prox-table">
              <thead>
                <tr><th>What the case said</th><th>Why it earns nothing</th><th>You</th></tr>
              </thead>
              <tbody>
                {t.traps.map(({ sentence, why }) => {
                  const used = marking.traps.includes(sentence.id);
                  return (
                    <tr key={sentence.id}>
                      <td className="rd-quote">“{sentence.text}”</td>
                      <td className="muted">{why}</td>
                      <td className="c"><span className={used ? "rd-miss" : "rd-ok"}>{used ? "Used it" : "Avoided"}</span></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}
    </section>
  );
}
