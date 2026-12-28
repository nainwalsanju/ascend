chrome.alarms.onAlarm.addListener(async ({ name }) => {
  if (name !== "forget") return;
  const { transfer } = await chrome.storage.session.get("transfer");
  if (transfer && Date.now() >= transfer.expires) await chrome.storage.session.remove("transfer");
});
