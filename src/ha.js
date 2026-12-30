import { createConnection, createLongLivedTokenAuth, getAuth, subscribeEntities } from 'home-assistant-js-websocket';
import { emptyConfig, loadLocalConfig } from './config.js';

// Live-Datenquelle: liest Zustaende ueber die WebSocket-Schnittstelle von Home Assistant
// und liefert denselben Zustand wie die Testdaten in data.js.

const WEATHER = {
  'clear-night': { label: 'Klar', cloud: 0.08 },
  sunny: { label: 'Sonnig', cloud: 0.12 },
  partlycloudy: { label: 'Leicht bewölkt', cloud: 0.45 },
  cloudy: { label: 'Bewölkt', cloud: 0.85, fog: 0.05 },
  fog: { label: 'Nebel', cloud: 0.6, fog: 0.85 },
  rainy: { label: 'Regen', cloud: 0.95, fog: 0.15, rain: 1 },
  pouring: { label: 'Starkregen', cloud: 1, fog: 0.25, rain: 1 },
  lightning: { label: 'Gewitter', cloud: 1, fog: 0.1, rain: 0.3, storm: 1 },
  'lightning-rainy': { label: 'Gewitter', cloud: 1, fog: 0.2, rain: 1, storm: 1 },
  snowy: { label: 'Schnee', cloud: 0.9, fog: 0.25, snow: 1 },
  'snowy-rainy': { label: 'Schneeregen', cloud: 0.95, fog: 0.25, rain: 0.6, snow: 0.6 },
  hail: { label: 'Hagel', cloud: 0.95, fog: 0.15, rain: 0.8 },
  windy: { label: 'Windig', cloud: 0.4 },
  'windy-variant': { label: 'Windig', cloud: 0.6 },
  exceptional: { label: 'Unwetter', cloud: 0.9, fog: 0.2, rain: 0.5, storm: 0.5 },
};
export function weatherLook(condition) {
  return { label: condition || '', cloud: 0.5, fog: 0, rain: 0, snow: 0, storm: 0, ...(WEATHER[condition] || {}) };
}

export const SCENES = ['auto', 'sky', 'forecast', 'agenda', 'house', 'energy', 'radar', 'print', 'music', 'vacuum', 'clock'];

// Die Drucker-Integrationen benennen denselben Zustand verschieden (Bambuddy: printing,
// Bambu Lab: running). Das Dashboard rechnet mit den Bambuddy-Namen.
const PRINT_STATUS = { running: 'printing', pause: 'paused', prepare: 'preparing', init: 'preparing', finish: 'finished' };
const VACUUM_STATUS = {
  cleaning: 'Saugt', docked: 'In der Station', returning: 'Fährt zurück', paused: 'Pausiert', idle: 'Wartet', error: 'Fehler',
};
const MISSING = ['unavailable', 'unknown', undefined, null, ''];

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

// Zuordnung der Entitaeten: aus der Integration, sonst aus config.local.js.
async function loadConfig(connection, display, forceLocal) {
  if (!forceLocal) {
    try {
      const message = { type: 'mission_control/config' };
      if (display) message.display = display;
      return { config: await connection.sendMessagePromise(message), source: 'Home Assistant', integration: true };
    } catch (err) {
      if (err?.code === 'not_configured') return { config: emptyConfig, source: 'Home Assistant (Mission Control nicht eingerichtet)' };
    }
  }
  const local = await loadLocalConfig();
  return local
    ? { config: local, source: 'Home Assistant (lokale Zuordnung)' }
    : { config: emptyConfig, source: 'Home Assistant (keine Zuordnung)' };
}

// Fehlende Angaben auffuellen, damit der Rest nicht ueberall pruefen muss. Eine aeltere
// Version der Integration kennt z. B. noch keine Energie- oder Zeitplan-Angaben.
function normalize(raw) {
  const entities = { sun: 'sun.sun', ...(raw.entities || {}) };
  return {
    ...emptyConfig,
    ...raw,
    entities,
    calendars: raw.calendars?.length ? raw.calendars : entities.calendar ? [entities.calendar] : [],
    waste_sensors: raw.waste_sensors?.length ? raw.waste_sensors : entities.waste ? [entities.waste] : [],
    printers: raw.printers || [],
    music_players: raw.music_players || [],
    energy: { consumers: [], ...(raw.energy || {}) },
    vacuum: raw.vacuum || {},
    persons: raw.persons || [],
    info_entities: raw.info_entities || [],
    camera_events: raw.camera_events || [],
    message_triggers: raw.message_triggers || [],
    rules: raw.rules || [],
    scenes: raw.scenes || [],
    control: raw.control || {},
    display: raw.display || '',
  };
}

