// Datenquelle fuer das Dashboard.
// Jede Quelle liefert denselben Zustand (state) und meldet Ereignisse ueber on().
// Aktuell gibt es nur Testdaten; die Home-Assistant-Anbindung kommt als zweite Quelle dazu.

const CONDITIONS = [
  { condition: 'sunny', label: 'Sonnig', cloud: 0.12, fog: 0.0, rain: 0.0, temperature: 6 },
  { condition: 'partlycloudy', label: 'Leicht bewölkt', cloud: 0.45, fog: 0.0, rain: 0.0, temperature: 5 },
  { condition: 'cloudy', label: 'Bewölkt', cloud: 0.85, fog: 0.05, rain: 0.0, temperature: 4 },
  { condition: 'rainy', label: 'Regen', cloud: 0.95, fog: 0.15, rain: 1.0, temperature: 4 },
  { condition: 'fog', label: 'Nebel', cloud: 0.6, fog: 0.85, rain: 0.0, temperature: 2 },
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

function mockCover() {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 512, 512);
  g.addColorStop(0, '#ff5f6d');
  g.addColorStop(0.5, '#7b4397');
  g.addColorStop(1, '#00c6ff');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 512, 512);
  ctx.fillStyle = 'rgba(255,255,255,.85)';
  ctx.font = '700 64px sans-serif';
  ctx.fillText('NORDLICHT', 48, 420);
  return c.toDataURL('image/jpeg', 0.85);
}

export function createMockData({ timeScale = 8, dayLength = 120 } = {}) {
  const emitter = createEmitter();
  let nextId = 1;
  let conditionIndex = 0;
  let conditionTimer = 0;
  let doorbellTimer = 45;

  const state = {
    source: 'Testdaten',
    radiusKm: RADIUS_KM,
    sun: { elevation: 20, azimuth: 180 },
    weather: { ...CONDITIONS[0] },
    flights: [],
    info: [
      { label: 'Müllabfuhr', value: 'Restmüll · morgen' },
      { label: 'Nächster Termin', value: 'Zahnarzt · Fr 9:00' },
      { label: 'Waschmaschine', value: 'Fertig in 34 min' },
    ],
  };
  state.control = { scene: 'auto', rotateSeconds: 25, display: true, cameraPopups: true };
  state.printers = [
    { name: 'A1 Mini', status: 'printing', job: 'testwuerfel-20mm', progress: 0, layer: 0, layers: 757,
      remainingMin: 0, nozzle: 220, bed: 60, imageUrl: null },
    { name: 'A2L', status: 'offline', job: '', progress: 0, layer: 0, layers: 0, remainingMin: 0, nozzle: 0, bed: 0, imageUrl: null },
  ];
  state.music = { playing: true, title: 'Nordlicht', artist: 'Die Testdaten', album: 'Probelauf', player: 'Wohnzimmer',
    imageUrl: mockCover() };
  for (let i = 0; i < 8; i++) state.flights.push(spawnFlight(nextId++, true));

  let t = dayLength * 0.3;
  function update(dt) {
    t += dt;
    // Ein ganzer Tag laeuft in dayLength Sekunden durch, damit man den Himmel wandern sieht.
    const phase = (t % dayLength) / dayLength;
    state.sun.elevation = 34 * Math.sin(phase * Math.PI * 2 - Math.PI / 2) + 8;
    state.sun.azimuth = (phase * 360) % 360;

    conditionTimer += dt;
    if (conditionTimer > 18) {
      conditionTimer = 0;
      conditionIndex = (conditionIndex + 1) % CONDITIONS.length;
      state.weather = { ...CONDITIONS[conditionIndex] };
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
  };
}
