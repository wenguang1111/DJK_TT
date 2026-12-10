// Klick auf das Symbol -> Dashboard öffnen (vorhandenen Tab wiederverwenden).
const api = globalThis.browser ?? globalThis.chrome;
api.action.onClicked.addListener(async () => {
  const url = api.runtime.getURL("dashboard.html");
  const [tab] = await api.tabs.query({ url });
  if (tab) await api.tabs.update(tab.id, { active: true });
  else await api.tabs.create({ url });
});
