import { runUpdate, hasHostPermission, requestHostPermission } from "./scraper.js";
import { currentSeason } from "./core.js";

const api = globalThis.browser ?? globalThis.chrome;
const $ = (id) => document.getElementById(id);
const DEFAULTS = { assoc: "ByTTV", clubId: "414034", season: "", withTtr: true };
const STALE_MS = 24 * 3600e3;

// DOM-Helfer: externe Daten immer als Text (nie innerHTML).
function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs ?? {})) {
    if (v == null || v === false) continue;
    if (k === "class") el.className = v;
    else if (k === "style") el.style.cssText = v;
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v);
  }
  for (const c of kids.flat(Infinity)) if (c != null && c !== false) el.append(c instanceof Node ? c : String(c));
  return el;
}

// ------------------------------------------------------------------ Formatierung
const pctTxt = (q) => (q == null ? "–" : `${Math.round(q * 100)} %`);
const qKind = (q) => (q == null ? "none" : q >= 0.6 ? "good" : q < 0.4 ? "bad" : "mid");
const quoteBar = (q) => h("span", { class: `q ${qKind(q)}` },
  h("span", { class: "track" }, h("i", { style: `width:${Math.round((q ?? 0) * 100)}%` })),
  h("span", { class: "t" }, pctTxt(q)));
const avg = (xs) => (xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null);

function relTime(iso) {
  const s = (Date.now() - new Date(iso)) / 1000;
  if (s < 60) return "gerade eben";
  if (s < 3600) return `vor ${Math.round(s / 60)} Min.`;
  if (s < 86400) return `vor ${Math.round(s / 3600)} Std.`;
  return `vor ${Math.round(s / 86400)} Tagen`;
}
function daysUntil(iso) {
  const d0 = new Date(); d0.setHours(0, 0, 0, 0);
  const d1 = new Date(iso); d1.setHours(0, 0, 0, 0);
  return Math.round((d1 - d0) / 86400e3);
}
const untilTxt = (n) => (n <= 0 ? "heute" : n === 1 ? "morgen" : `in ${n} Tagen`);

async function getCfg() {
  const { cfg } = await api.storage.local.get("cfg");
  return { ...DEFAULTS, ...(cfg ?? {}) };
}

function progress(msg, frac) {
  if (frac != null) $("progressFill").style.width = `${Math.round(frac * 100)}%`;
  $("progressText").textContent = msg;
  $("log").textContent += `${new Date().toLocaleTimeString("de-DE")}  ${msg}\n`;
}

function banner(text, kind = "") {
  const b = $("banner");
  b.hidden = !text;
  b.className = `banner ${kind}`;
  b.textContent = text ?? "";
}

// ------------------------------------------------------------------ Kopf
function renderHeader(res) {
  const club = res.teams?.[0]?.name?.replace(/\s+[IVX]+$/, "") ?? "Verein";
  $("title").textContent = club;
  document.title = `${club} – TT-Analyse`;
  const region = res.teams?.[0]?.league?.match(/-\s*([^)]+)\)\s*$/)?.[1];
  $("subtitle").textContent = `Saison ${res.cfg.season.replace("--", "/")}${region ? " · " + region : ""} · ${res.players.length} Spieler · ${res.teams.length} Mannschaften`;
  const st = $("stand");
  st.textContent = `Stand ${relTime(res.updatedAt)}`;
  st.title = new Date(res.updatedAt).toLocaleString("de-DE");
  const pill = $("ttrPill");
  const s = String(res.ttrStatus);
  pill.className = `pill ${s.startsWith("ok") ? "ok" : res.cfg.withTtr ? "warn" : ""}`;
  pill.textContent = s.startsWith("ok") ? "TTR aktuell" : res.cfg.withTtr ? (s === "nicht eingeloggt" ? "TTR: nicht eingeloggt" : "TTR: Problem") : "TTR aus";
  pill.title = s;
}

