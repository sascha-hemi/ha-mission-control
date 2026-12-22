// Testdaten fuer das Dashboard (ohne Home Assistant, oder mit ?mock=1).
// Liefert denselben Zustand wie die Live-Quelle in ha.js und meldet Ereignisse ueber on().

import { weatherLook } from './ha.js';

const CONDITIONS = [
  ['sunny', 6], ['partlycloudy', 5], ['cloudy', 4], ['rainy', 4], ['lightning-rainy', 5], ['snowy', -1], ['fog', 2],
];

const AIRLINES = ['DLH', 'EWG', 'KLM', 'BAW', 'SAS', 'RYR', 'AFR', 'FIN', 'CFG', 'TUI'];
const ROUTES = ['HAM → AMS', 'BRE → MUC', 'CPH → LHR', 'AMS → HEL', 'FRA → OSL', 'HAM → LHR',
  'ARN → CDG', 'BRE → FRA', 'AMS → CPH', 'DUS → HAM'];
const RADIUS_KM = 60;

function createEmitter() {
  const handlers = {};
  return {
    on(type, fn) { (handlers[type] ||= []).push(fn); },
    emit(type, payload) { (handlers[type] || []).forEach((fn) => fn(payload)); },
  };
}

function spawnFlight(id, anywhere) {
  const heading = Math.random() * 360;
  const h = (heading * Math.PI) / 180;
  // Start am Rand, Kurs quer durch den Luftraum (mit seitlichem Versatz).
  const offset = (Math.random() * 2 - 1) * RADIUS_KM * 0.7;
  const back = anywhere ? (Math.random() * 2 - 1) * RADIUS_KM * 0.8 : -RADIUS_KM;
  const dir = { x: Math.sin(h), z: -Math.cos(h) };
  const side = { x: -dir.z, z: dir.x };
  return {
    id,
    callsign: AIRLINES[(Math.random() * AIRLINES.length) | 0] + (100 + ((Math.random() * 8900) | 0)),
    route: ROUTES[(Math.random() * ROUTES.length) | 0],
    x: dir.x * back + side.x * offset,
    z: dir.z * back + side.z * offset,
    alt: 2500 + Math.random() * 9500,
    heading,
    speed: 180 + Math.random() * 80,
  };
}

function mockImage(draw) {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  draw(c.getContext('2d'));
  return c.toDataURL('image/jpeg', 0.85);
}

function mockCover() {
  return mockImage((ctx) => {
    const g = ctx.createLinearGradient(0, 0, 512, 512);
    g.addColorStop(0, '#ff5f6d');
    g.addColorStop(0.5, '#7b4397');
    g.addColorStop(1, '#00c6ff');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 512, 512);
    ctx.fillStyle = 'rgba(255,255,255,.85)';
    ctx.font = '700 64px sans-serif';
    ctx.fillText('NORDLICHT', 48, 420);
  });
}

// Ein gezeichneter Grundriss als Ersatz fuer die Karte des Saugroboters.
function mockMap() {
  return mockImage((ctx) => {
    ctx.fillStyle = '#0c1118';
    ctx.fillRect(0, 0, 512, 512);
    const rooms = [[40, 60, 200, 170, '#2a6f97'], [240, 60, 230, 120, '#468faf'], [240, 180, 230, 150, '#61a5c2'],
      [40, 230, 200, 220, '#2c7da0'], [240, 330, 230, 120, '#014f86']];
    for (const [x, y, w, h, color] of rooms) {
      ctx.fillStyle = color;
      ctx.fillRect(x, y, w, h);
    }
    ctx.strokeStyle = '#e9f5ff';
    ctx.lineWidth = 3;
    for (const [x, y, w, h] of rooms) ctx.strokeRect(x, y, w, h);
    ctx.strokeStyle = 'rgba(255,255,255,.7)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let i = 0; i < 26; i++) ctx.lineTo(60 + (i % 2) * 160, 250 + i * 7);
    ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.arc(220, 425, 9, 0, 7);
    ctx.fill();
  });
}

