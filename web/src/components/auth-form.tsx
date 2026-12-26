"use client";

import Link from "next/link";
import { useId, useState } from "react";
import * as act from "@/app/auth/actions";

export type Step = "sign-in" | "sign-up" | "reset";

const TITLE = { "sign-in": "Sign in", "sign-up": "Create your account", reset: "Reset your password" };

export function AuthForm({ step, invited = false, next = "/app" }: { step: Step; invited?: boolean; next?: string }) {
  const keep = next === "/app" ? "" : `?next=${encodeURIComponent(next)}`;
  const hiring = next.startsWith("/hire");
  const [code, setCode] = useState<null | { email: string; password: string }>(null);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = (run: (form: FormData) => Promise<unknown>) => async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setBusy(true);
    setError("");
    setNote("");
    try {
      const result = (await run(form)) as { error?: string; ok?: true; verify?: true } | undefined;
      if (result?.error) setError(result.error);
      return { form, result };
    } catch (err) {
      if (String((err as { digest?: string })?.digest).startsWith("NEXT_REDIRECT")) throw err;
      setError("Ascend could not be reached. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };
  const start = async (e: React.FormEvent<HTMLFormElement>) => {
    const run = step === "sign-in" ? act.signIn : step === "sign-up" ? act.signUp : act.newCode;
    const done = await submit(run)(e);
    if (done?.result?.ok || done?.result?.verify) setCode({ email: String(done.form.get("email")), password: String(done.form.get("password") ?? "") });
  };

  if (code) {
    const reset = step === "reset";
    return (
      <>
        <h1 className="text-3xl">Check your email</h1>
        <p className="mt-2 text-stone">{reset ? "If there is an account for" : "We sent a 6-digit code to"} <strong className="font-medium text-ink">{code.email}</strong>{reset ? ", a 6-digit code is on its way." : "."} It can take a minute, and may land in spam. The sender is Neon, which runs our sign-in.</p>
        <form className="mt-6 space-y-4" onSubmit={submit(reset ? act.resetPassword : act.confirmEmail)}>
          <input type="hidden" name="email" value={code.email} /><input type="hidden" name="next" value={next} />
          {!reset && <input type="hidden" name="password" value={code.password} />}
          <Input name="code" label="Code" inputMode="numeric" autoComplete="one-time-code" pattern="\s*\d{6}\s*" title="The 6 digits from the email" autoFocus />
          {reset && <Input name="password" label="New password" type="password" autoComplete="new-password" minLength={10} maxLength={128} hint="At least 10 characters." />}
          {error && <p role="alert" className="text-trail">{error}</p>}
          {note && <p role="status" className="text-meadow">{note}</p>}
          <button className="btn btn-main w-full" disabled={busy}>{busy ? "Checking…" : reset ? "Set the new password" : "Confirm my email"}</button>
        </form>
        <form className="mt-3" onSubmit={async (e) => { const r = await submit(act.newCode)(e); if (r?.result?.ok) setNote("A new code is on its way."); }}>
          <input type="hidden" name="email" value={code.email} /><input type="hidden" name="for" value={reset ? "reset" : ""} />
          <button className="btn btn-quiet w-full" disabled={busy}>Send a new code</button>
        </form>
        <button className="link mt-4" onClick={() => { setCode(null); setError(""); }}>Use a different email</button>
      </>
    );
  }

  return (
    <>
      <h1 className="text-3xl">{TITLE[step]}</h1>
      {step === "sign-up" && <p className="mt-2 text-stone">{invited ? "Your profile is already filled in. Choose your email and password, and it is yours." : hiring ? "Use your work email if you have one. It helps us check your company faster." : "Free. You can download or delete everything you add at any time."}</p>}
      {step === "reset" && <p className="mt-2 text-stone">Enter your email and we send you a code.</p>}
      <form className="mt-6 space-y-4" onSubmit={start}>
        <input type="hidden" name="next" value={next} />
        {step === "reset" && <input type="hidden" name="for" value="reset" />}
        {step === "sign-up" && <Input name="name" label="Name" autoComplete="name" maxLength={100} />}
        <Input name="email" label="Email" type="email" autoComplete="email" />
        {step !== "reset" && <Input name="password" label="Password" type="password" autoComplete={step === "sign-in" ? "current-password" : "new-password"} minLength={step === "sign-up" ? 10 : undefined} maxLength={128} hint={step === "sign-up" ? "At least 10 characters." : undefined} />}
        {error && <p role="alert" className="text-trail">{error}</p>}
        <button className="btn btn-main w-full" disabled={busy}>{busy ? "One moment…" : step === "sign-in" ? "Sign in" : step === "sign-up" ? "Create account" : "Send me a code"}</button>
      </form>
      <p className="mt-6 text-stone">
        {step === "sign-in" && <><Link className="link" href={`/auth/reset${keep}`}>Forgot your password?</Link><br />New here? <Link className="link" href={`/auth/sign-up${keep}`}>Create an account</Link></>}
        {step === "sign-up" && <>Have an account? <Link className="link" href={`/auth/sign-in${keep}`}>Sign in</Link><br />By creating one you agree to how we handle your data: <Link className="link" href="/privacy">privacy</Link>.</>}
        {step === "reset" && <Link className="link" href="/auth/sign-in">Back to sign in</Link>}
      </p>
    </>
  );
}

export function Input({ name, label, hint, ...rest }: { name: string; label: string; hint?: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  const id = useId(); // Next.js keeps the last page in memory, so a fixed id could exist twice
  return (
    <div>
      <label htmlFor={id} className="mb-1 block font-medium">{label}</label>
      <input id={id} name={name} required className="field" aria-describedby={hint ? `${id}-hint` : undefined} {...rest} />
      {hint && <p id={`${id}-hint`} className="mt-1 text-[0.9375rem] text-stone">{hint}</p>}
    </div>
  );
}
