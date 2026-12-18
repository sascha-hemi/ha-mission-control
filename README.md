# Mission Control

Ein grafisches Ambient-Dashboard für Home Assistant, gedacht für ein Display ohne Bedienung
(Wand, Regal, Werkstatt). Die Integration liefert die Seite selbst aus und bringt die
Entitäten und Dienste mit, um sie aus Home Assistant zu steuern.

## Szenen

- **Himmel:** Shader-Himmel nach Sonnenstand und Wetter, mit Uhr, Müllabfuhr und Termin.
- **Flugradar:** 3D-Radar mit den Flugzeugen aus FlightRadar24.
- **3D-Druck:** Ein Modell wächst mit dem Fortschritt des Druckers (Bambuddy oder Bambu Lab).
- **Musik:** Cover als Schallplatte, Titel und Interpret des laufenden Players.

Im automatischen Wechsel erscheinen nur Szenen, die gerade etwas zu zeigen haben.

## Installation

1. Dieses Repository im Marketplace als benutzerdefiniertes Repository vom Typ
   „Integration“ hinzufügen und „Mission Control“ installieren. Alternativ den Ordner
   `custom_components/mission_control` nach `config/custom_components/` kopieren.
2. Home Assistant neu starten.
3. Einstellungen → Geräte & Dienste → Integration hinzufügen → „Mission Control“.
   Im Dialog wählst du Wetter, Flugsensor, Drucker, Kameras und so weiter. Alle Felder
   sind freiwillig und lassen sich später über „Konfigurieren“ ändern.
4. Auf dem Display `http://<dein-home-assistant>:8123/mission_control/index.html` öffnen
   und einmal anmelden. Der Browser merkt sich die Anmeldung.

Für ein Display ohne Tastatur bietet sich ein eigener Benutzer zusammen mit dem
Anmeldeanbieter `trusted_networks` an; dann entfällt das Anmelden.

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
| `mission_control.show_camera` | Blendet eine Kamera ein (`camera`, optional `title`, `subtitle`, `seconds`) |
| `mission_control.show_message` | Zeigt einen Text groß an (`text`, optional `title`, `seconds`) |
| `mission_control.next_scene` | Springt zur nächsten Szene |

## Entwicklung

```bash
npm install
npm run dev      # Seite lokal, mit ?mock=1 ohne Home Assistant
npm run build    # baut die Seite nach custom_components/mission_control/frontend
```

Für `npm run dev` gegen ein echtes Home Assistant stehen Adresse und Token in `.env.local`
(`VITE_HA_URL`, `VITE_HA_TOKEN`). Beide werden beim Bauen nicht in die Seite übernommen.

Tests der Integration:

```bash
pip install pytest-homeassistant-custom-component
python -m pytest
```
