// Keep each injected function self-contained. Chrome runs it in the isolated world.
export function supported(target) {
  try {
    const url = new URL(target);
    if (url.protocol !== "https:" || url.username || url.password || url.port) return false;
    if (url.hostname === "job-boards.greenhouse.io") {
      return (
        url.pathname === "/embed/job_app" &&
        /^[a-z0-9_-]+$/i.test(url.searchParams.get("for") || "") &&
        /^\d+$/.test(url.searchParams.get("token") || "")
      );
    }
    if (url.hostname === "jobs.lever.co" || url.hostname === "jobs.eu.lever.co")
      return /^\/[\w.-]+\/[\w-]+\/apply\/?$/.test(url.pathname);
    if (url.hostname === "jobs.ashbyhq.com") return /^\/[\w.-]+\/[\w-]+\/application\/?$/.test(url.pathname);
    return false;
  } catch {
    return false;
  }
}

export function readOpenDraft() {
  if (location.origin !== "https://ascendjobs.vercel.app" || location.pathname !== "/app") return;
  const drafts = [...document.querySelectorAll("details[open][data-ascend-form]")].filter((d) => d.getClientRects().length);
  if (drafts.length !== 1) return;
  const draft = drafts[0];
  const fields = [];
  for (const input of draft.querySelectorAll("[data-ascend-key]")) {
    if (input.disabled || !input.value.trim()) continue;
    fields.push({ key: input.dataset.ascendKey, label: input.dataset.ascendLabel, value: input.value.trim() });
  }
  return { url: draft.dataset.ascendForm, title: draft.dataset.ascendTitle, fields };
}

export function fillEmpty(url, fields) {
  if (location.href !== url) return null;
  const normalize = (s) =>
    s
      .replace(/[\s*]+$/g, "")
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase();
  const forms = [...document.forms].filter((form) => {
    if (new URL(form.action, location.href).origin !== location.origin) return false;
    const markers = [
      form.id,
      form.name,
      form.getAttribute("data-testid"),
      form.getAttribute("aria-label"),
      form.getAttribute("action"),
    ].join(" ");
    return (
      /application[_-]?form|job[_-]?app|apply[_-]?form|\/apply\b/i.test(markers) ||
      !!form.querySelector('input[type=file][name*="resume" i],input[type=file][id*="resume" i]') ||
      [...form.querySelectorAll("button,input[type=submit]")].some((b) =>
        /submit application|apply for this job/i.test(b.innerText || b.value),
      )
    );
  });
  if (forms.length !== 1) return null;
  const [form] = forms;
  const inputs = [...form.querySelectorAll("input,textarea,select")].filter(
    (el) =>
      el.form === form &&
      !el.matches(":disabled, [readonly], [aria-hidden=true], [role=combobox], [autocomplete*=password]") &&
      !el.closest("[hidden],[inert],[aria-hidden=true]") &&
      el.checkVisibility({ visibilityProperty: true, opacityProperty: true }) &&
      el.getBoundingClientRect().width > 4 &&
      ["text", "email", "tel", "url", "textarea", "select-one"].includes(el.type),
  );
  const used = new Set();
  let filled = 0;
  for (const field of fields) {
    const matches = inputs.filter((el) => {
      const labels = [...(el.labels ?? [])].map((label) => normalize(label.innerText));
      const exact = !!field.key && (el.name === field.key || el.id === field.key);
      return exact || (normalize(field.label) && labels.includes(normalize(field.label)));
    });
    if (matches.length !== 1) continue;
    const el = matches[0];
    if (
      used.has(el) ||
      el.value ||
      !el.isConnected ||
      el.form !== form ||
      location.href !== url ||
      (el.maxLength >= 0 && field.value.length > el.maxLength)
    )
      continue;
    let value = field.value;
    if (el.type === "select-one") {
      const choices = [...el.options].filter((o) => !o.disabled && o.value && o.text.trim() === value);
      if (choices.length !== 1) continue;
      value = choices[0].value;
    }
    const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value")?.set;
    if (!setter) continue;
    setter.call(el, value);
    for (const type of ["input", "change"]) el.dispatchEvent(new Event(type, { bubbles: true }));
    used.add(el);
    if (el.value === value) filled++;
  }
  return filled;
}
