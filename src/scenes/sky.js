import * as THREE from 'three';

// Himmel als ein einziger Vollbild-Shader: Farbverlauf nach Sonnenstand, Wolken, Nebel,
// Regen, Schnee, Wetterleuchten, Mond mit echter Phase und Huegel in drei Tiefen.
// Darueber liegen die hellsten echten Sterne mit einigen Sternbildern, berechnet fuer
// Standort und Uhrzeit (Blick nach Sueden).

// Helle Sterne: Name, Rektaszension (Stunden), Deklination (Grad), Helligkeit (mag).
const STARS = [
  ['Beteigeuze', 5.919, 7.41, 0.5], ['Bellatrix', 5.419, 6.35, 1.6], ['Alnitak', 5.679, -1.94, 1.8],
  ['Alnilam', 5.604, -1.2, 1.7], ['Mintaka', 5.533, -0.3, 2.2], ['Saiph', 5.796, -9.67, 2.1], ['Rigel', 5.242, -8.2, 0.1],
  ['Sirius', 6.752, -16.72, -1.5], ['Mirzam', 6.378, -17.96, 2.0], ['Wezen', 7.14, -26.39, 1.8], ['Adhara', 6.977, -28.97, 1.5],
  ['Prokyon', 7.655, 5.22, 0.4], ['Aldebaran', 4.599, 16.51, 0.9], ['Elnath', 5.438, 28.61, 1.7], ['Capella', 5.278, 46.0, 0.1],
  ['Pollux', 7.755, 28.03, 1.1], ['Castor', 7.577, 31.89, 1.6], ['Regulus', 10.139, 11.97, 1.4], ['Algieba', 10.333, 19.84, 2.1],
  ['Denebola', 11.818, 14.57, 2.1], ['Spica', 13.42, -11.16, 1.0], ['Arktur', 14.261, 19.18, -0.1],
  ['Antares', 16.49, -26.43, 1.0], ['Dschubba', 16.006, -22.62, 2.3], ['Shaula', 17.56, -37.1, 1.6],
  ['Wega', 18.616, 38.78, 0.0], ['Deneb', 20.69, 45.28, 1.3], ['Sadr', 20.37, 40.26, 2.2], ['Albireo', 19.512, 27.96, 3.1],
  ['Altair', 19.846, 8.87, 0.8], ['Fomalhaut', 22.961, -29.62, 1.2],
  ['Markab', 23.079, 15.21, 2.5], ['Scheat', 23.063, 28.08, 2.4], ['Alpheratz', 0.14, 29.09, 2.1], ['Algenib', 0.221, 15.18, 2.8],
  ['Mirach', 1.162, 35.62, 2.1],
];
// Sternbild-Linien als Paare von Positionen in STARS.
const LINES = [
  [0, 1], [0, 2], [1, 4], [2, 3], [3, 4], [2, 5], [4, 6], [5, 6], // Orion
  [7, 8], [7, 9], [9, 10], // Grosser Hund
  [12, 13], [13, 14], // Stier, Fuhrmann
  [15, 16], // Zwillinge
  [17, 18], [18, 19], // Loewe
  [22, 23], [22, 24], // Skorpion
  [25, 26], [26, 29], [29, 25], [26, 27], [27, 28], // Sommerdreieck, Schwan
  [31, 32], [32, 33], [33, 34], [34, 31], [33, 35], // Pegasus, Andromeda
];

// Mondphase 0..1 (0 = Neumond, 0.5 = Vollmond) aus dem Datum.
function moonPhase(date) {
  const days = date.getTime() / 86400000 - 10962.76; // Tage seit dem Neumond am 6.1.2000
  return ((days % 29.530588853) + 29.530588853) % 29.530588853 / 29.530588853;
}

// Richtung eines Sterns am Himmel (x Osten->Westen im Bild, y oben, z Sueden) fuer Ort und Zeit.
function starDirection(raHours, decDeg, lat, lon, date) {
  const jd = date.getTime() / 86400000 + 2440587.5;
  const gmst = (280.46061837 + 360.98564736629 * (jd - 2451545)) % 360;
  const hourAngle = ((gmst + lon - raHours * 15) * Math.PI) / 180;
  const dec = (decDeg * Math.PI) / 180, phi = (lat * Math.PI) / 180;
  const sinAlt = Math.sin(dec) * Math.sin(phi) + Math.cos(dec) * Math.cos(phi) * Math.cos(hourAngle);
  const alt = Math.asin(sinAlt);
  const az = Math.atan2(-Math.cos(dec) * Math.sin(hourAngle), Math.sin(dec) * Math.cos(phi) - Math.cos(dec) * Math.sin(phi) * Math.cos(hourAngle));
  const rel = az - Math.PI; // 0 = Sueden
  return [Math.sin(rel) * Math.cos(alt), Math.sin(alt), Math.cos(rel) * Math.cos(alt)];
}

