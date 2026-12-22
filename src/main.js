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
import { CustomScene } from './scenes/custom.js';
import { EventOverlay } from './overlay.js';

// URL-Schalter:
//   ?display=Kueche  dieses Display heisst so (eigene Szenenwahl in Home Assistant)
//   ?scene=radar     feste Szene, kein Wechsel (sky, forecast, agenda, house, energy,
//                    radar, print, music, vacuum, clock)
//   ?rotate=15       Sekunden pro Szene (sonst aus Home Assistant, Standard 25)
//   ?bloom=0         Leuchteffekt immer aus
//   ?dpr=1           hoechste Aufloesung begrenzen (Bildpunkte je Displaypunkt, Standard 1.5)
//   ?quality=3       Qualitaetsstufe 0 (beste) bis 5 festlegen statt sie automatisch zu waehlen
//   ?mock=1          Testdaten erzwingen
//   ?local=1         Entwicklung: Zuordnung aus config.local.js statt aus der Integration
//   ?login=1         ueber die Anmeldeseite von Home Assistant anmelden statt per Freischaltung
//   #token=...       ein langlebiges Zugangstoken von Hand mitgeben (hinter dem #, damit der
//                    Browser es nicht an den Server schickt). Normalerweise nicht noetig: ein
//                    neues Display zeigt einen Code, den man in Home Assistant bestaetigt.
// Tasten: 1-9 und 0 Szene waehlen, Leertaste naechste Szene, C/V Kamera, M Meldung, F Bildrate
const params = new URLSearchParams(location.search);
const rotateOverride = Number(params.get('rotate')) || 0;
const fixedScene = params.get('scene');

const canvas = document.getElementById('gl');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
const maxScale = Math.min(window.devicePixelRatio, Number(params.get('dpr') || 1.5));
renderer.setPixelRatio(maxScale);

// Woher die Daten kommen:
//   - aus Home Assistant ausgeliefert (Integration): gleiche Adresse, Anmeldung ueber Home Assistant
//   - lokale Entwicklung: Adresse und Token aus .env.local
//   - sonst, oder mit ?mock=1: Testdaten
// Langlebiges Zugangstoken fuer das Display. Es kommt aus der Freischaltung (siehe pair)
// oder einmal ueber die Adresse (...index.html#token=XYZ) und wird im Browser gemerkt.
const TOKEN_KEY = 'mission_control_token';
const DISPLAY_KEY = 'mission_control_display';
// Welches Display dies ist: aus der Adresse (?display=Name), sonst aus der Freischaltung.
function displayName() {
  if (params.get('display')) return params.get('display');
  try { return localStorage.getItem(DISPLAY_KEY) || ''; } catch { return ''; }
}
function displayToken() {
  const hash = new URLSearchParams(location.hash.slice(1));
  const given = hash.get('token');
  if (given) {
    try { localStorage.setItem(TOKEN_KEY, given); } catch { /* ohne Speicher gilt es nur fuer diesen Start */ }
    history.replaceState(null, '', location.pathname + location.search);
    return given;
  }
  try { return localStorage.getItem(TOKEN_KEY) || ''; } catch { return ''; }
}

function showNotice(message, detail, code = '') {
  const notice = document.getElementById('notice');
  notice.querySelector('.msg').textContent = message;
  notice.querySelector('.code').textContent = code;
  notice.querySelector('.sub').textContent = detail;
  notice.hidden = false;
}

