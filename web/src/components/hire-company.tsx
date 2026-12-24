"use client";

import { ImageUp } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { createCompany } from "@/app/hire/actions";
import { COUNTRIES } from "@/lib/classify";
import { RULES, type CompanyInput } from "@/lib/hire-types";
import { PLANS, rupees, type PlanId } from "@/lib/plans";
import type { HireSpace } from "./hire";
import { CompanyLogo, Mark } from "./ui";

export const BY_NAME = Object.entries(COUNTRIES).sort((a, b) => a[1].name.localeCompare(b[1].name));

function CompanyFields({ value, onChange }: { value: CompanyInput; onChange(v: CompanyInput): void }) {
  const id = useId();
  const set = (key: keyof CompanyInput) => (e: { target: { value: string } }) => onChange({ ...value, [key]: e.target.value });
  return (
    <div className="grid gap-5 sm:grid-cols-2">
      <div className="sm:col-span-2"><label htmlFor={`${id}-n`} className="mb-1 block font-medium">Company name</label><input id={`${id}-n`} className="field" required maxLength={80} autoComplete="organization" value={value.name} onChange={set("name")} /></div>
      <div className="sm:col-span-2"><label htmlFor={`${id}-w`} className="mb-1 block font-medium">Website</label><input id={`${id}-w`} className="field" required maxLength={200} inputMode="url" placeholder="example.com" value={value.website} onChange={set("website")} aria-describedby={`${id}-wh`} /><p id={`${id}-wh`} className="mt-1 text-[0.9375rem] text-stone">We look at it when we check your company.</p></div>
      <div><label htmlFor={`${id}-c`} className="mb-1 block font-medium">City</label><input id={`${id}-c`} className="field" required maxLength={60} value={value.city} onChange={set("city")} /></div>
      <div><label htmlFor={`${id}-l`} className="mb-1 block font-medium">Country</label><select id={`${id}-l`} className="field" required value={value.country} onChange={set("country")}><option value="">Choose one</option>{BY_NAME.map(([c, { name }]) => <option key={c} value={c}>{name}</option>)}</select></div>
      <div className="sm:col-span-2"><label htmlFor={`${id}-a`} className="mb-1 block font-medium">What the company does</label><textarea id={`${id}-a`} className="field" rows={4} maxLength={1200} value={value.about} onChange={set("about")} placeholder="Two or three sentences people read next to your jobs" /></div>
    </div>
  );
}

/** First visit: the company, then straight to posting a job. */
export function NewCompany({ email }: { email: string }) {
  const router = useRouter();
  const [value, setValue] = useState<CompanyInput>({ name: "", website: "", city: "", country: "IN", about: "" });
  const [agreed, setAgreed] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <main className="mx-auto w-full max-w-2xl flex-1 px-5 py-10">
      <Link href="/employers" className="mb-10 inline-flex items-center gap-2.5 font-head text-2xl font-semibold"><Mark /> Ascend</Link>
      <h1 className="text-4xl">Tell people who is hiring</h1>
      <p className="mt-2 text-lg text-stone">Then you post your first job. Signed in as {email}.</p>
      <form className="mt-8" onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError("");
        const r = await createCompany(value, agreed).catch(() => ({ error: "That was not saved. Check your connection and try again." }));
        if ("error" in r) { setError(r.error); setBusy(false); } else { router.replace("/hire?view=jobs&new=1"); router.refresh(); }
      }}>
        <CompanyFields value={value} onChange={setValue} />
        <fieldset className="mt-8 rounded-lg bg-snow px-5 py-4">
          <legend className="sr-only">Hiring rules</legend>
          <p className="font-medium">How hiring works here</p>
          <ul className="mt-2 list-disc space-y-1 pl-5">{RULES.map((r) => <li key={r}>{r}</li>)}</ul>
          <label className="mt-4 flex items-center gap-3 font-medium"><input type="checkbox" className="size-5 accent-lake" required checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />We agree to this</label>
        </fieldset>
        {error && <p role="alert" className="mt-4 text-trail">{error}</p>}
        <button className="btn btn-main mt-6" disabled={busy}>{busy ? "Saving…" : "Go to your first job"}</button>
      </form>
    </main>
  );
}

/** Makes any image the browser can open into a small square PNG, so the server never has to handle other formats. */
async function squarePng(file: File): Promise<Blob> {
  const image = await createImageBitmap(file);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 128;
  const scale = Math.min(128 / image.width, 128 / image.height);
  const [w, h] = [image.width * scale, image.height * scale];
  canvas.getContext("2d")!.drawImage(image, (128 - w) / 2, (128 - h) / 2, w, h);
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("no image"))), "image/png"));
}

