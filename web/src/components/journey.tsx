"use client";

import { useState } from "react";
import { ArrowRight, CalendarDays, Check, ClipboardList, Compass, Send, Users } from "lucide-react";
import Link from "next/link";

const examples = [
  {
    label: "Matched",
    title: "A new match",
    icon: Compass,
    detail: "4 of 5 skills match your profile. SQL is the one to review.",
    action: "See matching jobs",
    href: "/demo",
  },
  {
    label: "Applied",
    title: "Application delivered",
    icon: Send,
    detail: "The hiring team received your resume and contact details on Ascend.",
    action: "See applications",
    href: "/demo?view=applications",
  },
  {
    label: "Assessment",
    title: "Take-home exercise",
    icon: ClipboardList,
    detail: "Design a weekly report. The team has received your completion update.",
    action: "Explore hiring tasks",
    href: "/demo/hire?view=tasks",
  },
  {
    label: "Interview",
    title: "Team interview",
    icon: CalendarDays,
    detail: "Thursday, 10:30 am · Video call · 30 min",
    action: "See interview prep",
    href: "/demo?view=jobs&prep=1",
  },
];

export function Journey({ hiring = false }: { hiring?: boolean }) {
  const [current, set] = useState(hiring ? 0 : 3);
  const { title, detail, icon: Icon, href, action } = examples[current];
  return (
    <div className="journey">
      <div className="journey-sheet">
        <div className="flex items-center justify-between gap-2 text-sm text-stone">
          <span className="inline-flex items-center gap-2 font-medium">
            {hiring ? <Users size={16} aria-hidden /> : <Compass size={16} aria-hidden />}
            {hiring ? "Hiring pipeline" : "Application tracker"}
          </span>
          <span className="text-xs font-semibold tracking-wide uppercase">Example</span>
        </div>
        <div className="mt-6 flex items-center gap-3">
          <div aria-hidden className="grid size-12 shrink-0 place-items-center rounded-xl bg-[#272243] text-[#d5ffae]">
            <svg viewBox="0 0 36 36" className="size-9">
              {Array.from({ length: 10 }, (_, i) => (
                <ellipse
                  key={i}
                  cx="18"
                  cy="10"
                  rx="2.25"
                  ry="6.5"
                  fill="currentColor"
                  transform={"rotate(" + i * 36 + " 18 18)"}
                />
              ))}
            </svg>
          </div>
          <div>
            <p className="text-xl font-semibold tracking-tight">Product Analyst</p>
            <p className="text-sm text-stone">Orbit Studio · Remote</p>
          </div>
        </div>
        <div className="stepper" role="group" aria-label="Explore an example application">
          {examples.map(({ label }, i) => (
            <button key={label} aria-pressed={i === current} className={i < current ? "reached" : ""} onClick={() => set(i)}>
              <span>{i < current ? <Check size={14} strokeWidth={3} aria-hidden /> : i + 1}</span>
              {label}
            </button>
          ))}
        </div>
        <div className="rounded-xl bg-snow p-4" aria-live="polite">
          <div className="flex items-center gap-2 font-semibold">
            <Icon className="size-5 text-lake" aria-hidden />
            {title}
          </div>
          <p className="mt-1 text-sm text-stone">{detail}</p>
          <Link
            className="mt-3 inline-flex min-h-8 items-center gap-2 text-sm font-semibold text-lake hover:underline"
            href={hiring ? "/demo/hire?view=tasks" : href}
          >
            {hiring ? "See hiring tasks" : action}
            <ArrowRight size={15} aria-hidden />
          </Link>
        </div>
      </div>
    </div>
  );
}
