// Reine Parse-/Analysefunktionen (kein Netzwerk, kein DOM) – testbar mit gjs.
// Die Seiten von mytischtennis.de sind Remix-Apps: alle Daten stehen als JSON in
// window.__remixContext.state.loaderData; nur die Portrait-IDs (P…) stehen allein im HTML.

export function loaderData(html) {
  const m = html.match(/window\.__remixContext\s*=\s*(\{.*?\});\s*(?:__remixContext|<\/script>)/s);
  if (!m) throw new Error("Kein __remixContext im HTML – Seitenaufbau geändert?");
  return JSON.parse(m[1]).state.loaderData;
}

export function route(ld, suffix) {
  for (const [k, v] of Object.entries(ld)) if (k.endsWith(suffix)) return v;
  throw new Error(`Route *${suffix} nicht gefunden`);
}

export function isLoggedIn(ld) {
  return !!(ld.root && ld.root.userProfile);
}

const norm = (s) =>
  s.replace(/<[^>]+>/g, " ").replace(/&[a-z#0-9]+;/gi, " ").replace(/[,\s]+/g, " ")
    .trim().toLowerCase().split(" ").filter(Boolean).sort().join(" ");

/** Name -> Portrait-ID (z.B. "P7C3C7016"). */
export function portraitLinks(html) {
  const out = {};
  const re = /href="\/click-tt\/spieler\/(P[0-9A-Fa-f]+)\/spielerportrait"[^>]*>(.*?)<\/a>/gs;
  for (const m of html.matchAll(re)) out[norm(m[2])] = m[1];
  return out;
}

const int = (x) => (Number.isFinite(+x) ? +x : 0);
const quote = (w, l) => (w + l ? w / (w + l) : null);

/** Aufgabe 1: Vereins-Bilanzseite -> Spielerliste (über alle Mannschaften summiert). */
export function parseClubBalances(html) {
  const data = route(loaderData(html), "bilanzen.$filter").data;
  const links = portraitLinks(html);
  const players = new Map();
  const P = (id, first, last) => {
    if (!players.has(id)) {
      const name = `${first} ${last}`.trim();
      players.set(id, { id, name, teams: [], einsaetze: 0, eWon: 0, eLost: 0, dWon: 0, dLost: 0,
        portrait: links[norm(name)] ?? null });
    }
    return players.get(id);
  };
  const teams = [];
  for (const team of data.teams ?? []) {
    for (const sh of team.team_balancesheet ?? []) {
      const tname = sh.team_name_group || team.team_name;
      teams.push({ name: tname, league: sh.league_name, won: int(sh.team_total_points_won), lost: int(sh.team_total_points_lost) });
      for (const s of sh.single_player_statistics ?? []) {
        const p = P(s.player_nu_person_id, s.player_firstname, s.player_lastname);
        p.teams.push({ team: tname, pos: `${s.team_number}.${s.player_rank}`, einsaetze: int(s.meeting_count),
          won: int(s.points_won), lost: int(s.points_lost) });
        p.einsaetze += int(s.meeting_count);
        p.eWon += int(s.points_won);
        p.eLost += int(s.points_lost);
      }
      for (const d of sh.double_player_statistics ?? []) {
        for (const n of ["1", "2"]) {
          const id = d[`nu_person_id_player_${n}`] ?? d[`id_player_${n}`];
          const p = P(id, d[`firstname_player_${n}`], d[`lastname_player_${n}`]);
          p.dWon += int(d.points_won);
          p.dLost += int(d.points_lost);
        }
      }
    }
  }
  const rows = [...players.values()].map((p) => ({
    ...p, einzel: p.eWon + p.eLost, eQuote: quote(p.eWon, p.eLost),
    doppel: p.dWon + p.dLost, dQuote: quote(p.dWon, p.dLost),
  }));
  rows.sort((a, b) => b.einzel - a.einzel || (b.eQuote ?? 0) - (a.eQuote ?? 0));
  return { teams, players: rows };
}

/** Aufgabe 2a: Vereins-Spielplan -> nächstes (nicht gespieltes) Spiel je eigener Mannschaft. */
export function parseNextMeetings(html, clubId, now = new Date()) {
  const days = route(loaderData(html), "/spielplan").data ?? {};
  const next = new Map();
  for (const ms of Object.values(days)) {
    for (const m of ms) {
      if (m.state === "done" || new Date(m.date) < now) continue;
      const home = String(m.team_home_club_id) === String(clubId);
      const ownId = home ? m.team_home_id : m.team_away_id;
      const cur = next.get(ownId);
      if (!cur || m.date < cur.date) {
        next.set(ownId, {
          date: m.date, home, own: home ? m.team_home : m.team_away, opp: home ? m.team_away : m.team_home,
          oppTeamId: home ? m.team_away_id : m.team_home_id, groupId: m.league_id,
          league: m.league_short_name || m.league_name, leagueFull: m.league_name,
          location: m.location ? [m.location.label, m.location.street, m.location.city].filter(Boolean).join(", ") : "",
          meetingId: m.meeting_id,
        });
      }
    }
  }
  return [...next.values()].sort((a, b) => a.date.localeCompare(b.date));
}

/** Aufgabe 2b: Mannschafts-Spielerbilanzen -> Spieler des Gegners. */
export function parseTeamPlayers(html) {
  const v = route(loaderData(html), "spielerbilanzen.$filter").data ?? {};
  const links = portraitLinks(html);
  const out = [];
  for (const sh of v.balancesheet ?? []) {
    for (const s of sh.single_player_statistics ?? []) {
      const name = `${s.player_firstname} ${s.player_lastname}`.trim();
      const w = int(s.points_won), l = int(s.points_lost);
      out.push({ id: s.player_nu_person_id, name, pos: `${s.team_number}.${s.player_rank}`,
        einsaetze: int(s.meeting_count), won: w, lost: l, quote: quote(w, l), portrait: links[norm(name)] ?? null });
    }
  }
  return { head: v.head_infos ?? null, players: out };
}

// TTR-Feld im Portrait: Name noch nicht verifiziert (braucht eingeloggte Session).
// Bevorzugt typische Feldnamen; "highest"/"history"/"q_ttr" werden ausgeschlossen.
const TTR_KEY = /^(current_?)?ttr(_?(value|current|points|wert))?$/i;
const TTR_SKIP = /(highest|max|min|history|q_?ttr|diff|delta|change|link|chart|label|message)/i;

export function findTtr(obj, path = "") {
  if (Array.isArray(obj)) {
    for (let i = 0; i < obj.length; i++) {
      const r = findTtr(obj[i], `${path}[${i}]`);
      if (r) return r;
    }
  } else if (obj && typeof obj === "object") {
    for (const [k, v] of Object.entries(obj)) {
      if (TTR_KEY.test(k) && !TTR_SKIP.test(k) && /^\d{2,4}$/.test(String(v).trim()))
        return { path: `${path}.${k}`, value: +v };
    }
    for (const [k, v] of Object.entries(obj)) {
      if (TTR_SKIP.test(k)) continue;
      const r = findTtr(v, `${path}.${k}`);
      if (r) return r;
    }
  }
  return null;
}

/** Portrait-Seite -> { ok, ttr, path, error, routeData } (routeData ohne root/xsrf, für Debug-Export). */
export function parsePortrait(html) {
  const ld = loaderData(html);
  const { currentUserProfile, ...v } = route(ld, "spielerportrait.($match_type)"); // eigenes Profil nie exportieren
  if (!v.data) return { ok: false, loggedIn: isLoggedIn(ld), error: v.playerPortraitError?.message ?? "keine Daten", routeData: v };
  const hit = findTtr(v.data);
  return { ok: true, loggedIn: isLoggedIn(ld), ttr: hit?.value ?? null, path: hit?.path ?? null, routeData: v };
}

/** Saison-Kürzel wie "26--27"; neue Saison ab 1. Juli. */
export function currentSeason(d = new Date()) {
  const y = d.getFullYear() % 100, start = d.getMonth() >= 6 ? y : y - 1;
  const p = (n) => String((n + 100) % 100).padStart(2, "0");
  return `${p(start)}--${p(start + 1)}`;
}
