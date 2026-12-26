"use server";

import { redirect } from "next/navigation";
import { getAuth } from "@/lib/auth-server";
import { deletePerson } from "@/lib/person";
import { safeNext } from "@/lib/site";
import { deleteSignIn, requireUser } from "@/lib/auth";

type Result = { error: string } | { ok: true };
type Failure = { code?: string; message?: string; status?: number } | null;

const field = (form: FormData, name: string) => String(form.get(name) ?? "");
const email = (form: FormData) => field(form, "email").trim().toLowerCase();

const WORDS: [RegExp, string][] = [
  [/invalid.*(credential|email.?or.?password|password)|user.?not.?found/i, "That email and password do not match an account."],
  [/invalid.?otp|otp.?(expired|invalid)|expired/i, "That code is wrong or too old. Check the newest email, or send a new code."],
  [/too.?many|rate/i, "Too many tries. Wait a few minutes, then try again."],
  [/password.?too.?short/i, "Use at least 10 characters."],
  [/password.?too.?long/i, "Use at most 128 characters."],
  [/already.?exists/i, "There is already an account for that email. Sign in instead."],
];
const explain = (err: Failure): Result => {
  const text = `${err?.code} ${err?.message}`;
  return { error: err?.status === 429 ? WORDS[2][1] : (WORDS.find(([re]) => re.test(text))?.[1] ?? "That did not work. Try again in a minute.") };
};
const unverified = (err: Failure) => /not.?verified/i.test(`${err?.code} ${err?.message}`);

const sendCode = (to: string, type: "email-verification" | "forget-password") => getAuth().emailOtp.sendVerificationOtp({ email: to, type });

export async function signUp(form: FormData): Promise<Result> {
  const password = field(form, "password");
  if (password.length < 10) return { error: "Use at least 10 characters." };
  const { error } = await getAuth().signUp.email({ email: email(form), password, name: field(form, "name").trim().slice(0, 100) });
  return error ? explain(error) : { ok: true };
}

export async function signIn(form: FormData): Promise<Result | { verify: true }> {
  const { error } = await getAuth().signIn.email({ email: email(form), password: field(form, "password") });
  if (unverified(error)) {
    await sendCode(email(form), "email-verification");
    return { verify: true };
  }
  if (error) return explain(error);
  redirect(safeNext(field(form, "next")));
}

export async function confirmEmail(form: FormData): Promise<Result> {
  const { data, error } = await getAuth().emailOtp.verifyEmail({ email: email(form), otp: field(form, "code").trim() });
  if (error) return explain(error);
  if (!(data && "token" in data && data.token)) {
    const signedIn = await getAuth().signIn.email({ email: email(form), password: field(form, "password") });
    if (signedIn.error) return explain(signedIn.error);
  }
  redirect(safeNext(field(form, "next")));
}

export async function newCode(form: FormData): Promise<Result> {
  const { error } = await sendCode(email(form), field(form, "for") === "reset" ? "forget-password" : "email-verification");
  return error?.status === 429 ? explain(error) : { ok: true }; // says the same thing whether or not the account exists
}

export async function resetPassword(form: FormData): Promise<Result> {
  const password = field(form, "password");
  if (password.length < 10) return { error: "Use at least 10 characters." };
  const { error } = await getAuth().emailOtp.resetPassword({ email: email(form), otp: field(form, "code").trim(), password });
  if (error) return explain(error);
  const signedIn = await getAuth().signIn.email({ email: email(form), password });
  redirect(signedIn.error ? "/auth/sign-in" : "/app");
}

export async function signOut() {
  await getAuth().signOut();
  redirect("/");
}

export async function changePassword(form: FormData): Promise<Result> {
  await requireUser();
  const next = field(form, "next");
  if (next.length < 10) return { error: "Use at least 10 characters for the new password." };
  const { error } = await getAuth().changePassword({ currentPassword: field(form, "current"), newPassword: next, revokeOtherSessions: true });
  return error ? { error: /invalid/i.test(`${error.code} ${error.message}`) ? "The current password is not right." : "The password was not changed. Try again." } : { ok: true };
}

/** Neon has no call to close an account, so this checks the password, removes what the person stored, then their sign-in. */
export async function deleteAccount(form: FormData): Promise<Result> {
  const user = await requireUser();
  const { error } = await getAuth().signIn.email({ email: user.email, password: field(form, "password") });
  if (error) return { error: error.status === 429 ? WORDS[2][1] : /invalid/i.test(`${error.code} ${error.message}`) ? "That password is not right, so nothing was deleted." : "Your account was not deleted. Try again in a minute." };
  await deletePerson(user.id);
  await getAuth().signOut(); // clears this browser's cookies while the session still exists
  await deleteSignIn(user);
  redirect("/?closed=1");
}