export function CompanyView({ space }: { space: HireSpace }) {
  const { company, plan, prices, invitesUsed, jobs } = space.state;
  const [value, setValue] = useState<CompanyInput>({ name: company.name, website: company.website, city: company.city, country: company.country, about: company.about });
  const [busy, setBusy] = useState("");
  const [version, setVersion] = useState(0);
  const id = useId();
  const changed = (Object.keys(value) as (keyof CompanyInput)[]).some((k) => value[k] !== company[k]);
  const renamed = company.status === "approved" && (value.name !== company.name || value.website !== company.website);
  const open = jobs.filter((j) => j.open).length;
  return (
    <div className="max-w-3xl px-4 pt-5 pb-16 sm:px-6 lg:px-10">
      <h1 className="text-3xl">Your company</h1>
      <p className="mt-2 text-stone">{{ waiting: "We are checking your company. Your jobs go public as soon as that is done.", approved: "Approved. Your open jobs are public.", blocked: "This company was not approved, so its jobs are not shown." }[company.status]}</p>

      <section className="mt-9">
        <h2 className="text-2xl">Logo</h2>
        <div className="mt-4 flex items-center gap-5">
          <CompanyLogo key={version} domain={space.demo ? "example.com" : `ascend:${company.id}?v=${version}`} name={company.name} size={72} />
          <label htmlFor={id} className={`btn ${busy ? "opacity-55" : ""} focus-within:outline-2 focus-within:outline-lake`}>
            <ImageUp className="size-5" aria-hidden />{busy === "logo" ? "Saving…" : company.has_logo ? "Change logo" : "Add a logo"}
            <input id={id} type="file" accept="image/*" className="sr-only" disabled={!!busy} onChange={async (e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (!file) return;
              setBusy("logo");
              try {
                const form = new FormData();
                form.set("logo", new File([await squarePng(file)], "logo.png", { type: "image/png" }));
                if (await space.change(() => space.actions.saveLogo(form), "Logo saved.")) setVersion(Date.now());
              } catch { space.say("That image could not be opened. Try a PNG or JPG."); }
              setBusy("");
            }} />
          </label>
        </div>
      </section>

      <form className="mt-11" onSubmit={async (e) => { e.preventDefault(); setBusy("company"); await space.change(() => space.actions.saveCompany(value), renamed ? "Saved. We check the new name before your jobs go public again." : "Company saved."); setBusy(""); }}>
        <h2 className="mb-4 text-2xl">Details</h2>
        <CompanyFields value={value} onChange={setValue} />
        {renamed && <p className="mt-4 rounded-lg bg-trail-soft px-4 py-3 text-trail">A new name or website is checked again. Your jobs are hidden until that is done.</p>}
        <button className="btn btn-main mt-6" disabled={!changed || !!busy}>{busy === "company" ? "Saving…" : "Save company"}</button>
      </form>

      <section className="mt-11">
        <h2 className="text-2xl">{prices ? "Your plan" : "What you can use"}</h2>
        <p className="mt-2 text-lg">{open} of {plan.jobs} open {plan.jobs === 1 ? "job" : "jobs"}, and {invitesUsed} of {plan.invites} invitations in the last 30 days.</p>
        {!prices ? <p className="mt-1 max-w-[60ch] text-stone">Hiring here is free while Ascend is new. Nothing starts to cost money without you choosing it.</p> : (
          <>
            <p className="mt-1 text-stone">{plan.name}{plan.price > 0 && company.plan_until ? `, until ${new Date(company.plan_until).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })}` : ""}. You pay for 30 days at a time and nothing renews by itself.</p>
            <ul className="mt-5 divide-y divide-line border-y border-line">
              {(Object.entries(PLANS) as [PlanId, (typeof PLANS)[PlanId]][]).filter(([key]) => key !== "free").map(([key, p]) => (
                <li key={key} className="flex flex-wrap items-center gap-x-6 gap-y-3 py-4">
                  <div className="min-w-0 flex-1 basis-60"><p className="text-lg font-semibold">{p.name}, {rupees(p.price)}</p><p className="text-stone">{p.jobs} open jobs and {p.invites} invitations for 30 days</p></div>
                  <button className="btn" disabled={!!busy} onClick={async () => {
                    setBusy(key);
                    const r = await space.actions.pay(key).catch(() => ({ error: "The payment page could not be opened. Nothing was charged." }));
                    if ("error" in r) { space.say(r.error); setBusy(""); } else location.assign(r.url);
                  }}>{busy === key ? "Opening…" : plan.name === p.name ? "Add 30 days" : `Get ${p.name}`}</button>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
    </div>
  );
}
