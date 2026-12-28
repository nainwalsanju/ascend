import { fillEmpty, readOpenDraft, supported } from "./forms.js";

const status = document.getElementById("status");
const answers = document.getElementById("answers");
const button = document.getElementById("action");
const clear = document.getElementById("clear");
function stop(text) {
  status.textContent = text;
  button.hidden = true;
  answers.replaceChildren();
}
async function forget() {
  await chrome.storage.session.remove("transfer");
  clear.hidden = true;
}
clear.onclick = async () => {
  await forget();
  stop("Answers cleared.");
};

function action(label, run) {
  button.textContent = label;
  button.hidden = false;
  button.onclick = async () => {
    button.disabled = true;
    try {
      await run();
    } catch {
      stop("Couldn’t complete the action. Check the tab and try again.");
    }
  };
}
async function init() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const { transfer } = await chrome.storage.session.get("transfer");
  if (transfer && transfer.expires <= Date.now()) await forget();
  else clear.hidden = !transfer;
  if (!tab?.url) return stop("Open Ascend or the selected job tab.");
  const url = new URL(tab.url);
  const target = { tabId: tab.id };
  if (url.origin === "https://ascendjobs.vercel.app" && url.pathname === "/app") {
    const [{ result: draft }] = await chrome.scripting.executeScript({ target, func: readOpenDraft });
    if (!draft) return stop("Expand just one outside application draft in Ascend, then reopen this helper.");
    if (!supported(draft.url)) return stop("This form needs manual entry. Supported sites include Greenhouse, Lever and Ashby.");
    if (!draft.fields.length) return stop("Add answers to your draft first.");
    status.textContent =
      draft.title +
      " · Choose what to share with " +
      new URL(draft.url).hostname +
      ". Answers stay in browser memory for up to five minutes.";
    const choices = draft.fields.map((field) => {
      const label = document.createElement("label");
      const input = document.createElement("input");
      input.type = "checkbox";
      const value = document.createElement("span");
      value.textContent = field.value;
      label.append(input, " " + field.label, value);
      answers.append(label);
      input.onchange = () => {
        button.disabled = !choices.some((choice) => choice.checked);
      };
      return input;
    });
    button.disabled = true;
    action("Open job form", async () => {
      const fields = draft.fields.filter((_, i) => choices[i].checked);
      if (!fields.length) return;
      const dest = await chrome.tabs.create({ url: draft.url, active: false });
      const expires = Date.now() + 300000;
      await chrome.storage.session.set({
        transfer: { url: new URL(draft.url).href, fields, expires, tabId: dest.id, title: draft.title },
      });
      await chrome.alarms.create("forget", { when: expires });
      await chrome.tabs.update(dest.id, { active: true });
    });
  } else {
    if (!transfer || transfer.expires <= Date.now() || transfer.tabId !== tab.id || !supported(tab.url) || transfer.url !== tab.url)
      return stop("Start from a reviewed draft in Ascend. Only the exact job form opened by this helper can receive answers.");
    status.textContent =
      transfer.title +
      " · " +
      url.hostname +
      " · " +
      transfer.fields.length +
      " selected answers. The employer may read fields as soon as you fill them.";
    action("Fill empty fields", async () => {
      const current = (await chrome.storage.session.get("transfer")).transfer;
      if (!current || current.expires !== transfer.expires || current.tabId !== tab.id || Date.now() >= current.expires)
        return stop("Selection expired. Start again in Ascend.");
      await forget();
      const [{ result: filled }] = await chrome.scripting.executeScript({ target, func: fillEmpty, args: [tab.url, transfer.fields] });
      stop(
        filled == null
          ? "This page changed. No answers filled."
          : filled +
              " of " +
              transfer.fields.length +
              " fields filled. Check each answer and complete the rest yourself. Nothing was submitted.",
      );
    });
  }
}
init().catch(() => stop("Open the selected job or your Ascend draft and try again."));
