# Prozess-Tool

Webtool zum Darstellen von Unternehmensprozessen im Draw.io-Stil: Bausteine, Entscheidungen
und BPMN-Elemente per Drag and Drop anordnen, mit beschrifteten Pfeilen verbinden und jeden
Baustein in einer Unterebene (maximal 3 Ebenen) genauer beschreiben. Läuft rein intern, ohne Login.
Daten liegen in SQLite, Versionen lassen sich sichern und wiederherstellen.

## Starten

**Mit Docker**

```
docker compose up -d --build
```

**Ohne Docker** (Python 3.10 oder neuer)

- Linux/macOS: `./start.sh`
- Windows: `start.bat`
- oder manuell: `pip install -r requirements.txt` und `python app.py`

Danach im Browser `http://<server>:8000` öffnen. Anderer Port: Umgebungsvariable `PORT`.

## Daten

Alles liegt in `data/prozess.db` (bei Docker das Volume `./data`). Zum Sichern genügt es,
diese eine Datei zu kopieren. Über das Menü (☰) lässt sich der Stand außerdem als JSON
exportieren und wieder importieren. Dort gibt es auch „Beispiel laden“.

## Ein- und Ausgänge zwischen den Ebenen

- **Eingänge** siehst du in der Unterebene. Jede Verbindung, die in der oberen Ebene auf den
  Baustein zeigt, erscheint links als gestrichelter Eingang (z. B. „Anfrage, von Kunde“).
  Mit „Verbinden“ schließt du ihn an die ersten Schritte an. Der Eingang lässt sich verschieben.
- **Ausgänge** legst du in der Unterebene mit „⇥ Ausgang“ an und benennst sie. In der oberen
  Ebene erscheinen sie als Pfeile am rechten Rand des Bausteins. Ein noch nicht verbundener
  Ausgang ist grün gestrichelt. Zum Weiterverbinden „Verbinden“ aktivieren, den Pfeil antippen
  und dann das Ziel antippen. Die Beschriftung der Verbindung ist standardmäßig der Ausgangsname.
- Löschst du eine Verbindung oben, verschwindet der Eingang unten samt seiner Anschlüsse.
  Löschst du einen Ausgang unten, bleibt die Verbindung oben bestehen und hängt am Baustein.

## Oberfläche

- **Links** (dauerhaft): alle Elemente zum Anlegen. Antippen legt ein Element in die Mitte,
  per Maus lässt es sich direkt auf die Fläche ziehen. In einer Unterebene steht dort auch „Ausgang“.
- **Rechts** (dauerhaft): das Bearbeitungsmenü des angeklickten Elements oder der Verbindung.
  Änderungen gelten sofort. Ohne Auswahl steht dort ein Hinweis.
- Auf dem Handy ist links ein schmaler Streifen, das Bearbeitungsmenü kommt als Blatt von unten.
- **⤢ Alles aufklappen**: Gesamtansicht. Alle Bausteine mit Unterebene werden zu Containern
  aufgefaltet, mit Eingängen, Schritten und Ausgängen darin. Die Pfeile laufen vom Ausgang zum
  Eingang des nächsten Bausteins. Nur Ansicht: ein Klick auf ein Element springt in dessen Ebene.
  Beenden mit „✕ Gesamtansicht beenden“ oder Esc.

## BPMN-Elemente (linke Spalte)

| Gruppe | Elemente |
| --- | --- |
| Grundformen | Baustein, Entscheidung (Raute mit Text), Start/Ende (abgerundet) |
| Ereignisse | Start, Zwischen, Ende; Auslöser Nachricht, Zeit, Signal, Fehler |
| Aufgaben | Aufgabe (Standard, Benutzer, Manuell, Service, Skript, Senden, Empfangen), Unterprozess, Aufruf-Aktivität |
| Gateways | Exklusiv (XOR), Parallel (UND), Inklusiv (ODER) |
| Daten und Sonstiges | Datenobjekt, Datenspeicher, Anmerkung, Bahn / Pool |

- Form, Typ und Farbe lassen sich jederzeit im Bearbeiten-Fenster ändern.
- Eine **Bahn** liegt hinter den Elementen. Verschiebst du sie, wandern die Elemente darin mit.
- **Verbindungsarten** (im Bearbeiten-Fenster der Verbindung): Sequenzfluss (Pfeil),
  Nachrichtenfluss (gestrichelt), Assoziation (gepunktet). Bei Anmerkungen und Daten wird
  automatisch eine Assoziation angelegt.
- Aus einer Raute oder einem exklusiven Gateway bekommen die ersten beiden Pfeile
  automatisch „Ja“ und „Nein“.

## Bedienung

| Aktion | Maus | Touch |
| --- | --- | --- |
| Element anlegen | linke Spalte: klicken oder auf die Fläche ziehen | antippen |
| Verschieben | Ziehen | Ziehen |
| Größe ändern | grüner Griff unten rechts (bei Auswahl) | dito |
| Verbinden | „Verbinden“, dann Start und Ziel antippen | dito |
| Bearbeiten | Element anklicken, rechte Leiste | langes Drücken oder „Bearbeiten“ |
| Unterebene öffnen | Doppelklick oder „Öffnen“ | Doppeltippen oder „Öffnen“ |
| Eine Ebene hoch | Pfeil oben links oder Pfad (Breadcrumb) | dito |
| Ansicht verschieben / zoomen | Hintergrund ziehen / Mausrad | ziehen / Pinch |
| Rückgängig | Strg+Z oder ↶ | ↶ |
| Löschen | Entf oder „Löschen“ | „Löschen“ |

- Änderungen im Bearbeiten-Fenster gelten sofort. Das Fenster folgt der Auswahl, ein Klick auf
  ein anderes Element zeigt dessen Eigenschaften. „Fertig“ schließt es.
- Ein Rückgängig-Schritt nimmt alle Änderungen an einem Element aus einer Bearbeitung zurück.
- Eine grüne Zahl links oben an einem Baustein zeigt, wie viele Elemente in seiner Unterebene liegen.
- Änderungen werden automatisch gespeichert. Mit „Sichern“ im Menü legst du einen benannten
  Stand an, den du später wieder laden kannst (vor dem Laden wird der aktuelle Stand automatisch gesichert).

## Aufbau

```
app.py              Backend (FastAPI + SQLite)
static/index.html   Oberfläche
static/style.css    Design (Dunkelblau/Dunkelgrün, mobile first)
static/app.js       Canvas, Drag and Drop, Ebenen, BPMN-Formen, Versionen
Dockerfile, docker-compose.yml, start.sh, start.bat
```
