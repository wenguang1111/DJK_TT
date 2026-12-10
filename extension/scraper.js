// Netzwerk: höflich (Pause zwischen Requests), Login-Cookies setzt der Browser selbst.
import { parseClubBalances, parseNextMeetings, parseTeamPlayers, parsePortrait } from "./core.js";

const api = globalThis.browser ?? globalThis.chrome;
export const BASE = "https://www.mytischtennis.de";
const DELAY_MS = 3000;
const TTR_TTL_MS = 24 * 3600 * 1000;

let lastRequest = 0;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function polite() {
  const wait = DELAY_MS - (Date.now() - lastRequest);
  if (wait > 0) await sleep(wait);
  lastRequest = Date.now();
}

async function fetchDirect(url) {
  await polite();
  const r = await fetch(url, { credentials: "include", cache: "no-store" });
  if (!r.ok) throw new Error(`HTTP ${r.status} für ${url}`);
  return r.text();
}

// Fallback: Request aus einem mytischtennis.de-Tab heraus (first-party -> Cookies sicher dabei).
let helperTab = null; // { id, created }
async function getHelperTab() {
  if (helperTab) return helperTab.id;
  const [t] = await api.tabs.query({ url: `${BASE}/*` });
  if (t) { helperTab = { id: t.id, created: false }; return t.id; }
  const nt = await api.tabs.create({ url: `${BASE}/`, active: false });
  await new Promise((res) => {
    const l = (id, info) => { if (id === nt.id && info.status === "complete") { api.tabs.onUpdated.removeListener(l); res(); } };
    api.tabs.onUpdated.addListener(l);
  });
  helperTab = { id: nt.id, created: true };
  return nt.id;
}
export async function closeHelperTab() {
  if (helperTab?.created) { try { await api.tabs.remove(helperTab.id); } catch {} }
  helperTab = null;
}
async function fetchViaTab(url) {
  await polite();
  const tabId = await getHelperTab();
  const [res] = await api.scripting.executeScript({
    target: { tabId }, world: "MAIN",
    func: async (u) => { const r = await fetch(u, { credentials: "include", cache: "no-store" }); return r.ok ? r.text() : `__HTTP_${r.status}`; },
    args: [url],
  });
  const text = res?.result;
  if (typeof text !== "string" || text.startsWith("__HTTP_")) throw new Error(`Tab-Request fehlgeschlagen (${text}) für ${url}`);
  return text;
}

export async function hasHostPermission() {
  return api.permissions.contains({ origins: [`${BASE}/*`] });
}
export async function requestHostPermission() {
  return api.permissions.request({ origins: [`${BASE}/*`] });
}

/**
 * Holt alles neu. cfg = { clubId, season, assoc, withTtr }. log(msg) für Fortschritt.
 * Liefert das Ergebnisobjekt, das das Dashboard speichert und anzeigt.
 */
export async function runUpdate(cfg, log) {
  const { assoc, season, clubId } = cfg;
  const club = `${BASE}/click-tt/${assoc}/${season}/verein/${clubId}/x`;
  const result = { updatedAt: new Date().toISOString(), cfg, ttrStatus: "aus", ttrPath: null, errors: [] };

  log("Vereinsbilanzen laden …", 0.05);
  const bal = parseClubBalances(await fetchDirect(`${club}/bilanzen/gesamt`));
  result.teams = bal.teams;
  result.players = bal.players;
  log(`→ ${bal.players.length} Spieler in ${bal.teams.length} Mannschaften`);

  log("Spielplan laden …", 0.15);
  const today = new Date();
  const end = new Date(today.getTime() + 200 * 86400e3);
  const iso = (d) => d.toISOString().slice(0, 10);
  const meetings = parseNextMeetings(
    await fetchDirect(`${club}/spielplan?date_start=${iso(today)}&date_end=${iso(end)}`), clubId, today);
  log(`→ ${meetings.length} nächste Spiele`);

  for (const [i, m] of meetings.entries()) {
    log(`Gegner laden: ${m.opp} …`, 0.25 + 0.15 * i / Math.max(1, meetings.length));
    try {
      const tp = parseTeamPlayers(await fetchDirect(
        `${BASE}/click-tt/${assoc}/${season}/ligen/x/gruppe/${m.groupId}/mannschaft/${m.oppTeamId}/x/spielerbilanzen/gesamt`));
      m.oppPlayers = tp.players;
      m.oppTable = tp.head ? { rank: tp.head.team_table_rank, won: tp.head.team_matches_won, tie: tp.head.team_matches_tie, lost: tp.head.team_matches_lost } : null;
    } catch (e) {
      m.oppPlayers = [];
      result.errors.push(`${m.opp}: ${e.message}`);
    }
  }
  result.meetings = meetings;

  if (cfg.withTtr) await fillTtr(result, log);
  await closeHelperTab();
  return result;
}

async function fillTtr(result, log) {
  const store = await api.storage.local.get("ttrCache");
  const cache = store.ttrCache ?? {};
  // Gegner + eigene Spieler (für den Vergleich); jede Portrait-ID nur einmal laden.
  const all = [...result.meetings.flatMap((m) => m.oppPlayers), ...result.players].filter((p) => p.portrait);
  const ids = [...new Set(all.map((p) => p.portrait))];
  if (!all.length) { result.ttrStatus = "keine Spieler"; return; }

  // Modus bestimmen: direkt (Extension-Request) oder über einen mytischtennis-Tab.
  let fetcher = fetchDirect;
  const probeId = all[0].portrait;
  log("Login prüfen …", 0.4);
  let probe = parsePortrait(await fetchDirect(`${BASE}/click-tt/spieler/${probeId}/spielerportrait`));
  if (!probe.loggedIn) {
    log("→ direkt nicht eingeloggt, versuche über einen mytischtennis.de-Tab …");
    try {
      probe = parsePortrait(await fetchViaTab(`${BASE}/click-tt/spieler/${probeId}/spielerportrait`));
      fetcher = fetchViaTab;
    } catch (e) { result.errors.push(e.message); }
  }
  if (!probe.loggedIn) { result.ttrStatus = "nicht eingeloggt"; return; }
  if (!probe.ok) { result.ttrStatus = `eingeloggt, aber kein Zugriff (${probe.error})`; result.debugPortrait = probe.routeData; return; }
  result.ttrStatus = fetcher === fetchDirect ? "ok (direkt)" : "ok (über Tab)";
  result.ttrPath = probe.path;
  result.debugPortrait = probe.routeData;
  cache[probeId] = { ttr: probe.ttr, t: Date.now() };

  const now = Date.now();
  const todo = ids.filter((id) => !(cache[id] && now - cache[id].t < TTR_TTL_MS));
  const nameOf = new Map(all.map((p) => [p.portrait, p.name]));
  for (const [i, id] of todo.entries()) {
    log(`TTR ${i + 1}/${todo.length}: ${nameOf.get(id)} …`, 0.42 + 0.58 * i / todo.length);
    try {
      const r = parsePortrait(await fetcher(`${BASE}/click-tt/spieler/${id}/spielerportrait`));
      if (!r.ok) throw new Error(r.error);
      cache[id] = { ttr: r.ttr, t: Date.now() };
    } catch (e) { result.errors.push(`TTR ${nameOf.get(id)}: ${e.message}`); }
  }
  for (const p of all) p.ttr = cache[p.portrait]?.ttr ?? null;
  await api.storage.local.set({ ttrCache: cache });
  if (result.ttrPath === null) result.ttrStatus += " – TTR-Feld nicht gefunden (Debug-Export schicken)";
}
