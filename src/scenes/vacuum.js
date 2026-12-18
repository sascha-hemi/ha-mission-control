import { Backdrop } from './backdrop.js';

// Saugroboter: die Karte aus Home Assistant als schraeg liegende, leuchtende Flaeche,
// daneben Status, Akku, Flaeche und Dauer. Erscheint im Wechsel nur, solange er faehrt.

export class VacuumScene {
  constructor(renderer) {
    this.title = 'Saugroboter';
    this.backdrop = new Backdrop(renderer, 0x0b5d6b, 0x1d3f7a);
    this.hud = document.getElementById('hud-vacuum');
    this.el = Object.fromEntries(['name', 'status', 'battery', 'area', 'time', 'map'].map((k) => [k, document.getElementById('v-' + k)]));
    this.hudTimer = 0;
    this.mapTimer = 0;
  }

  isRelevant(state) { return !!state.vacuum?.active; }
  resize() { this.backdrop.resize(); }

  update(dt, t, state) {
    this.t = t;
    const v = state.vacuum;
    if (!v) return;
    this.hudTimer -= dt;
    this.mapTimer -= dt;
    if (this.hudTimer <= 0) {
      this.hudTimer = 1;
      this.el.name.textContent = v.name;
      this.el.status.textContent = v.statusLabel;
      this.el.battery.textContent = v.battery != null ? `${Math.round(v.battery)} %` : '–';
      this.el.area.textContent = v.areaM2 != null ? `${v.areaM2.toLocaleString('de-DE', { maximumFractionDigits: 1 })} m²` : '–';
      this.el.time.textContent = v.minutes != null ? `${Math.round(v.minutes)} min` : '–';
    }
    // Die Karte aendert sich nur waehrend der Fahrt; dann alle paar Sekunden neu holen.
    if (this.mapTimer <= 0 && v.mapUrl) {
      this.mapTimer = v.active ? 4 : 60;
      const fresh = v.mapUrl.startsWith('data:') ? v.mapUrl : `${v.mapUrl}${v.mapUrl.includes('?') ? '&' : '?'}t=${Math.floor(Date.now() / 1000)}`;
      if (!v.mapUrl.startsWith('data:') || this.el.map.getAttribute('src') !== fresh) this.el.map.src = fresh;
    }
  }

  render() { this.backdrop.render(this.t || 0); }
}
