import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { Line2 } from 'three/addons/lines/Line2.js';
import { LineGeometry } from 'three/addons/lines/LineGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';

// Flugradar in 3D: Bodenscheibe mit Ringen und umlaufendem Strahl, Flugzeuge als
// leuchtende Pfeile mit Hoehenlinie, Spur und Beschriftung. Einheiten: Kilometer.

const ALT_SCALE = 1.6; // Hoehe ueberzeichnen, sonst liegt alles flach auf der Scheibe
const TRAIL_POINTS = 48;
const ACCENT = new THREE.Color(0x3fe0d0);

const groundVertex = /* glsl */ `
varying vec2 vP;
void main() { vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`;
const groundFragment = /* glsl */ `
precision highp float;
varying vec2 vP;
uniform float uTime;
uniform float uR;
uniform vec3 uColor;
const float PI = 3.14159265;
void main() {
  float r = length(vP);
  float a = atan(vP.y, vP.x);
  float rr = r / 10.0;
  float ring = 1.0 - smoothstep(0.0, fwidth(rr) * 1.6, abs(fract(rr - 0.5) - 0.5));
  float s = a / (PI / 6.0);
  float spoke = 1.0 - smoothstep(0.0, min(fwidth(s), 0.2) * 1.6, abs(fract(s - 0.5) - 0.5));
  vec2 g = abs(fract(vP / 5.0 - 0.5) - 0.5) / fwidth(vP / 5.0);
  float grid = 1.0 - min(min(g.x, g.y), 1.0);
  float sa = mod(uTime * 0.7, 2.0 * PI);
  float diff = mod(sa - a, 2.0 * PI);
  float sweep = exp(-diff * 2.2);
  float inside = smoothstep(uR * 1.02, uR * 0.98, r);
  float pulse = smoothstep(0.6, 0.0, abs(r - mod(uTime * 9.0, uR))) * (1.0 - mod(uTime * 9.0, uR) / uR);
  float alpha = (0.035 + ring * 0.55 + spoke * 0.16 + grid * 0.07 + sweep * 0.30 + pulse * 0.35) * inside;
  alpha += (1.0 - smoothstep(0.0, 1.4, abs(r - uR))) * 0.9;
  gl_FragColor = vec4(uColor * alpha, alpha);
}
`;

function makeLabel(text) {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  ctx.font = '600 34px ui-monospace, Menlo, monospace';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(238,243,248,.95)';
  ctx.fillText(text, 6, 34);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false }));
  sprite.scale.set(13, 3.25, 1);
  sprite.center.set(0, 0);
  return sprite;
}

export class RadarScene {
  constructor(renderer, { bloom = true } = {}) {
    this.title = 'Flugradar';
    this.renderer = renderer;
    this.hud = document.getElementById('hud-radar');
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x02060b);
    this.scene.fog = new THREE.FogExp2(0x02060b, 0.0032);
    this.camera = new THREE.PerspectiveCamera(42, 16 / 9, 1, 800);
    this.radius = 60;
    this.planes = new Map();

