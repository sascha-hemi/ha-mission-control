import * as THREE from 'three';

// Himmel als ein einziger Vollbild-Shader: Farbverlauf nach Sonnenstand, Sterne,
// Wolken, Nebel, Regen und eine Huegel-Silhouette in drei Tiefen.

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

  // Sterne (nur nachts, zum Horizont hin schwaecher)
  vec2 sp = rd.xz / (rd.y + 0.35) * 55.0;
  vec2 cell = floor(sp);
  float star = step(0.975, hash(cell));
  float sd2 = length(fract(sp) - 0.5 - (vec2(hash(cell + 3.1), hash(cell + 7.7)) - 0.5) * 0.6);
  float twinkle = 0.6 + 0.4 * sin(uTime * (1.5 + hash(cell) * 3.0) + hash(cell + 1.3) * 6.28);
  col += vec3(0.9, 0.95, 1.0) * star * smoothstep(0.12, 0.0, sd2) * twinkle * night * smoothstep(0.0, 0.25, h);

  // Sonne mit Hof
  float sd = max(dot(rd, uSunDir), 0.0);
  float sunUp = smoothstep(-0.08, 0.02, sunH);
  col += vec3(1.0, 0.55, 0.25) * pow(sd, 6.0) * 0.45 * twi;
  col += vec3(1.0, 0.85, 0.6) * pow(sd, 90.0) * 0.45 * sunUp;
  col += vec3(1.0, 0.97, 0.88) * smoothstep(0.99975, 0.99990, sd) * 4.0 * sunUp;

  // Mond (feste Position, nur nachts)
  vec3 moonDir = normalize(vec3(-0.45, 0.42, 1.0));
  float md = max(dot(rd, moonDir), 0.0);
  col += vec3(0.75, 0.82, 1.0) * (smoothstep(0.9990, 0.9994, md) * 1.6 + pow(md, 60.0) * 0.18) * night;

  // Wolken: zwei fbm-Schichten, von der Sonne angestrahlt
  vec2 cp = rd.xz / (rd.y + 0.10) * 1.1 + uTime * vec2(0.012, 0.004);
  float c = fbm(cp + fbm(cp * 0.6 + uTime * 0.006) * 0.9);
  float dens = smoothstep(0.80 - uCloud * 0.55, 1.02 - uCloud * 0.45, c) * smoothstep(0.0, 0.10, rd.y);
  float shade = fbm(cp * 2.3 + 4.0);
  vec3 cloudCol = mix(vec3(0.035, 0.045, 0.075), mix(vec3(0.62, 0.66, 0.72), vec3(1.0), shade), day);
  cloudCol = mix(cloudCol, vec3(1.0, 0.55, 0.32), twi * (0.35 + 0.5 * pow(sd, 3.0)));
  cloudCol *= 1.0 - uRain * 0.35;
  col = mix(col, cloudCol, dens * 0.92);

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
    };
    const material = new THREE.ShaderMaterial({ vertexShader, fragmentShader, uniforms: this.uniforms, depthTest: false });
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
    quad.frustumCulled = false;
    this.scene.add(quad);

    this.elTime = document.getElementById('c-time');
    this.elDate = document.getElementById('c-date');
    this.elTemp = document.getElementById('w-temp');
    this.elCond = document.getElementById('w-cond');
    this.elSide = document.getElementById('sky-side');
    this.hudTimer = 0;
  }

  resize() {
    this.renderer.getDrawingBufferSize(this.uniforms.uRes.value);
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
