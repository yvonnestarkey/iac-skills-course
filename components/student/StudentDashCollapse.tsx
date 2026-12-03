"use client";

import { useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";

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
  const toggle = () => setOpen((current) => !current);
  return (
    <>
      <div className={className}>
        <button
          type="button"
          className="student-dash-block-toggle view-as-allow"
          aria-expanded={open}
          onClick={toggle}
        >
          <p className="kicker">{kicker}</p>
          <h2>{title}</h2>
        </button>
        {action}
        <button
          type="button"
          className="student-dash-block-chevron view-as-allow"
          aria-expanded={open}
          aria-label={open ? "Hide section" : "Show section"}
          onClick={toggle}
        >
          <ChevronDown size={22} aria-hidden="true" />
        </button>
      </div>
      {open ? <div className="student-dash-block-body">{children}</div> : null}
    </>
  );
}
