"use client";

import { useState } from "react";
import { BookOpen, Search } from "lucide-react";
import { editSaved } from "@/app/app/draft-actions";
import { COUNTRIES } from "@/lib/classify";
import type { Workspace, SavedAnswer } from "./api";
import { CopyButton } from "./copy-button";

function scope(key: string) {
  if (key.includes(" @review-desktop")) return "Earlier desktop answer";
  if (key.includes(" @review-") || key.endsWith(" @?")) return "Check country";
  const country = key.match(/ @([A-Z]{2})$/)?.[1];
  return country && COUNTRIES[country]?.name;
}
const review = (row: SavedAnswer) => / @(?:review-|\?)/.test(row.qkey);

export function AnswerLibrary({ ws }: { ws: Workspace }) {
  const [filter, setFilter] = useState("");
  const [check, setCheck] = useState(false);
  const [editing, setEditing] = useState("");
  const [busy, setBusy] = useState(false);
  const [value, setValue] = useState("");
  const count = ws.saved.filter(review).length;
  const rows = ws.saved.filter(
    (s) =>
      (!check || review(s)) && [s.question, s.answer, scope(s.qkey)].join(" ").toLowerCase().includes(filter.trim().toLowerCase()),
  );

  async function change(row: SavedAnswer, remove = false) {
    setBusy(true);
    const next = value.trim();
    const ok =
      ws.demo ||
      (await ws.attempt(
        () => (remove ? ws.actions.forgetAnswer(row.qkey) : editSaved(row.qkey, next)),
        remove ? "Answer removed." : "Answer updated.",
      ));
    if (ok) {
      ws.setSaved(
        remove ? ws.saved.filter((s) => s.qkey !== row.qkey) : ws.saved.map((s) => (s.qkey === row.qkey ? { ...s, answer: next } : s)),
      );
      setEditing("");
    }
    setBusy(false);
  }

  return (
    <section className="mt-6 border-y border-line py-5" id="answers">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-2xl">
          <BookOpen className="size-5 text-lake" aria-hidden />
          Saved answers <span className="text-stone">{ws.saved.length}</span>
        </h2>
        {!!count && (
          <button className="chip" aria-pressed={check} onClick={() => setCheck(!check)}>
            Needs review ({count})
          </button>
        )}
      </div>
      {!ws.saved.length ? (
        <p className="mt-2 text-stone">Save an answer on a job form to use it again. Your answers will appear here.</p>
      ) : (
        <>
          <label className="relative mt-4 block">
            <Search className="absolute top-3 left-3 size-5 text-stone" aria-hidden />
            <input
              className="field pl-10"
              type="search"
              aria-label="Search saved answers"
              placeholder="Search questions or answers"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            />
          </label>
          <p role="status" className="mt-2 text-sm text-stone">
            {rows.length} of {ws.saved.length} answers.{" "}
            {count ? "Items marked for review stay out of autofill." : "Used on matching forms."}
          </p>
          <ul
            className="mt-2 max-h-[26rem] divide-y divide-line overflow-y-auto overscroll-contain pr-2"
            aria-label="Saved answers"
            tabIndex={0}
          >
            {rows.map((s) => (
              <li key={s.qkey} className="py-4 [overflow-wrap:anywhere]">
                {scope(s.qkey) && (
                  <p className={review(s) ? "text-sm font-semibold text-trail" : "text-sm font-semibold text-lake"}>
                    {scope(s.qkey)}
                    {review(s) && " · Review only"}
                  </p>
                )}
                <p className="text-stone">{s.question}</p>
                {editing === s.qkey ? (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void change(s);
                    }}
                  >
                    <textarea
                      className="field mt-2"
                      aria-label="Edit answer"
                      rows={3}
                      value={value}
                      maxLength={5000}
                      onChange={(e) => setValue(e.target.value)}
                    />
                    <div className="mt-2 flex flex-wrap gap-2">
                      <button className="btn btn-main" disabled={busy || !value.trim()}>
                        Save
                      </button>
                      <button type="button" className="btn" disabled={busy} onClick={() => setEditing("")}>
                        Cancel
                      </button>
                      <button
                        type="button"
                        className="btn btn-quiet ml-auto text-trail"
                        disabled={busy}
                        onClick={() => {
                          if (window.confirm("Remove this saved answer?")) void change(s, true);
                        }}
                      >
                        Remove
                      </button>
                    </div>
                  </form>
                ) : (
                  <div className="flex items-start gap-1">
                    <p className="mt-1 min-w-0 flex-1 font-medium whitespace-pre-line">{s.answer}</p>
                    <button
                      className="btn btn-quiet"
                      disabled={busy}
                      onClick={() => {
                        setEditing(s.qkey);
                        setValue(s.answer);
                      }}
                    >
                      Edit
                    </button>
                    <CopyButton text={s.answer} label={"Copy answer to " + s.question} />
                  </div>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
