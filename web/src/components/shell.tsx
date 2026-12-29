"use client";

import type { LucideIcon } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Mark } from "./ui";

export type ShellView = { id: string; label: string; short?: string; icon: LucideIcon; count?: number; countLabel?: string };

/** The frame both workspaces share: navigation, the page, and one line at the bottom that says what just happened. */
export function Shell({ views, view, demo, other, message, children }: { views: ShellView[]; view: string; demo?: { text: string; short: string; href: string; action: string }; other: { text: string; href: string; action: string }; message: string; children: ReactNode }) {
  return (
    <div className="workspace flex min-h-dvh flex-col md:flex-row">
      <nav aria-label="Main" className="order-last sticky bottom-0 z-20 border-t border-line bg-paper pb-[env(safe-area-inset-bottom)] md:order-first md:top-0 md:flex md:h-dvh md:w-52 lg:w-60 md:shrink-0 md:flex-col md:border-t-0 md:border-r md:overflow-y-auto md:px-3 md:py-6">
        <Link href="/" className="mb-8 hidden items-center gap-2.5 px-3 font-head text-2xl font-semibold md:flex">
          <Mark /> Ascend
        </Link>
        <ul className="flex md:flex-col md:gap-1">
          {views.map(({ id, label, short, icon: Icon, count = 0, countLabel }) => (
            <li key={id} className="min-w-0 flex-1">
              <Link
                href={`?view=${id}`}
                scroll
                aria-current={view === id ? "page" : undefined}
                className="relative flex flex-col items-center gap-0.5 rounded-lg px-0.5 py-2 text-xs sm:text-[0.8125rem] text-stone hover:text-ink aria-[current=page]:text-lake md:flex-row md:gap-3 md:px-3 md:py-3 md:text-[.94rem] md:hover:bg-snow md:aria-[current=page]:bg-lake-soft md:aria-[current=page]:font-medium md:aria-[current=page]:text-lake-deep"
              >
                <Icon className="size-[1.35rem]" aria-hidden />
                {short && <span aria-hidden className="md:hidden">{short}</span>}
                <span className={short ? "sr-only md:not-sr-only" : ""}>{label}</span>
                {count > 0 && <span className="absolute top-1 left-[calc(50%+.4rem)] rounded-full bg-trail px-1.5 text-xs leading-[1.15rem] font-medium text-paper md:static md:ml-auto md:px-2 md:text-sm" title={countLabel}>{count}<span className="sr-only"> {countLabel}</span></span>}
              </Link>
            </li>
          ))}
        </ul>
        <div className="mt-8 hidden px-3 text-[0.9375rem] text-stone md:block">
          {demo && <><p>{demo.text}</p><Link href={demo.href} className="link mt-3 inline-block font-medium">{demo.action}</Link></>}
        </div>
        <p className="mt-auto hidden px-3 text-[0.9375rem] text-stone md:block">{other.text}<br /><Link href={other.href} className="link">{other.action}</Link></p>
      </nav>
      <main className="min-w-0 flex-1">
        {demo && (
          <p className="flex flex-wrap justify-between gap-x-4 border-b border-line bg-snow px-4 py-2 text-[0.9375rem] md:hidden">
            {demo.short} <Link href={demo.href} className="link font-medium">{demo.action}</Link>
          </p>
        )}
        {children}
        <p className="px-4 pt-4 pb-8 text-[0.9375rem] text-stone md:hidden">{other.text} <Link href={other.href} className="link">{other.action}</Link></p>
      </main>
      <div role="status" aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-20 z-50 flex justify-center px-4 md:bottom-6">
        {message && <p className="rise rounded-lg bg-ink px-4 py-2.5 font-medium text-paper">{message}</p>}
      </div>
    </div>
  );
}

/** One short message at a time, gone after a few seconds. */
export function useSay(): [string, (text: string) => void] {
  const [message, setMessage] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const say = useCallback((text: string) => {
    setMessage(text);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setMessage(""), text.length > 60 ? 7000 : 4000);
  }, []);
  useEffect(() => () => clearTimeout(timer.current), []);
  return [message, say];
}