// ------------------------------------------------------------------ Nächste Spiele
function playerTable(players, { showPos = true } = {}) {
  const hasTtr = players.some((p) => p.ttr != null);
  return h("table", { class: "mini" },
    h("thead", {}, h("tr", {},
      showPos && h("th", {}, "Pos."), h("th", {}, "Spieler"),
      hasTtr && h("th", { class: "num" }, "TTR"),
      h("th", { class: "num" }, "Eins."), h("th", { class: "num" }, "Einzel"), h("th", { class: "num" }, "Quote"))),
    h("tbody", {}, players.map((p) => h("tr", { class: p.einsaetze ? "" : "inactive" },
      showPos && h("td", { class: "pos" }, p.pos),
      h("td", { class: "name" }, p.name),
      hasTtr && h("td", { class: "num ttr" }, p.ttr ?? "–"),
      h("td", { class: "num" }, p.einsaetze),
      h("td", { class: "num" }, `${p.won}:${p.lost}`),
      h("td", { class: "num" }, quoteBar(p.quote))))));
}

function ownLineup(res, teamName) {
  return res.players
    .flatMap((p) => p.teams.filter((t) => t.team === teamName).map((t) => ({
      name: p.name, pos: t.pos, einsaetze: t.einsaetze, won: t.won, lost: t.lost,
      quote: t.won + t.lost ? t.won / (t.won + t.lost) : null, ttr: p.ttr ?? null })))
    .sort((a, b) => (b.ttr ?? -1) - (a.ttr ?? -1) || a.pos.localeCompare(b.pos, "de", { numeric: true }));
}

