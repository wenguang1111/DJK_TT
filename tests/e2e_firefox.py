#!/usr/bin/env python3
"""End-to-End-Test: Erweiterung temporär in headless Firefox laden, Dashboard öffnen,
„Aktualisieren“ klicken und das Ergebnis prüfen. Braucht nur geckodriver + Firefox (kein selenium).

    python3 tests/e2e_firefox.py [screenshot.png]
"""
import base64, json, subprocess, sys, time, urllib.request
from pathlib import Path

EXT = Path(__file__).resolve().parent.parent / "extension"
ADDON_ID, UUID = "djk-tt-analyse@local", "5e7a1c2b-0d3f-4a8e-9b61-7c2d4e5f6a70"
PORT = 4455
WD = f"http://127.0.0.1:{PORT}"


def call(method, path, body=None):
    req = urllib.request.Request(WD + path, method=method, data=json.dumps(body).encode() if body is not None else None,
                                 headers={"Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=300) as r:
            return json.loads(r.read())["value"]
    except urllib.error.HTTPError as e:
        raise RuntimeError(e.read().decode()[:500])


def js(sid, script, *args):
    return call("POST", f"/session/{sid}/execute/sync", {"script": script, "args": list(args)})


def open_tab(sid, url):
    """moz-extension:// darf WebDriver nicht direkt ansteuern -> Tab über den Chrome-Kontext öffnen."""
    before = set(call("GET", f"/session/{sid}/window/handles"))
    call("POST", f"/session/{sid}/moz/context", {"context": "chrome"})
    js(sid, "gBrowser.selectedTab = gBrowser.addTab(arguments[0], "
            "{triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal()});", url)
    call("POST", f"/session/{sid}/moz/context", {"context": "content"})
    for _ in range(50):
        new = set(call("GET", f"/session/{sid}/window/handles")) - before
        if new:
            call("POST", f"/session/{sid}/window", {"handle": new.pop()}); return
        time.sleep(0.2)
    raise RuntimeError("Tab nicht geöffnet")


def main():
    gd = subprocess.Popen(["geckodriver", "--allow-system-access", "--port", str(PORT)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    sid = None
    try:
        for _ in range(50):
            try:
                call("GET", "/status"); break
            except Exception:
                time.sleep(0.2)
        caps = {"capabilities": {"alwaysMatch": {"moz:firefoxOptions": {
            "args": ["-headless"],
            "prefs": {"extensions.webextensions.uuids": json.dumps({ADDON_ID: UUID})}}}}}
        sid = call("POST", "/session", caps)["sessionId"]
        call("POST", f"/session/{sid}/moz/addon/install", {"path": str(EXT), "temporary": True})
        dash = f"moz-extension://{UUID}/dashboard.html"
        open_tab(sid, dash)
        time.sleep(1.5)
        perm_hidden = js(sid, "return document.getElementById('permBox').hidden")
        print("Host-Berechtigung erteilt:", perm_hidden)
        print("Vorher:", js(sid, "return document.getElementById('subtitle').textContent"))

        t0 = time.time()
        js(sid, "document.getElementById('update').click()")
        while True:
            time.sleep(2)
            busy = js(sid, "return document.getElementById('update').disabled")
            if not busy or time.time() - t0 > 240:
                break
        print(f"Dauer: {time.time() - t0:.0f} s")
        out = js(sid, """
          const q = (s) => document.querySelector(s);
          return { meta: q('#subtitle').textContent + ' | ' + q('#stand').textContent + ' | ' + q('#ttrPill').textContent,
            status: q('#banner').hidden ? '' : q('#banner').textContent,
            players: document.querySelectorAll('#players tbody tr').length,
            cards: [...document.querySelectorAll('.mcard')].map(c => c.querySelector('.datebox').textContent + ' | ' +
                     c.querySelector('h3').textContent + ' | Gegner ' + c.querySelectorAll('.side')[0].querySelectorAll('tbody tr').length +
                     ' / Wir ' + c.querySelectorAll('.side')[1].querySelectorAll('tbody tr').length),
            tabs: [...document.querySelectorAll('#teamTabs button')].map(b => b.textContent),
            log: q('#log').textContent };""")
        print("Nachher:", out["meta"])
        print("Status:", out["status"] or "-")
        print("Spielerzeilen:", out["players"], "| Tabs:", out["tabs"])
        print("Karten:\n  " + "\n  ".join(out["cards"]))
        print("Log:\n  " + "\n  ".join(out["log"].strip().splitlines()))

        # Persistenz: Seite neu laden -> letzter Stand muss ohne Aktualisieren erscheinen
        js(sid, "location.reload()")
        time.sleep(2)
        n2 = js(sid, "return document.querySelectorAll('#players tbody tr').length")
        print("Nach Neuladen (aus Speicher):", n2, "Spielerzeilen")

        if len(sys.argv) > 1:
            js(sid, "document.querySelector('details').open = false; window.scrollTo(0,0)")
            call("POST", f"/session/{sid}/window/rect", {"width": 1400, "height": 1500})
            Path(sys.argv[1]).write_bytes(base64.b64decode(call("GET", f"/session/{sid}/screenshot")))
            print("Screenshot:", sys.argv[1])
            js(sid, "document.getElementById('secPlayers').scrollIntoView()")
            time.sleep(0.5)
            p2 = sys.argv[1].replace(".png", "_spieler.png")
            Path(p2).write_bytes(base64.b64decode(call("GET", f"/session/{sid}/screenshot")))
            print("Screenshot:", p2)

        ok = out["players"] == n2 and out["players"] > 0 and len(out["cards"]) > 0
        print("\nE2E", "OK" if ok else "FEHLGESCHLAGEN")
        sys.exit(0 if ok else 1)
    finally:
        if sid:
            try: call("DELETE", f"/session/{sid}")
            except Exception: pass
        gd.terminate()


if __name__ == "__main__":
    main()
