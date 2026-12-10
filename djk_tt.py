#!/usr/bin/env python3
"""DJK Ingolstadt – Vereinsanalyse aus den click-TT-Seiten von mytischtennis.de.

Aufgabe 1: alle Spieler des Vereins, Einsätze und Bilanz (Einzel/Doppel) der laufenden Saison.
Aufgabe 2: nächstes Spiel jeder Mannschaft, Gegner-Spieler und deren aktueller TTR
           (TTR braucht eine eingeloggte Session -> Cookie in .cookie, siehe README.md).

Höflich: nur die nötigen Seiten, >= DELAY s Pause zwischen Requests, lokaler Cache.
"""
from __future__ import annotations

import argparse
import csv
import datetime as dt
import gzip
import hashlib
import html as htmllib
import json
import re
import sys
import time
import urllib.request
from pathlib import Path

BASE = "https://www.mytischtennis.de"
ROOT = Path(__file__).resolve().parent
CACHE = ROOT / "cache"
OUT = ROOT / "out"
COOKIE_FILE = ROOT / ".cookie"

ASSOC, SEASON, CLUB_ID, CLUB_SLUG = "ByTTV", "26--27", "414034", "DJK_Ingolstadt"
DELAY = 3.0                       # Sekunden zwischen echten Requests
TTL_LISTS = 6 * 3600              # Bilanzen / Spielplan
TTL_TTR = 24 * 3600               # Spielerportrait (TTR ändert sich max. täglich)
UA = "Mozilla/5.0 (X11; Linux x86_64) djk-tt-analysis/1.0 (private Vereinsauswertung)"

_last_request = 0.0


# ----------------------------------------------------------------------------- fetch
def _cookie() -> str | None:
    if COOKIE_FILE.exists():
        c = COOKIE_FILE.read_text().strip()
        if c.lower().startswith("cookie:"):
            c = c.split(":", 1)[1].strip()
        return c or None
    return None


def fetch(path: str, ttl: int, auth: bool = False) -> str:
    """GET BASE+path, mit Datei-Cache. auth=True schickt das Session-Cookie mit."""
    global _last_request
    key = hashlib.sha1((path + ("#auth" if auth else "")).encode()).hexdigest()[:16]
    f = CACHE / f"{key}.html.gz"
    if f.exists() and time.time() - f.stat().st_mtime < ttl:
        return gzip.decompress(f.read_bytes()).decode("utf-8")
    wait = DELAY - (time.time() - _last_request)
    if wait > 0:
        time.sleep(wait)
    headers = {"User-Agent": UA, "Accept-Language": "de-DE,de;q=0.9"}
    if auth:
        c = _cookie()
        if not c:
            raise SystemExit("TTR braucht ein Login-Cookie in .cookie (siehe README.md).")
        headers["Cookie"] = c
    req = urllib.request.Request(BASE + path, headers=headers)
    with urllib.request.urlopen(req, timeout=30) as r:
        body = r.read().decode("utf-8")
    _last_request = time.time()
    CACHE.mkdir(exist_ok=True)
    f.write_bytes(gzip.compress(body.encode("utf-8")))
    return body


def remix(html: str) -> dict:
    m = re.search(r"window\.__remixContext\s*=\s*(\{.*?\});\s*(?:__remixContext|</script>)", html, re.S)
    if not m:
        raise RuntimeError("Kein __remixContext im HTML – Seitenaufbau geändert?")
    return json.loads(m.group(1))["state"]["loaderData"]


def route(ld: dict, suffix: str) -> dict:
    for k, v in ld.items():
        if k.endswith(suffix):
            return v
    raise KeyError(f"Route *{suffix} nicht gefunden: {list(ld)}")


def portrait_links(html: str) -> dict[str, str]:
    """Name -> Portrait-ID (P…); die ID steht nur im HTML, nicht im JSON."""
    out = {}
    for pid, inner in re.findall(r'href="/click-tt/spieler/(P[0-9A-Fa-f]+)/spielerportrait"[^>]*>(.*?)</a>', html, re.S):
        name = htmllib.unescape(re.sub(r"<[^>]+>", " ", inner))
        out[_norm(name)] = pid
    return out


def _norm(name: str) -> str:
    return " ".join(sorted(re.sub(r"[,\s]+", " ", name).strip().lower().split()))


def _i(x) -> int:
    try:
        return int(x)
    except (TypeError, ValueError):
        return 0