function renderMeetings(res) {
  const box = $("meetings");
  box.replaceChildren();
  $("secMeetings").hidden = false;
  $("meetCount").textContent = res.meetings?.length ? `${res.meetings.length} Mannschaften` : "";
  if (!res.meetings?.length) { box.append(h("p", { class: "muted" }, "Keine anstehenden Spiele im Spielplan.")); return; }
  for (const m of res.meetings) {
    const d = new Date(m.date);
    const opp = [...(m.oppPlayers ?? [])].sort((a, b) => (b.ttr ?? -1) - (a.ttr ?? -1) || a.pos.localeCompare(b.pos, "de", { numeric: true }));
    const own = ownLineup(res, m.own);
    const aOpp = avg(opp.filter((p) => p.einsaetze && p.ttr != null).map((p) => p.ttr));
    const aOwn = avg(own.filter((p) => p.einsaetze && p.ttr != null).map((p) => p.ttr));
    const n = daysUntil(m.date);
    box.append(h("article", { class: "mcard" },
      h("div", { class: "mhead" },
        h("div", { class: "datebox" },
          h("div", { class: "d" }, d.getDate()),
          h("div", { class: "m" }, d.toLocaleString("de-DE", { month: "short" }).replace(".", ""))),
        h("div", { class: "mtitle" },
          h("h3", {}, m.own, h("span", { class: "vs" }, m.home ? "vs" : "@"), m.opp),
          h("div", { class: "mmeta" },
            h("span", { class: `badge ${m.home ? "home" : "away"}` }, m.home ? "Heim" : "Auswärts"),
            h("span", { class: `badge ${n <= 7 ? "soon" : ""}` }, untilTxt(n)),
            h("span", {}, d.toLocaleString("de-DE", { weekday: "long", day: "2-digit", month: "2-digit", year: "numeric" }) + ", " +
              d.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" }) + " Uhr"),
            h("span", { title: m.leagueFull }, m.league),
            m.location && h("span", {}, m.location))),
        h("div", { class: "cmp" },
          m.oppTable && h("div", {}, h("div", { class: "k" }, "Gegner Tabelle"),
            h("div", { class: "v small" }, `Platz ${m.oppTable.rank}`),
            h("div", { class: "k" }, `${m.oppTable.won} S · ${m.oppTable.tie} U · ${m.oppTable.lost} N`)),
          (aOpp || aOwn) && h("div", {}, h("div", { class: "k" }, "Ø TTR Gegner"), h("div", { class: "v" }, aOpp ?? "–")),
          (aOpp || aOwn) && h("div", {}, h("div", { class: "k" }, "Ø TTR wir"), h("div", { class: "v" }, aOwn ?? "–")))),
      h("div", { class: "sides" },
        h("div", { class: "side" }, h("h4", {}, `Gegner · ${m.opp}`),
          opp.length ? playerTable(opp) : h("p", { class: "muted" }, "Keine Spielerdaten.")),
        h("div", { class: "side" }, h("h4", {}, `Wir · ${m.own}`),
          own.length ? playerTable(own) : h("p", { class: "muted" }, "Keine Spielerdaten.")))));
  }
}

// ------------------------------------------------------------------ Spielertabelle
let state = { res: null, team: "Alle", key: "einzel", dir: -1 };
const COLS = [
  { key: "name", label: "Spieler", cls: "name" },
  { key: "ttr", label: "TTR", num: true, cls: "ttr", fmt: (p) => p.ttr ?? "–", ttrOnly: true },
  { key: "einsaetze", label: "Einsätze", num: true },
  { key: "einzel", label: "Einzel", num: true, fmt: (p) => `${p.eWon}:${p.eLost}` },
  { key: "eQuote", label: "Quote Einzel", num: true, fmt: (p) => quoteBar(p.eQuote) },
  { key: "doppel", label: "Doppel", num: true, fmt: (p) => `${p.dWon}:${p.dLost}` },
  { key: "dQuote", label: "Quote Doppel", num: true, fmt: (p) => quoteBar(p.dQuote) },
  { key: "teams", label: "Mannschaft · Pos. · Einzel", fmt: (p) => h("span", { class: "chips" },
      p.teams.map((t) => h("span", { class: "chip", title: `${t.einsaetze} Einsätze` }, `${short(t.team)} · ${t.pos} · ${t.won}:${t.lost}`))) },
];
const short = (team) => (team.match(/\s([IVX]+)$/)?.[1] ?? "I");

function playersFor(team) {
  const rows = state.res.players;
  if (team === "Alle") return rows;
  // Für eine Mannschaft: nur die Einsätze dort zählen.
  return rows.flatMap((p) => p.teams.filter((t) => t.team === team).map((t) => ({
    ...p, einsaetze: t.einsaetze, eWon: t.won, eLost: t.lost, einzel: t.won + t.lost,
    eQuote: t.won + t.lost ? t.won / (t.won + t.lost) : null, teams: [t] })));
}

function renderPlayers() {
  const res = state.res;
  $("secPlayers").hidden = false;
  const roman = { I: 1, II: 2, III: 3, IV: 4, V: 5, VI: 6, VII: 7, VIII: 8, IX: 9, X: 10 };
  const teams = ["Alle", ...res.teams.map((t) => t.name).sort((a, b) => roman[short(a)] - roman[short(b)])];
  $("teamTabs").replaceChildren(...teams.map((t) => h("button", {
    role: "tab", "aria-selected": String(t === state.team), title: res.teams.find((x) => x.name === t)?.league ?? "",
    onclick: () => { state.team = t; renderPlayers(); } }, t === "Alle" ? "Alle" : `Mannschaft ${short(t)}`)));

  const hasTtr = res.players.some((p) => p.ttr != null);
  const cols = COLS.filter((c) => !c.ttrOnly || hasTtr);
  const { key, dir } = state;
  const val = (p) => (key === "teams" ? p.teams[0]?.pos ?? "" : p[key]);
  const rows = [...playersFor(state.team)].sort((a, b) => {
    const x = val(a), y = val(b);
    if (x == null && y == null) return 0; if (x == null) return 1; if (y == null) return -1;
    return (typeof x === "string" ? x.localeCompare(y, "de", { numeric: true }) : x - y) * dir;
  });
  $("players").replaceChildren(
    h("thead", {}, h("tr", {}, cols.map((c) => h("th", {
      class: c.num ? "num" : "", "aria-sort": c.key === key ? (dir < 0 ? "descending" : "ascending") : null,
      onclick: () => { state.dir = state.key === c.key ? -state.dir : (c.num ? -1 : 1); state.key = c.key; renderPlayers(); },
    }, c.label, c.key === key ? (dir < 0 ? " ↓" : " ↑") : "")))),
    h("tbody", {}, rows.map((p) => h("tr", { class: p.einsaetze ? "" : "inactive" }, cols.map((c) =>
      h("td", { class: [c.num ? "num" : "", c.cls ?? ""].join(" ") }, c.fmt ? c.fmt(p) : p[c.key]))))));
}

// ------------------------------------------------------------------ Gesamt
function render(res) {
  $("empty").hidden = !!res;
  if (!res) return;
  state.res = res;
  renderHeader(res);
  renderMeetings(res);
  renderPlayers();
  const warn = [];
  if (Date.now() - new Date(res.updatedAt) > STALE_MS) warn.push(`Die angezeigten Daten sind von ${new Date(res.updatedAt).toLocaleString("de-DE")} – „Aktualisieren“ lädt den neuesten Stand.`);
  if (res.cfg.withTtr && res.ttrStatus === "nicht eingeloggt") warn.push("Für TTR-Werte im selben Browser auf mytischtennis.de einloggen und erneut aktualisieren.");
  else if (res.cfg.withTtr && !String(res.ttrStatus).startsWith("ok")) warn.push(`TTR: ${res.ttrStatus}`);
  if (res.errors?.length) warn.push(`${res.errors.length} Fehler beim Laden (Details im Protokoll unten).`);
  banner(warn.join("  "), warn.length ? "warn" : "");
  $("ttrPath").textContent = res.ttrPath ? `TTR gelesen aus Feld: ${res.ttrPath}` : `TTR-Feld: ${res.ttrStatus}`;
  $("portraitView").textContent = res.debugPortrait ? JSON.stringify(res.debugPortrait, null, 1).slice(0, 20000) : "(noch kein Spielerportrait geladen)";
  if (res.errors?.length) $("log").textContent += res.errors.map((e) => `Fehler: ${e}`).join("\n") + "\n";
}

async function doUpdate() {
  if (!(await hasHostPermission())) { $("permBox").hidden = false; return; }
  const cfg = await getCfg();
  cfg.withTtr = $("withTtr").checked;
  const seasonSetting = cfg.season;
  cfg.season = cfg.season || currentSeason();
  $("update").disabled = true;
  $("progress").hidden = false;
  progress("Start …", 0);
  banner("");
  try {
    const res = await runUpdate(cfg, progress);
    await api.storage.local.set({ result: res, cfg: { ...cfg, season: seasonSetting } });
    progress("Fertig.", 1);
    render(res);
  } catch (e) {
    progress(`FEHLER: ${e.message}`);
    banner(`Aktualisierung fehlgeschlagen: ${e.message} – angezeigt wird der letzte Stand.`, "err");
  } finally {
    $("update").disabled = false;
    setTimeout(() => { $("progress").hidden = true; }, 600);
  }
}

async function init() {
  const cfg = await getCfg();
  $("assoc").value = cfg.assoc;
  $("clubId").value = cfg.clubId;
  $("season").value = cfg.season;
  $("withTtr").checked = cfg.withTtr;
  $("permBox").hidden = await hasHostPermission();
  const { result } = await api.storage.local.get("result");
  render(result);
  setInterval(() => state.res && renderHeader(state.res), 60e3); // „vor X Min.“ aktuell halten

  $("update").addEventListener("click", doUpdate);
  // permissions.request muss direkt im Klick-Handler laufen (Firefox).
  $("grant").addEventListener("click", () => requestHostPermission().then((ok) => { $("permBox").hidden = ok; }));
  $("save").addEventListener("click", async () => {
    await api.storage.local.set({ cfg: { ...(await getCfg()), assoc: $("assoc").value.trim(),
      clubId: $("clubId").value.trim(), season: $("season").value.trim() } });
    progress("Einstellungen gespeichert – bitte aktualisieren.");
  });
  $("withTtr").addEventListener("change", async () =>
    api.storage.local.set({ cfg: { ...(await getCfg()), withTtr: $("withTtr").checked } }));
  $("clearTtr").addEventListener("click", async () => { await api.storage.local.remove("ttrCache"); progress("TTR-Cache geleert."); });
}

init();
