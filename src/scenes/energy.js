import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

// Energie-Fluss: Leistung als fliessende Lichtpunkte. Links Netz und Solar, in der Mitte
// das Haus, rechts die groessten Verbraucher. Mehr Leistung = mehr und schnellere Punkte.
// Gezeichnet wird in Bildschirm-Pixeln (x nach rechts, y nach unten).

const MAX_PARTICLES = 900;
const MAX_CONSUMERS = 6;
const COLORS = { grid: 0x6fb1ff, solar: 0xffd166, feedIn: 0x7dffa1, consumer: 0x3fe0d0, rest: 0x9fb4c8 };

export function formatPower(watts) {
  const w = Math.max(0, watts);
  return w >= 1000 ? `${(w / 1000).toLocaleString('de-DE', { maximumFractionDigits: 1 })} kW` : `${Math.round(w)} W`;
}

export class EnergyScene {
  constructor(renderer, { bloom = true } = {}) {
    this.title = 'Energie';
    this.renderer = renderer;
    this.hud = document.getElementById('hud-energy');
    this.elTotal = document.getElementById('e-total');
    this.elSub = document.getElementById('e-sub');
    this.elLabels = document.getElementById('e-labels');
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x04070c);
    this.camera = new THREE.OrthographicCamera(0, 1, 0, 1, -10, 10);

