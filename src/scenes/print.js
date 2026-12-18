import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

// 3D-Druck-Cockpit: Ein Modell waechst Schicht fuer Schicht mit dem echten Fortschritt.
// Das Modell ist ein Platzhalter (Knoten), nicht das tatsaechlich gedruckte Teil.

const ACTIVE = ['printing', 'paused', 'preparing', 'slicing', 'failed'];
const STATUS = {
  printing: 'Druckt', paused: 'Pausiert', preparing: 'Bereitet vor', slicing: 'Slicing',
  failed: 'Fehler', finished: 'Fertig', idle: 'Bereit', offline: 'Offline', unknown: 'Unbekannt',
};

function formatMinutes(min) {
  if (!min || min <= 0) return '–';
  const h = Math.floor(min / 60), m = Math.round(min % 60);
  return h ? `${h} h ${m} min` : `${m} min`;
}

export class PrintScene {
  constructor(renderer, { bloom = true } = {}) {
    this.title = '3D-Druck';
    this.renderer = renderer;
    renderer.localClippingEnabled = true;
    this.hud = document.getElementById('hud-print');
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x04060a);
    this.scene.fog = new THREE.FogExp2(0x04060a, 0.012);
    this.camera = new THREE.PerspectiveCamera(36, 16 / 9, 0.5, 300);

    this.scene.add(new THREE.HemisphereLight(0x9fd8ff, 0x0a0c12, 0.9));
    const sun = new THREE.DirectionalLight(0xffffff, 1.8);
    sun.position.set(8, 14, 6);
    this.scene.add(sun);

    const bed = new THREE.Mesh(
      new THREE.BoxGeometry(20, 0.4, 20),
      new THREE.MeshStandardMaterial({ color: 0x121821, roughness: 0.55, metalness: 0.4 }),
    );
    bed.position.y = -0.2;
    this.scene.add(bed);
    const grid = new THREE.GridHelper(20, 20, 0x3fe0d0, 0x1b3a40);
    grid.position.y = 0.01;
    this.scene.add(grid);

    const geometry = new THREE.TorusKnotGeometry(3.4, 1.1, 260, 28, 2, 3);
    geometry.computeBoundingBox();
    geometry.translate(0, -geometry.boundingBox.min.y, 0);
    geometry.computeBoundingBox();
    this.height = geometry.boundingBox.max.y;

