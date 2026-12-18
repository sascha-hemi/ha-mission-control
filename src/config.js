// Zuordnung der Entitaeten, wenn sie nicht aus der Integration kommt.

// Ohne Zuordnung zeigt das Dashboard nur den Himmel (Integration installiert, aber noch
// nicht eingerichtet, oder lokale Entwicklung ohne config.local.js).
export const emptyConfig = {
  radius_km: 60,
  home: null,
  entities: { sun: 'sun.sun' },
  printers: [],
  music_players: [],
  camera_events: [],
  control: {},
};

// Lokale Entwicklung: persoenliche Zuordnung aus src/config.local.js (Vorlage:
// config.local.example.js). Die Datei wird erst zur Laufzeit vom Entwicklungsserver
// geholt und landet deshalb nie in der gebauten Seite.
export async function loadLocalConfig() {
  if (!import.meta.env.DEV) return null;
  try {
    const path = '/src/config.local.js';
    return (await import(/* @vite-ignore */ path)).localConfig;
  } catch {
    return null;
  }
}