# ------------------------------------------------------------------- Aufgabe 1
def club_balances() -> tuple[list[dict], dict[str, str]]:
    html = fetch(f"/click-tt/{ASSOC}/{SEASON}/verein/{CLUB_ID}/{CLUB_SLUG}/bilanzen/gesamt", TTL_LISTS)
    data = route(remix(html), "bilanzen.$filter")["data"]
    links = portrait_links(html)
    players: dict[str, dict] = {}

    def P(pid, first, last):
        return players.setdefault(pid, {
            "id": pid, "name": f"{first} {last}".strip(), "teams": [],
            "einsaetze": 0, "e_won": 0, "e_lost": 0, "d_won": 0, "d_lost": 0,
            "portrait": links.get(_norm(f"{first} {last}")),
        })

    for team in data["teams"]:
        for sheet in team["team_balancesheet"]:
            tname = sheet.get("team_name_group") or team["team_name"]
            for s in sheet["single_player_statistics"]:
                p = P(s["player_nu_person_id"], s["player_firstname"], s["player_lastname"])
                p["teams"].append(f"{tname} ({s.get('team_number')}.{s.get('player_rank')})")
                p["einsaetze"] += _i(s["meeting_count"])
                p["e_won"] += _i(s["points_won"])
                p["e_lost"] += _i(s["points_lost"])
            for d in sheet["double_player_statistics"]:
                for n in ("1", "2"):
                    pid = d.get(f"nu_person_id_player_{n}") or d.get(f"id_player_{n}")
                    p = P(pid, d[f"firstname_player_{n}"], d[f"lastname_player_{n}"])
                    p["d_won"] += _i(d["points_won"])
                    p["d_lost"] += _i(d["points_lost"])
    rows = list(players.values())
    for p in rows:
        e = p["e_won"] + p["e_lost"]
        p["einzel"] = e
        p["e_quote"] = p["e_won"] / e if e else None
        dd = p["d_won"] + p["d_lost"]
        p["doppel"] = dd
        p["d_quote"] = p["d_won"] / dd if dd else None
    rows.sort(key=lambda p: (-(p["einzel"]), -(p["e_quote"] or 0)))
    return rows, links


# ------------------------------------------------------------------- Aufgabe 2
def next_meetings(today: dt.date) -> list[dict]:
    end = today + dt.timedelta(days=200)
    html = fetch(f"/click-tt/{ASSOC}/{SEASON}/verein/{CLUB_ID}/{CLUB_SLUG}/spielplan"
                 f"?date_start={today.isoformat()}&date_end={end.isoformat()}", TTL_LISTS)
    days = route(remix(html), "/spielplan")["data"] or {}
    nxt: dict[str, dict] = {}
    for ms in days.values():
        for m in ms:
            if m.get("state") == "done":
                continue
            home = m["team_home_club_id"] == CLUB_ID
            own_id = m["team_home_id"] if home else m["team_away_id"]
            if own_id not in nxt or m["date"] < nxt[own_id]["date"]:
                nxt[own_id] = {
                    "date": m["date"], "own": m["team_home"] if home else m["team_away"],
                    "opp": m["team_away"] if home else m["team_home"],
                    "opp_team_id": m["team_away_id"] if home else m["team_home_id"],
                    "group_id": m["league_id"], "league": m.get("league_short_name") or m["league_name"],
                    "home": home, "location": (m.get("location") or {}).get("label"),
                }
    return sorted(nxt.values(), key=lambda x: x["date"])


def team_players(group_id: str, team_id: str) -> list[dict]:
    html = fetch(f"/click-tt/{ASSOC}/{SEASON}/ligen/x/gruppe/{group_id}/mannschaft/{team_id}/x/spielerbilanzen/gesamt",
                 TTL_LISTS)
    v = route(remix(html), "spielerbilanzen.$filter")["data"]
    links = portrait_links(html)
    out = []
    for sheet in v.get("balancesheet") or []:
        for s in sheet["single_player_statistics"]:
            name = f"{s['player_firstname']} {s['player_lastname']}"
            e = _i(s["points_won"]) + _i(s["points_lost"])
            out.append({"name": name, "rank": f"{s.get('team_number')}.{s.get('player_rank')}",
                        "einsaetze": _i(s["meeting_count"]), "bilanz": f"{s['points_won']}:{s['points_lost']}",
                        "quote": _i(s["points_won"]) / e if e else None,
                        "portrait": links.get(_norm(name))})
    return out


_TTR_KEYS = re.compile(r"^(current_?)?ttr(_?value|_?current|_?points)?$|^ttr$", re.I)


def _find_ttr(o, path=""):
    """Sucht rekursiv nach einem TTR-Wert. Liefert (pfad, wert) des ersten Treffers."""
    if isinstance(o, dict):
        for k, v in o.items():
            if _TTR_KEYS.match(k) and isinstance(v, (int, float, str)) and str(v).strip().isdigit():
                return f"{path}.{k}", int(v)
        for k, v in o.items():
            r = _find_ttr(v, f"{path}.{k}")
            if r:
                return r
    elif isinstance(o, list):
        for i, v in enumerate(o):
            r = _find_ttr(v, f"{path}[{i}]")
            if r:
                return r
    return None


