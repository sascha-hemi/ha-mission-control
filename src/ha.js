import { createConnection, createLongLivedTokenAuth, getAuth, subscribeEntities } from 'home-assistant-js-websocket';
import { emptyConfig, loadLocalConfig } from './config.js';

// Live-Datenquelle: liest Zustaende ueber die WebSocket-Schnittstelle von Home Assistant
// und liefert denselben Zustand wie die Testdaten in data.js.

const WEATHER = {
  'clear-night': { label: 'Klar', cloud: 0.08, fog: 0, rain: 0 },
  sunny: { label: 'Sonnig', cloud: 0.12, fog: 0, rain: 0 },
  partlycloudy: { label: 'Leicht bewölkt', cloud: 0.45, fog: 0, rain: 0 },
  cloudy: { label: 'Bewölkt', cloud: 0.85, fog: 0.05, rain: 0 },
  fog: { label: 'Nebel', cloud: 0.6, fog: 0.85, rain: 0 },
  rainy: { label: 'Regen', cloud: 0.95, fog: 0.15, rain: 1 },
  pouring: { label: 'Starkregen', cloud: 1, fog: 0.25, rain: 1 },
  lightning: { label: 'Gewitter', cloud: 1, fog: 0.1, rain: 0.3 },
  'lightning-rainy': { label: 'Gewitter', cloud: 1, fog: 0.2, rain: 1 },
  snowy: { label: 'Schnee', cloud: 0.9, fog: 0.3, rain: 0 },
  'snowy-rainy': { label: 'Schneeregen', cloud: 0.95, fog: 0.25, rain: 0.7 },
  hail: { label: 'Hagel', cloud: 0.95, fog: 0.15, rain: 0.8 },
  windy: { label: 'Windig', cloud: 0.4, fog: 0, rain: 0 },
  'windy-variant': { label: 'Windig', cloud: 0.6, fog: 0, rain: 0 },
  exceptional: { label: 'Unwetter', cloud: 0.9, fog: 0.2, rain: 0.5 },
};

const SCENES = ['auto', 'sky', 'radar', 'print', 'music'];

// Die Drucker-Integrationen benennen denselben Zustand verschieden (Bambuddy: printing,
// Bambu Lab: running). Das Dashboard rechnet mit den Bambuddy-Namen.
const PRINT_STATUS = { running: 'printing', pause: 'paused', prepare: 'preparing', init: 'preparing', finish: 'finished' };

const TOKEN_KEY = 'mission_control_tokens';

// Anmeldung: Mit Token aus .env.local (Entwicklung) direkt, sonst ueber die normale
// Home-Assistant-Anmeldeseite. Das Ergebnis merkt sich der Browser, damit das Display
// nach dem ersten Anmelden von selbst startet.
async function authenticate(base, token) {
  if (token) return createLongLivedTokenAuth(base, token);
  return getAuth({
    hassUrl: base,
    loadTokens: async () => JSON.parse(localStorage.getItem(TOKEN_KEY) || 'null') || undefined,
    saveTokens: (tokens) => {
      if (tokens) localStorage.setItem(TOKEN_KEY, JSON.stringify(tokens));
      else localStorage.removeItem(TOKEN_KEY);
    },
  });
}

// Zuordnung der Entitaeten: aus der Integration, sonst aus config.js.
async function loadConfig(connection) {
  try {
    return { config: await connection.sendMessagePromise({ type: 'mission_control/config' }), source: 'Home Assistant' };
  } catch (err) {
    if (err?.code === 'not_configured') return { config: emptyConfig, source: 'Home Assistant (Mission Control nicht eingerichtet)' };
    const local = await loadLocalConfig();
    return local
      ? { config: local, source: 'Home Assistant (lokale Zuordnung)' }
      : { config: emptyConfig, source: 'Home Assistant (keine Zuordnung)' };
  }
}

function daysLabel(dateString) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const days = Math.round((new Date(dateString + 'T00:00:00') - today) / 86400000);
  if (days <= 0) return 'heute';
  if (days === 1) return 'morgen';
  return `in ${days} Tagen`;
}

