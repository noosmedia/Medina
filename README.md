<img src="assets/medina-icon.svg" width="72" height="72" alt="">

# Medina

Deine Medienzentrale: **Fernsehen, Radio, Musik, Filme & Videos und Fotos** in einer bunten, animierten Oberfläche.

![Medina im Rundgang: Start, Weiterschauen, Filme, Player, Musik, Fotos, Fernsehen, Radio und Farbwelten](docs/bilder/medina-rundgang.gif)

## Bilder

Alle Bilder zeigen erfundene Beispieldaten.

| | |
|---|---|
| ![Start in Aurora, dunkel](docs/bilder/start-aurora-dunkel.png)<br>Start – Aurora, dunkel | ![Weiterschauen und Lieblingssender in Ozean, dunkel](docs/bilder/weiterschauen-ozean-dunkel.png)<br>Weiterschauen, Lieblingssender, zuletzt gehörte Musik – Ozean, dunkel |
| ![Filme & Videos in Sonnenuntergang, dunkel](docs/bilder/filme-sonnenuntergang-dunkel.png)<br>Filme & Videos – Sonnenuntergang, dunkel | ![Film im Player in Mitternacht, dunkel](docs/bilder/film-abspielen-mitternacht-dunkel.png)<br>Film im Player – Mitternacht, dunkel |
| ![Musik, Alben in Aurora, hell](docs/bilder/musik-alben-aurora-hell.png)<br>Musik, Alben – Aurora, hell | ![Fotos in Ozean, hell](docs/bilder/fotos-ozean-hell.png)<br>Fotos nach Monaten – Ozean, hell |
| ![Fernsehen in Graphit, dunkel](docs/bilder/fernsehen-graphit-dunkel.png)<br>Fernsehen, alle Sender – Graphit, dunkel | ![Radio in Mitternacht, dunkel](docs/bilder/radio-mitternacht-dunkel.png)<br>Radio entdecken – Mitternacht, dunkel |
| ![Start in Weihnachten, dunkel](docs/bilder/start-weihnachten-dunkel.png)<br>Start – Festtagswelt Weihnachten | ![Start in Party, dunkel](docs/bilder/start-party-dunkel.png)<br>Start – Party |

## Installation

Fertige Pakete gibt es unter **Releases**:

| System | Datei | Fenster |
|---|---|---|
| Windows | `Medina-…-win-x64.exe` (Setup, Doppelklick) | Electron, Node und ffmpeg sind dabei |
| Ubuntu / Debian / Mint | `medina_…_amd64.deb` (`sudo apt install ./medina_…_amd64.deb`) | GTK + WebKit, Node ist dabei, ffmpeg kommt aus dem System |
| macOS | `Medina-…-mac-arm64.dmg` (Apple-Chip) / `…-mac-x64.dmg` (Intel), in „Programme“ ziehen | Electron, Node und ffmpeg sind dabei; nicht signiert → erster Start per Rechtsklick → „Öffnen“ |
| andere Linux-Systeme | `Medina-…-linux-x86_64.AppImage` (`chmod +x`, starten) | Electron, Node und ffmpeg sind dabei |

Gebaut werden die Pakete von GitHub (`.github/workflows/release.yml`), sobald ein Versions-Tag hochgeladen wird:
`git tag v1.0.1 && git push origin v1.0.1`. Die Versionsnummer kommt aus `package.json`.
Bauanleitungen: `packaging/electron/` (Windows, macOS, AppImage) und `packaging/deb/build-deb.sh`.

## Starten aus dem Quellcode

```bash
npm install                # einmalig
./bin/install-desktop.sh   # einmalig: Server-Dienst, Startmenü-Eintrag und Symbol einrichten
./bin/medina               # oder „Medina“ im Startmenü
```

Medina öffnet ein eigenes Programmfenster (GTK + WebKit, `bin/medina-app.py`) und merkt sich Größe, Position und „maximiert“
(`~/.config/medina/window.json`). Läuft Medina schon, holt ein weiterer Start das Fenster nach vorne.
Der Server läuft als Benutzerdienst `medina.service` (systemd). Das Fenster startet ihn bei Bedarf;
er startet nach einem Absturz automatisch neu. Zustand: `systemctl --user status medina`.

