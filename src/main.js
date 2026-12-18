import * as THREE from 'three';
import { createMockData } from './data.js';
import { createHaData } from './ha.js';
import { SkyScene } from './scenes/sky.js';
import { RadarScene } from './scenes/radar.js';
import { PrintScene } from './scenes/print.js';
import { MusicScene } from './scenes/music.js';
import { EventOverlay } from './overlay.js';

// URL-Schalter zum Testen:
//   ?scene=radar   feste Szene, kein Wechsel (sky, radar, print, music)
//   ?rotate=15     Sekunden pro Szene (Standard 25)
//   ?bloom=0       Leuchteffekt aus (fuer schwache GPUs)
//   ?dpr=1         Pixelverhaeltnis begrenzen
//   ?mock=1        Testdaten erzwingen, auch wenn Home Assistant eingerichtet ist
// Tasten: 1-4 Szene waehlen, Leertaste naechste Szene, C/V Kamera-Ereignis, F Bildrate ein/aus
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
    return await createHaData({ url, token });
  } catch (err) {
    // Abgelaufene oder widerrufene Anmeldung: gespeicherte Daten verwerfen und neu anmelden.
    if (err === 2 && !token && localStorage.getItem('mission_control_tokens')) {
      localStorage.removeItem('mission_control_tokens');
      location.reload();
    }
    console.error('Home Assistant nicht erreichbar, nutze Testdaten', err);
    const mock = createMockData();
    mock.state.source = 'Testdaten (Home Assistant nicht erreichbar)';
    return mock;
  }
}
const data = await createData();
const overlay = new EventOverlay();
const bloom = params.get('bloom') !== '0';
const scenes = [new SkyScene(renderer), new RadarScene(renderer, { bloom }), new PrintScene(renderer, { bloom }), new MusicScene(renderer)];
const names = ['sky', 'radar', 'print', 'music'];

// Im Wechsel erscheinen nur Szenen, die gerade etwas zu zeigen haben (Flugzeuge in der Luft,
// laufender Druck, laufende Musik). Der Himmel ist immer dabei.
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

data.on('camera', (payload) => overlay.show(payload, payload.seconds));
data.on('message', (payload) => overlay.show(payload, payload.seconds));
data.on('next', () => switchTo((current + 1) % scenes.length));
const blank = document.getElementById('blank');

window.addEventListener('keydown', (e) => {
  if (e.key >= '1' && e.key <= String(scenes.length)) switchTo(Number(e.key) - 1);
  else if (e.key === ' ') switchTo((current + 1) % scenes.length);
  else if (e.key === 'c' || e.key === 'v') {
    // C zeigt die erste Kamera aus config.js, V die zweite (im Testbetrieb das Testbild).
    if (data.testCamera) data.testCamera(e.key === 'c' ? 0 : 1);
    else data.trigger('camera', { title: 'Haustür', subtitle: 'Person erkannt', imageUrl: null });
  }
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

  // Steuerung aus Home Assistant: Anzeige aus = schwarzer Schirm, und es wird nichts gezeichnet.
  const control = data.state.control;
  blank.classList.toggle('on', !control.display);
  if (!control.display) return;

  // Eine in Home Assistant fest gewaehlte Szene hat Vorrang vor dem automatischen Wechsel.
  const forced = fixedScene ? -1 : names.indexOf(control.scene);
  if (forced >= 0) {
    if (forced !== current) switchTo(forced);
  } else if (!overlay.visible && !fixedScene) {
    // Waehrend einer Ereignis-Einblendung bleibt die Szene stehen und wechselt nicht.
    sceneTime += dt;
    if (sceneTime > (rotateOverride || control.rotateSeconds)) {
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
window.__mc = { data, scenes, switchTo, overlay };