// Druckbahnen eines Testteils (verdrehte Vase mit Fuellmuster), im selben Format,
// das die Integration aus dem G-Code des echten Drucks erzeugt.
function mockToolpath() {
  const layers = [];
  const count = 150;
  for (let i = 0; i < count; i++) {
    const z = 0.2 + i * 0.2;
    const k = i / (count - 1);
    const radius = 26 + Math.sin(k * Math.PI * 1.4) * 9;
    const twist = k * 1.6;
    const outer = [], inner = [];
    for (let a = 0; a <= 72; a++) {
      const angle = (a / 72) * Math.PI * 2 + twist;
      const r = radius * (1 + 0.16 * Math.cos(angle * 6 - twist * 6));
      outer.push(128 + Math.cos(angle) * r, 128 + Math.sin(angle) * r);
      inner.push(128 + Math.cos(angle) * (r - 1.2), 128 + Math.sin(angle) * (r - 1.2));
    }
    const paths = [outer, inner];
    if (i < 6) {
      // massiver Boden: Linien im Wechsel der Richtung
      for (let s = -radius; s <= radius; s += 2.4) {
        const half = Math.sqrt(Math.max(0, radius * radius - s * s)) * 0.86;
        paths.push(i % 2 ? [128 + s, 128 - half, 128 + s, 128 + half] : [128 - half, 128 + s, 128 + half, 128 + s]);
      }
    }
    layers.push({ z: Math.round(z * 100) / 100, paths });
  }
  return { layers, bounds: { min: [88, 88, 0.2], max: [168, 168, 30] }, archive_id: 'mock', plate: 1 };
}

function mockForecast() {
  const now = new Date();
  now.setMinutes(0, 0, 0);
  const conditions = ['cloudy', 'rainy', 'rainy', 'partlycloudy', 'sunny', 'sunny', 'partlycloudy', 'cloudy'];
  const hourly = Array.from({ length: 24 }, (_, i) => {
    const time = new Date(now.getTime() + (i + 1) * 3600000);
    const temperature = 4 + Math.sin(((time.getHours() - 9) / 24) * Math.PI * 2) * 3.5 + Math.sin(i * 0.9) * 0.6;
    return { time, condition: conditions[(i / 3) | 0], temperature: Math.round(temperature * 10) / 10,
      precipitation: i > 2 && i < 9 ? Math.round((0.3 + Math.sin(i) * 0.3 + 0.4) * 10) / 10 : 0 };
  });
  const dailyConditions = ['rainy', 'partlycloudy', 'sunny', 'snowy', 'cloudy', 'fog', 'sunny'];
  const daily = dailyConditions.map((condition, i) => {
    const time = new Date(now.getTime() + i * 86400000);
    return { time, condition, temperature: 3 + ((i * 7) % 5), low: -2 + ((i * 3) % 4), precipitation: i % 3 ? 0 : 2.4 };
  });
  return { hourly, daily };
}

function mockAgenda() {
  const day = (offset, hour, minute = 0) => {
    const d = new Date();
    d.setDate(d.getDate() + offset);
    d.setHours(hour, minute, 0, 0);
    return d;
  };
  const event = (title, offset, hour, minute, hours) => (hour === null
    ? { title, start: day(offset, 0), end: day(offset + 1, 0), allDay: true }
    : { title, start: day(offset, hour, minute), end: day(offset, hour + hours, minute), allDay: false });
  const date = (offset) => day(offset, 0).toISOString().slice(0, 10);
  return {
    events: [
      event('Zahnarzt', 0, 9, 0, 1), event('Team-Besprechung', 0, 14, 30, 1), event('Geburtstag Oma', 1, null),
      event('Sport', 1, 18, 0, 2), event('Werkstatt', 3, 8, 0, 1), event('Abendessen mit Freunden', 4, 19, 30, 3),
    ],
    waste: [
      { type: 'Restabfall', date: date(1), days: 1 }, { type: 'Bioabfall', date: date(4), days: 4 },
      { type: 'Papier', date: date(5), days: 5 }, { type: 'Gelber Sack', date: date(12), days: 12 },
    ],
  };
}