const isDate = (text) => typeof text === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(text);

function daysUntil(date) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return Math.round((new Date(date + 'T00:00:00') - today) / 86400000);
}
export function daysLabel(days) {
  if (days <= 0) return 'heute';
  if (days === 1) return 'morgen';
  return `in ${days} Tagen`;
}

export async function createHaData({ url, token, display, forceLocal }) {
  const handlers = {};
  const emit = (type, payload) => (handlers[type] || []).forEach((fn) => fn(payload));
  const base = url.replace(/\/+$/, '');

  const auth = await authenticate(base, token);
  const connection = await createConnection({ auth });
  // Nach dem Anmelden stehen Einmal-Codes in der Adresse; entfernen, damit ein Neuladen sauber startet.
  if (location.search.includes('auth_callback')) {
    const keep = new URLSearchParams(location.search);
    ['auth_callback', 'code', 'state', 'storeToken'].forEach((key) => keep.delete(key));
    history.replaceState(null, '', location.pathname + (keep.size ? `?${keep}` : ''));
  }
  const loaded = await loadConfig(connection, display, forceLocal);
  const config = normalize(loaded.config);

  // Nach einem Update oder Neustart von Home Assistant verbindet sich die Seite von selbst
  // neu. Meldet die Integration dann einen anderen Stand als beim Laden, ist diese Seite
  // veraltet und laedt sich neu. Das Display braucht dafuer keine Tastatur.
  connection.addEventListener('ready', async () => {
    try {
      const fresh = await connection.sendMessagePromise({ type: 'mission_control/config' });
      if (config.build && fresh.build && fresh.build !== config.build) location.reload();
    } catch { /* ohne Integration gibt es nichts zu vergleichen */ }
  });
  const sceneOptions = config.sceneOptions || {};

  const state = {
    source: loaded.source,
    radiusKm: config.radius_km,
    location: config.home ? { lat: config.home.latitude, lon: config.home.longitude } : null,
    sun: { elevation: -10, azimuth: 180 },
    weather: { condition: 'cloudy', temperature: 0, ...weatherLook('cloudy') },
    forecast: { hourly: [], daily: [] },
    flights: [],
    zones: [],
    info: [],
    agenda: { events: [], waste: [] },
    house: { persons: [], lightsOn: [], lightsTotal: 0, covers: [], openings: [], tiles: [] },
    energy: null,
    vacuum: null,
    printers: [],
    music: { playing: false },
    control: { scene: 'auto', rotateSeconds: 25, display: true, cameraPopups: true },
    presence: { enabled: !!config.presence_blank && config.persons.length > 0, anyoneHome: true },
    // Aus dem Editor: Zeitplan dieses Displays und die eigenen Szenen.
    rules: config.rules,
    customScenes: config.scenes,
    // Fuer die Bausteine eigener Szenen: alle Entitaeten, wie Home Assistant sie meldet.
    entities: {},
    baseUrl: base,
    display: config.display,
  };
  const absolute = (path) => (!path ? null : path.startsWith('http') ? path : base + path);
  const name = (entity, fallback = '') => entity?.attributes.friendly_name || fallback;
  // Geraetenamen fuer die Anzeige kuerzen: Zusaetze in Klammern, das Wort "Leistung" und
  // doppelt genannte Woerter ("Aquarium Aquarium Licht") fallen weg.
  const shortName = (text) => text
    .replace(/\s*\(.*?\)/g, '')
    .replace(/\s*(Aktuelle Leistung|Leistung|Power)$/i, '')
    .split(/\s+/).filter((word, i, words) => word !== words[i - 1]).join(' ');
  const num = (entity) => {
    const v = Number(entity?.state);
    return Number.isFinite(v) ? v : 0;
  };
  // Leistung in Watt, egal ob der Sensor W oder kW meldet. null = Sensor fehlt.
  const watts = (entity) => {
    if (!entity || MISSING.includes(entity.state)) return null;
    const v = Number(entity.state);
    if (!Number.isFinite(v)) return null;
    return entity.attributes.unit_of_measurement === 'kW' ? v * 1000 : v;
  };
  // Cover immer ueber Home Assistant holen. Manche Player (z. B. Music Assistant) nennen
  // eine eigene http-Adresse im Heimnetz; die blockiert der Browser auf einer https-Seite,
  // und das Display muesste sie zusaetzlich erreichen koennen. Home Assistant nennt dafuer
  // neben der Adresse des Players (entity_picture) eine eigene, die das Bild durchreicht.
  const coverUrl = (player) => absolute(player.attributes.entity_picture_local || player.attributes.entity_picture);

  // Ohne eigenen Titel heisst die Einblendung wie die Kamera, der Untertitel wie der Ausloeser.
  function showCamera(ev, entities, seconds) {
    const access = entities[ev.camera]?.attributes.access_token;
    const imageUrl = access ? `${base}/api/camera_proxy_stream/${ev.camera}?token=${access}` : null;
    emit('camera', {
      title: ev.title || name(entities[ev.camera], 'Kamera'),
      subtitle: ev.subtitle ?? name(entities[ev.trigger]),
      imageUrl,
      seconds,
    });
  }

  let previous = null;
  let calendarNext = '';

  // Rechnet aus den Zustaenden alles aus, was die Szenen zeigen. "entities" ist bei jedem
  // Aufruf ein neues Objekt, damit sich der vorige Stand zum Vergleichen aufheben laesst.
  function process(entities) {
    const e = config.entities;
    state.entities = entities;

    const sun = entities[e.sun];
    if (sun) state.sun = { elevation: Number(sun.attributes.elevation), azimuth: Number(sun.attributes.azimuth) };

    const weather = entities[e.weather];
    if (weather && !MISSING.includes(weather.state)) {
      const w = { condition: weather.state, temperature: Number(weather.attributes.temperature), ...weatherLook(weather.state) };
      // Wenn die Wetterquelle eine Bewoelkung in Prozent liefert, ist die genauer als der Richtwert.
      const coverage = Number(weather.attributes.cloud_coverage);
      if (Number.isFinite(coverage) && w.fog < 0.5) w.cloud = Math.max(0.05, coverage / 100);
      state.weather = w;
    }

    const zone = entities['zone.home'];
    if (!state.location && zone) state.location = { lat: Number(zone.attributes.latitude), lon: Number(zone.attributes.longitude) };
    const home = state.location;
    const toKm = home && ((lat, lon) => ({
      x: (lon - home.lon) * 111.32 * Math.cos((home.lat * Math.PI) / 180),
      z: -(lat - home.lat) * 110.57,
    }));

    const flights = entities[e.flights];
    if (flights && toKm && Array.isArray(flights.attributes.flights)) {
      state.flights = flights.attributes.flights
        .filter((f) => f.latitude != null && f.longitude != null)
        .map((f) => ({
          id: f.id || f.callsign || f.flight_number,
          callsign: f.callsign || f.flight_number || f.aircraft_registration || '?',
          route: [f.airport_origin_code_iata, f.airport_destination_code_iata].filter(Boolean).join(' → '),
          ...toKm(f.latitude, f.longitude),
          alt: (Number(f.altitude) || 0) * 0.3048, // Fuss -> Meter
          heading: Number(f.heading) || 0,
          speed: (Number(f.ground_speed) || 0) * 0.5144, // Knoten -> m/s
        }));
    }

    // Orte fuer das Radar: alle Zonen im Umkreis (ausser dem Zuhause selbst).
    if (toKm) {
      state.zones = Object.values(entities)
        .filter((z) => z.entity_id.startsWith('zone.') && z.entity_id !== 'zone.home' && z.attributes.latitude != null)
        .map((z) => ({ name: name(z, z.entity_id), ...toKm(Number(z.attributes.latitude), Number(z.attributes.longitude)) }))
        .filter((z) => Math.hypot(z.x, z.z) <= config.radius_km && Math.hypot(z.x, z.z) > 0.3);
    }

    // Muellabfuhr: Die Sensoren von "Waste Collection Schedule" tragen den Termin als Attribut.
    const waste = [];
    for (const id of config.waste_sensors) {
      const sensor = entities[id];
      if (!sensor) continue;
      // Je nach Sensor steht dort "Datum: Sorte" (naechster Termin) oder "Sorte: Datum" (eine Sorte).
      for (const [key, value] of Object.entries(sensor.attributes)) {
        if (isDate(key)) waste.push({ type: String(value), date: key, days: daysUntil(key) });
        else if (isDate(value)) waste.push({ type: key, date: value, days: daysUntil(value) });
      }
    }
    const seen = new Set();
    state.agenda.waste = waste
      .filter((w) => w.days >= 0 && !seen.has(w.type + w.date) && seen.add(w.type + w.date))
      .sort((a, b) => a.days - b.days);

    const info = [];
    if (state.agenda.waste.length) {
      const next = state.agenda.waste[0];
      info.push({ label: 'Müllabfuhr', value: `${next.type} · ${daysLabel(next.days)}` });
    }
    const firstCalendar = entities[config.calendars[0]];
    calendarNext = firstCalendar?.attributes.message || '';
    if (calendarNext) info.push({ label: 'Nächster Termin', value: calendarNext });
    state.info = info;

    const printers = config.printers.map(({ id, name: printerName, entities: ids }) => {
      const s = (role) => entities[ids[role]];
      const remaining = s('remaining');
      const unit = remaining?.attributes.unit_of_measurement;
      const job = s('job')?.state;
      const status = s('status')?.state;
      return {
        id,
        name: printerName,
        status: MISSING.includes(status) ? 'offline' : PRINT_STATUS[status] || status,
        job: MISSING.includes(job) ? '' : job,
        progress: num(s('progress')),
        layer: num(s('layer')),
        layers: num(s('layers')),
        remainingMin: num(remaining) * (unit === 'h' ? 60 : unit === 's' ? 1 / 60 : 1),
        nozzle: num(s('nozzle')),
        bed: num(s('bed')),
        imageUrl: absolute(s('image')?.attributes.entity_picture),
      };
    });
    // Meldung, wenn ein Druck fertig wird oder scheitert (nur echte Wechsel).
    printers.forEach((printer, i) => {
      const before = state.printers[i]?.status;
      if (!previous || !before || before === printer.status) return;
      if (printer.status === 'finished') emit('message', { title: printer.name, text: 'Druck fertig', subtitle: printer.job });
      if (printer.status === 'failed') emit('message', { title: printer.name, text: 'Druck fehlgeschlagen', subtitle: printer.job });
    });
    state.printers = printers;

    const players = config.music_players.length
      ? config.music_players
      : Object.keys(entities).filter((id) => id.startsWith('media_player.'));
    const playing = players.map((id) => entities[id]).find((p) => p?.state === 'playing' && p.attributes.media_title);
    state.music = playing
      ? {
          playing: true,
          title: playing.attributes.media_title,
          artist: playing.attributes.media_artist || '',
          album: playing.attributes.media_album_name || '',
          player: name(playing),
          imageUrl: coverUrl(playing),
          duration: Number(playing.attributes.media_duration) || 0,
          position: Number(playing.attributes.media_position) || 0,
          positionAt: Date.parse(playing.attributes.media_position_updated_at) || Date.now(),
        }
      : { playing: false };

    // Energie: Netzbezug, Einspeisung, Solar und die groessten Verbraucher.
    const en = config.energy;
    const grid = watts(entities[en.grid]);
    if (grid !== null || en.consumers.length) {
      const feedIn = watts(entities[en.feed_in]) || 0;
      const solar = watts(entities[en.solar]);
      const consumers = en.consumers
        .map((id) => ({ name: shortName(name(entities[id], id)), power: watts(entities[id]) }))
        .filter((c) => c.power !== null);
      const total = Math.max(0, (grid || 0) + (solar || 0) - feedIn);
      state.energy = { grid: grid || 0, feedIn, solar, consumers, total };
    } else {
      state.energy = null;
    }

    // Saugroboter
    const vac = entities[config.vacuum.entity];
    if (vac) {
      const area = entities[config.vacuum.area];
      const time = entities[config.vacuum.time];
      const battery = entities[config.vacuum.battery];
      const map = entities[config.vacuum.map];
      let mapUrl = null;
      if (map?.entity_id.startsWith('camera.') && map.attributes.access_token) {
        mapUrl = `${base}/api/camera_proxy/${map.entity_id}?token=${map.attributes.access_token}`;
      } else if (map) {
        mapUrl = absolute(map.attributes.entity_picture);
      }
      const areaUnit = area?.attributes.unit_of_measurement;
      state.vacuum = {
        name: name(vac, 'Saugroboter'),
        status: vac.state,
        statusLabel: VACUUM_STATUS[vac.state] || vac.state,
        active: ['cleaning', 'returning', 'paused'].includes(vac.state),
        battery: battery ? num(battery) : Number(vac.attributes.battery_level) || null,
        areaM2: area ? num(area) / (areaUnit === 'cm²' ? 10000 : areaUnit === 'mm²' ? 1e6 : 1) : null,
        minutes: time ? num(time) / (time.attributes.unit_of_measurement === 's' ? 60 : 1) : null,
        mapUrl,
      };
    } else {
      state.vacuum = null;
    }

    // Haus-Status: Personen aus der Einstellung, Lichter/Rolllaeden/Tueren aus allen Entitaeten.
    const all = Object.values(entities);
    const persons = config.persons.map((id) => entities[id]).filter(Boolean).map((p) => ({
      name: name(p, p.entity_id).split(' ')[0],
      home: p.state === 'home',
      place: p.state === 'home' ? 'Zuhause' : p.state === 'not_home' ? 'Unterwegs' : MISSING.includes(p.state) ? '–' : p.state,
      picture: absolute(p.attributes.entity_picture),
    }));
    const lights = all.filter((l) => l.entity_id.startsWith('light.') && !MISSING.includes(l.state));
    const covers = all.filter((c) => c.entity_id.startsWith('cover.') && !MISSING.includes(c.state));
    const openings = all.filter((b) => b.entity_id.startsWith('binary_sensor.') && b.state === 'on'
      && ['door', 'window', 'garage_door'].includes(b.attributes.device_class));
    state.house = {
      persons,
      lightsOn: lights.filter((l) => l.state === 'on').map((l) => shortName(name(l))),
      lightsTotal: lights.length,
      covers: covers.map((c) => ({ name: name(c), open: c.state !== 'closed', position: c.attributes.current_position })),
      openings: openings.map((o) => name(o)),
      tiles: config.info_entities.map((id) => entities[id]).filter(Boolean).map((t) => {
        const unit = t.attributes.unit_of_measurement;
        const value = MISSING.includes(t.state) ? '–' : t.state === 'on' ? 'An' : t.state === 'off' ? 'Aus' : unit ? `${t.state} ${unit}` : t.state;
        return { label: name(t, t.entity_id), value, active: t.state === 'on' };
      }),
    };
    if (state.presence.enabled) state.presence.anyoneHome = persons.some((p) => p.home);

    // Steuerung aus Home Assistant. Fehlt eine Entitaet, bleibt der bisherige Wert stehen.
    const c = config.control;
    // Eingebaute Szenen stehen mit ihrem Kurznamen in der Auswahl, eigene mit ihrem Namen.
    const sceneState = entities[c.scene]?.state;
    const scene = sceneOptions[sceneState] ?? sceneState;
    if (scene && !MISSING.includes(scene)) state.control.scene = scene;
    const rotate = Number(entities[c.rotate]?.state);
    if (rotate >= 5) state.control.rotateSeconds = rotate;
    if (entities[c.display]) state.control.display = entities[c.display].state !== 'off';
    if (entities[c.camera_popups]) state.control.cameraPopups = entities[c.camera_popups].state !== 'off';

    if (previous) {
      // Kamera-Einblendungen: nur echte Wechsel auf "on", nicht der Anfangszustand.
      for (const ev of config.camera_events) {
        const now = entities[ev.trigger]?.state;
        if (now === 'on' && previous[ev.trigger]?.state !== 'on' && state.control.cameraPopups) showCamera(ev, entities);
      }
      // Meldungen: Binaersensor geht an, oder eine Ereignis-Entitaet meldet etwas Neues.
      for (const id of config.message_triggers) {
        const now = entities[id]?.state;
        const before = previous[id]?.state;
        if (MISSING.includes(now) || now === before || before === undefined) continue;
        const fired = id.startsWith('event.') ? !MISSING.includes(before) : now === 'on';
        if (fired) emit('message', { title: 'Hinweis', text: name(entities[id], id) });
      }
    }
    previous = entities;
  }

  // Woher die Zustaende kommen. Mit der Integration: ein schlanker Strom nur der Entitaeten,
  // die dieses Display braucht, in kleinen Paketen. Ohne sie (lokale Entwicklung): alle
  // Entitaeten von Home Assistant, hier auf zwei Auswertungen pro Sekunde gebremst.
  async function subscribeAll() {
    let latest = null, timer = null;
    subscribeEntities(connection, (entities) => {
      latest = entities;
      if (timer) return;
      timer = setTimeout(() => { timer = null; process({ ...latest }); }, previous ? 500 : 0);
    });
  }
  if (loaded.integration) {
    const known = {};
    const message = { type: 'mission_control/subscribe_states' };
    if (config.display) message.display = config.display;
    try {
      await connection.subscribeMessage((update) => {
        if (update.states) {
          for (const id of Object.keys(known)) delete known[id];
          Object.assign(known, update.states);
        }
        if (update.changed) Object.assign(known, update.changed);
        for (const id of update.removed || []) delete known[id];
        process({ ...known });
      }, message);
    } catch {
      await subscribeAll(); // aeltere Fassung der Integration ohne den schlanken Strom
    }
  } else {
    await subscribeAll();
  }

  // Wettervorhersage: stuendlich und taeglich, soweit die Wetterquelle das anbietet.
  if (config.entities.weather) {
    for (const type of ['hourly', 'daily']) {
      connection.subscribeMessage((message) => {
        state.forecast[type] = (message.forecast || []).map((f) => ({
          time: new Date(f.datetime),
          condition: f.condition,
          temperature: f.temperature,
          low: f.templow,
          precipitation: f.precipitation || 0,
          probability: f.precipitation_probability,
        }));
      }, { type: 'weather/subscribe_forecast', forecast_type: type, entity_id: config.entities.weather }).catch(() => {});
    }
  }

  // Termine der naechsten sieben Tage; alle zehn Minuten neu.
  // Termine der naechsten sieben Tage; alle zehn Minuten neu. Mit der Integration holt sie
  // die Termine, weil ein Display nur lesen darf und der Abruf ein Dienstaufruf ist.
  async function fetchEvents() {
    if (loaded.integration) {
      try {
        const message = { type: 'mission_control/agenda' };
        if (config.display) message.display = config.display;
        return (await connection.sendMessagePromise(message)).events;
      } catch (err) {
        if (err?.code !== 'unknown_command') throw err; // aeltere Fassung: selbst abrufen
      }
    }
    const start = new Date();
    const result = await connection.sendMessagePromise({
      type: 'call_service', domain: 'calendar', service: 'get_events',
      target: { entity_id: config.calendars },
      service_data: { start_date_time: start.toISOString(), end_date_time: new Date(start.getTime() + 7 * 86400000).toISOString() },
      return_response: true,
    });
    return Object.entries(result.response || {}).flatMap(([calendar, data]) => (data.events || [])
      .map((ev) => ({ calendar, summary: ev.summary || '', start: ev.start, end: ev.end })));
  }
  async function refreshAgenda() {
    if (!config.calendars.length) return;
    try {
      state.agenda.events = (await fetchEvents()).map((ev) => {
        const allDay = !String(ev.start).includes('T');
        return {
          title: ev.summary || '',
          start: new Date(allDay ? ev.start + 'T00:00:00' : ev.start),
          end: new Date(allDay ? ev.end + 'T00:00:00' : ev.end),
          allDay,
          calendar: ev.calendar,
        };
      }).sort((a, b) => a.start - b.start);
    } catch (err) {
      console.warn('Termine konnten nicht gelesen werden', err);
    }
  }
  refreshAgenda();
  setInterval(refreshAgenda, 600000);

  // Einmalige Befehle aus Home Assistant (Dienste mission_control.show_camera,
  // show_message, next_scene oder das Ereignis "mission_control" mit action: ...).
  // Ein Befehl mit "display" gilt nur fuer dieses Display.
  const onCommand = (d = {}) => {
    if (d.display !== undefined && d.display !== config.display) return;
    if (d.action === 'camera' && d.camera && previous) {
      showCamera({ camera: d.camera, title: d.title, subtitle: d.subtitle || '' }, previous, Number(d.seconds) || undefined);
    } else if (d.action === 'message') {
      emit('message', { title: d.title || 'Hinweis', text: String(d.text || ''), seconds: Number(d.seconds) || undefined });
    } else if (d.action === 'next') {
      emit('next');
    } else if (d.action === 'scene') {
      // Aus dem Editor: eine Szene zur Kontrolle sofort zeigen.
      emit('show', d.scene);
    } else if (d.action === 'config') {
      // Szenen oder Zeitplaene wurden im Editor geaendert: neu holen, ohne die Seite zu laden.
      const message = { type: 'mission_control/config' };
      if (config.display) message.display = config.display;
      connection.sendMessagePromise(message).then((fresh) => {
        state.rules = fresh.rules || [];
        state.customScenes = fresh.scenes || [];
        emit('config');
      }).catch(() => {});
    } else if (d.action === 'reload') {
      // Einstellungen wurden geaendert: neu laden, damit die neue Zuordnung gilt.
      location.reload();
    }
  };
  try {
    // Mit der Integration: eigenes Abo, das auch fuer Benutzer ohne Adminrechte gilt.
    await connection.subscribeMessage(onCommand, { type: 'mission_control/subscribe' });
  } catch {
    // Ohne Integration: direkt am Ereignisbus lauschen (nur mit Adminrechten erlaubt).
    await connection.subscribeEvents((event) => onCommand(event.data), 'mission_control');
  }

  // Echtes Druckmodell: Die Integration holt die Druckbahnen des laufenden Drucks aus
  // Bambuddy. Antwortet sie nicht (aeltere Version, kein laufender Druck, lokale
  // Entwicklung ohne Freigabe), bleibt es beim Platzhalter.
  async function fetchToolpath(printerId) {
    if (!printerId) return null;
    try {
      if (auth.expired) await auth.refreshAccessToken();
      const response = await fetch(`${base}/api/mission_control/toolpath/${printerId}`, {
        headers: { Authorization: `Bearer ${auth.accessToken}` },
      });
      return response.ok ? await response.json() : null;
    } catch {
      return null;
    }
  }

  // Verlauf einer Entitaet ueber die letzten Stunden, als Zahlenpaare (Zeit, Wert).
  async function history(entityId, hours) {
    const start = new Date(Date.now() - hours * 3600000).toISOString();
    const result = await connection.sendMessagePromise({
      type: 'history/history_during_period', start_time: start, entity_ids: [entityId],
      minimal_response: true, no_attributes: true,
    });
    const points = (result[entityId] || [])
      .map((p) => ({ t: (p.lu ?? p.lc) * 1000, v: Number(p.s) }))
      .filter((p) => Number.isFinite(p.v) && Number.isFinite(p.t));
    // Fuer eine Kurve reichen ein paar hundert Punkte.
    const step = Math.ceil(points.length / 300);
    return step > 1 ? points.filter((_, i) => i % step === 0 || i === points.length - 1) : points;
  }

  // Dem Editor melden, was dieses Display zeigt und wie fluessig. Aeltere Fassungen der
  // Integration kennen das nicht; dann bleibt es still.
  function reportStatus(status) {
    connection.sendMessagePromise({ type: 'mission_control/status', display: config.display, ...status }).catch(() => {});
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
    fetchToolpath,
    history,
    reportStatus,
    on(type, fn) { (handlers[type] ||= []).push(fn); },
    trigger: emit,
    // Zum Testen: Einblendung mit dem aktuellen Kamerabild ausloesen, ohne dass jemand klingelt.
    testCamera(index = 0) {
      const events = config.camera_events;
      if (previous && events.length) showCamera(events[index % events.length], previous);
    },
  };
}
