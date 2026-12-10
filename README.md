# DJK Ingolstadt – TT-Analyse

Eine Browser-Erweiterung für Microsoft Edge, Google Chrome und Firefox. Sie zeigt auf einer Seite:

- **Nächste Spiele** jeder Mannschaft: Datum, Halle, Tabellenplatz des Gegners und die Spieler beider
  Mannschaften nebeneinander, mit Einsätzen, Bilanz, Siegquote und **aktuellem TTR-Wert**.
- **Saisonbilanz aller Spieler** des Vereins: Einsätze, Einzel- und Doppelbilanz, Quote, Mannschaft
  und Position. Filterbar nach Mannschaft, sortierbar per Klick auf den Spaltenkopf.

Die Daten kommen aus click-TT bzw. myTischtennis. Es muss nichts installiert werden außer der Erweiterung selbst,
also kein Python und kein Programm.

---

## 1. Installation

### Microsoft Edge

1. Auf GitHub oben rechts auf **Code → Download ZIP** klicken und die ZIP-Datei entpacken.
   Den Ordner an einem festen Ort ablegen (z. B. `Dokumente\DJK_TT`) und danach **nicht verschieben oder löschen**,
   denn Edge lädt die Erweiterung direkt aus diesem Ordner.
2. In die Adresszeile `edge://extensions` eingeben.
3. Links den Schalter **Entwicklermodus** einschalten.
4. Oben auf **Entpackt laden** klicken und den Unterordner **`extension`** auswählen
   (nicht den ganzen Projektordner).
5. Rechts in der Symbolleiste auf das Puzzle-Symbol (Erweiterungen) klicken und bei
   „DJK Ingolstadt – TT-Analyse" auf das **Auge** klicken, damit das Symbol immer sichtbar ist.

Falls Edge beim Start fragt, ob Erweiterungen im Entwicklermodus deaktiviert werden sollen, bitte **Beibehalten** wählen.
Ein gelber Hinweis zu `browser_specific_settings` auf der Erweiterungskarte ist harmlos und kann ignoriert werden.

### Google Chrome

Wie bei Edge, nur über `chrome://extensions`. Dort oben rechts **Entwicklermodus** einschalten,
dann **Entpackte Erweiterung laden** wählen und den Ordner `extension` auswählen.

### Firefox (ab Version 128)

`about:debugging#/runtime/this-firefox` öffnen, auf **Temporäres Add-on laden** klicken und die Datei
`extension/manifest.json` auswählen. Achtung: So geladen bleibt die Erweiterung nur bis zum nächsten
Neustart von Firefox aktiv.

---

## 2. Benutzung

1. Auf das Symbol der Erweiterung in der Symbolleiste klicken. Die Analyse-Seite öffnet sich.
2. Auf **Aktualisieren** klicken. Ein Fortschrittsbalken zeigt, was gerade geladen wird.
   - ohne TTR: ca. 20 Sekunden
   - mit TTR: beim ersten Mal ca. 2 Minuten, danach deutlich schneller, weil TTR-Werte 24 Stunden gespeichert werden
3. Ohne Klick auf „Aktualisieren" zeigt die Seite immer den **zuletzt geladenen Stand**.
   Oben rechts steht, wie alt die Daten sind (z. B. „Stand vor 3 Std."). Sind sie älter als 24 Stunden,
   erscheint ein Hinweis.

Die Erweiterung lässt bewusst mindestens 3 Sekunden Pause zwischen zwei Anfragen, um myTischtennis nicht zu belasten.

---

## 3. TTR-Werte: vorher bei myTischtennis einloggen

**Die TTR-Werte können nur gelesen werden, wenn ihr im selben Browser bei
[mytischtennis.de](https://www.mytischtennis.de) eingeloggt seid.** Für den aktuellen TTR braucht ihr außerdem
ein Premium-Konto (neue Konten bekommen in der Regel einige Monate Premium kostenlos).

So geht's:

1. Im **selben Browser** einen neuen Tab öffnen und auf www.mytischtennis.de **einloggen**.
2. Zurück zur Analyse-Seite wechseln und auf **Aktualisieren** klicken.
3. Oben rechts erscheint dann grün **„TTR aktuell"**, und in den Tabellen stehen die TTR-Werte.

Steht dort **„TTR: nicht eingeloggt"**, seid ihr nicht (mehr) eingeloggt. Die Anmeldung bei myTischtennis läuft nach
einiger Zeit ab. Dann einfach erneut einloggen und noch einmal aktualisieren.

Während des Ladens kann kurz ein myTischtennis-Tab im Hintergrund auf- und wieder zugehen. Das ist normal:
Manche Browser-Einstellungen (z. B. der Tracking-Schutz in Edge) verlangen, dass die Anfrage aus einem
myTischtennis-Tab heraus kommt.

Wer keine TTR-Werte braucht, entfernt oben den Haken bei **„TTR laden"**. Bilanzen und Spielplan funktionieren
auch ohne Login.

---

## 4. Datenschutz und Sicherheit

- **Euer Passwort wird nie abgefragt, gelesen oder gespeichert.** Ihr loggt euch ganz normal selbst auf
  mytischtennis.de ein.
- Die Erweiterung liest auch **euer Login-Cookie nicht aus**. Sie ruft einfach die Seiten von mytischtennis.de auf,
  so wie ihr es selbst im Browser tun würdet, und der Browser schickt dabei eure bestehende Anmeldung automatisch mit.
- Die Erweiterung hat nur Zugriff auf **www.mytischtennis.de** und spricht mit **keinem anderen Server**.
- **Alle Daten bleiben lokal** in eurem Browser (im Speicher der Erweiterung). Nichts wird hochgeladen,
  weitergegeben oder an Dritte geschickt.
- Der Quellcode ist vollständig in diesem Repository einsehbar (Ordner `extension/`).

Beim Entfernen der Erweiterung (`edge://extensions` → **Entfernen**) werden auch alle gespeicherten Daten gelöscht.

---

## 5. Wenn etwas nicht funktioniert

- **„Zugriff erlauben"-Hinweis oben:** Auf den Knopf klicken und den Zugriff auf mytischtennis.de bestätigen.
- **Keine TTR-Werte trotz Login:** Ganz unten auf der Seite **„Einstellungen & Protokoll"** aufklappen und
  einen Screenshot von „Protokoll" und „TTR-Erkennung" schicken.
- **Fehlermeldung oder leere Seite:** Mit der rechten Maustaste auf die Seite klicken, **Untersuchen** wählen,
  zum Reiter **Konsole** wechseln und einen Screenshot der roten Meldungen schicken.
- **Anderer Verein oder neue Saison:** Unter „Einstellungen & Protokoll" lassen sich Verband, Vereinsnummer und Saison
  ändern. Ist das Saison-Feld leer, wird die Saison automatisch bestimmt (Wechsel jeweils am 1. Juli).

---

## Für Entwickler

```
extension/        die Erweiterung (Manifest V3, ohne Build-Schritt)
  core.js         reine Parser für die Remix-Daten der click-TT-Seiten
  scraper.js      Netzwerk: Pausen, Login-Erkennung, Fallback über einen myTischtennis-Tab
  dashboard.*     Oberfläche
tests/
  core_test.js    Parser-Tests:  gjs -m tests/core_test.js   (braucht gespeicherte Seiten in raw/, nicht im Repo)
  e2e_firefox.py  headless Firefox: Erweiterung laden, aktualisieren, Screenshot
djk_tt.py         ursprünglicher Python-Prototyp (Kommandozeile, CSV-Ausgabe)
```