    // Schnittebenen: fertiger Teil unterhalb, aktuelle Schicht als heller Streifen, Rest als Drahtgitter.
    this.cut = new THREE.Plane(new THREE.Vector3(0, -1, 0), 0);
    this.bandLow = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    this.above = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const solid = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({
      color: 0x2bb8aa, roughness: 0.42, metalness: 0.15, side: THREE.DoubleSide, clippingPlanes: [this.cut],
    }));
    const band = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
      color: 0xffffff, side: THREE.DoubleSide, clippingPlanes: [this.cut, this.bandLow],
    }));
    band.scale.set(1.012, 1, 1.012);
    const ghost = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
      color: 0x3fe0d0, wireframe: true, transparent: true, opacity: 0.07, depthWrite: false, clippingPlanes: [this.above],
    }));
    this.scene.add(solid, band, ghost);

    // Druckkopf mit Querbalken
    this.head = new THREE.Group();
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.38, 0.9, 16), new THREE.MeshStandardMaterial({ color: 0xd8a24a, metalness: 0.8, roughness: 0.3 }));
    tip.rotation.x = Math.PI;
    tip.position.y = 0.45;
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.6, 1.4), new THREE.MeshStandardMaterial({ color: 0x2a323d, metalness: 0.5, roughness: 0.4 }));
    body.position.y = 1.7;
    const glow = new THREE.Mesh(new THREE.SphereGeometry(0.16, 12, 8), new THREE.MeshBasicMaterial({ color: 0xffd9a0 }));
    this.headLight = new THREE.PointLight(0xffaa55, 40, 9);
    this.head.add(tip, body, glow, this.headLight);
    this.scene.add(this.head);
    this.rail = new THREE.Mesh(new THREE.BoxGeometry(24, 0.35, 0.35), new THREE.MeshStandardMaterial({ color: 0x39434f, metalness: 0.6, roughness: 0.35 }));
    this.scene.add(this.rail);

    this.composer = null;
    if (bloom) {
      this.composer = new EffectComposer(renderer);
      this.composer.addPass(new RenderPass(this.scene, this.camera));
      this.composer.addPass(new UnrealBloomPass(new THREE.Vector2(1, 1), 0.7, 0.5, 0.75));
      this.composer.addPass(new OutputPass());
    }

    this.shown = 0; // angezeigter Fortschritt 0..1, laeuft dem echten Wert weich nach
    this.hudTimer = 0;
    this.el = Object.fromEntries(['name', 'job', 'pct', 'bar', 'layer', 'rest', 'nozzle', 'bed', 'img', 'others']
      .map((k) => [k, document.getElementById('p-' + k)]));
  }

  // Die Szene lohnt sich nur, wenn ein Drucker gerade arbeitet.
  isRelevant(state) {
    return state.printers.some((p) => ACTIVE.includes(p.status));
  }

  pick(state) {
    return state.printers.find((p) => ACTIVE.includes(p.status))
      || state.printers.find((p) => p.status === 'finished')
      || state.printers[0];
  }

  resize(w, h) {
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    if (this.composer) {
      this.composer.setPixelRatio(this.renderer.getPixelRatio());
      this.composer.setSize(w, h);
    }
  }

  update(dt, t, state) {
    const printer = this.pick(state);
    if (!printer) return;
    const printing = printer.status === 'printing';

    const target = THREE.MathUtils.clamp(printer.progress / 100, 0, 1);
    // Springt der Fortschritt zurueck (neuer Druck), sofort uebernehmen statt rueckwaerts zu laufen.
    if (target < this.shown - 0.05) this.shown = target;
    this.shown += (target - this.shown) * (1 - Math.exp(-dt * 2));

    const y = Math.max(0.02, this.shown * this.height);
    this.cut.constant = y;
    this.bandLow.constant = -(y - 0.14);
    this.above.constant = -y;

    // Druckkopf faehrt ueber das Teil, solange gedruckt wird; sonst parkt er oben.
    const hx = printing ? Math.sin(t * 2.3) * 3.6 : -7;
    const hz = printing ? Math.cos(t * 1.7) * 2.2 : 0;
    const hy = printing ? y : y + 2.5;
    this.head.position.lerp(new THREE.Vector3(hx, hy, hz), 1 - Math.exp(-dt * 6));
    this.rail.position.set(0, this.head.position.y + 2.7, this.head.position.z);
    this.headLight.intensity = printing ? 40 + Math.sin(t * 30) * 6 : 0;

    const a = t * 0.12;
    this.camera.position.set(Math.sin(a) * 27 + 6, 13 + Math.sin(t * 0.17) * 2, Math.cos(a) * 27);
    this.camera.lookAt(-5, this.height * 0.42, 0);

    this.hudTimer -= dt;
    if (this.hudTimer <= 0) {
      this.hudTimer = 0.5;
      const el = this.el;
      el.name.textContent = `${printer.name} · ${STATUS[printer.status] || printer.status}`;
      el.job.textContent = printer.job || 'Kein Druckauftrag';
      el.pct.textContent = Math.round(printer.progress);
      el.bar.style.width = `${printer.progress}%`;
      el.layer.textContent = printer.layers ? `${printer.layer} / ${printer.layers}` : '–';
      el.rest.textContent = formatMinutes(printer.remainingMin);
      el.nozzle.textContent = `${Math.round(printer.nozzle)} °C`;
      el.bed.textContent = `${Math.round(printer.bed)} °C`;
      if (printer.imageUrl && printer.imageUrl !== this.failedImage) {
        if (el.img.getAttribute('src') !== printer.imageUrl) {
          // Liefert Home Assistant kein Vorschaubild, bleibt das Feld leer statt ein kaputtes Bild zu zeigen.
          el.img.onerror = () => { this.failedImage = printer.imageUrl; el.img.hidden = true; };
          el.img.src = printer.imageUrl;
        }
        el.img.hidden = false;
      } else {
        el.img.hidden = true;
      }
      el.others.textContent = state.printers.filter((p) => p !== printer)
        .map((p) => `${p.name} · ${STATUS[p.status] || p.status}`).join('   ');
    }
  }

  render() {
    if (this.composer) this.composer.render();
    else this.renderer.render(this.scene, this.camera);
  }
}
