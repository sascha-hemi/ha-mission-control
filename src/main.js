import * as THREE from 'three';
import { createMockData } from './data.js';
import { createHaData } from './ha.js';
import { SkyScene } from './scenes/sky.js';
import { ForecastScene } from './scenes/forecast.js';
import { AgendaScene } from './scenes/agenda.js';
import { HouseScene } from './scenes/house.js';
import { EnergyScene } from './scenes/energy.js';
import { RadarScene } from './scenes/radar.js';
import { PrintScene } from './scenes/print.js';
import { MusicScene } from './scenes/music.js';
import { VacuumScene } from './scenes/vacuum.js';
import { ClockScene } from './scenes/clock.js';
import { EventOverlay } from './overlay.js';

// URL-Schalter:
//   ?display=Kueche  dieses Display heisst so (eigene Szenenwahl in Home Assistant)
//   ?scene=radar     feste Szene, kein Wechsel (sky, forecast, agenda, house, energy,
//                    radar, print, music, vacuum, clock)
//   ?rotate=15       Sekunden pro Szene (sonst aus Home Assistant, Standard 25)
//   ?bloom=0         Leuchteffekt aus (fuer schwache GPUs)
//   ?dpr=1           Pixelverhaeltnis begrenzen
//   ?mock=1          Testdaten erzwingen
//   ?local=1         Entwicklung: Zuordnung aus config.local.js statt aus der Integration
// Tasten: 1-9 und 0 Szene waehlen, Leertaste naechste Szene, C/V Kamera, M Meldung, F Bildrate
const params = new URLSearchParams(location.search);
const rotateOverride = Number(params.get('rotate')) || 0;
const fixedScene = params.get('scene');

const canvas = document.getElementById('gl');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, Number(params.get('dpr') || 1.5)));

// Woher die Daten kommen:
//   - aus Home Assistant ausgeliefert (Integration): gleiche Adresse, Anmeldung ueber Home Assistant
//   - lokale Entwicklung: Adresse und Token aus .env.local
//   - sonst, oder mit ?mock=1: Testdaten
async function createData() {
  if (params.get('mock') === '1') return createMockData();
  const served = import.meta.env.PROD;
  const url = import.meta.env.VITE_HA_URL || (served ? location.origin : ''), token = import.meta.env.VITE_HA_TOKEN;
  if (!url || (!token && !served)) return createMockData();
  try {
    return await createHaData({ url, token, display: params.get('display') || '', forceLocal: params.get('local') === '1' });
  } catch (err) {
    // Abgelaufene oder widerrufene Anmeldung: gespeicherte Daten verwerfen und neu anmelden.
    if (err === 2 && !token && localStorage.getItem('mission_control_tokens')) {
      localStorage.removeItem('mission_control_tokens');
      location.reload();
    }
    console.error('Home Assistant nicht erreichbar', err);
    if (served) {
      // Auf dem Display nie auf Testdaten ausweichen: Home Assistant startet vielleicht
      // gerade neu. Hinweis zeigen und es in zehn Sekunden erneut versuchen.
      document.getElementById('notice').hidden = false;
      setTimeout(() => location.reload(), 10000);
      return new Promise(() => {});
    }
    const mock = createMockData();
    mock.state.source = 'Testdaten (Home Assistant nicht erreichbar)';
    return mock;
  }
}
const data = await createData();
const overlay = new EventOverlay();
const bloom = params.get('bloom') !== '0';
const sky = new SkyScene(renderer);
const sceneMap = {
  sky,
  forecast: new ForecastScene(renderer, sky),
  agenda: new AgendaScene(renderer),
  house: new HouseScene(renderer),
  energy: new EnergyScene(renderer, { bloom }),
  radar: new RadarScene(renderer, { bloom }),
  print: new PrintScene(renderer, { bloom, fetchToolpath: data.fetchToolpath }),
  music: new MusicScene(renderer),
  vacuum: new VacuumScene(renderer),
  clock: new ClockScene(renderer),
};
const names = Object.keys(sceneMap);
const scenes = Object.values(sceneMap);

// Im Wechsel erscheinen nur Szenen, die gerade etwas zu zeigen haben (Vorhersage vorhanden,
// Flugzeuge in der Luft, laufender Druck, laufende Musik ...). Der Himmel ist immer dabei.
function nextRelevant(from) {
  for (let i = 1; i <= scenes.length; i++) {
    const index = (from + i) % scenes.length;
    const scene = scenes[index];
    if (!scene.isRelevant || scene.isRelevant(data.state)) return index;
  }
  return from;
}

let current = Math.max(0, names.indexOf(fixedScene));
let sceneTime = 0;
let switching = false;
const fade = document.getElementById('fade');
const blank = document.getElementById('blank');
scenes[current].hud.classList.add('active');
scenes[current].enter?.();

