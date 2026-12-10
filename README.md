# DJK Ingolstadt – TT-Analyse

Browser-Erweiterung (Chrome / Edge / Firefox), die Bilanzen, nächste Gegner und TTR-Werte
aus click-TT / myTischtennis direkt im Browser anzeigt. Kein Python nötig.

## Installation

**Chrome / Edge**
1. `chrome://extensions` (bzw. `edge://extensions`) öffnen, oben rechts **Entwicklermodus** einschalten.
2. **Entpackte Erweiterung laden** → Ordner `extension/` wählen.
3. Auf das Erweiterungs-Symbol klicken → das Dashboard öffnet sich.

**Firefox** (ab Version 128)
- Zum Ausprobieren: `about:debugging#/runtime/this-firefox` → **Temporäres Add-on laden** →
  `extension/manifest.json` wählen. Bleibt nur bis zum Neustart von Firefox.
- Dauerhaft: Firefox verlangt eine Signatur. Kostenlos über addons.mozilla.org als
  „unlisted“ (nur für euch, nicht öffentlich) signieren lassen und die .xpi installieren.

## Benutzung

- **Aktualisieren** lädt alles neu (ohne TTR ca. 20 s, mit TTR beim ersten Mal ca. 2 min;
  zwischen Anfragen liegen ≥ 3 s). Ohne Klick wird der zuletzt geladene Stand angezeigt.
- **TTR**: vorher im selben Browser auf mytischtennis.de einloggen (TTR braucht Premium).
  Die Erweiterung liest das Cookie nicht selbst – der Browser schickt die Anmeldung automatisch mit.
  TTR-Werte werden 24 h zwischengespeichert.
- Vereinsnummer / Saison lassen sich unter „Einstellungen & Protokoll“ ändern.

## Entwicklung

```
gjs -m tests/core_test.js            # Parser-Tests gegen gespeicherte Seiten in raw/
python3 tests/e2e_firefox.py out/s.png   # headless Firefox: Erweiterung laden, aktualisieren, Screenshot
```

`djk_tt.py` ist der ursprüngliche Python-Prototyp (Kommandozeile, CSV-Ausgabe).
