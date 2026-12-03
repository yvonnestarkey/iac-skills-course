"use client";

import { useState } from "react";
import LinkedText from "@/components/ui/LinkedText";
import { formatSastDateTime } from "@/lib/dates";
import {
  parseFeedbackLog,
  removeFeedbackEntry,
  replaceFeedbackEntry,
  type FeedbackLogEntry,
} from "@/lib/feedback-log";

export default function FeedbackLog({
  raw,
  entries,
  empty = "No written feedback yet.",
  editable = false,
  busy = false,
  onChangeLog,
}: {
  raw?: string | null;
  entries?: FeedbackLogEntry[];
  empty?: string;
  editable?: boolean;
  busy?: boolean;
  onChangeLog?: (next: string) => void | Promise<void>;
}) {
  const source = raw ?? "";
  const log = entries || parseFeedbackLog(source);
  const [editIndex, setEditIndex] = useState<number | null>(null);
  const [draft, setDraft] = useState("");
  if (!log.length) return <p className="muted small">{empty}</p>;
  const dated = log.length > 1;

  const startEdit = (index: number, text: string) => {
    setEditIndex(index);
    setDraft(text);
  };

  const saveEdit = async () => {
    if (editIndex == null || !onChangeLog) return;
    await onChangeLog(replaceFeedbackEntry(source, editIndex, draft));
    setEditIndex(null);
    setDraft("");
  };

  const remove = async (index: number) => {
    if (!onChangeLog) return;
    if (!window.confirm("Remove this comment? The student will no longer see it.")) return;
    if (editIndex === index) {
      setEditIndex(null);
      setDraft("");
    }
    await onChangeLog(removeFeedbackEntry(source, index));
  };

  return (
    <div className="feedback-log">
      {log.map((entry, index) => (
        <article className="feedback-log-entry" key={`${entry.at}-${index}`}>
          {dated || editable ? (
            <div className="feedback-log-entry-head">
              <p className="muted small">{entry.at ? formatSastDateTime(entry.at) || "Follow-up" : "Original comments"}</p>
              {editable ? (
                <div className="feedback-log-actions">
                  {editIndex === index ? null : (
                    <button className="ghost" type="button" disabled={busy} onClick={() => startEdit(index, entry.text)}>
                      Edit
                    </button>
                  )}
                  <button className="ghost" type="button" disabled={busy} onClick={() => void remove(index)}>
                    Remove
                  </button>
                </div>
              ) : null}
            </div>
          ) : null}
          {editable && editIndex === index ? (
            <div className="feedback-log-edit">
              <textarea
                className="select-line"
                rows={5}
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                disabled={busy}
              />
              <div className="actions">
                <button className="primary" type="button" disabled={busy || !draft.trim()} onClick={() => void saveEdit()}>
                  Save comment
                </button>
                <button
                  className="ghost"
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setEditIndex(null);
                    setDraft("");
                  }}
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            <div className="feedback-log-body">
              <LinkedText text={entry.text} />
            </div>
          )}
        </article>
      ))}
    </div>
  );
}