function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false);
  for (const s of scenes) s.resize(w, h);
}
window.addEventListener('resize', resize);
resize();

function switchTo(index) {
  if (switching || index === current) return;
  switching = true;
  fade.classList.add('on');
  scenes[current].hud.classList.remove('active');
  setTimeout(() => {
    scenes[current].leave?.();
    current = index;
    sceneTime = 0;
    scenes[current].hud.classList.add('active');
    scenes[current].enter?.();
    fade.classList.remove('on');
    switching = false;
  }, 650);
}

// Liegt die Uhrzeit im Fenster "von"-"bis" (Format HH:MM oder HH:MM:SS, auch ueber Mitternacht)?
function inWindow(from, to, now = new Date()) {
  if (!from || !to) return false;
  const minutes = (text) => Number(text.slice(0, 2)) * 60 + Number(text.slice(3, 5));
  const a = minutes(from), b = minutes(to), n = now.getHours() * 60 + now.getMinutes();
  return a <= b ? n >= a && n < b : n >= a || n < b;
}

// Was der Schirm gerade tun soll, in der Reihenfolge des Vorrangs:
// Anzeige aus > niemand zu Hause > Nacht > fest gewaehlte Szene > Morgen > Automatik.
function decide() {
  const { control, presence, schedule } = data.state;
  if (!control.display) return { blank: true, off: true };
  if (presence.enabled && !presence.anyoneHome) return { blank: true };
  if (!fixedScene && schedule.night_mode !== 'none' && inWindow(schedule.night_start, schedule.night_end)) {
    return schedule.night_mode === 'dark' ? { blank: true } : { scene: 'clock' };
  }
  if (fixedScene) return {};
  if (control.scene !== 'auto') return { scene: control.scene };
  if (inWindow(schedule.morning_start, schedule.morning_end) && sceneMap.agenda.isRelevant(data.state)) return { scene: 'agenda' };
  return { auto: true };
}
let displayOff = false;

// Einblendungen erscheinen auch nachts und bei leerem Haus, nur nicht bei ausgeschalteter Anzeige.
data.on('camera', (payload) => { if (!displayOff) overlay.show(payload, payload.seconds); });
data.on('message', (payload) => { if (!displayOff) overlay.show(payload, payload.seconds || 10); });
data.on('next', () => switchTo(nextRelevant(current)));

window.addEventListener('keydown', (e) => {
  const digit = '1234567890'.indexOf(e.key);
  if (digit >= 0 && digit < scenes.length) switchTo(digit);
  else if (e.key === ' ') switchTo((current + 1) % scenes.length);
  else if (e.key === 'c' || e.key === 'v') {
    // C zeigt die erste Kamera aus der Einstellung, V die zweite (im Testbetrieb das Testbild).
    if (data.testCamera) data.testCamera(e.key === 'c' ? 0 : 1);
    else data.trigger('camera', { title: 'Haustür', subtitle: 'Person erkannt', imageUrl: null });
  }
  else if (e.key === 'm') data.trigger('message', { title: 'Test', text: 'Waschmaschine fertig' });
  else if (e.key === 'f') fpsEl.hidden = !fpsEl.hidden;
});

const fpsEl = document.getElementById('fps');
document.getElementById('mode').textContent = data.state.source;
let frames = 0, fpsTime = 0;

const clock = new THREE.Clock();
let t = 0;
renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.1);
  t += dt;
  data.update(dt);
  overlay.update(dt, t);

  const plan = decide();
  displayOff = !!plan.off;
  if (displayOff && overlay.visible) overlay.hide();
  // Bei dunklem Schirm wird nichts gezeichnet; eine Einblendung liegt ueber dem Dunkel.
  blank.classList.toggle('on', !!plan.blank);
  if (plan.blank) return;

  if (plan.scene) {
    const index = names.indexOf(plan.scene);
    if (index >= 0 && index !== current) switchTo(index);
  } else if (plan.auto && !overlay.visible) {
    // Waehrend einer Einblendung bleibt die Szene stehen und wechselt nicht.
    sceneTime += dt;
    const stale = scenes[current].isRelevant && !scenes[current].isRelevant(data.state);
    if (sceneTime > (rotateOverride || data.state.control.rotateSeconds) || (stale && sceneTime > 3)) {
      const next = nextRelevant(current);
      if (next === current) sceneTime = 0;
      else switchTo(next);
    }
  }

  const scene = scenes[current];
  scene.update(dt, t, data.state);
  scene.render();

  frames++;
  fpsTime += dt;
  if (fpsTime >= 1) {
    fpsEl.textContent = `${Math.round(frames / fpsTime)} fps · ${scene.title}`;
    frames = 0;
    fpsTime = 0;
  }
});

// Fuer Tests in der Konsole
window.__mc = { data, scenes, sceneMap, names, switchTo, overlay, decide };
