import { Mark } from "@/components/ui";

export const Loading = () => (
  <main role="status" className="grid min-h-dvh place-items-center"><span className="flex animate-pulse items-center gap-3 text-stone"><Mark /> Opening your jobs…</span></main>
);