## Was Medina kann

| Bereich | Funktionen |
|---|---|
| **Fernsehen** | 42 geprüfte öffentlich-rechtliche Sender vorinstalliert · Favoriten mit eigener Reihenfolge (Ziehen) · Gruppen · Suche · Senderlisten importieren (iptv-org-Vorlagen, eigene M3U-Adresse oder Datei) · Sender hinzufügen, bearbeiten, ausblenden, löschen · Erreichbarkeit prüfen · Player mit Senderliste, Qualitätswahl, Bild im Bild |
| **Radio** | Sender aus dem Verzeichnis radio-browser.info · Genres, Länder, Suche · Favoriten, zuletzt gehört, eigene Sender · „Jetzt läuft“-Titelanzeige · Klang-Visualisierer · Radio-Leiste bleibt beim Wechsel der Bereiche |
| **Musik** | Ordner werden automatisch eingelesen (Titel, Interpret, Album, Nummer, Jahr, Genre – sonst aus „Interpret - Titel“ im Dateinamen) · Cover aus der Datei oder cover.jpg/folder.jpg · Titel, Alben, Interpreten, Playlists, Lieblingstitel mit Detailseiten · Musik-Leiste mit Zeitleiste, Zufall, Wiederholen, Warteschlange, Visualisierer · Als Nächstes / Zur Warteschlange · Angaben bearbeiten (in der Bibliothek, Datei bleibt unverändert) · Wiedergabezähler · Import · Papierkorb |
| **Filme & Videos** | Ordner werden automatisch eingelesen · Vorschaubilder · Kategorien (Film, Serie, Doku, Clip) · Weiterschauen an der letzten Stelle · Favoriten, gesehen/ungesehen, Bewertung, Schlagworte · nicht abspielbare Formate (z. B. AVI, AC3-Ton) werden live umgewandelt · externer Player (VLC/mpv) · Import per Ziehen & Ablegen · Papierkorb |
| **Fotos** | Zeitleiste nach Monaten (Aufnahmedatum aus EXIF) · Favoriten, Alben, Ordner · Mehrfachauswahl · Vollbildansicht mit Infos, Beschreibung, Drehen · Diashow mit Ken-Burns-Effekt · Import · Papierkorb |
| **Allgemein** | Hell- und Dunkelmodus (auch „wie System“) · 8 Farbwelten (Aurora, Sonnenuntergang, Ozean, Mitternacht, Graphit, Weihnachten, Silvester, Party) · animierter Hintergrund (abschaltbar) · einklappbare Seitenleiste (Strg+B) · App-Vollbild (F11) · alle Auswahlfelder, Tooltips, Rechtsklickmenüs und Hinweise im eigenen Design |

## Tastenkürzel im Player

`Strg+B` Seitenleiste · `F11` Vollbild · `Leertaste` Pause · `↑`/`↓` Sender wechseln · `0–9` Kanal wählen · `L` Senderliste · `←`/`→` spulen · `F` Vollbild · `M` stumm · `Esc` schließen

## Daten

- Einstellungen & Bibliothek: `~/.config/medina/db.json`
- Vorschaubilder: `~/.cache/medina/thumbs`
- Server-Protokoll: `~/.cache/medina/server.log`
- Gelöschte Dateien landen im Papierkorb des Systems (Windows, macOS und Linux).

Unter Windows liegen die Ordner `.config` und `.cache` im Benutzerordner (`C:\Users\<Name>`).

## Voraussetzungen

Die fertigen Pakete für Windows und macOS sowie das AppImage bringen alles mit. Das .deb-Paket holt sich fehlende Teile bei der Installation.

Nur für den Start aus dem Quellcode unter Linux: Node.js ≥ 20, ffmpeg/ffprobe, Python 3 mit GTK 3 und WebKitGTK 4.1.
Fehlt WebKitGTK, öffnet sich Medina ersatzweise in Google Chrome oder Chromium.

## Lizenz

[MIT](LICENSE) – frei nutzbar, veränderbar und weitergebbar.
