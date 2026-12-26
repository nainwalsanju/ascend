import { describe, expect, it } from "vitest";
import { answerForm, savedKey } from "@/lib/answers";
import { readAshby, readGreenhouse, type Field } from "@/lib/form";

const facts = { first_name: "Asha", last_name: "Rao", email: "asha@example.com", phone: "+91 98765 43210", city: "Pune", country: "IN", notice: "30 days", years: "5", pay_home: "INR 40 lakh", pay_abroad: "USD 90,000" };
const india = { countries: ["IN"], company: "Acme" };
const us = { countries: ["US"], company: "Acme" };
const anywhere = { countries: [], company: "Acme" };
const ask = (label: string, job = india, extra: Partial<Field> = {}, saved: Record<string, string> = {}) =>
  answerForm([{ key: "q1", label, type: "text", required: true, options: [], personal: false, ...extra }], job, facts, ["IN"], saved, "Asha.pdf")[0];

describe("work permission", () => {
  it("answers from the countries the person listed, the right way round", () => {
    expect(ask("Are you legally authorized to work in India?").answer).toBe("Yes");
    expect(ask("Are you authorized to work in the United States?").answer).toBe("No");
    expect(ask("Will you now or in the future require sponsorship?", us).answer).toBe("Yes");
    expect(ask("Will you require visa sponsorship?", india).answer).toBe("No");
    expect(ask("Are you authorized to work in the US without sponsorship?").answer).toBe("No");
  });
  it("asks the person when the country or the direction is unclear", () => {
    expect(ask("Are you authorized to work in the country of this role?", anywhere)).toMatchObject({ answer: "", from: "none" });
    expect(ask("What is your visa status?").answer).toBe("");
    expect(ask("Are you authorized to work in India and the United States?").answer).toBe("");
  });
  it("never reuses a saved answer for another country", () => {
    const label = "Do you require sponsorship?";
    const saved = { [savedKey(label, india)]: "My own words" };
    expect(ask(label, india, {}, saved)).toMatchObject({ answer: "My own words", from: "saved" });
    expect(ask(label, us, {}, saved)).toMatchObject({ answer: "Yes", from: "you" });
  });
});

describe("personal questions", () => {
  it.each(["What is your gender?", "Race / ethnicity", "Are you a protected veteran?", "Have you ever been convicted of a felony?", "What is your date of birth?"])("leaves %s to the person", (label) => {
    expect(ask(label, india, {}, { [savedKey(label, india)]: "x" })).toMatchObject({ kind: "personal", answer: "" });
  });
});

describe("everyday questions", () => {
  it("fills in known facts", () => {
    expect(ask("First Name *").answer).toBe("Asha");
    expect(ask("Full name").answer).toBe("Asha Rao");
    expect(ask("Email").answer).toBe("asha@example.com");
    expect(ask("What is your notice period?").answer).toBe("30 days");
    expect(ask("Location", india, { key: "location" }).answer).toBe("Pune, India");
    expect(ask("How many years of professional experience do you have?").answer).toBe("5");
  });
  it("uses the pay for the job's country", () => {
    expect(ask("What are your salary expectations?", india).answer).toBe("INR 40 lakh");
    expect(ask("What are your salary expectations?", us).answer).toBe("USD 90,000");
  });
  it("does not stretch a fact to a different question", () => {
    expect(ask("How many years of experience do you have with Rust?").answer).toBe("");
    expect(ask("What is your current salary?").answer).toBe("");
    expect(ask("Name of the person who referred you").answer).toBe("");
    expect(ask("Email of your manager").answer).toBe("");
  });
  it("only picks an option that is really there", () => {
    const options = ["Yes, I am a citizen", "Yes, I have a permit", "No"];
    expect(ask("Are you authorized to work in India?", india, { type: "choice", options }).answer).toBe("");
    expect(ask("What is your notice period?", india, { type: "choice", options: ["15 days", "30 days"] }).answer).toBe("30 days");
    expect(ask("What is your notice period?", india, { type: "choice", options: ["15 days", "60 days"] }).answer).toBe("");
  });
  it("offers the resume for the resume box only", () => {
    expect(ask("Resume/CV", india, { type: "file" })).toMatchObject({ kind: "file", answer: "Asha.pdf", from: "resume" });
    expect(ask("Cover letter", india, { type: "file" })).toMatchObject({ kind: "file", answer: "", from: "none" });
  });
});

describe("reading forms", () => {
  it("reads Greenhouse questions and marks the voluntary ones personal", () => {
    const fields = readGreenhouse({
      questions: [{ label: "Resume", required: true, fields: [{ name: "resume", type: "input_file" }, { name: "resume_text", type: "textarea" }] }, { label: "Why us?", required: false, fields: [{ name: "q_1", type: "textarea" }] }],
      compliance: [{ questions: [{ label: "Veteran status", fields: [{ name: "veteran", type: "multi_value_single_select", values: [{ label: "No", value: 1 }] }] }] }],
    });
    expect(fields.map((f) => [f.key, f.type, f.personal])).toEqual([["resume", "file", false], ["q_1", "long", false], ["veteran", "choice", true]]);
  });
  it("reads Ashby questions and skips hidden ones", () => {
    const fields = readAshby({ data: { jobPosting: { applicationForm: { sections: [{ fieldEntries: [
      { isRequired: true, field: { path: "_systemfield_name", title: "Name", type: "String" } },
      { isHidden: true, field: { path: "x", title: "Hidden", type: "String" } },
      { isRequired: false, field: { path: "b", title: "OK to relocate?", type: "Boolean" } },
    ] }] } } } });
    expect(fields.map((f) => [f.label, f.options])).toEqual([["Name", []], ["OK to relocate?", ["Yes", "No"]]]);
  });
});
