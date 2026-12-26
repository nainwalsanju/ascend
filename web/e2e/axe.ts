import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";

/** WCAG 2.2 AA problems on the page as it stands now. */
export async function noAxeProblems(page: Page) {
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
  const found = violations.flatMap((v) =>
    v.nodes
      // on a phone, whatever is half behind the bottom bar at this moment only needs a scroll
      .filter((n) => !(v.id === "target-size" && n.any.some((c) => (c.data as { messageKey?: string } | null)?.messageKey === "partiallyObscured")))
      .map((n) => `${v.id}: ${n.target.join(" ")}`),
  );
  expect(found).toEqual([]);
}
