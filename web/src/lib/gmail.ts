import "server-only";
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { SITE } from "./site";
import { query, transaction } from "./db";

const callback = SITE + "/api/gmail/callback";
const sendScope = "https://www.googleapis.com/auth/gmail.send";
export const gmailReady = () =>
  Boolean(
    process.env.GMAIL_CLIENT_ID &&
    process.env.GMAIL_CLIENT_SECRET &&
    Buffer.from(process.env.GMAIL_TOKEN_KEY ?? "", "base64").length === 32,
  );
const key = () => Buffer.from(process.env.GMAIL_TOKEN_KEY ?? "", "base64");
export const validAddress = (address: string) =>
  address.length <= 254 && /^[a-z0-9_+.%'-]+@(?:[a-z0-9-]+\.)+[a-z]{2,63}$/i.test(address);

function seal(context: string, value: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  cipher.setAAD(Buffer.from(context));
  return Buffer.concat([iv, cipher.update(value), cipher.final(), cipher.getAuthTag()]).toString("base64url");
}

function open(context: string, sealed: string) {
  const bytes = Buffer.from(sealed, "base64url");
  const decipher = createDecipheriv("aes-256-gcm", key(), bytes.subarray(0, 12));
  decipher.setAAD(Buffer.from(context));
  decipher.setAuthTag(bytes.subarray(-16));
  return Buffer.concat([decipher.update(bytes.subarray(12, -16)), decipher.final()]).toString();
}

export function beginGmail(userId: string) {
  if (!gmailReady()) throw new Error("Gmail unavailable");
  const state = randomBytes(32).toString("base64url");
  const verifier = randomBytes(48).toString("base64url");
  const params = new URLSearchParams({
    client_id: process.env.GMAIL_CLIENT_ID!,
    redirect_uri: callback,
    response_type: "code",
    access_type: "offline",
    scope: "openid email " + sendScope,
    prompt: "consent select_account",
    state,
    code_challenge_method: "S256",
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
  });
  return { url: "https://accounts.google.com/o/oauth2/v2/auth?" + params, cookie: seal("state:" + userId + ":" + state, verifier) };
}

async function token(fields: Record<string, string>) {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(7000),
    body: new URLSearchParams({ ...fields, client_id: process.env.GMAIL_CLIENT_ID!, client_secret: process.env.GMAIL_CLIENT_SECRET! }),
  });
  if (!res.ok) throw new Error("Reconnect Gmail");
  return (await res.json()) as { access_token: string; refresh_token?: string; scope: string };
}

export async function finishGmail(userId: string, state: string, cookie: string, code: string) {
  const verifier = open("state:" + userId + ":" + state, cookie);
  const auth = await token({ grant_type: "authorization_code", redirect_uri: callback, code_verifier: verifier, code });
  if (!auth.refresh_token || !auth.scope.split(" ").includes(sendScope)) throw new Error("Missing grant");
  const res = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
    headers: { authorization: "Bearer " + auth.access_token },
    signal: AbortSignal.timeout(7000),
    redirect: "error",
    cache: "no-store",
  });
  if (!res.ok) throw new Error("Missing account");
  const info = await res.json();
  if (info.email_verified !== true || typeof info.email !== "string" || !validAddress(info.email)) throw new Error("Unverified");
  const sealed = seal("gmail:" + userId, auth.refresh_token);
  await transaction(async (q) => {
    await q(
      `insert into candidate_mailboxes(user_id,address,sealed_token) values($1,$2,$3)
    on conflict(user_id) do update set address=excluded.address, sealed_token=excluded.sealed_token, version=gen_random_uuid()`,
      [userId, info.email, sealed],
    );
    await cancelPending(q, userId);
  });
}

export async function disconnect(userId: string) {
  await transaction(async (q) => {
    await q("delete from candidate_mailboxes where user_id=$1", [userId]);
    await cancelPending(q, userId);
  });
}

async function cancelPending(q: typeof query, userId: string) {
  await q(
    "update candidate_outreach set state='draft',due_at=null,mailbox_version=null,sender=null,pause_reason='Gmail changed. Review your sender before scheduling again.',updated_at=now(),revision=gen_random_uuid() where user_id=$1 and state='scheduled' and channel='gmail'",
    [userId],
  );
  await q(
    "update candidate_drafts set state='draft', due_at=null, revision=gen_random_uuid() where user_id=$1 and state='scheduled' and channel='gmail'",
    [userId],
  );
}

export type Mail = { to: string; subject: string; body: string };
export function validMail(mail: Mail) {
  return (
    validAddress(mail.to) &&
    !!mail.subject.trim() &&
    mail.subject.length <= 150 &&
    !/[\r\n]/.test(mail.subject) &&
    !!mail.body.trim() &&
    mail.body.length <= 6000
  );
}

export async function deliverMail(userId: string, version: string, mail: Mail, q: typeof query) {
  if (!validMail(mail) || !gmailReady()) throw new Error("Check the email");
  const [account] = await q<{ sealed_token: string; address: string }>(
    "select sealed_token,address from candidate_mailboxes where user_id=$1 and version=$2 for share",
    [userId, version],
  );
  if (!account || !validAddress(account.address)) throw new Error("Reconnect Gmail");
  const { access_token } = await token({ grant_type: "refresh_token", refresh_token: open("gmail:" + userId, account.sealed_token) });
  const raw = [
    "From: " + account.address,
    "To: " + mail.to,
    "Subject: =?UTF-8?B?" + Buffer.from(mail.subject).toString("base64") + "?=",
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    Buffer.from(mail.body)
      .toString("base64")
      .match(/.{1,76}/g)!
      .join("\r\n"),
  ].join("\r\n");
  const res = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(9000),
    headers: { authorization: "Bearer " + access_token, "content-type": "application/json" },
    body: JSON.stringify({ raw: Buffer.from(raw).toString("base64url") }),
  });
  if (!res.ok || !(await res.json()).id) throw new Error("Check Gmail");
}
