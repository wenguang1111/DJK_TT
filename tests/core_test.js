// Unit-Tests für extension/core.js gegen echte, zwischengespeicherte Seiten (raw/).
// Ausführen: gjs -m tests/core_test.js   (aus /home/xu/workspace/djk_tt)
import GLib from "gi://GLib";
import * as core from "../extension/core.js";

const dir = GLib.get_current_dir() + "/raw/";
const read = (f) => new TextDecoder().decode(GLib.file_get_contents(dir + f)[1]);
let fails = 0;
const ok = (cond, msg) => { print(`${cond ? "PASS" : "FAIL"}  ${msg}`); if (!cond) fails++; };

// Aufgabe 1
const bal = core.parseClubBalances(read("bilanzen.html"));
ok(bal.teams.length === 3, `3 Mannschaften (${bal.teams.length})`);
ok(bal.players.length === 19, `19 Spieler (${bal.players.length})`);
const sumE = bal.players.reduce((s, p) => s + p.eWon, 0), sumL = bal.players.reduce((s, p) => s + p.eLost, 0);
ok(sumE === 32 + 36 + 24 && sumL === 40 + 36 + 40, `Einzel-Summe = Mannschaftssummen (${sumE}:${sumL} vs 92:116)`);
ok(bal.players.filter((p) => p.portrait).length >= 16, `Portrait-IDs gefunden (${bal.players.filter((p) => p.portrait).length}/19)`);
ok(bal.players.every((p) => p.teams.length >= 1), "jeder Spieler hat mind. eine Mannschaft");

// Aufgabe 2a
const meets = core.parseNextMeetings(read("spielplan_full.html"), "414034", new Date("2026-12-10T00:00:00Z"));
ok(meets.length === 3, `3 nächste Spiele, eins je Mannschaft (${meets.length})`);
ok(meets[0].date.startsWith("2027-01-08"), `frühestes am 08.01.2027 (${meets[0].date})`);
ok(meets.every((m) => m.oppTeamId && m.groupId && !m.opp.includes("DJK Ingolstadt")), "Gegner-IDs gesetzt, Gegner ≠ eigener Verein");
const past = core.parseNextMeetings(read("spielplan.html"), "414034", new Date("2026-12-10T00:00:00Z"));
ok(past.length === 0, `gespieltes Spiel vom 09.12. wird ignoriert (${past.length})`);

// Aufgabe 2b
const tp = core.parseTeamPlayers(read("opp_bil.html"));
ok(tp.players.length === 7, `Gegner Schweitenkirchen II: 7 Spieler (${tp.players.length})`);
ok(tp.players.every((p) => /^P[0-9A-F]+$/i.test(p.portrait ?? "")), "alle Gegner haben Portrait-ID");
ok(tp.players.some((p) => p.portrait === "P7C3C7016"), "bekannte ID P7C3C7016 zugeordnet");

// Portrait anonym
const pr = core.parsePortrait(read("portrait.html"));
ok(!pr.loggedIn && !pr.ok, `anonym: nicht eingeloggt, keine Daten (${pr.error})`);
ok(!("currentUserProfile" in pr.routeData), "Debug-Export enthält kein eigenes Profil");

// findTtr-Heuristik
ok(core.findTtr({ player: { name: "x", highest_ttr: 1700, ttr: 1543 } })?.value === 1543, "findTtr: ttr statt highest_ttr");
ok(core.findTtr({ a: { q_ttr: 1500 }, b: { current_ttr: "1488" } })?.value === 1488, "findTtr: current_ttr, q_ttr ignoriert");
ok(core.findTtr({ ttrHistory: [{ ttr: 1400 }] }) === null, "findTtr: Historie ignoriert");
ok(core.currentSeason(new Date("2026-12-10")) === "26--27" && core.currentSeason(new Date("2027-07-01")) === "27--28", "Saison-Kürzel");

print(fails ? `\n${fails} FEHLGESCHLAGEN` : "\nalle Tests bestanden");
if (fails) imports.system.exit(1);
