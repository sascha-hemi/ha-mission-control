# Mission Control

Ein grafisches Ambient-Dashboard für Home Assistant, gedacht für ein Display ohne Bedienung
(Wand, Regal, Werkstatt). Die Integration liefert die Seite selbst aus und bringt die
Entitäten und Dienste mit, um sie aus Home Assistant zu steuern.

## Szenen

- **Himmel:** Shader-Himmel nach Sonnenstand und Wetter (Wolken, Nebel, Regen, Schnee,
  Wetterleuchten), Mond mit echter Phase, die hellsten Sterne und einige Sternbilder für
  Standort und Uhrzeit. Dazu Uhr, Müllabfuhr und nächster Termin.
- **Wettervorhersage:** Temperaturkurve und Niederschlag der nächsten 24 Stunden, darunter die nächsten Tage.
- **Kalender und Müll:** Termine der nächsten sieben Tage und die Abfuhrtermine.
- **Haus-Status:** Wer zu Hause ist, Lichter, Rollläden, offene Türen und Fenster, frei gewählte Kacheln.
- **Energie-Fluss:** Netz, Solar und die größten Verbraucher als fließende Lichtpunkte.
- **Flugradar:** 3D-Radar mit den Flugzeugen aus FlightRadar24, Himmelsrichtungen und den Zonen aus Home Assistant als Orten.
- **3D-Druck:** Das Teil wächst mit dem Fortschritt des Druckers. Mit Bambuddy wird das echte
  Teil aus den Druckbahnen des laufenden Drucks gezeichnet, sonst ein Platzhalter.
- **Musik:** Cover als Schallplatte in den Farben des Covers, Titel, Interpret und Fortschritt.
- **Saugroboter:** Karte, Status, Akku, Fläche und Dauer, solange er fährt.
- **Uhr:** Gedimmte Uhr auf schwarzem Schirm für die Nacht.

Im automatischen Wechsel erscheinen nur Szenen, die gerade etwas zu zeigen haben.

## Installation

1. Dieses Repository im Marketplace als benutzerdefiniertes Repository vom Typ
   „Integration“ hinzufügen und „Mission Control“ installieren. Alternativ den Ordner
   `custom_components/mission_control` nach `config/custom_components/` kopieren.
2. Home Assistant neu starten.
3. Einstellungen → Geräte & Dienste → Integration hinzufügen → „Mission Control“.
   Im Dialog wählst du Wetter, Flugsensor, Drucker, Kameras und so weiter. Alle Felder
   sind freiwillig und lassen sich später über „Konfigurieren“ ändern.
4. Auf dem Display `http://<dein-home-assistant>:8123/mission_control/index.html` öffnen.
   Es zeigt einen sechsstelligen Code.
5. In Home Assistant unter Einstellungen → Reparaturen „Ein Display möchte sich verbinden“
   öffnen, den Code vergleichen und bestätigen. Das Display startet von selbst.

Niemand muss ein Passwort oder Token eintippen: Die Integration legt den Benutzer
„Mission Control Display“ (ohne Adminrechte) an und erzeugt für jedes Display ein eigenes
Zugangstoken. Löschst du ein Token oder den Benutzer in Home Assistant, verliert das Display
den Zugang und zeigt wieder einen Code. Mit `?login=1` an der Adresse meldest du dich
stattdessen über die normale Anmeldeseite an.

Für ein Toradex Apalis iMX8 mit Torizon OS liegt eine fertige Startdatei unter
`kiosk/docker-compose.yml`.

## Steuerung

| Entität | Wirkung |
|---|---|
| `select.mission_control_scene` | Automatik oder eine feste Szene |
| `number.mission_control_scene_duration` | Sekunden pro Szene |
| `switch.mission_control_display` | Aus = schwarzer Schirm |
| `switch.mission_control_camera_pop_ups` | Automatische Kamera-Einblendungen an/aus |

Die Entitäts-IDs richten sich nach der Sprache von Home Assistant; die Tabelle zeigt die englischen.

| Dienst | Wirkung |
|---|---|
| `mission_control.show_camera` | Blendet eine Kamera ein (`camera`, optional `title`, `subtitle`, `seconds`, `display`) |
| `mission_control.show_message` | Zeigt einen Text groß an (`text`, optional `title`, `seconds`, `display`) |
| `mission_control.next_scene` | Springt zur nächsten Szene (optional `display`) |

Von selbst erscheinen Einblendungen, wenn ein eingestellter Auslöser angeht (Kamera oder
Meldung) und wenn ein Druck fertig wird oder scheitert.

### Mission Control in der Seitenleiste

Die Integration fügt Home Assistant den Eintrag „Mission Control“ hinzu (nur für
Administratoren). Dort gibt es drei Bereiche:

- **Szenen:** Eigene Szenen aus Bausteinen bauen (Text, Wert einer Entität, Uhr, Bild oder
  Kamera, Kurve, Balken oder Ring, Liste). Die Vorschau zeigt die Szene mit echten Werten so,
  wie sie auf dem Display erscheint; Bausteine lassen sich mit der Maus verschieben und in der
  Größe ziehen. Gespeicherte Szenen erscheinen in der Szenenwahl und im automatischen Wechsel.
- **Zeitpläne:** Je Display Zeitfenster mit Wochentagen und Uhrzeit: ausgewählte Szenen im
  Wechsel, nur eine gedimmte Uhr oder dunkel. Das oberste passende Fenster gilt, außerhalb
  läuft die Automatik.
- **Displays:** Wartende Displays mit ihrem Code freigeben und dabei benennen, den Zustand
  jedes Displays sehen (Szene, Bildrate), den Zugang entziehen, Displays hinzufügen und löschen.

Ein benanntes Display bekommt eigene Entitäten für Szene, Wechselzeit und Schalter und einen
eigenen Zeitplan.

Vorrang haben in dieser Reihenfolge: Anzeige aus, niemand zu Hause, Zeitfenster „dunkel“ oder
„Uhr“, fest gewählte Szene, Zeitfenster mit Szenen, Automatik. Einblendungen erscheinen auch
in dunklen Zeitfenstern, nur nicht bei ausgeschalteter Anzeige.

**Niemand zu Hause:** Unter „Konfigurieren“ → „Anwesenheit“ lässt sich einstellen, dass der
Schirm dunkel bleibt, solange keine der gewählten Personen zu Hause ist.

### Echtes Druckmodell

Für Drucker aus der Bambuddy-Integration holt Mission Control den G-Code des laufenden
Drucks aus Bambuddy (über dessen gespeicherte Adresse und Schlüssel) und zeichnet daraus
die Bahnen. Das geht nur, solange gedruckt wird und Bambuddy die Datei vom Drucker holen konnte.

## Entwicklung

```bash
npm install
npm run dev      # Seite lokal, mit ?mock=1 ohne Home Assistant
npm run build    # baut Dashboard und Editor nach custom_components/mission_control/frontend
```

Den Editor ohne Home Assistant zeigt `http://localhost:5173/panel-dev.html` (mit einem
nachgestellten Stand im Speicher).

Für `npm run dev` gegen ein echtes Home Assistant stehen Adresse und Token in `.env.local`
(`VITE_HA_URL`, `VITE_HA_TOKEN`). Beide werden beim Bauen nicht in die Seite übernommen.

Tests der Integration:

```bash
pip install pytest-homeassistant-custom-component
python -m pytest
```