    this.groundUniforms = { uTime: { value: 0 }, uR: { value: this.radius }, uColor: { value: ACCENT.clone() } };
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(this.radius * 2.2, this.radius * 2.2),
      new THREE.ShaderMaterial({
        vertexShader: groundVertex, fragmentShader: groundFragment, uniforms: this.groundUniforms,
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      }),
    );
    ground.rotation.x = -Math.PI / 2;
    this.scene.add(ground);

    // Standort in der Mitte
    const home = new THREE.Mesh(new THREE.SphereGeometry(0.9, 16, 12), new THREE.MeshBasicMaterial({ color: 0xffffff }));
    home.position.y = 0.5;
    this.scene.add(home);

    // Staubpartikel im Raum fuer Tiefe
    const count = 900;
    const pos = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const r = 20 + Math.random() * 190, a = Math.random() * Math.PI * 2;
      pos[i * 3] = Math.cos(a) * r;
      pos[i * 3 + 1] = Math.random() * 90 - 5;
      pos[i * 3 + 2] = Math.sin(a) * r;
    }
    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.dust = new THREE.Points(dustGeo, new THREE.PointsMaterial({
      color: 0x6fb7c9, size: 0.45, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    this.scene.add(this.dust);

    this.planeGeo = new THREE.ConeGeometry(0.85, 3.2, 4);
    this.planeGeo.rotateX(Math.PI / 2);
    this.planeMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    // Breite Linien (in Pixeln), damit die Spuren auf dem Fernseher sichtbar sind
    this.trailMat = new LineMaterial({
      linewidth: 3, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
    });

    this.composer = null;
    if (bloom) {
      this.composer = new EffectComposer(renderer);
      this.composer.addPass(new RenderPass(this.scene, this.camera));
      this.bloomPass = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.85, 0.6, 0.12);
      this.composer.addPass(this.bloomPass);
      this.composer.addPass(new OutputPass());
    }

    this.elCount = document.getElementById('r-count');
    this.elList = document.getElementById('r-list');
    this.hudTimer = 0;
    this.trailTimer = 0;
  }

  isRelevant(state) { return state.flights.length > 0; }

  resize(w, h) {
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.trailMat.resolution.set(w, h);
    if (this.composer) {
      this.composer.setPixelRatio(this.renderer.getPixelRatio());
      this.composer.setSize(w, h);
    }
  }

  addPlane(f) {
    const group = new THREE.Group();
    const mesh = new THREE.Mesh(this.planeGeo, this.planeMat);
    group.add(mesh);

    const pole = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, -1, 0)]),
      new THREE.LineBasicMaterial({ color: ACCENT, transparent: true, opacity: 0.35 }),
    );
    group.add(pole);

    const label = makeLabel(f.callsign);
    label.position.set(1.6, 1.2, 0);
    group.add(label);

    const positions = new Float32Array(TRAIL_POINTS * 3);
    const colors = new Float32Array(TRAIL_POINTS * 3);
    for (let i = 0; i < TRAIL_POINTS; i++) {
      const fade = Math.pow(1 - i / (TRAIL_POINTS - 1), 1.6);
      colors[i * 3] = ACCENT.r * fade;
      colors[i * 3 + 1] = ACCENT.g * fade;
      colors[i * 3 + 2] = ACCENT.b * fade;
    }
    const y = (f.alt / 1000) * ALT_SCALE;
    for (let i = 0; i < TRAIL_POINTS; i++) positions.set([f.x, y, f.z], i * 3);
    const trailGeo = new LineGeometry();
    trailGeo.setPositions(positions);
    trailGeo.setColors(colors);
    const trail = new Line2(trailGeo, this.trailMat);
    trail.frustumCulled = false;
    this.scene.add(trail);
    this.scene.add(group);

    group.position.set(f.x, y, f.z);
    const entry = { group, mesh, pole, label, trail, positions };
    this.planes.set(f.id, entry);
    return entry;
  }

  removePlane(id) {
    const p = this.planes.get(id);
    if (!p) return;
    this.scene.remove(p.group, p.trail);
    p.trail.geometry.dispose();
    p.pole.geometry.dispose();
    p.pole.material.dispose();
    p.label.material.map.dispose();
    p.label.material.dispose();
    this.planes.delete(id);
  }

  update(dt, t, state) {
    this.groundUniforms.uTime.value = t;
    this.dust.rotation.y = t * 0.004;

    // Kamera kreist langsam um den Luftraum
    const ca = t * 0.05;
    this.camera.position.set(Math.sin(ca) * 104, 52 + Math.sin(t * 0.11) * 6, Math.cos(ca) * 104);
    this.camera.lookAt(0, 7, 0);

    this.trailTimer -= dt;
    const shift = this.trailTimer <= 0;
    if (shift) this.trailTimer = 0.12;

    const seen = new Set();
    const k = 1 - Math.exp(-dt * 4);
    for (const f of state.flights) {
      seen.add(f.id);
      const p = this.planes.get(f.id) || this.addPlane(f);
      const y = (f.alt / 1000) * ALT_SCALE;
      p.group.position.x += (f.x - p.group.position.x) * k;
      p.group.position.y += (y - p.group.position.y) * k;
      p.group.position.z += (f.z - p.group.position.z) * k;
      p.mesh.rotation.y = Math.PI - THREE.MathUtils.degToRad(f.heading);
      p.pole.scale.y = p.group.position.y;
      if (shift) p.positions.copyWithin(3, 0, (TRAIL_POINTS - 1) * 3);
      p.positions[0] = p.group.position.x;
      p.positions[1] = p.group.position.y;
      p.positions[2] = p.group.position.z;
      // Line2 speichert je Abschnitt Anfang und Ende (6 Werte) hintereinander
      const seg = p.trail.geometry.attributes.instanceStart.data;
      for (let i = 0; i < TRAIL_POINTS - 1; i++) seg.array.set(p.positions.subarray(i * 3, i * 3 + 6), i * 6);
      seg.needsUpdate = true;
    }
    for (const id of [...this.planes.keys()]) if (!seen.has(id)) this.removePlane(id);

    this.hudTimer -= dt;
    if (this.hudTimer <= 0) {
      this.hudTimer = 1;
      const inRange = state.flights.filter((f) => Math.hypot(f.x, f.z) <= this.radius);
      this.elCount.textContent = inRange.length;
      this.elList.innerHTML = inRange
        .sort((a, b) => Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z))
        .slice(0, 7)
        .map((f) => `<div class="f"><div class="cs">${f.callsign}</div><div class="al">${(Math.round(f.alt / 100) * 100).toLocaleString('de-DE')} m</div>` +
          `<div class="rt">${f.route}</div><div class="sp">${Math.round(f.speed * 3.6)} km/h</div></div>`)
        .join('');
    }
  }

  render() {
    if (this.composer) this.composer.render();
    else this.renderer.render(this.scene, this.camera);
  }
}
