"use client";

import { useState, type ReactNode } from "react";

export default function StudentDashCollapse({
  kicker,
  title,
  action,
  className = "student-dash-block-head",
  children,
}: {
  kicker: string;
  title: ReactNode;
  action?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <div className={className}>
        <button
          type="button"
          className="student-dash-block-toggle"
          aria-expanded={open}
          onClick={() => setOpen((current) => !current)}
        >
          <div>
            <p className="kicker">{kicker}</p>
            <h2>{title}</h2>
          </div>
          <span className="student-dash-block-chevron" aria-hidden="true">
            {open ? "−" : "+"}
          </span>
        </button>
        {action}
      </div>
      {open ? <div className="student-dash-block-body">{children}</div> : null}
    </>
  );
}
