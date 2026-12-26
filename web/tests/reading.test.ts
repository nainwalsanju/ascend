import { describe, expect, it } from "vitest";
import { toJob, toText } from "@/lib/boards";
import { checkPay, isSoftwareJob, readLevel, readPay, readPlace, readRoles } from "@/lib/classify";
import { findContact } from "@/lib/resume";
import { cleanSkills, findSkills } from "@/lib/skills";

describe("where a job is", () => {
  it.each([
    ["Remote - US", ["US"], true],
    ["Bengaluru, India", ["IN"], false],
    ["Remote, Global", [], true],
    ["Home based - Worldwide", [], true],
    ["Remote", [], true],
    ["San Francisco, CA", ["US"], false],
    ["Indianapolis, Indiana", ["US"], false],
    ["London; Remote - Germany", ["DE", "GB"], true],
  ])("%s", (location, countries, remote) => {
    expect(readPlace(location)).toMatchObject({ countries, remote });
  });

  it("never calls a job in a place it does not know open to everyone", () => {
    expect(readPlace("Reykjavík", true).countries).toEqual(["??"]);
    expect(readPlace("Hybrid").countries).toEqual(["??"]);
  });

  it("reads a country limit that is only in the text", () => {
    expect(readPlace("Remote", true, "You must reside in the United States.").countries).toEqual(["US"]);
    expect(readPlace("Remote", true, "Come and join us, we are remote first.").countries).toEqual([]);
  });
});

describe("what a job is", () => {
  it("tells software jobs from other engineering and selling", () => {
    expect(isSoftwareJob("Senior Backend Engineer")).toBe(true);
    expect(isSoftwareJob("Account Executive, Developer Tools")).toBe(false);
    expect(isSoftwareJob("Mechanical Engineer")).toBe(false);
  });
  it("reads level and role from the title", () => {
    expect(readLevel("Senior Software Engineer")).toBe("senior");
    expect(readLevel("Staff Engineer")).toBe("staff");
    expect(readLevel("Software Engineer Intern")).toBe("intern");
    expect(readRoles("Full Stack Engineer, AI Agents")).toEqual(["fullstack", "ai"]);
    expect(readRoles("Software Engineer, Growth")).toEqual(["software"]);
    expect(readLevel("Staff Nurse")).toBe("mid");
    expect(readLevel("Assistant Manager_Logistics")).toBe("manager");
  });
  it.each([
    ["Account Executive, Healthcare", "sales"],
    ["Accountant", "finance"],
    ["Guest Service Associate - Housekeeping", "hospitality"],
    ["Commis 1", "hospitality"],
    ["Staff Nurse", "health"],
    ["Spa Therapist", "hospitality"],
    ["Delivery Driver", "logistics"],
    ["Machine Learning Engineer, Driver Refinement", "ai"],
    ["Primary School Teacher", "teaching"],
    ["Electrician", "trades"],
    ["IN_RBAI_Senior Engineer/Mechanical Maintenance Engineer", "engineering"],
    ["Technical Recruiter", "hr"],
    ["Senior Corporate Counsel", "legal"],
    ["Product Designer", "design"],
    ["Senior Product Marketing Manager", "marketing"],
    ["Senior Product Manager", "product"],
    ["Customer Success Manager", "support"],
    ["Solutions Architect", "it"],
    ["Research Scientist - Microbiology", "science"],
    ["Executive Assistant", "operations"],
    ["カスタマー", "other"],
  ])("%s is %s", (title, role) => expect(readRoles(title)).toEqual([role]));
  it("reads yearly pay and ignores other amounts", () => {
    expect(readPay("The base salary range is $150,000 - $210,000 per year")).toEqual({ min: 150000, max: 210000, currency: "USD" });
    expect(readPay("Pay: $120k – $160k")).toEqual({ min: 120000, max: 160000, currency: "USD" });
    expect(readPay("CTC ₹35 - ₹50 LPA")).toEqual({ min: 3500000, max: 5000000, currency: "INR" });
    expect(readPay("We raised $20 to $30 million")).toBeNull();
    expect(checkPay({ min: 50000, max: 50000, currency: "USD" }, ["IN"])).toBeNull();
  });
});

describe("skills", () => {
  it("does not confuse similar words", () => {
    expect(findSkills("JavaScript and React Native")).toEqual(["JavaScript", "React Native"]);
    expect(findSkills("Java, C++ and C#")).toEqual(["Java", "C++", "C#"]);
    expect(findSkills("Go to our careers page and go further")).toEqual([]);
    expect(findSkills("Go, Python")).toEqual(["Python", "Go"]);
    expect(findSkills("Internship, Spring 2027")).toEqual([]);
  });
  it("knows skills outside software", () => {
    expect(findSkills("Tally, GST filing and advanced Excel")).toEqual(["Excel", "Tally", "GST"]);
    expect(findSkills("You excel at sap collecting")).toEqual([]);
    expect(findSkills("Housekeeping and food safety")).toEqual(["Housekeeping", "Food safety"]);
  });
  it("only accepts skills it knows", () => {
    expect(cleanSkills(["python", "PYTHON", "<b>x</b>"])).toEqual(["Python"]);
  });
});

describe("job text", () => {
  it("turns escaped HTML into plain text", () => {
    expect(toText("&lt;p&gt;Hello &amp;amp; welcome&lt;/p&gt;&lt;ul&gt;&lt;li&gt;One&lt;/li&gt;&lt;/ul&gt;")).toBe("Hello & welcome\n\n• One");
    expect(toText("<script>alert(1)</script><p>Hi</p>")).toBe("Hi");
  });
  it("builds a job with a stable id", () => {
    const job = toJob({ ats: "ashby", board: "acme", name: "Acme", domain: "acme.test" }, { id: "1", title: "Backend Engineer", location: "Remote", url: "https://a.test", applyUrl: "https://a.test/apply", text: "Python and Kafka" });
    expect(job).toMatchObject({ id: "ashby:acme:1", skills: ["Python", "Kafka"], roles: ["backend"], level: "mid", countries: [], remote: true });
  });
});

describe("contact details on a resume", () => {
  it("finds what is printed and does not mistake dates for a phone number", () => {
    const found = findContact("ASHA RAO\nPune, India | asha@example.com | +91 98765 43210\nlinkedin.com/in/asha-rao\nAcme 2019-06 - 2021-05");
    expect(found).toEqual({ first_name: "Asha", last_name: "Rao", email: "asha@example.com", phone: "+91 98765 43210", linkedin: "https://www.linkedin.com/in/asha-rao", country: "IN" });
    expect(findContact("Asha Rao\nAcme 2019-06 - 2021-05").phone).toBeUndefined();
  });
});
