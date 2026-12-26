"use client";

import { Download, LogOut } from "lucide-react";
import { useState } from "react";
import { downloadMyData, scanNow } from "@/app/app/actions";
import { changePassword, deleteAccount, signOut } from "@/app/auth/actions";
import type { ownerNumbers } from "@/lib/person";
import type { Review as Queue } from "@/lib/hire";
import { Input } from "./auth-form";
import { Review } from "./review";

type Owner = Awaited<ReturnType<typeof ownerNumbers>>;

export function Account({ email, owner, review }: { email: string; owner: Owner | null; review: Queue | null }) {
  const [busy, setBusy] = useState("");
  const [closing, setClosing] = useState(false);
  const [message, setMessage] = useState<Record<string, { error?: string; ok?: string }>>({});
  const run = async (name: string, work: () => Promise<{ error?: string } | { ok: true } | undefined | void>, ok = "") => {
    setBusy(name);
    try {
      const r = await work();
      setMessage({ [name]: r && "error" in r ? { error: r.error } : { ok } });
      return !(r && "error" in r);
    } catch (err) {
      if (String((err as { digest?: string })?.digest).startsWith("NEXT_REDIRECT")) throw err;
      setMessage({ [name]: { error: "That did not work. Check your connection and try again." } });
      return false;
    } finally {
      setBusy("");
    }
  };
  const said = (name: string) => message[name] && <p role="status" className={`mt-3 ${message[name].error ? "text-trail" : "text-meadow"}`}>{message[name].error ?? message[name].ok}</p>;

  return (
    <div className="max-w-3xl px-4 pt-5 pb-16 sm:px-6 lg:px-10">
      <h1 className="text-3xl">Your account</h1>
      <p className="mt-2 text-stone">Signed in as <span className="text-ink">{email}</span></p>
      <button className="btn mt-4" onClick={() => signOut()}><LogOut className="size-5" aria-hidden />Sign out</button>

      {owner && <a className="link mt-4 block" href="/api/desktop-archive" download>Download desktop archive</a>}
      {review && <Review first={review} />}
      {owner && (
        <section className="mt-11">
          <h2 className="text-2xl">Running Ascend</h2>
          <p className="mt-1 text-stone">Only you see this. It counts people; it never shows what they stored.</p>
          <p className="mt-4 text-lg">{owner.people} {owner.people === 1 ? "account" : "accounts"}, {owner.this_week} new this week, {owner.tracking} applications tracked. {owner.findable} {owner.findable === 1 ? "person lets" : "people let"} companies find them.</p>
          <p className="mt-1 text-lg">{owner.companies} approved {owner.companies === 1 ? "company" : "companies"} with {owner.open_jobs} open {owner.open_jobs === 1 ? "job" : "jobs"}, {owner.sent} applications sent through Ascend, {owner.hired} hired.</p>
          <div className="mt-4 overflow-x-auto" role="region" aria-label="Job scans" tabIndex={0}>
            <table className="w-full text-left tabular-nums [&_td]:border-t [&_td]:border-line [&_td]:py-2.5 [&_td]:pr-5 [&_th]:pr-5 [&_th]:pb-2 [&_th]:font-medium [&_th]:text-stone">
              <thead><tr><th>Job scan, India time</th><th>Companies</th><th>Jobs</th><th>New</th><th>Closed</th><th>Could not read</th></tr></thead>
              <tbody>{owner.scans.map((s) => (
                <tr key={s.id}><td className="whitespace-nowrap">{new Date(s.started_at).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" })}</td>
                  {s.finished_at ? <><td>{s.boards_ok}</td><td>{s.jobs_seen}</td><td>{s.jobs_new}</td><td>{s.jobs_closed}</td><td>{s.boards_failed.join(", ") || "None"}</td></> : <td colSpan={5}>Not finished</td>}</tr>
              ))}</tbody>
            </table>
          </div>
          <button className="btn mt-4" disabled={!!busy} onClick={() => run("scan", async () => { await scanNow(); }, "Scan finished. Reload to see the numbers.")}>{busy === "scan" ? "Scanning, about a minute…" : "Scan job boards now"}</button>
          {said("scan")}
        </section>
      )}

      <section className="mt-11">
        <h2 className="text-2xl">Change password</h2>
        <form className="mt-4 max-w-sm space-y-4" onSubmit={async (e) => { e.preventDefault(); const f = e.currentTarget; if (await run("password", () => changePassword(new FormData(f)), "Password changed. Other devices are signed out.")) f.reset(); }}>
          <Input name="current" label="Current password" type="password" autoComplete="current-password" maxLength={128} />
          <Input name="next" label="New password" type="password" autoComplete="new-password" minLength={10} maxLength={128} hint="At least 10 characters." />
          <button className="btn" disabled={!!busy}>Change password</button>
          {said("password")}
        </form>
      </section>

      <section className="mt-11">
        <h2 className="text-2xl">Your data</h2>
        <p className="mt-1 text-stone">Everything Ascend keeps about you, in one file.</p>
        <button className="btn mt-4" disabled={!!busy} onClick={() => run("download", async () => {
          const link = document.createElement("a");
          link.href = URL.createObjectURL(new Blob([await downloadMyData()], { type: "application/json" }));
          link.download = "ascend-my-data.json";
          link.click();
          URL.revokeObjectURL(link.href);
        }, "Downloaded.")}><Download className="size-5" aria-hidden />Download my data</button>
        {said("download")}
      </section>

      <section className="mt-11">
        <h2 className="text-2xl">Delete account</h2>
        <p className="mt-1 max-w-[60ch] text-stone">Removes your account, profile, resume, saved answers and applications for good, also from the lists of companies you applied to. If you added a company, its jobs and hiring lists go too. This cannot be undone.</p>
        {!closing ? <button className="btn mt-4 text-trail" onClick={() => setClosing(true)}>Delete my account</button> : (
          <form className="mt-4 max-w-sm space-y-4" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); run("delete", () => deleteAccount(f)); }}>
            <Input name="password" label="Your password, to confirm" type="password" autoComplete="current-password" maxLength={128} autoFocus />
            <div className="flex gap-2"><button className="btn border-trail bg-trail text-paper" disabled={!!busy}>{busy === "delete" ? "Deleting…" : "Delete everything"}</button><button type="button" className="btn btn-quiet" onClick={() => setClosing(false)}>Keep my account</button></div>
            {said("delete")}
          </form>
        )}
      </section>
    </div>
  );
}
