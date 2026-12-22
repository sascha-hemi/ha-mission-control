import { Backdrop } from './backdrop.js';
import { BACKGROUNDS, renderScene } from '../custom/elements.js';

// Eine im Editor gebaute Szene: ein bewegter Hintergrund und darueber die Bausteine.

export class CustomScene {
  constructor(renderer, sky, definition, history) {
    this.renderer = renderer;
    this.sky = sky;
    this.history = history;
    this.hud = document.createElement('div');
    this.hud.className = 'hud hud-custom';
    this.hud.style.setProperty('--u', '1vh');
    // Vor der Ueberblendung einhaengen, damit diese die Szene verdecken kann.
    document.body.insertBefore(this.hud, document.getElementById('fade'));
    this.backdrops = {};
    this.timer = 0;
    this.setDefinition(definition);
  }

  setDefinition(definition) {
    this.definition = definition;
    this.id = definition.id;
    this.title = definition.name;
    this.background = BACKGROUNDS[definition.background] ? definition.background : 'blue';
    this.refresh = renderScene(this.hud, definition);
    this.timer = 0;
  }

  isRelevant() { return this.definition.rotate !== false; }

  resize() {
    for (const backdrop of Object.values(this.backdrops)) backdrop.resize();
  }

  backdrop() {
    const preset = BACKGROUNDS[this.background];
    if (!preset.a) return null;
    if (!this.backdrops[this.background]) {
      this.backdrops[this.background] = new Backdrop(this.renderer, preset.a, preset.b);
      this.backdrops[this.background].resize();
    }
    return this.backdrops[this.background];
  }

  update(dt, t, state) {
    this.t = t;
    if (this.background === 'sky') this.sky.update(dt, t, state);
    this.timer -= dt;
    if (this.timer > 0) return;
    this.timer = 1;
    this.refresh({ entities: state.entities, baseUrl: state.baseUrl, history: this.history });
  }

  render() {
    if (this.background === 'sky') {
      this.sky.render();
    } else if (this.background === 'black') {
      this.renderer.setClearColor(0x000000, 1);
      this.renderer.clear();
    } else {
      this.backdrop().render(this.t || 0);
    }
  }

  dispose() { this.hud.remove(); }
}
