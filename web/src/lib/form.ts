/** Reads the questions on a job's real application form. Nothing is ever sent to the employer from here. */

export type Field = { key: string; label: string; type: "text" | "long" | "choice" | "file"; required: boolean; options: string[]; personal: boolean };

const text = (v: unknown) => String(v ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

/* eslint-disable @typescript-eslint/no-explicit-any -- the job boards' own JSON shapes */
export function readGreenhouse(d: any): Field[] {
  const type = (t: string) => (t === "textarea" ? "long" : t === "input_file" ? "file" : t?.startsWith("multi_value") ? "choice" : "text") as Field["type"];
  const read = (q: any, personal: boolean): Field[] => {
    const fields = (q.fields ?? []).filter((f: any) => f.type !== "input_hidden");
    const f = fields.find((x: any) => x.type === "input_file") ?? fields[0];
    if (!f) return [];
    return [{ key: f.name, label: text(q.label), type: type(f.type), required: !!q.required, options: (f.values ?? []).map((v: any) => text(v.label)).filter(Boolean), personal }];
  };
  return [
    ...(d.questions ?? []).flatMap((q: any) => read(q, false)),
    ...(d.compliance ?? []).flatMap((b: any) => (b.questions ?? []).flatMap((q: any) => read(q, true))),
    ...(d.demographic_questions?.questions ?? []).map((q: any) => ({
      key: `demographic_${q.id}`, label: text(q.label), type: "choice" as const, required: !!q.required,
      options: (q.answer_options ?? []).map((o: any) => text(o.label)), personal: true,
    })),
  ];
}

export function readAshby(d: any): Field[] {
  const type = (t: string) => (t === "LongText" ? "long" : t === "File" ? "file" : /Select|Boolean/.test(t) ? "choice" : "text") as Field["type"];
  return (d.data?.jobPosting?.applicationForm?.sections ?? []).flatMap((s: any) =>
    (s.fieldEntries ?? []).filter((e: any) => !e.isHidden && !e.field?.isDeactivated).map((e: any) => ({
      key: String(e.field.path), label: text(e.field.title || e.field.humanReadablePath || e.field.path), type: type(e.field.type), required: !!e.isRequired,
      options: e.field.type === "Boolean" ? ["Yes", "No"] : (e.field.selectableValues ?? []).map((v: any) => text(v.label)).filter(Boolean), personal: false,
    })),
  );
}
/* eslint-enable @typescript-eslint/no-explicit-any */

/** Lever has no public list of questions. These are on every Lever form; a company can add its own. */
const LEVER: Field[] = [
  ["resume", "Resume", "file", true], ["name", "Full name", "text", true], ["email", "Email", "text", true], ["phone", "Phone", "text", false],
  ["org", "Current company", "text", false], ["urls[LinkedIn]", "LinkedIn", "text", false], ["urls[GitHub]", "GitHub", "text", false], ["urls[Portfolio]", "Portfolio", "text", false],
].map(([key, label, type, required]) => ({ key, label, type, required, options: [], personal: false }) as Field);

/** SmartRecruiters keeps its questions private too. These start every one of its forms. */
const SMART: Field[] = [
  ["first_name", "First name", "text", true], ["last_name", "Last name", "text", true], ["email", "Email", "text", true], ["phone", "Phone", "text", false],
  ["location", "City", "text", false], ["linkedin", "LinkedIn", "text", false], ["website", "Website", "text", false], ["resume", "Resume", "file", true],
].map(([key, label, type, required]) => ({ key, label, type, required, options: [], personal: false }) as Field);

const ASHBY_QUERY =
  "query ApiJobPosting($organizationHostedJobsPageName: String!, $jobPostingId: String!) { jobPosting(organizationHostedJobsPageName: $organizationHostedJobsPageName, jobPostingId: $jobPostingId) { id title applicationForm { id sections { title fieldEntries { ... on FormFieldEntry { id field isRequired descriptionHtml isHidden } } } } } }";

export type Form = { open: boolean; complete: boolean; fields: Field[] };

export async function readForm(ats: string, board: string, jobId: string): Promise<Form> {
  const options: RequestInit = { signal: AbortSignal.timeout(15_000), cache: "no-store" };
  if (ats === "greenhouse") {
    const res = await fetch(`https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(board)}/jobs/${encodeURIComponent(jobId)}?questions=true`, options);
    if (res.status === 404) return { open: false, complete: true, fields: [] };
    if (!res.ok) throw new Error(`greenhouse answered ${res.status}`);
    return { open: true, complete: true, fields: readGreenhouse(await res.json()) };
  }
  if (ats === "ashby") {
    const res = await fetch("https://jobs.ashbyhq.com/api/non-user-graphql?op=ApiJobPosting", {
      ...options, method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ operationName: "ApiJobPosting", variables: { organizationHostedJobsPageName: board, jobPostingId: jobId }, query: ASHBY_QUERY }),
    });
    const data = await res.json();
    if (!res.ok || data.errors) throw new Error("ashby could not show this form");
    if (!data.data?.jobPosting) return { open: false, complete: true, fields: [] };
    return { open: true, complete: true, fields: readAshby(data) };
  }
  if(ats==="jobicy"||ats==="himalayas")return {open:true,complete:false,fields:SMART};
  if(ats==="lever" || ats==="smartrecruiters")return { open: true, complete: false, fields: ats === "smartrecruiters" ? SMART : LEVER };
  throw new Error("Unsupported application form");
}