export function createMockData({ timeScale = 8, dayLength = 120 } = {}) {
  const emitter = createEmitter();
  let nextId = 1;
  let conditionIndex = 0;
  let conditionTimer = 0;
  let doorbellTimer = 45;
  const toolpath = mockToolpath();
  const look = ([condition, temperature]) => ({ condition, temperature, ...weatherLook(condition) });

  const state = {
    source: 'Testdaten',
    radiusKm: RADIUS_KM,
    location: { lat: 52.5, lon: 13.4 },
    sun: { elevation: 20, azimuth: 180 },
    weather: look(CONDITIONS[0]),
    forecast: mockForecast(),
    flights: [],
    zones: [
      { name: 'Flughafen', x: 22, z: -31 }, { name: 'Büro', x: -14, z: 9 }, { name: 'Werkstatt', x: 6, z: 18 },
      { name: 'Hafen', x: -38, z: -12 },
    ],
    info: [
      { label: 'Müllabfuhr', value: 'Restabfall · morgen' },
      { label: 'Nächster Termin', value: 'Zahnarzt · 9:00' },
    ],
    agenda: mockAgenda(),
    house: {
      persons: [
        { name: 'Alex', home: true, place: 'Zuhause', picture: null },
        { name: 'Kim', home: true, place: 'Zuhause', picture: null },
        { name: 'Robin', home: false, place: 'Arbeit', picture: null },
      ],
      lightsOn: ['Wohnzimmer', 'Esstisch', 'Flur', 'Küche'],
      lightsTotal: 16,
      covers: [{ name: 'Küche', open: true, position: 100 }, { name: 'Wohnzimmer', open: false, position: 0 }],
      openings: ['Terrassentür'],
      tiles: [
        { label: 'Waschmaschine', value: 'An', active: true }, { label: 'Trockner', value: 'Aus', active: false },
        { label: 'Kühlschrank', value: '4 °C', active: false },
      ],
    },
    energy: { grid: 640, feedIn: 0, solar: 0, total: 640, consumers: [] },
    vacuum: { name: 'Saugroboter', status: 'cleaning', statusLabel: 'Saugt', active: true, battery: 82, areaM2: 12.4, minutes: 14, mapUrl: mockMap() },
    printers: [
      { id: 'mock', name: 'A1 Mini', status: 'printing', job: 'testvase', progress: 0, layer: 0, layers: toolpath.layers.length,
        remainingMin: 0, nozzle: 220, bed: 60, imageUrl: null },
      { id: null, name: 'Zweiter Drucker', status: 'offline', job: '', progress: 0, layer: 0, layers: 0, remainingMin: 0, nozzle: 0, bed: 0, imageUrl: null },
    ],
    music: { playing: true, title: 'Nordlicht', artist: 'Die Testdaten', album: 'Probelauf', player: 'Wohnzimmer',
      imageUrl: mockCover(), duration: 214, position: 0, positionAt: Date.now() },
    control: { scene: 'auto', rotateSeconds: 25, display: true, cameraPopups: true },
    presence: { enabled: false, anyoneHome: true },
    rules: [],
    // Eine Beispielszene, wie sie der Editor speichert.
    customScenes: [{
      id: 'demo', name: 'Werkstatt', background: 'violet', rotate: true,
      elements: [
        { type: 'text', x: 5, y: 7, w: 40, text: 'WERKSTATT', size: 2, weight: 500, color: '#3fe0d0', align: 'left' },
        { type: 'value', x: 5, y: 13, w: 40, entity: 'sensor.werkstatt_temperatur', label: 'Temperatur', decimals: 1, unit: true, size: 16, weight: 200, color: '#eef3f8', align: 'left' },
        { type: 'graph', x: 5, y: 44, w: 42, h: 22, entity: 'sensor.werkstatt_temperatur', hours: 24, fill: true, color: '#ffd166' },
        { type: 'bar', x: 5, y: 74, w: 42, h: 2.5, entity: 'sensor.werkstatt_luftfeuchte', min: 0, max: 100, shape: 'bar', color: '#7cc4ff' },
        { type: 'value', x: 5, y: 79, w: 42, entity: 'sensor.werkstatt_luftfeuchte', label: 'Luftfeuchte', decimals: 0, unit: true, size: 5, weight: 300, color: '#eef3f8', align: 'left' },
        { type: 'bar', x: 56, y: 12, w: 16, h: 28, entity: 'sensor.akku', min: 0, max: 100, shape: 'ring', color: '#7dffa1' },
        { type: 'clock', x: 76, y: 16, w: 20, mode: 'time', size: 12, weight: 200, color: '#eef3f8', align: 'right' },
        { type: 'list', x: 56, y: 50, w: 40, entities: ['sensor.werkstatt_temperatur', 'sensor.werkstatt_luftfeuchte', 'sensor.akku', 'binary_sensor.werkstatt_tor'], size: 2.8, color: '#eef3f8' },
      ],
    }],
    entities: {
      'sensor.werkstatt_temperatur': { entity_id: 'sensor.werkstatt_temperatur', state: '21.4', attributes: { friendly_name: 'Werkstatt Temperatur', unit_of_measurement: '°C' } },
      'sensor.werkstatt_luftfeuchte': { entity_id: 'sensor.werkstatt_luftfeuchte', state: '48', attributes: { friendly_name: 'Werkstatt Luftfeuchte', unit_of_measurement: '%' } },
      'sensor.akku': { entity_id: 'sensor.akku', state: '72', attributes: { friendly_name: 'Akku', unit_of_measurement: '%' } },
      'binary_sensor.werkstatt_tor': { entity_id: 'binary_sensor.werkstatt_tor', state: 'off', attributes: { friendly_name: 'Werkstatt Tor' } },
    },
    baseUrl: '',
    display: '',
  };
  for (let i = 0; i < 8; i++) state.flights.push(spawnFlight(nextId++, true));

  let t = dayLength * 0.3;
  function update(dt) {
    t += dt;
    // Ein ganzer Tag laeuft in dayLength Sekunden durch, damit man den Himmel wandern sieht.
    const phase = (t % dayLength) / dayLength;
    state.sun.elevation = 34 * Math.sin(phase * Math.PI * 2 - Math.PI / 2) + 8;
    state.sun.azimuth = (phase * 360) % 360;

    conditionTimer += dt;
    if (conditionTimer > 14) {
      conditionTimer = 0;
      conditionIndex = (conditionIndex + 1) % CONDITIONS.length;
      state.weather = look(CONDITIONS[conditionIndex]);
    }

    // Flugzeuge bewegen; timeScale beschleunigt, damit im Test etwas passiert.
    for (const f of state.flights) {
      const h = (f.heading * Math.PI) / 180;
      const km = (f.speed * dt * timeScale) / 1000;
      f.x += Math.sin(h) * km;
      f.z -= Math.cos(h) * km;
    }
    state.flights = state.flights.filter((f) => Math.hypot(f.x, f.z) < RADIUS_KM * 1.15);
    while (state.flights.length < 8) state.flights.push(spawnFlight(nextId++, false));

    // Ein Testdruck laeuft in 80 Sekunden von 0 auf 100 Prozent und beginnt dann neu.
    const p = state.printers[0];
    p.progress = ((t % 80) / 80) * 100;
    p.layer = Math.round((p.progress / 100) * p.layers);
    p.remainingMin = Math.round((1 - p.progress / 100) * 154);
    p.nozzle = 219 + Math.sin(t) * 1.2;
    p.bed = 60 + Math.sin(t * 0.7) * 0.4;

    // Verbraucher schwanken, Solar folgt der Test-Sonne.
    const solar = Math.max(0, Math.sin((state.sun.elevation * Math.PI) / 180)) * 2600;
    const consumers = [
      { name: 'Kühlschrank', power: 90 + Math.sin(t * 0.4) * 40 },
      { name: 'Trockner', power: 900 + Math.sin(t * 0.21) * 350 },
      { name: 'Waschmaschine', power: Math.max(0, Math.sin(t * 0.13)) * 1800 },
      { name: '3D-Drucker', power: 110 + Math.sin(t * 1.3) * 60 },
      { name: 'Aquarium', power: 38 },
    ];
    const total = consumers.reduce((sum, c) => sum + c.power, 0) + 260;
    state.energy = { solar, grid: Math.max(0, total - solar), feedIn: Math.max(0, solar - total), total, consumers };

    state.vacuum.areaM2 = 12.4 + (t % 300) * 0.05;
    state.vacuum.minutes = 14 + (t % 300) / 20;

    doorbellTimer -= dt;
    if (doorbellTimer <= 0) {
      doorbellTimer = 90;
      emitter.emit('camera', { title: 'Haustür', subtitle: 'Person erkannt', imageUrl: null });
    }
  }

  return {
    state,
    update,
    on: emitter.on,
    trigger: (type, payload) => emitter.emit(type, payload),
    fetchToolpath: async (printerId) => (printerId === 'mock' ? toolpath : null),
    // Ein erfundener Tagesverlauf fuer Kurven.
    history: async (entityId, hours) => Array.from({ length: 120 }, (_, i) => ({
      t: Date.now() - (1 - i / 119) * hours * 3600000,
      v: 20 + Math.sin(i / 12) * 2.5 + Math.sin(i / 3.1) * 0.5 + (entityId.length % 5),
    })),
    reportStatus: () => {},
  };
}