def player_ttr(portrait_id: str, dump: bool = False) -> int | None:
    html = fetch(f"/click-tt/spieler/{portrait_id}/spielerportrait", TTL_TTR, auth=True)
    ld = remix(html)
    v = route(ld, "spielerportrait.($match_type)")
    if dump:
        (OUT / f"portrait_{portrait_id}.json").write_text(json.dumps(v, ensure_ascii=False, indent=1))
    if v.get("playerPortraitError") or v.get("data") is None:
        raise RuntimeError(f"Portrait {portrait_id}: keine Daten ({v.get('playerPortraitError')}) – Cookie abgelaufen?")
    hit = _find_ttr(v["data"])
    return hit[1] if hit else None


def check_login() -> bool:
    html = fetch("/", 0, auth=True)
    root = remix(html).get("root", {})
    return bool(root.get("userProfile"))


# ------------------------------------------------------------------- Ausgabe
def pct(x):
    return "  -  " if x is None else f"{100 * x:4.0f}%"


def write_csv(name, rows, cols):
    OUT.mkdir(exist_ok=True)
    with open(OUT / name, "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=cols, extrasaction="ignore")
        w.writeheader()
        w.writerows(rows)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--no-ttr", action="store_true", help="kein Login nötig; TTR weglassen")
    ap.add_argument("--dump-portrait", metavar="PID", help="Portrait-JSON speichern (Debug für das TTR-Feld)")
    ap.add_argument("--check-login", action="store_true", help="nur prüfen, ob das Cookie eingeloggt ist")
    a = ap.parse_args()
    OUT.mkdir(exist_ok=True)

    if a.check_login:
        print("eingeloggt" if check_login() else "NICHT eingeloggt – Cookie neu kopieren")
        return
    if a.dump_portrait:
        print("TTR:", player_ttr(a.dump_portrait, dump=True), "->", OUT / f"portrait_{a.dump_portrait}.json")
        return

    # Aufgabe 1
    rows, _ = club_balances()
    print(f"\n== Aufgabe 1: Spieler DJK Ingolstadt, Saison {SEASON.replace('--', '/')} ({len(rows)} Spieler) ==")
    print(f"{'Spieler':28} {'Eins.':>5} {'Einzel':>7} {'Quote':>6} {'Doppel':>7} {'Quote':>6}  Mannschaft(en)")
    for p in rows:
        print(f"{p['name'][:28]:28} {p['einsaetze']:5d} {p['e_won']:3d}:{p['e_lost']:<3d} {pct(p['e_quote']):>6}"
              f" {p['d_won']:3d}:{p['d_lost']:<3d} {pct(p['d_quote']):>6}  {', '.join(p['teams'])}")
    write_csv("spieler_bilanz.csv", rows, ["name", "teams", "einsaetze", "einzel", "e_won", "e_lost", "e_quote",
                                          "doppel", "d_won", "d_lost", "d_quote", "id"])

    # Aufgabe 2
    today = dt.date.today()
    meets = next_meetings(today)
    print(f"\n== Aufgabe 2: nächstes Spiel je Mannschaft (ab {today}) ==")
    want_ttr = not a.no_ttr
    if want_ttr and not _cookie():
        print("(kein .cookie gefunden -> TTR wird weggelassen; siehe README.md)")
        want_ttr = False
    opp_rows = []
    for m in meets:
        t = dt.datetime.fromisoformat(m["date"]).astimezone()
        print(f"\n{m['own']}  {'vs' if m['home'] else '@'}  {m['opp']}   {t:%a %d.%m.%Y %H:%M}  [{m['league']}]"
              f"  {'Heim' if m['home'] else 'Auswärts: ' + (m['location'] or '')}")
        players = team_players(m["group_id"], m["opp_team_id"])
        for p in players:
            ttr = None
            if want_ttr and p["portrait"]:
                try:
                    ttr = player_ttr(p["portrait"])
                except RuntimeError as e:
                    print("   !", e)
                    want_ttr = False
            p["ttr"] = ttr
            print(f"   {p['rank']:>5}  {p['name'][:28]:28}  Eins. {p['einsaetze']:2d}  Einzel {p['bilanz']:>6} {pct(p['quote'])}"
                  f"   TTR {ttr if ttr is not None else '-'}")
            opp_rows.append({"datum": f"{t:%Y-%m-%d %H:%M}", "eigene_mannschaft": m["own"], "gegner": m["opp"],
                             "heim": m["home"], **p})
    write_csv("naechste_gegner.csv", opp_rows, ["datum", "eigene_mannschaft", "gegner", "heim", "rank", "name",
                                                "einsaetze", "bilanz", "quote", "ttr"])
    print(f"\nCSV: {OUT/'spieler_bilanz.csv'}\n     {OUT/'naechste_gegner.csv'}")


if __name__ == "__main__":
    main()
