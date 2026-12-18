import { Backdrop } from './backdrop.js';

// Haus-Status: wer zu Hause ist, Lichter, Rolllaeden, offene Tueren und frei gewaehlte Kacheln.

const escapeHtml = (text) => String(text).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const tile = (label, value, detail, on) => `
  <div class="t ${on ? 'on' : ''}"><div class="label">${escapeHtml(label)}</div><div class="v">${escapeHtml(value)}</div><div class="d">${escapeHtml(detail)}</div></div>`;

export class HouseScene {
  constructor(renderer) {
    this.title = 'Haus-Status';
    this.backdrop = new Backdrop(renderer, 0x0d6b62, 0x274690);
    this.hud = document.getElementById('hud-house');
    this.elPersons = document.getElementById('h-persons');
    this.elTiles = document.getElementById('h-tiles');
    this.signature = '';
    this.hudTimer = 0;
  }

  isRelevant(state) {
    const h = state.house;
    return h.persons.length > 0 || h.tiles.length > 0 || h.lightsTotal > 0;
  }
  resize() { this.backdrop.resize(); }

  update(dt, t, state) {
    this.t = t;
    this.hudTimer -= dt;
    if (this.hudTimer > 0) return;
    this.hudTimer = 1;
    const h = state.house;
    const signature = JSON.stringify(h);
    if (signature === this.signature) return;
    this.signature = signature;

    this.elPersons.innerHTML = h.persons.map((p) => `
      <div class="p ${p.home ? 'home' : ''}">
        <div class="av" ${p.picture ? `style="background-image:url('${p.picture}')"` : ''}>${p.picture ? '' : escapeHtml(p.name.slice(0, 1))}</div>
        <div class="nm">${escapeHtml(p.name)}</div><div class="pl">${escapeHtml(p.place)}</div>
      </div>`).join('');

    const tiles = [];
    if (h.lightsTotal) {
      tiles.push(tile('Lichter', h.lightsOn.length ? `${h.lightsOn.length} an` : 'Alle aus', h.lightsOn.slice(0, 4).join(', '), h.lightsOn.length > 0));
    }
    if (h.covers.length) {
      const open = h.covers.filter((c) => c.open);
      tiles.push(tile('Rollläden', open.length ? `${open.length} offen` : 'Alle zu', open.map((c) => c.name).join(', '), false));
    }
    tiles.push(tile('Türen und Fenster', h.openings.length ? `${h.openings.length} offen` : 'Alles zu', h.openings.slice(0, 3).join(', '), h.openings.length > 0));
    for (const t of h.tiles.slice(0, 8 - tiles.length)) tiles.push(tile(t.label, t.value, '', t.active));
    this.elTiles.innerHTML = tiles.join('');
  }

  render() { this.backdrop.render(this.t || 0); }
}