// Freischaltung: Das Display hat noch keinen Zugang. Es laesst sich von der Integration einen
// Code geben, zeigt ihn an und wartet, bis ihn jemand in Home Assistant bestaetigt. Dann
// bekommt es sein Token. Gibt null zurueck, wenn die Integration das nicht anbietet.
async function pair(base, display) {
  const post = (path, body) => fetch(base + path, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  for (;;) {
    const started = await post('/api/mission_control/pair/start', { display });
    if (started.status === 404 || started.status === 405) return null;
    if (!started.ok) {
      showNotice('Freischaltung gerade nicht möglich', 'Neuer Versuch in einer Minute …');
      await wait(60000);
      continue;
    }
    const { id, code } = await started.json();
    showNotice('Dieses Display in Home Assistant freigeben',
      'Einstellungen → Reparaturen → „Ein Display möchte sich verbinden“ und dort diesen Code bestätigen.',
      `${code.slice(0, 3)} ${code.slice(3)}`);
    for (;;) {
      await wait(3000);
      let answer;
      try {
        answer = await post('/api/mission_control/pair/poll', { id });
      } catch {
        continue; // Home Assistant kurz nicht erreichbar: weiter warten
      }
      if (answer.status === 404) break; // Code abgelaufen: neuen holen
      const result = answer.ok ? await answer.json() : {};
      if (result.status === 'approved') {
        try {
          localStorage.setItem(TOKEN_KEY, result.token);
          // Wurde das Display beim Freigeben benannt, merkt es sich, welches es ist.
          localStorage.setItem(DISPLAY_KEY, result.display || '');
        } catch { /* gilt dann nur fuer diesen Start */ }
        document.getElementById('notice').hidden = true;
        return result.token;
      }
    }
  }
}

async function createData() {
  if (params.get('mock') === '1') return createMockData();
  const served = import.meta.env.PROD;
  let fromDisplay = displayToken();
  const url = import.meta.env.VITE_HA_URL || (served ? location.origin : '');
  if (!url || (!import.meta.env.VITE_HA_TOKEN && !served)) return createMockData();
  try {
    // Ohne Token und ohne fruehere Anmeldung im Browser: Freischaltung ueber die Integration.
    if (served && !fromDisplay && params.get('login') !== '1' && !params.has('auth_callback')
      && !localStorage.getItem('mission_control_tokens')) {
      fromDisplay = (await pair(url, params.get('display') || '')) || '';
    }
  } catch (err) {
    console.error('Freischaltung nicht erreichbar', err);
    showNotice('Keine Verbindung zu Home Assistant', 'Neuer Versuch in wenigen Sekunden …');
    setTimeout(() => location.reload(), 10000);
    return new Promise(() => {});
  }
  const token = import.meta.env.VITE_HA_TOKEN || fromDisplay;
  try {
    return await createHaData({ url, token, display: displayName(), forceLocal: params.get('local') === '1' });
  } catch (err) {
    // Abgelaufene oder widerrufene Anmeldung: gespeicherte Daten verwerfen und neu anmelden.
    if (err === 2 && !token && localStorage.getItem('mission_control_tokens')) {
      localStorage.removeItem('mission_control_tokens');
      location.reload();
    }
    console.error('Home Assistant nicht erreichbar', err);
    if (err === 2 && fromDisplay) {
      // Home Assistant lehnt das Token ab (in Home Assistant geloescht oder abgelaufen):
      // verwerfen und neu starten, dann bittet das Display erneut um Freischaltung.
      try { localStorage.removeItem(TOKEN_KEY); } catch { /* nichts gemerkt */ }
      location.reload();
      return new Promise(() => {});
    }
    if (served) {
      // Auf dem Display nie auf Testdaten ausweichen: Home Assistant startet vielleicht
      // gerade neu. Hinweis zeigen und es in zehn Sekunden erneut versuchen.
      showNotice('Keine Verbindung zu Home Assistant', 'Neuer Versuch in wenigen Sekunden …');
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
// Eingebaute Szenen stehen vorn und behalten ihren Platz; eigene Szenen aus dem Editor
// folgen dahinter und koennen im Betrieb dazukommen, sich aendern oder wegfallen.
const names = Object.keys(sceneMap);
const scenes = Object.values(sceneMap);
const builtinCount = names.length;
const customScenes = new Map(); // Kennung -> Szene

// Im Wechsel erscheinen nur Szenen, die gerade etwas zu zeigen haben (Vorhersage vorhanden,
// Flugzeuge in der Luft, laufender Druck, laufende Musik ...). Der Himmel ist immer dabei.
// Mit "allowed" (aus einem Zeitplan) kommen nur diese Szenen in Frage.
function nextRelevant(from, allowed = null) {
  for (let i = 1; i <= scenes.length; i++) {
    const index = (from + i) % scenes.length;
    if (allowed && !allowed.includes(index)) continue;
    const scene = scenes[index];
    if (!scene.isRelevant || scene.isRelevant(data.state)) return index;
  }
  // Nichts davon hat gerade etwas zu zeigen: die erste erlaubte Szene trotzdem nehmen.
  return allowed && !allowed.includes(from) ? allowed[0] : from;
}

// Szene finden: Kurzname einer eingebauten, Kennung oder Name einer eigenen.
function sceneIndex(ref) {
  if (typeof ref === 'number') return ref;
  let index = names.indexOf(ref);
  if (index < 0) index = names.indexOf(`custom:${ref}`);
  if (index < 0) index = scenes.findIndex((scene, i) => i >= builtinCount && scene.title === ref);
  return index;
}

let current = Math.max(0, names.indexOf(fixedScene));
let sceneTime = 0;
let switching = false;
let reveal = 0; // Bilder, die die neue Szene noch im Dunkeln laeuft, bevor sie einblendet
const fade = document.getElementById('fade');
const blank = document.getElementById('blank');

// Eigene Szenen mit dem Stand aus dem Editor abgleichen.
function syncCustomScenes() {
  const shown = scenes[current];
  const wanted = data.state.customScenes || [];
  const ids = new Set(wanted.map((definition) => definition.id));
  for (const [id, scene] of customScenes) {
    if (!ids.has(id)) { scene.dispose(); customScenes.delete(id); }
  }
  names.length = builtinCount;
  scenes.length = builtinCount;
  for (const definition of wanted) {
    const existing = customScenes.get(definition.id);
    if (existing) existing.setDefinition(definition);
    else customScenes.set(definition.id, new CustomScene(renderer, sky, definition, data.history));
    names.push(`custom:${definition.id}`);
    scenes.push(customScenes.get(definition.id));
  }
  current = scenes.indexOf(shown);
  if (current < 0) {
    // Die gezeigte Szene wurde geloescht: zurueck zum Himmel.
    current = 0;
    scenes[0].enter?.();
    scenes[0].hud.classList.add('active');
  }
}
syncCustomScenes();
if (fixedScene) current = Math.max(0, sceneIndex(fixedScene));
scenes[current].hud.classList.add('active');
scenes[current].enter?.();

function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false);
  for (const s of scenes) s.resize(w, h);
}
window.addEventListener('resize', resize);

// Automatische Qualitaet. Das Dashboard misst seine Bildrate und waehlt je Szene die beste
// Stufe, die fluessig laeuft: zuerst faellt der Leuchteffekt weg, dann sinkt die Aufloesung.
// So muss auf einem schwachen Geraet niemand etwas einstellen. Die gefundenen Stufen merkt
// sich der Browser, damit der naechste Start gleich passend beginnt.
const LEVELS = [
  { scale: 1, bloom: true }, { scale: 1, bloom: false }, { scale: 0.8, bloom: false },
  { scale: 0.65, bloom: false }, { scale: 0.5, bloom: false }, { scale: 0.4, bloom: false },
];
const QUALITY_KEY = 'mission_control_quality';
const fixedQuality = params.has('quality') ? Math.max(0, Math.min(LEVELS.length - 1, Number(params.get('quality')) || 0)) : null;
const quality = {
  level: {}, // Szene -> aktuelle Stufe
  floor: {}, // Szene -> beste Stufe, die sich als zu teuer erwiesen hat + 1
  good: 0, // Sekunden in Folge mit voller Bildrate
  trial: 0, // Sekunden seit einem Versuch mit einer besseren Stufe
  settle: 2, // Sekunden, die nach einem Wechsel nicht gewertet werden
};
try { Object.assign(quality.level, JSON.parse(localStorage.getItem(QUALITY_KEY) || '{}')); } catch { /* neu beginnen */ }

function applyQuality() {
  const name = names[current];
  const index = fixedQuality ?? Math.max(0, Math.min(LEVELS.length - 1, quality.level[name] || 0));
  const level = LEVELS[index];
  const scale = maxScale * level.scale;
  for (const s of scenes) s.useBloom = level.bloom;
  if (Math.abs(renderer.getPixelRatio() - scale) > 0.001) {
    renderer.setPixelRatio(scale);
    resize();
  }
  quality.good = 0;
  quality.settle = 2;
  return index;
}

// Einmal pro Sekunde mit der gemessenen Bildrate aufgerufen.
function tuneQuality(fps) {
  if (fixedQuality !== null) return;
  if (quality.settle > 0) { quality.settle--; return; }
  const name = names[current];
  const now = quality.level[name] || 0;
  const set = (index) => {
    quality.level[name] = index;
    try { localStorage.setItem(QUALITY_KEY, JSON.stringify(quality.level)); } catch { /* gilt nur fuer diesen Start */ }
    applyQuality();
  };
  if (quality.trial > 0) {
    // Gerade eine bessere Stufe ausprobiert: Haelt sie die Bildrate nicht, zurueck und merken.
    quality.trial--;
    if (fps < 45) {
      quality.floor[name] = now + 1;
      quality.trial = 0;
      set(now + 1);
    }
    return;
  }
  if (fps < 28 && now < LEVELS.length - 1) {
    quality.floor[name] = Math.max(quality.floor[name] || 0, now + 1);
    set(now + 1);
  } else if (fps >= 55) {
    // Lange fluessig: vorsichtig eine bessere Stufe versuchen, wenn die nicht schon gescheitert ist.
    quality.good++;
    if (quality.good >= 20 && now > (quality.floor[name] || 0)) {
      set(now - 1);
      quality.trial = 4;
    }
  } else {
    quality.good = 0;
  }
}
resize();
applyQuality();

// Alle Szenen einmal im Dunkeln zeichnen. Dabei uebersetzt die Grafikeinheit ihre Shader und
// laedt Texturen; ohne das wuerde jede Szene bei ihrem ersten Auftritt sichtbar ruckeln.
for (const scene of scenes) {
  try {
    scene.update(0.016, 0, data.state);
    scene.render();
  } catch (err) {
    console.warn('Szene konnte nicht vorbereitet werden', scene.title, err);
  }
}
requestAnimationFrame(() => requestAnimationFrame(() => fade.classList.remove('on')));

function switchTo(index) {
  if (switching || index === current) return;
  switching = true;
  fade.classList.add('on');
  scenes[current].hud.classList.remove('active');
  setTimeout(() => {
    scenes[current].leave?.();
    current = index;
    sceneTime = 0;
    scenes[current].enter?.();
    quality.trial = 0;
    applyQuality();
    // Noch nicht einblenden: Die ersten Bilder einer Szene sind die teuersten (neue Aufloesung,
    // Texturen, Anzeigen fuellen). Sie laufen im Dunkeln, erst danach wird aufgeblendet.
    reveal = 6;
  }, 700);
}

// Das oberste Zeitfenster aus dem Zeitplan dieses Displays, das jetzt gilt. Ein Fenster ueber
// Mitternacht (23:00-06:00) zaehlt nach Mitternacht noch zum Wochentag, an dem es begann.
function activeRule(now = new Date()) {
  const minutes = (text) => Number(text.slice(0, 2)) * 60 + Number(text.slice(3, 5));
  const n = now.getHours() * 60 + now.getMinutes();
  const today = (now.getDay() + 6) % 7, yesterday = (today + 6) % 7; // Montag = 0
  for (const rule of data.state.rules || []) {
    const from = minutes(rule.from), to = minutes(rule.to);
    const hit = from < to
      ? rule.days.includes(today) && n >= from && n < to
      : (rule.days.includes(today) && n >= from) || (rule.days.includes(yesterday) && n < to);
    if (hit) return rule;
  }
  return null;
}

// Eine Szene, die der Editor zur Kontrolle fuer kurze Zeit auf dieses Display holt.
let preview = null;

// Was der Schirm gerade tun soll, in der Reihenfolge des Vorrangs:
// Anzeige aus > niemand zu Hause > Kontrolle aus dem Editor > Zeitfenster "dunkel" oder "Uhr"
// > fest gewaehlte Szene > Zeitfenster mit Szenen > Automatik.
function decide() {
  const { control, presence } = data.state;
  if (!control.display) return { blank: true, off: true };
  if (presence.enabled && !presence.anyoneHome) return { blank: true };
  if (preview && t < preview.until && sceneIndex(preview.scene) >= 0) return { scene: preview.scene };
  const rule = fixedScene ? null : activeRule();
  if (rule?.mode === 'dark') return { blank: true };
  if (rule?.mode === 'clock') return { scene: 'clock' };
  if (fixedScene) return {};
  if (control.scene !== 'auto' && sceneIndex(control.scene) >= 0) return { scene: control.scene };
  if (rule?.mode === 'scenes') {
    const allowed = rule.scenes.map(sceneIndex).filter((index) => index >= 0);
    if (allowed.length) return { auto: true, allowed };
  }
  return { auto: true };
}
let displayOff = false;
let t = 0; // Sekunden seit dem Start

// Einblendungen erscheinen auch nachts und bei leerem Haus, nur nicht bei ausgeschalteter Anzeige.
data.on('camera', (payload) => { if (!displayOff) overlay.show(payload, payload.seconds); });
data.on('message', (payload) => { if (!displayOff) overlay.show(payload, payload.seconds || 10); });
data.on('next', () => switchTo(nextRelevant(current)));
data.on('config', syncCustomScenes);
data.on('show', (scene) => { preview = { scene, until: t + 60 }; });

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
let frames = 0, fpsTime = 0, statusTicks = 0;

const clock = new THREE.Clock();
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

  if (plan.scene !== undefined) {
    const index = sceneIndex(plan.scene);
    if (index >= 0 && index !== current) switchTo(index);
  } else if (plan.auto && !overlay.visible) {
    // Waehrend einer Einblendung bleibt die Szene stehen und wechselt nicht.
    sceneTime += dt;
    const stale = scenes[current].isRelevant && !scenes[current].isRelevant(data.state);
    const outside = plan.allowed && !plan.allowed.includes(current); // Zeitfenster hat begonnen
    if (sceneTime > (rotateOverride || data.state.control.rotateSeconds) || (stale && sceneTime > 3) || outside) {
      const next = nextRelevant(current, plan.allowed);
      if (next === current) sceneTime = 0;
      else switchTo(next);
    }
  }

  const scene = scenes[current];
  scene.update(dt, t, data.state);
  scene.render();
  if (reveal > 0 && --reveal === 0) {
    scene.hud.classList.add('active');
    fade.classList.remove('on');
    switching = false;
  }

  frames++;
  fpsTime += dt;
  if (fpsTime >= 1) {
    const fps = frames / fpsTime;
    // Waehrend eines Szenenwechsels oder einer Einblendung sagt die Bildrate nichts ueber die Szene.
    if (!switching && !overlay.visible) tuneQuality(fps);
    fpsEl.textContent = `${Math.round(fps)} fps · ${scene.title} · Stufe ${fixedQuality ?? (quality.level[names[current]] || 0)}`;
    // Alle halbe Minute dem Editor melden, was dieses Display zeigt.
    if (++statusTicks >= 30 || statusTicks === 3) {
      if (statusTicks >= 30) statusTicks = 4;
      data.reportStatus?.({ scene: scene.title, fps, level: fixedQuality ?? (quality.level[names[current]] || 0) });
    }
    frames = 0;
    fpsTime = 0;
  }
});

// Fuer Tests in der Konsole
window.__mc = { data, scenes, sceneMap, names, switchTo, overlay, decide, quality, tuneQuality, LEVELS, syncCustomScenes, activeRule };