    this.positions = new Float32Array(MAX_PARTICLES * 3);
    this.colors = new Float32Array(MAX_PARTICLES * 3);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(this.colors, 3));
    this.points = new THREE.Points(geometry, new THREE.PointsMaterial({
      size: 5, sizeAttenuation: false, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthTest: false,
    }));
    this.points.frustumCulled = false;
    this.scene.add(this.points);

    this.static = new THREE.Group(); // Linien und Knoten, neu gebaut wenn sich die Anordnung aendert
    this.scene.add(this.static);
    this.links = [];
    this.layoutKey = '';

    this.composer = null;
    if (bloom) {
      this.composer = new EffectComposer(renderer);
      this.composer.addPass(new RenderPass(this.scene, this.camera));
      this.composer.addPass(new UnrealBloomPass(new THREE.Vector2(1, 1), 0.9, 0.7, 0.1));
      this.composer.addPass(new OutputPass());
    }
    this.hudTimer = 0;
  }

  isRelevant(state) { return !!state.energy; }

  resize(w, h) {
    this.w = w;
    this.h = h;
    this.camera.right = w;
    this.camera.bottom = h;
    this.camera.updateProjectionMatrix();
    if (this.composer) {
      this.composer.setPixelRatio(this.renderer.getPixelRatio());
      this.composer.setSize(w, h);
    }
    this.layoutKey = '';
  }

  // Knoten und Verbindungen aus dem Zustand ableiten.
  buildLayout(energy) {
    const { w, h } = this;
    const house = { key: 'house', name: 'Haus', x: w * 0.44, y: h * 0.55, color: 0xffffff, main: true };
    const nodes = [house];
    const links = [];
    const link = (from, to, key, color) => links.push({ from, to, key, color, particles: [] });

    const grid = { key: 'grid', name: 'Netz', x: w * 0.14, y: h * 0.55, color: COLORS.grid };
    nodes.push(grid);
    link(grid, house, 'grid', COLORS.grid);
    link(house, grid, 'feedIn', COLORS.feedIn);
    if (energy.solar !== null && energy.solar !== undefined) {
      const solar = { key: 'solar', name: 'Solar', x: w * 0.27, y: h * 0.24, color: COLORS.solar };
      nodes.push(solar);
      link(solar, house, 'solar', COLORS.solar);
    }

    const shown = [...energy.consumers].sort((a, b) => b.power - a.power).slice(0, MAX_CONSUMERS)
      .sort((a, b) => a.name.localeCompare(b.name));
    const list = [...shown.map((c) => ({ key: 'c:' + c.name, name: c.name, color: COLORS.consumer })),
      { key: 'rest', name: 'Sonstiges', color: COLORS.rest }];
    list.forEach((c, i) => {
      const k = list.length === 1 ? 0.5 : i / (list.length - 1);
      const node = { ...c, x: w * (0.8 - Math.sin(k * Math.PI) * 0.05), y: h * (0.2 + k * 0.62) };
      nodes.push(node);
      link(house, node, c.key, c.color);
    });

    // Statische Teile neu zeichnen
    for (const child of [...this.static.children]) {
      child.geometry.dispose();
      child.material.dispose();
      this.static.remove(child);
    }
    for (const l of links) {
      if (l.key === 'feedIn') { l.ctrl = links.find((o) => o.key === 'grid').ctrl; continue; }
      const mx = (l.from.x + l.to.x) / 2, my = (l.from.y + l.to.y) / 2;
      l.ctrl = { x: mx, y: my + (l.to.y - l.from.y) * 0.25 - Math.sign(l.to.y - l.from.y || 0) * 0 };
      const curve = [];
      for (let i = 0; i <= 40; i++) curve.push(this.pointOn(l, i / 40, 0));
      const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(curve),
        new THREE.LineBasicMaterial({ color: l.color, transparent: true, opacity: 0.16 }));
      this.static.add(line);
    }
    for (const n of nodes) {
      const radius = n.main ? h * 0.045 : h * 0.016;
      const ring = new THREE.Mesh(new THREE.RingGeometry(radius * 0.82, radius, 48),
        new THREE.MeshBasicMaterial({ color: n.color, transparent: true, opacity: n.main ? 0.9 : 0.75, side: THREE.DoubleSide }));
      ring.position.set(n.x, n.y, 0);
      this.static.add(ring);
    }

    this.links = links;
    this.nodes = nodes;
    this.elLabels.innerHTML = nodes.map((n) => `
      <div class="n ${n.main ? 'main' : ''}" style="left:${n.x}px; top:${n.y + (n.main ? h * 0.06 : h * 0.028)}px">
        <div class="pw" data-key="${n.key}"></div><div class="nm">${n.name.replace(/[&<>]/g, '')}</div>
      </div>`).join('');
  }

  // Punkt auf der Kurve einer Verbindung, mit seitlichem Versatz in Pixeln.
  pointOn(link, t, offset) {
    const { from, to, ctrl } = link;
    const u = 1 - t;
    const x = u * u * from.x + 2 * u * t * ctrl.x + t * t * to.x;
    const y = u * u * from.y + 2 * u * t * ctrl.y + t * t * to.y;
    const dx = 2 * u * (ctrl.x - from.x) + 2 * t * (to.x - ctrl.x);
    const dy = 2 * u * (ctrl.y - from.y) + 2 * t * (to.y - ctrl.y);
    const len = Math.hypot(dx, dy) || 1;
    return new THREE.Vector3(x - (dy / len) * offset, y + (dx / len) * offset, 0);
  }

  update(dt, t, state) {
    const energy = state.energy;
    if (!energy) return;
    const key = `${energy.solar === null || energy.solar === undefined}|` + [...energy.consumers].sort((a, b) => b.power - a.power)
      .slice(0, MAX_CONSUMERS).map((c) => c.name).sort().join('|');
    if (key !== this.layoutKey) {
      this.layoutKey = key;
      this.buildLayout(energy);
    }

    const known = energy.consumers.reduce((sum, c) => sum + Math.max(0, c.power), 0);
    const powerOf = (linkKey) => {
      if (linkKey === 'grid') return energy.grid;
      if (linkKey === 'feedIn') return energy.feedIn;
      if (linkKey === 'solar') return energy.solar || 0;
      if (linkKey === 'rest') return Math.max(0, energy.total - known);
      return energy.consumers.find((c) => 'c:' + c.name === linkKey)?.power || 0;
    };

    let index = 0;
    const color = new THREE.Color();
    for (const link of this.links) {
      const power = Math.max(0, powerOf(link.key));
      // Anzahl waechst mit der Wurzel der Leistung, damit auch kleine Verbraucher sichtbar bleiben.
      const target = power < 3 ? 0 : Math.min(150, Math.round(4 + Math.sqrt(power) * 2.2));
      while (link.particles.length < target) link.particles.push({ t: Math.random(), offset: (Math.random() - 0.5) * 14, speed: 0.7 + Math.random() * 0.6 });
      if (link.particles.length > target) link.particles.length = target;
      const speed = 0.12 + Math.min(0.5, Math.sqrt(power) / 110);
      color.set(link.color);
      for (const p of link.particles) {
        p.t = (p.t + dt * speed * p.speed) % 1;
        if (index >= MAX_PARTICLES) break;
        const pos = this.pointOn(link, p.t, p.offset * Math.sin(p.t * Math.PI));
        this.positions[index * 3] = pos.x;
        this.positions[index * 3 + 1] = pos.y;
        const fade = Math.sin(p.t * Math.PI);
        this.colors[index * 3] = color.r * fade;
        this.colors[index * 3 + 1] = color.g * fade;
        this.colors[index * 3 + 2] = color.b * fade;
        index++;
      }
    }
    this.points.geometry.setDrawRange(0, index);
    this.points.geometry.attributes.position.needsUpdate = true;
    this.points.geometry.attributes.color.needsUpdate = true;

    this.hudTimer -= dt;
    if (this.hudTimer <= 0) {
      this.hudTimer = 0.5;
      this.elTotal.textContent = formatPower(energy.total);
      this.elSub.textContent = energy.feedIn > 5 ? `Verbrauch gerade · ${formatPower(energy.feedIn)} Einspeisung` : 'Verbrauch gerade';
      for (const el of this.elLabels.querySelectorAll('.pw')) {
        const k = el.dataset.key;
        el.textContent = k === 'house' ? formatPower(energy.total)
          : k === 'grid' ? (energy.feedIn > energy.grid ? `−${formatPower(energy.feedIn)}` : formatPower(energy.grid))
          : formatPower(powerOf(k));
      }
    }
  }

  render() {
    if (this.composer && this.useBloom !== false) this.composer.render();
    else this.renderer.render(this.scene, this.camera);
  }
}
