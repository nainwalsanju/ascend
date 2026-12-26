"use client";

import { useState } from "react";
import type { HireState } from "@/app/hire/state";
import type { HireJob, PersonCard } from "@/lib/hire-types";
import { Hire, type HireActions } from "./hire";

/** The hiring demo keeps everything on the screen only: no account, no saving, nothing sent. */
function demoActions(initial: HireState, find: Record<string, PersonCard[]>): HireActions {
  let state = initial;
  const set = (part: Partial<HireState>) => (state = { ...state, ...part });
  const patch = (id: string, part: Partial<HireJob>) => set({ jobs: state.jobs.map((j) => (j.id === id ? { ...j, ...part } : j)) });
  const in30Days = () => new Date(Date.now() + 30 * 86_400_000).toISOString();
  return {
    saveCompany: async (input) => set({ company: { ...state.company, ...input } }),
    saveLogo: async () => ({ error: "Adding a logo is switched off in the demo." }),
    async saveJob({ role, ...input }, id) {
      if (input.description.trim().length < 120) return { error: "Say a little more about the job: what the person will do, and what they need. At least 120 characters." };
      if (id) return patch(id, { ...input, roles: [role] });
      return set({ jobs: [{ ...input, id: `ascend:demo-${Date.now()}`, roles: [role], live: true, held: "", open: true, created_at: new Date().toISOString(), expires_at: in30Days() }, ...state.jobs] });
    },
    closeJob: async (id) => patch(id, { open: false }),
    renewJob: async (id) => patch(id, { open: true, expires_at: in30Days() }),
    async invite(jobId, person, message) {
      const card = find[jobId]?.find((p) => p.person === person);
      if (!card) return { error: "This person cannot be invited now." };
      find = { ...find, [jobId]: find[jobId].filter((p) => p.person !== person) };
      const now = new Date().toISOString();
      return set({ invitesUsed: state.invitesUsed + 1, candidates: [{ id: person, job_id: jobId, source: "invited", stage: "invited", message, note: "", created_at: now, updated_at: now, card, shared: null, has_resume: false }, ...state.candidates] });
    },
    async move(id, stage) { set({ candidates: state.candidates.map((c) => (c.id === id ? { ...c, stage } : c)) }); },
    async note(id, note) { set({ candidates: state.candidates.map((c) => (c.id === id ? { ...c, note } : c)) }); },
    async people(jobId, search) {
      const words = search.toLowerCase().split(/\s+/).filter(Boolean);
      const people = (find[jobId] ?? []).filter((p) => words.every((w) => `${p.title} ${p.city} ${p.skills.join(" ")}`.toLowerCase().includes(w)));
      return { people, total: people.length };
    },
    pay: async () => ({ error: "Nothing costs money in the demo." }),
  };
}

export function HireDemo({ state, find }: { state: HireState; find: Record<string, PersonCard[]> }) {
  const [actions] = useState(() => demoActions(state, find));
  return <Hire demo initial={state} actions={actions} />;
}