const vertexShader = /* glsl */ `
void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

const fragmentShader = /* glsl */ `
precision highp float;
uniform vec2 uRes;
uniform float uTime;
uniform vec3 uSunDir;
uniform float uCloud;
uniform float uFog;
uniform float uRain;
uniform float uSnow;
uniform float uFlash;
uniform float uMoon;
uniform float uDim;

float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 5; i++) { v += a * noise(p); p = p * 2.03 + 17.1; a *= 0.5; }
  return v;
}
float ridge(float x, float seed) {
  return noise(vec2(x, seed)) * 0.6 + noise(vec2(x * 2.7, seed + 9.0)) * 0.3 + noise(vec2(x * 7.1, seed + 3.0)) * 0.1;
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / uRes.y;
  vec3 rd = normalize(vec3(uv.x, uv.y + 0.28, 1.0));
  float sunH = uSunDir.y;
  float day = smoothstep(-0.10, 0.22, sunH);
  float twi = smoothstep(-0.28, 0.0, sunH) * (1.0 - smoothstep(0.0, 0.32, sunH));
  float night = 1.0 - day;
  float h = max(rd.y, 0.0);

  vec3 zen = mix(vec3(0.004, 0.008, 0.03), vec3(0.09, 0.30, 0.74), day);
  vec3 hor = mix(vec3(0.02, 0.035, 0.08), vec3(0.56, 0.76, 0.96), day);
  hor = mix(hor, vec3(1.0, 0.42, 0.14), twi * 0.85);
  zen = mix(zen, vec3(0.22, 0.14, 0.36), twi * 0.45);
  vec3 col = mix(hor, zen, pow(h, 0.55));

  // Schwache Hintergrundsterne (nur nachts, zum Horizont hin schwaecher); die hellen
  // echten Sterne liegen als eigene Punkte darueber.
  vec2 sp = rd.xz / (rd.y + 0.35) * 55.0;
  vec2 cell = floor(sp);
  float star = step(0.975, hash(cell)) * 0.45;
  float sd2 = length(fract(sp) - 0.5 - (vec2(hash(cell + 3.1), hash(cell + 7.7)) - 0.5) * 0.6);
  float twinkle = 0.6 + 0.4 * sin(uTime * (1.5 + hash(cell) * 3.0) + hash(cell + 1.3) * 6.28);
  col += vec3(0.9, 0.95, 1.0) * star * smoothstep(0.12, 0.0, sd2) * twinkle * night * smoothstep(0.0, 0.25, h);

  // Sonne mit Hof
  float sd = max(dot(rd, uSunDir), 0.0);
  float sunUp = smoothstep(-0.08, 0.02, sunH);
  col += vec3(1.0, 0.55, 0.25) * pow(sd, 6.0) * 0.45 * twi;
  col += vec3(1.0, 0.85, 0.6) * pow(sd, 90.0) * 0.45 * sunUp;
  col += vec3(1.0, 0.97, 0.88) * smoothstep(0.99975, 0.99990, sd) * 4.0 * sunUp;

  // Mond an fester Stelle, aber mit der echten Phase (nur nachts)
  vec3 moonDir = normalize(vec3(-0.45, 0.42, 1.0));
  vec3 moonRight = normalize(cross(vec3(0.0, 1.0, 0.0), moonDir));
  vec3 moonUp = cross(moonDir, moonRight);
  vec2 mp = vec2(dot(rd, moonRight), dot(rd, moonUp)) / 0.04;
  float mr = length(mp);
  if (mr < 1.3) {
    float limb = sqrt(max(0.0, 1.0 - mp.y * mp.y));
    float edge = cos(uMoon * 6.2831853) * limb;                 // Grenze zwischen Licht und Schatten
    float side = uMoon < 0.5 ? mp.x : -mp.x;                    // zunehmend: rechte Seite hell
    float lit = smoothstep(edge - 0.06, edge + 0.06, side) * smoothstep(1.0, 0.94, mr);
    float disc = smoothstep(1.0, 0.94, mr);
    vec3 moonCol = vec3(0.82, 0.87, 1.0) * (0.035 * disc + lit * (0.9 - 0.25 * noise(mp * 3.0)));
    col = mix(col, col * (1.0 - disc * 0.6) + moonCol * 1.6, night);
  }
  float md = max(dot(rd, moonDir), 0.0);
  float fullness = 1.0 - abs(uMoon * 2.0 - 1.0);
  col += vec3(0.75, 0.82, 1.0) * pow(md, 60.0) * 0.2 * night * fullness;

  // Wolken: zwei fbm-Schichten, von der Sonne angestrahlt
  vec2 cp = rd.xz / (rd.y + 0.10) * 1.1 + uTime * vec2(0.012, 0.004);
  float c = fbm(cp + fbm(cp * 0.6 + uTime * 0.006) * 0.9);
  float dens = smoothstep(0.80 - uCloud * 0.55, 1.02 - uCloud * 0.45, c) * smoothstep(0.0, 0.10, rd.y);
  float shade = fbm(cp * 2.3 + 4.0);
  vec3 cloudCol = mix(vec3(0.035, 0.045, 0.075), mix(vec3(0.62, 0.66, 0.72), vec3(1.0), shade), day);
  cloudCol = mix(cloudCol, vec3(1.0, 0.55, 0.32), twi * (0.35 + 0.5 * pow(sd, 3.0)));
  cloudCol *= 1.0 - uRain * 0.35;
  // Wetterleuchten: die Wolken leuchten kurz von innen auf
  cloudCol += vec3(0.75, 0.8, 1.0) * uFlash * (0.5 + 0.8 * fbm(cp * 1.4 + 20.0));
  col = mix(col, cloudCol, dens * 0.92);
  col += vec3(0.5, 0.55, 0.75) * uFlash * 0.12;

  // Huegel in drei Tiefen; hintere Schichten nehmen mehr Dunst an
  vec3 haze = mix(vec3(0.05, 0.065, 0.10), vec3(0.72, 0.78, 0.84), day);
  haze = mix(haze, vec3(0.85, 0.55, 0.40), twi * 0.5);
  for (int i = 0; i < 3; i++) {
    float fi = float(i);
    float base = -0.20 - fi * 0.085;
    float top = base + (ridge(uv.x * (1.4 + fi * 0.9) + fi * 31.0, fi * 5.0) - 0.5) * (0.20 - fi * 0.03);
    float m = smoothstep(top + 0.003, top - 0.003, uv.y);
    vec3 hill = mix(vec3(0.02, 0.035, 0.05), vec3(0.07, 0.13, 0.12), day) * (1.0 - fi * 0.28);
    float depthHaze = (0.62 - fi * 0.26) + uFog * 0.5;
    hill = mix(hill, haze, clamp(depthHaze, 0.0, 0.97));
    col = mix(col, hill, m);
  }

  // Nebel: ziehende Schwaden, unten dichter
  float drift = fbm(vec2(uv.x * 1.6 + uTime * 0.03, uv.y * 3.0 - uTime * 0.008));
  float fogAmt = uFog * clamp(0.55 + 0.55 * (1.0 - smoothstep(-0.35, 0.45, uv.y)) + (drift - 0.5) * 0.5, 0.0, 1.0);
  col = mix(col, haze * (0.85 + 0.15 * drift), fogAmt);

  // Regen: schraege Streifen in zwei Ebenen
  if (uRain > 0.01) {
    for (int i = 0; i < 2; i++) {
      float fi = float(i);
      vec2 rp = vec2(uv.x + uv.y * 0.12, uv.y) * vec2(70.0 + fi * 50.0, 2.2 + fi);
      rp.y += uTime * (5.0 + fi * 3.0);
      float streak = step(0.93, hash(vec2(floor(rp.x), floor(rp.y))));
      streak *= smoothstep(0.5, 0.0, abs(fract(rp.x) - 0.5)) ;
      col += vec3(0.7, 0.8, 0.9) * streak * 0.10 * uRain * (0.4 + day);
    }
  }

  // Schnee: drei Ebenen langsam fallender, leicht pendelnder Flocken
  if (uSnow > 0.01) {
    for (int i = 0; i < 3; i++) {
      float fi = float(i);
      float scale = 9.0 + fi * 8.0;
      vec2 sv = uv * scale;
      sv.y += uTime * (0.9 + fi * 0.5);
      sv.x += sin(uTime * 0.6 + fi * 2.0 + sv.y * 0.6) * 0.35;
      vec2 sc = floor(sv);
      vec2 so = vec2(hash(sc + fi * 7.0), hash(sc + 3.3 + fi * 5.0)) * 0.7 + 0.15;
      float flake = smoothstep(0.11 - fi * 0.02, 0.0, length(fract(sv) - so)) * step(0.45, hash(sc + 9.1));
      col += vec3(0.9, 0.95, 1.0) * flake * uSnow * (0.75 - fi * 0.18) * (0.35 + day * 0.65);
    }
  }

  // Abdunkeln, wenn eine andere Szene den Himmel als Hintergrund nutzt
  col *= 1.0 - uDim * 0.72;

  // Vignette und leichtes Rauschen gegen Farbstufen
  col *= 1.0 - 0.28 * dot(uv, uv);
  col += (hash(gl_FragCoord.xy + uTime) - 0.5) / 255.0;
  gl_FragColor = vec4(col, 1.0);
}
`;

export class SkyScene {
  constructor(renderer) {
    this.title = 'Himmel';
    this.renderer = renderer;
    this.hud = document.getElementById('hud-sky');
    this.scene = new THREE.Scene();
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.uniforms = {
      uRes: { value: new THREE.Vector2(1, 1) },
      uTime: { value: 0 },
      uSunDir: { value: new THREE.Vector3(0, 0.3, 1) },
      uCloud: { value: 0.3 },
      uFog: { value: 0 },
      uRain: { value: 0 },
      uSnow: { value: 0 },
      uFlash: { value: 0 },
      uMoon: { value: 0.5 },
      uDim: { value: 0 },
    };
    this.dim = 0; // Zielwert fuer uDim, von der Vorhersage-Szene gesetzt
    this.flash = 0;
    this.flashQueue = 0;
    const material = new THREE.ShaderMaterial({ vertexShader, fragmentShader, uniforms: this.uniforms, depthTest: false });
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
    quad.frustumCulled = false;
    this.scene.add(quad);

    // Echte Sterne und Sternbild-Linien, direkt in Bildkoordinaten (-1..1) gesetzt.
    this.starPositions = new Float32Array(STARS.length * 3);
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(this.starPositions, 3));
    starGeo.setAttribute('aSize', new THREE.BufferAttribute(new Float32Array(STARS.map((st) => 7.5 - st[3] * 1.5)), 1));
    this.starUniforms = { uOpacity: { value: 0 }, uScale: { value: 1 } };
    this.stars = new THREE.Points(starGeo, new THREE.ShaderMaterial({
      uniforms: this.starUniforms,
      vertexShader: 'attribute float aSize; uniform float uScale; void main() { gl_Position = vec4(position.xy, 0.0, 1.0); gl_PointSize = aSize * uScale; }',
      fragmentShader: 'precision mediump float; uniform float uOpacity; void main() { float d = length(gl_PointCoord - 0.5); gl_FragColor = vec4(vec3(0.92, 0.95, 1.0), smoothstep(0.5, 0.05, d) * uOpacity); }',
      transparent: true, depthTest: false, blending: THREE.AdditiveBlending,
    }));
    this.linePositions = new Float32Array(LINES.length * 6);
    const lineGeo = new THREE.BufferGeometry();
    lineGeo.setAttribute('position', new THREE.BufferAttribute(this.linePositions, 3));
    this.lineMaterial = new THREE.LineBasicMaterial({ color: 0x9fb8e8, transparent: true, opacity: 0, depthTest: false, blending: THREE.AdditiveBlending });
    this.constellations = new THREE.LineSegments(lineGeo, this.lineMaterial);
    for (const object of [this.stars, this.constellations]) {
      object.frustumCulled = false;
      object.renderOrder = 1;
      this.scene.add(object);
    }
    this.starTimer = 0;

    this.elTime = document.getElementById('c-time');
    this.elDate = document.getElementById('c-date');
    this.elTemp = document.getElementById('w-temp');
    this.elCond = document.getElementById('w-cond');
    this.elSide = document.getElementById('sky-side');
    this.hudTimer = 0;
  }

  resize(w, h) {
    this.renderer.getDrawingBufferSize(this.uniforms.uRes.value);
    this.aspect = w / h;
    this.starUniforms.uScale.value = this.uniforms.uRes.value.y / 1080;
    this.starTimer = 0;
  }

  // Sterne neu einsetzen. Die Projektion entspricht der des Shaders: Blickrichtung
  // normalize(vec3(uv.x, uv.y + 0.28, 1)).
  placeStars(location) {
    const now = new Date();
    const screen = STARS.map(([, ra, dec]) => {
      const [x, y, z] = starDirection(ra, dec, location.lat, location.lon, now);
      if (z < 0.2) return null;
      const ux = x / z, uy = y / z - 0.28;
      // Unterhalb der Huegel und ausserhalb des Bildes weglassen.
      if (uy < -0.14 || uy > 0.5 || Math.abs(ux) > this.aspect / 2) return null;
      return [(ux * 2) / this.aspect, uy * 2];
    });
    screen.forEach((p, i) => {
      this.starPositions[i * 3] = p ? p[0] : 9;
      this.starPositions[i * 3 + 1] = p ? p[1] : 9;
    });
    LINES.forEach(([a, b], i) => {
      const visible = screen[a] && screen[b];
      this.linePositions.set(visible ? [screen[a][0], screen[a][1], 0, screen[b][0], screen[b][1], 0] : [9, 9, 0, 9, 9, 0], i * 6);
    });
    this.stars.geometry.attributes.position.needsUpdate = true;
    this.constellations.geometry.attributes.position.needsUpdate = true;
  }

  update(dt, t, state) {
    const u = this.uniforms;
    u.uTime.value = t;

    // Blick nach Sueden; die Sonne wandert von links (Osten) nach rechts (Westen).
    const el = THREE.MathUtils.degToRad(state.sun.elevation);
    const rel = THREE.MathUtils.degToRad(state.sun.azimuth - 180) * 0.45;
    u.uSunDir.value.set(Math.sin(rel) * Math.cos(el), Math.sin(el), Math.cos(rel) * Math.cos(el)).normalize();

    // Wetterwerte weich nachfuehren, damit Wechsel nicht springen.
    const k = 1 - Math.exp(-dt * 0.6);
    u.uCloud.value += (state.weather.cloud - u.uCloud.value) * k;
    u.uFog.value += (state.weather.fog - u.uFog.value) * k;
    u.uRain.value += (state.weather.rain - u.uRain.value) * k;
    u.uSnow.value += ((state.weather.snow || 0) - u.uSnow.value) * k;
    u.uDim.value += (this.dim - u.uDim.value) * (1 - Math.exp(-dt * 3));
    u.uMoon.value = moonPhase(new Date());

    // Wetterleuchten: bei Gewitter ab und zu ein Doppelblitz
    const storm = state.weather.storm || 0;
    if (storm > 0 && this.flash < 0.05 && Math.random() < dt * 0.22 * storm) this.flashQueue = 1 + (Math.random() < 0.6 ? 1 : 0);
    if (this.flashQueue > 0 && this.flash < 0.35) { this.flash = 1; this.flashQueue--; }
    this.flash *= Math.exp(-dt * 9);
    u.uFlash.value = this.flash;

    // Sterne: nur nachts, und nur soweit Wolken und Nebel sie durchlassen
    const night = 1 - THREE.MathUtils.smoothstep(Math.sin(el), -0.1, 0.05);
    const clear = Math.max(0, 1 - u.uCloud.value * 1.15) * (1 - u.uFog.value) * (1 - u.uDim.value * 0.7);
    this.starUniforms.uOpacity.value = night * clear;
    this.lineMaterial.opacity = night * clear * 0.22;
    this.starTimer -= dt;
    if (this.starTimer <= 0 && state.location) {
      this.starTimer = 20;
      this.placeStars(state.location);
    }

    this.hudTimer -= dt;
    if (this.hudTimer <= 0) {
      this.hudTimer = 0.5;
      const now = new Date();
      this.elTime.textContent = now.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
      this.elDate.textContent = now.toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' });
      this.elTemp.textContent = `${Math.round(state.weather.temperature)}°`;
      this.elCond.textContent = state.weather.label;
      this.elSide.innerHTML = state.info
        .map((r) => `<div class="row"><div class="label">${r.label}</div><div class="value">${r.value}</div></div>`)
        .join('');
    }
  }

  render() {
    this.renderer.render(this.scene, this.camera);
  }
}