export async function createHaData({ url, token }) {
  const handlers = {};
  const emit = (type, payload) => (handlers[type] || []).forEach((fn) => fn(payload));
  const base = url.replace(/\/+$/, '');

  const connection = await createConnection({ auth: await authenticate(base, token) });
  const { config, source } = await loadConfig(connection);
  const sceneOptions = config.sceneOptions || {};

  const state = {
    source,
    radiusKm: config.radius_km,
    sun: { elevation: -10, azimuth: 180 },
    weather: { condition: 'cloudy', temperature: 0, ...WEATHER.cloudy },
    flights: [],
    info: [],
    printers: [],
    music: { playing: false },
    control: { scene: 'auto', rotateSeconds: 25, display: true, cameraPopups: true },
  };
  const absolute = (path) => (!path ? null : path.startsWith('http') ? path : base + path);
  const num = (entity) => {
    const v = Number(entity?.state);
    return Number.isFinite(v) ? v : 0;
  };

  // Ohne eigenen Titel heisst die Einblendung wie die Kamera, der Untertitel wie der Ausloeser.
  function showCamera(ev, entities, seconds) {
    const access = entities[ev.camera]?.attributes.access_token;
    const imageUrl = access ? `${base}/api/camera_proxy_stream/${ev.camera}?token=${access}` : null;
    emit('camera', {
      title: ev.title || entities[ev.camera]?.attributes.friendly_name || 'Kamera',
      subtitle: ev.subtitle ?? entities[ev.trigger]?.attributes.friendly_name ?? '',
      imageUrl,
      seconds,
    });
  }

  let home = config.home ? { lat: config.home.latitude, lon: config.home.longitude } : null;
  let previous = null;

  subscribeEntities(connection, (entities) => {
    const e = config.entities;

    const sun = entities[e.sun];
    if (sun) state.sun = { elevation: Number(sun.attributes.elevation), azimuth: Number(sun.attributes.azimuth) };

    const weather = entities[e.weather];
    if (weather && WEATHER[weather.state]) {
      const w = { condition: weather.state, temperature: Number(weather.attributes.temperature), ...WEATHER[weather.state] };
      // Wenn die Wetterquelle eine Bewoelkung in Prozent liefert, ist die genauer als der Richtwert.
      const coverage = Number(weather.attributes.cloud_coverage);
      if (Number.isFinite(coverage) && w.fog < 0.5) w.cloud = Math.max(0.05, coverage / 100);
      state.weather = w;
    }

    const zone = config.home ? null : entities['zone.home'];
    if (zone) home = { lat: Number(zone.attributes.latitude), lon: Number(zone.attributes.longitude) };

    const flights = entities[e.flights];
    if (flights && home && Array.isArray(flights.attributes.flights)) {
      const kmPerLon = 111.32 * Math.cos((home.lat * Math.PI) / 180);
      state.flights = flights.attributes.flights
        .filter((f) => f.latitude != null && f.longitude != null)
        .map((f) => ({
          id: f.id || f.callsign || f.flight_number,
          callsign: f.callsign || f.flight_number || f.aircraft_registration || '?',
          route: [f.airport_origin_code_iata, f.airport_destination_code_iata].filter(Boolean).join(' → '),
          x: (f.longitude - home.lon) * kmPerLon,
          z: -(f.latitude - home.lat) * 110.57,
          alt: (Number(f.altitude) || 0) * 0.3048, // Fuss -> Meter
          heading: Number(f.heading) || 0,
          speed: (Number(f.ground_speed) || 0) * 0.5144, // Knoten -> m/s
        }));
    }

    const info = [];
    const waste = entities[e.waste];
    if (waste) {
      const date = Object.keys(waste.attributes).find((k) => /^\d{4}-\d{2}-\d{2}$/.test(k));
      if (date) info.push({ label: 'Müllabfuhr', value: `${waste.attributes[date]} · ${daysLabel(date)}` });
    }
    const calendar = entities[e.calendar];
    if (calendar && calendar.attributes.message) {
      info.push({ label: 'Nächster Termin', value: calendar.attributes.message });
    }
    state.info = info;

    state.printers = config.printers.map(({ name, entities: ids }) => {
      const s = (role) => entities[ids[role]];
      const remaining = s('remaining');
      const unit = remaining?.attributes.unit_of_measurement;
      const job = s('job')?.state;
      const status = s('status')?.state;
      return {
        name,
        status: !status || status === 'unavailable' || status === 'unknown' ? 'offline' : PRINT_STATUS[status] || status,
        job: !job || job === 'unavailable' || job === 'unknown' ? '' : job,
        progress: num(s('progress')),
        layer: num(s('layer')),
        layers: num(s('layers')),
        remainingMin: num(remaining) * (unit === 'h' ? 60 : unit === 's' ? 1 / 60 : 1),
        nozzle: num(s('nozzle')),
        bed: num(s('bed')),
        imageUrl: absolute(s('image')?.attributes.entity_picture),
      };
    });

    const players = config.music_players?.length
      ? config.music_players
      : Object.keys(entities).filter((id) => id.startsWith('media_player.'));
    const playing = players.map((id) => entities[id]).find((p) => p?.state === 'playing' && p.attributes.media_title);
    state.music = playing
      ? {
          playing: true,
          title: playing.attributes.media_title,
          artist: playing.attributes.media_artist || '',
          album: playing.attributes.media_album_name || '',
          player: playing.attributes.friendly_name || '',
          imageUrl: absolute(playing.attributes.entity_picture),
        }
      : { playing: false };

    // Steuerung aus Home Assistant. Fehlt eine Entitaet, bleibt der bisherige Wert stehen.
    const c = config.control;
    const sceneState = entities[c.scene]?.state;
    const scene = sceneOptions[sceneState] ?? sceneState;
    if (SCENES.includes(scene)) state.control.scene = scene;
    const rotate = Number(entities[c.rotate]?.state);
    if (rotate >= 5) state.control.rotateSeconds = rotate;
    if (entities[c.display]) state.control.display = entities[c.display].state !== 'off';
    if (entities[c.camera_popups]) state.control.cameraPopups = entities[c.camera_popups].state !== 'off';

    // Kamera-Ereignisse: nur echte Wechsel auf "on", nicht der Anfangszustand.
    for (const ev of config.camera_events) {
      const now = entities[ev.trigger]?.state;
      const before = previous?.[ev.trigger]?.state;
      if (previous && now === 'on' && before !== 'on' && state.control.cameraPopups) showCamera(ev, entities);
    }
    previous = entities;
  });

  // Einmalige Befehle aus Home Assistant (Dienste mission_control.show_camera,
  // show_message, next_scene oder das Ereignis "mission_control" mit action: ...).
  const onCommand = (d = {}) => {
    if (d.action === 'camera' && d.camera && previous) {
      showCamera({ camera: d.camera, title: d.title, subtitle: d.subtitle || '' }, previous, Number(d.seconds) || undefined);
    } else if (d.action === 'message') {
      emit('message', { title: d.title || 'Hinweis', text: String(d.text || ''), seconds: Number(d.seconds) || undefined });
    } else if (d.action === 'next') {
      emit('next');
    }
  };
  try {
    // Mit der Integration: eigenes Abo, das auch fuer Benutzer ohne Adminrechte gilt.
    await connection.subscribeMessage(onCommand, { type: 'mission_control/subscribe' });
  } catch {
    // Ohne Integration: direkt am Ereignisbus lauschen (nur mit Adminrechten erlaubt).
    await connection.subscribeEvents((event) => onCommand(event.data), 'mission_control');
  }

  // Zwischen zwei Meldungen die Flugzeuge mit Kurs und Geschwindigkeit weiterbewegen.
  function update(dt) {
    for (const f of state.flights) {
      const h = (f.heading * Math.PI) / 180;
      const km = (f.speed * dt) / 1000;
      f.x += Math.sin(h) * km;
      f.z -= Math.cos(h) * km;
    }
  }

  return {
    state,
    update,
    on(type, fn) { (handlers[type] ||= []).push(fn); },
    trigger: emit,
    // Zum Testen: Einblendung mit dem aktuellen Kamerabild ausloesen, ohne dass jemand klingelt.
    testCamera(index = 0) {
      const events = config.camera_events;
      if (previous && events.length) showCamera(events[index % events.length], previous);
    },
  };
}
