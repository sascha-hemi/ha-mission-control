// Mission Control in der Seitenleiste von Home Assistant: eigene Szenen bauen, Zeitplaene
// einstellen, Displays freigeben und verwalten. Home Assistant laedt diese Datei und setzt
// das Element <mission-control-panel> ein; ueber die Eigenschaft "hass" kommen Zustaende
// und die Verbindung.

import { BACKGROUNDS, COLORS, TYPES, createElement, renderScene } from '../custom/elements.js';

const BUILTIN = {
  sky: 'Himmel', forecast: 'Wettervorhersage', agenda: 'Kalender und Müll', house: 'Haus-Status',
  energy: 'Energie-Fluss', radar: 'Flugradar', print: '3D-Druck', music: 'Musik', vacuum: 'Saugroboter', clock: 'Uhr',
};
const DAYS = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
const MODES = { scenes: 'Szenen im Wechsel', clock: 'Nur gedimmte Uhr', dark: 'Dunkel' };
const esc = (text) => String(text ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const CSS = `
:host { display: block; height: 100%; background: var(--primary-background-color); color: var(--primary-text-color); font-family: var(--paper-font-body1_-_font-family, Roboto, sans-serif); font-size: 14px; }
header { display: flex; align-items: center; gap: 8px; height: 56px; padding: 0 12px; background: var(--app-header-background-color, var(--primary-color)); color: var(--app-header-text-color, #fff); }
header h1 { font-size: 20px; font-weight: 400; margin: 0 16px 0 4px; }
header button { background: none; border: 0; color: inherit; font: inherit; padding: 18px 14px 15px; cursor: pointer; opacity: .75; border-bottom: 3px solid transparent; }
header button.on { opacity: 1; border-bottom-color: currentColor; }
main { padding: 16px; max-width: 1400px; margin: 0 auto; }
.card { background: var(--card-background-color); border: 1px solid var(--divider-color); border-radius: 12px; padding: 12px; }
.grid { display: grid; grid-template-columns: 190px minmax(0, 1fr) 270px; gap: 14px; align-items: start; }
@media (max-width: 1000px) { .grid { grid-template-columns: 1fr; } }
h2 { font-size: 15px; font-weight: 500; margin: 0 0 8px; }
.lab { font-size: 12px; color: var(--secondary-text-color); margin: 10px 0 4px; display: block; }
.row { display: flex; align-items: center; gap: 8px; padding: 7px 8px; border-radius: 8px; cursor: pointer; border: 0; background: none; color: inherit; font: inherit; width: 100%; text-align: left; }
.row:hover { background: rgba(127,127,127,.12); }
.row.on { background: rgba(127,127,127,.22); }
.btn { font: inherit; padding: 7px 14px; border-radius: 8px; border: 1px solid var(--divider-color); background: none; color: inherit; cursor: pointer; }
.btn.primary { background: var(--primary-color); border-color: var(--primary-color); color: var(--text-primary-color, #fff); }
.btn.danger { color: var(--error-color); }
.btn:disabled { opacity: .45; cursor: default; }
input[type=text], input[type=number], input[type=time], select, textarea { font: inherit; width: 100%; box-sizing: border-box; padding: 7px 8px; border-radius: 8px; border: 1px solid var(--divider-color); background: var(--primary-background-color); color: inherit; }
textarea { min-height: 60px; resize: vertical; }
input[type=range] { width: 100%; }
.stage { position: relative; width: 100%; aspect-ratio: 16 / 9; border-radius: 10px; overflow: hidden; user-select: none; touch-action: none; font-family: -apple-system, "Inter", "Helvetica Neue", "Segoe UI", sans-serif; color: #eef3f8; }
.stage .mc-el { cursor: move; }
.stage .mc-el img { pointer-events: none; }
.sel { position: absolute; border: 1.5px dashed #3fe0d0; pointer-events: none; }
.sel i { position: absolute; right: -7px; bottom: -7px; width: 13px; height: 13px; background: #3fe0d0; border-radius: 3px; pointer-events: auto; cursor: nwse-resize; }
.bar { display: flex; justify-content: space-between; align-items: center; gap: 10px; margin-top: 10px; flex-wrap: wrap; }
.hint { font-size: 12px; color: var(--secondary-text-color); }
.swatch { width: 24px; height: 24px; border-radius: 50%; border: 2px solid transparent; cursor: pointer; padding: 0; }
.swatch.on { border-color: var(--primary-text-color); }
.chip { font: inherit; font-size: 12px; padding: 4px 10px; border-radius: 999px; border: 1px solid var(--divider-color); background: none; color: var(--secondary-text-color); cursor: pointer; }
.chip.on { background: var(--primary-color); border-color: var(--primary-color); color: var(--text-primary-color, #fff); }
.day { width: 34px; padding: 4px 0; text-align: center; }
.rule { display: flex; gap: 12px; align-items: center; flex-wrap: wrap; margin-bottom: 10px; }
.rule input[type=time] { width: 110px; }
.rule select { width: 190px; }
.cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 14px; margin-bottom: 16px; }
.badge { font-size: 12px; padding: 2px 9px; border-radius: 999px; background: rgba(127,127,127,.2); }
.badge.ok { background: rgba(76,175,80,.22); color: var(--success-color, #4caf50); }
.code { font-size: 34px; font-weight: 300; letter-spacing: .08em; font-variant-numeric: tabular-nums; }
.error { color: var(--error-color); margin: 0 0 12px; }
.pending { border-color: var(--warning-color, #ffa600); }
`;

class MissionControlPanel extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: 'open' });
    this.tab = 'scenes';
    this.state = null;
    this.draft = null; // die Szene in Arbeit (Kopie), mit id oder ohne (neu)
    this.selected = -1;
    this.dirty = false;
    this.display = ''; // Display im Bereich Zeitplaene
    this.rules = null; // Zeitplan in Arbeit
    this.error = '';
  }

  set hass(hass) {
    this._hass = hass;
    if (!this.started) { this.started = true; this.start(); }
  }
  set narrow(value) { this._narrow = value; }

  async start() {
    this.shadowRoot.innerHTML = `<style>${CSS}</style><header></header><main></main><datalist id="ids"></datalist>`;
    this.shadowRoot.addEventListener('click', (event) => this.onClick(event));
    this.shadowRoot.addEventListener('input', (event) => this.onInput(event));
    this.shadowRoot.addEventListener('change', (event) => this.onChange(event));
    this.shadowRoot.querySelector('#ids').innerHTML = Object.keys(this._hass.states).sort().map((id) => `<option value="${esc(id)}">`).join('');
    await this.call('get');
    if (this.state?.scenes.length) this.openScene(this.state.scenes[0].id);
    this.render();
    // Vorschau jede Sekunde mit frischen Werten; Displays alle fuenf Sekunden neu abfragen.
    this.timer = setInterval(() => {
      this.refreshStage?.(this.context());
      if (this.tab === 'displays' && ++this.ticks % 5 === 0) this.call('get').then(() => this.renderBody());
    }, 1000);
    this.ticks = 0;
  }
  disconnectedCallback() { clearInterval(this.timer); }

  // Befehl an die Integration; die Antwort ist immer der ganze Stand des Editors.
  async call(command, data = {}) {
    try {
      this.state = await this._hass.callWS({ type: `mission_control/editor/${command}`, ...data });
      this.error = '';
      return this.state;
    } catch (err) {
      this.error = err?.message || 'Das hat nicht geklappt.';
      return null;
    }
  }

  context() {
    return {
      entities: this._hass.states,
      baseUrl: '',
      history: async (entityId, hours) => {
        const result = await this._hass.callWS({
          type: 'history/history_during_period', start_time: new Date(Date.now() - hours * 3600000).toISOString(),
          entity_ids: [entityId], minimal_response: true, no_attributes: true,
        });
        return (result[entityId] || []).map((p) => ({ t: (p.lu ?? p.lc) * 1000, v: Number(p.s) })).filter((p) => Number.isFinite(p.v));
      },
    };
  }

  sceneLabel(ref) { return BUILTIN[ref] || this.state.scenes.find((scene) => scene.id === ref)?.name || '(gelöscht)'; }

  openScene(id) {
    const scene = this.state.scenes.find((s) => s.id === id);
    this.draft = scene ? structuredClone(scene) : { name: '', background: 'blue', rotate: true, elements: [] };
    this.selected = -1;
    this.dirty = !scene;
  }

  // Zeichnen --------------------------------------------------------------------

  render() {
    const tabs = [['scenes', 'Szenen'], ['schedule', 'Zeitpläne'], ['displays', `Displays${this.state?.pending.length ? ` (${this.state.pending.length})` : ''}`]];
    const header = this.shadowRoot.querySelector('header');
    header.innerHTML = `<span id="menu"></span><h1>Mission Control</h1>${tabs.map(([key, label]) => `<button data-act="tab" data-tab="${key}" class="${this.tab === key ? 'on' : ''}">${label}</button>`).join('')}`;
    // Der Menueknopf von Home Assistant, damit sich die Seitenleiste auf schmalen Schirmen oeffnen laesst.
    if (customElements.get('ha-menu-button')) {
      const menu = document.createElement('ha-menu-button');
      menu.hass = this._hass;
      menu.narrow = this._narrow;
      header.querySelector('#menu').append(menu);
    }
    this.renderBody();
  }

  renderBody() {
    const main = this.shadowRoot.querySelector('main');
    if (!this.state) { main.innerHTML = `<p class="error">${esc(this.error || 'Lade …')}</p>`; return; }
    // Ein Feld, in dem gerade getippt wird, darf beim Neuzeichnen nicht verschwinden.
    if (this.tab === 'displays' && this.shadowRoot.activeElement?.tagName === 'INPUT') return;
    const error = this.error ? `<p class="error">${esc(this.error)}</p>` : '';
    main.innerHTML = error + (this.tab === 'scenes' ? this.scenesHtml() : this.tab === 'schedule' ? this.scheduleHtml() : this.displaysHtml());
    this.refreshStage = null;
    if (this.tab === 'scenes' && this.draft) this.mountStage();
  }

  scenesHtml() {
    const list = this.state.scenes.map((scene) => `<button class="row ${this.draft?.id === scene.id ? 'on' : ''}" data-act="open" data-id="${scene.id}">${esc(scene.name)}</button>`).join('');
    const add = Object.entries(TYPES).map(([type, def]) => `<button class="row" data-act="add" data-type="${type}" ${this.draft ? '' : 'disabled'}>+ ${def.label}</button>`).join('');
    const left = `<div class="card"><h2>Eigene Szenen</h2>${list}<button class="row" data-act="new">+ Neue Szene</button><h2 style="margin-top:14px">Baustein hinzufügen</h2>${add}</div>`;
    if (!this.draft) return `<div class="grid">${left}<div class="card"><p class="hint">Lege links eine neue Szene an. Du setzt sie aus Bausteinen zusammen und siehst sie hier so, wie sie auf dem Display erscheint.</p></div><div></div></div>`;
    const displays = this.state.displays.map((d) => `<option value="${esc(d.slug)}">${esc(d.name || 'Hauptdisplay')}</option>`).join('');
    const middle = `<div><div class="stage" style="background:${BACKGROUNDS[this.draft.background]?.css || '#000'}"><div class="els"></div></div>
      <div class="bar"><span class="hint">Vorschau mit echten Werten. Ziehen verschiebt, die Ecke ändert die Größe.</span>
      <span style="display:flex;gap:8px;align-items:center"><select id="show-on" style="width:150px">${displays}</select>
      <button class="btn" data-act="show" ${this.draft.id && !this.dirty ? '' : 'disabled'}>Auf Display zeigen</button>
      <button class="btn primary" data-act="save" ${this.dirty ? '' : 'disabled'}>Speichern</button></span></div></div>`;
    return `<div class="grid">${left}${middle}<div class="card" id="inspector">${this.inspectorHtml()}</div></div>`;
  }

  inspectorHtml() {
    const el = this.draft.elements[this.selected];
    if (!el) {
      const backgrounds = Object.entries(BACKGROUNDS).map(([key, bg]) => `<option value="${key}" ${this.draft.background === key ? 'selected' : ''}>${bg.label}</option>`).join('');
      return `<h2>Szene</h2><label class="lab">Name</label><input type="text" data-scene="name" value="${esc(this.draft.name)}" placeholder="Werkstatt">
        <label class="lab">Hintergrund</label><select data-scene="background">${backgrounds}</select>
        <label class="lab"><input type="checkbox" data-scene="rotate" ${this.draft.rotate !== false ? 'checked' : ''}> Im automatischen Wechsel zeigen</label>
        <p class="hint">Klicke einen Baustein in der Vorschau an, um ihn zu bearbeiten.</p>
        ${this.draft.id ? '<button class="btn danger" data-act="delete-scene" style="margin-top:12px">Szene löschen</button>' : ''}`;
    }
    const fields = TYPES[el.type].fields.map(([name, kind, label, extra]) => {
      const value = el[name];
      if (kind === 'text') return `<label class="lab">${label}</label>${name === 'text' ? `<textarea data-f="${name}">${esc(value)}</textarea>` : `<input type="text" data-f="${name}" value="${esc(value)}">`}`;
      if (kind === 'entity') return `<label class="lab">${label}</label><input type="text" list="ids" data-f="${name}" value="${esc(value)}" placeholder="sensor.temperatur">`;
      if (kind === 'number') return `<label class="lab">${label}</label><input type="number" data-f="${name}" data-num="1" value="${esc(value)}">`;
      if (kind === 'range') return `<label class="lab">${label}</label><input type="range" data-f="${name}" data-num="1" min="${extra[0]}" max="${extra[1]}" step="${extra[2]}" value="${esc(value)}">`;
      if (kind === 'check') return `<label class="lab"><input type="checkbox" data-f="${name}" ${value !== false ? 'checked' : ''}> ${label}</label>`;
      if (kind === 'select') return `<label class="lab">${label}</label><select data-f="${name}" ${typeof extra[0][0] === 'number' ? 'data-num="1"' : ''}>${extra.map(([key, text]) => `<option value="${key}" ${String(value) === String(key) ? 'selected' : ''}>${text}</option>`).join('')}</select>`;
      if (kind === 'color') return `<label class="lab">${label}</label><div style="display:flex;gap:6px;flex-wrap:wrap">${COLORS.map((c) => `<button class="swatch ${value === c ? 'on' : ''}" style="background:${c}" data-act="color" data-color="${c}" aria-label="Farbe ${c}"></button>`).join('')}</div>`;
      if (kind === 'align') return `<label class="lab">${label}</label><div style="display:flex;gap:6px">${[['left', 'Links'], ['center', 'Mitte'], ['right', 'Rechts']].map(([key, text]) => `<button class="chip ${(value || 'left') === key ? 'on' : ''}" data-act="align" data-align="${key}">${text}</button>`).join('')}</div>`;
      if (kind === 'entities') return `<label class="lab">${label}</label>${(value || []).map((id, i) => `<div class="row" style="cursor:default;padding:3px 0"><span style="flex:1;overflow:hidden;text-overflow:ellipsis">${esc(id)}</span><button class="chip" data-act="list-remove" data-i="${i}">Entfernen</button></div>`).join('')}<input type="text" list="ids" id="list-add" placeholder="Entität hinzufügen">`;
      return '';
    }).join('');
    return `<h2>${TYPES[el.type].label}</h2>${fields}
      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:14px"><button class="chip" data-act="front">Nach vorn</button><button class="chip" data-act="duplicate">Duplizieren</button><button class="chip" data-act="remove">Löschen</button><button class="chip" data-act="deselect">Fertig</button></div>`;
  }

  // Vorschau: dieselbe Zeichenfunktion wie auf dem Display, dazu Auswaehlen, Ziehen, Groesse.
  mountStage() {
    const stage = this.shadowRoot.querySelector('.stage');
    const holder = stage.querySelector('.els');
    const unit = () => stage.style.setProperty('--u', `${stage.clientHeight / 100}px`);
    unit();
    this.observer?.disconnect();
    this.observer = new ResizeObserver(() => { unit(); this.placeSelection(); });
    this.observer.observe(stage);
    this.refreshStage = renderScene(holder, this.draft);
    this.refreshStage(this.context());
    [...holder.children].forEach((node, index) => { node.dataset.index = index; });
    const marker = document.createElement('div');
    marker.className = 'sel';
    marker.innerHTML = '<i></i>';
    marker.hidden = true;
    stage.append(marker);
    this.placeSelection();

    stage.onpointerdown = (event) => {
      const handle = event.target.closest('.sel i');
      const node = event.target.closest('.mc-el');
      if (!handle && !node) { if (this.selected !== -1) { this.selected = -1; this.renderBody(); } return; }
      if (node && Number(node.dataset.index) !== this.selected) {
        this.selected = Number(node.dataset.index);
        this.shadowRoot.querySelector('#inspector').innerHTML = this.inspectorHtml();
        this.placeSelection();
      }
      const el = this.draft.elements[this.selected];
      const target = holder.children[this.selected];
      const rect = stage.getBoundingClientRect();
      const start = { x: event.clientX, y: event.clientY, ex: el.x, ey: el.y, ew: el.w || 0, eh: el.h || 0 };
      stage.setPointerCapture(event.pointerId);
      stage.onpointermove = (move) => {
        const dx = ((move.clientX - start.x) / rect.width) * 100, dy = ((move.clientY - start.y) / rect.height) * 100;
        const round = (value) => Math.round(value * 2) / 2;
        if (handle) {
          el.w = Math.max(3, round(start.ew + dx));
          target.style.width = `${el.w}%`;
          if (start.eh) { el.h = Math.max(1, round(start.eh + dy)); target.style.height = `${el.h}%`; }
        } else {
          el.x = Math.max(-5, Math.min(98, round(start.ex + dx)));
          el.y = Math.max(-5, Math.min(98, round(start.ey + dy)));
          target.style.left = `${el.x}%`;
          target.style.top = `${el.y}%`;
        }
        this.markDirty();
        this.placeSelection();
      };
      stage.onpointerup = () => { stage.onpointermove = null; stage.onpointerup = null; };
    };
  }

  placeSelection() {
    const stage = this.shadowRoot.querySelector('.stage');
    const marker = stage?.querySelector('.sel');
    const node = stage?.querySelector('.els')?.children[this.selected];
    if (!marker) return;
    marker.hidden = !node;
    if (!node) return;
    const a = stage.getBoundingClientRect(), b = node.getBoundingClientRect();
    Object.assign(marker.style, { left: `${b.left - a.left - 3}px`, top: `${b.top - a.top - 3}px`, width: `${b.width + 3}px`, height: `${b.height + 3}px` });
  }

  markDirty() {
    this.dirty = true;
    const save = this.shadowRoot.querySelector('[data-act="save"]');
    if (save) save.disabled = false;
    const show = this.shadowRoot.querySelector('[data-act="show"]');
    if (show) show.disabled = true;
  }

  // Nach einer Aenderung an einem Baustein nur die Vorschau neu zeichnen, nicht das Formular.
  redrawStage() {
    const holder = this.shadowRoot.querySelector('.stage .els');
    if (!holder) return;
    this.refreshStage = renderScene(holder, this.draft);
    this.refreshStage(this.context());
    [...holder.children].forEach((node, index) => { node.dataset.index = index; });
    this.shadowRoot.querySelector('.stage').style.background = BACKGROUNDS[this.draft.background]?.css || '#000';
    this.placeSelection();
  }

  scheduleHtml() {
    if (!this.rules) this.rules = structuredClone(this.state.displays.find((d) => d.slug === this.display)?.schedule || []);
    const displays = this.state.displays.map((d) => `<option value="${esc(d.slug)}" ${d.slug === this.display ? 'selected' : ''}>${esc(d.name || 'Hauptdisplay')}</option>`).join('');
    const all = [...Object.keys(BUILTIN).filter((key) => key !== 'clock'), ...this.state.scenes.map((scene) => scene.id)];
    const rules = this.rules.map((rule, i) => `<div class="card rule" data-rule="${i}">
      <span>${DAYS.map((day, d) => `<button class="chip day ${rule.days.includes(d) ? 'on' : ''}" data-act="day" data-day="${d}">${day}</button>`).join(' ')}</span>
      <input type="time" data-rf="from" value="${rule.from}" aria-label="Von"><span>bis</span><input type="time" data-rf="to" value="${rule.to}" aria-label="Bis">
      <select data-rf="mode">${Object.entries(MODES).map(([key, text]) => `<option value="${key}" ${rule.mode === key ? 'selected' : ''}>${text}</option>`).join('')}</select>
      <span style="margin-left:auto;display:flex;gap:6px"><button class="chip" data-act="rule-up" ${i ? '' : 'disabled'}>Nach oben</button><button class="chip" data-act="rule-remove">Entfernen</button></span>
      ${rule.mode === 'scenes' ? `<div style="flex-basis:100%;display:flex;gap:6px;flex-wrap:wrap">${all.map((ref) => `<button class="chip ${rule.scenes.includes(ref) ? 'on' : ''}" data-act="rule-scene" data-ref="${esc(ref)}">${esc(this.sceneLabel(ref))}</button>`).join('')}</div>` : ''}
    </div>`).join('');
    return `<div class="bar" style="margin:0 0 14px;justify-content:flex-start"><span>Display</span><select data-act-change="schedule-display" style="width:220px">${displays}</select></div>
      ${rules || '<p class="hint">Noch kein Zeitfenster. Ohne Zeitfenster wechselt das Display automatisch durch alle Szenen, die gerade etwas zu zeigen haben.</p>'}
      <div class="bar"><button class="btn" data-act="rule-add">+ Zeitfenster</button>
      <span class="hint">Das oberste passende Zeitfenster gilt. Außerhalb läuft die Automatik.</span>
      <button class="btn primary" data-act="rules-save" ${this.rulesDirty ? '' : 'disabled'}>Speichern</button></div>`;
  }

  displaysHtml() {
    const now = Date.now();
    const pending = this.state.pending.map((p) => `<div class="card pending"><h2>Neues Display</h2><div class="code">${esc(p.code.slice(0, 3))} ${esc(p.code.slice(3))}</div>
      <p class="hint">Dieser Code steht auf dem Display. Gib es nur frei, wenn er übereinstimmt.</p>
      <label class="lab">Name (leer = Hauptdisplay)</label><input type="text" data-name-for="${esc(p.code)}" value="${esc(p.display)}" placeholder="Küche">
      <div class="bar"><span></span><button class="btn primary" data-act="approve" data-code="${esc(p.code)}">Freigeben</button></div></div>`).join('');
    const cards = this.state.displays.map((d) => {
      const on = d.status && now - Date.parse(d.status.seen) < 90000;
      return `<div class="card"><div class="bar" style="margin:0"><h2 style="margin:0">${esc(d.name || 'Hauptdisplay')}</h2><span class="badge ${on ? 'ok' : ''}">${on ? 'verbunden' : d.paired ? 'aus' : 'nicht freigegeben'}</span></div>
        <p class="hint">${on ? `${esc(d.status.scene)} · ${d.status.fps} Bilder pro Sekunde · Stufe ${d.status.level}` : d.paired ? 'Meldet sich gerade nicht.' : 'Öffne das Dashboard auf dem Display; es zeigt dann einen Code.'}</p>
        <div style="display:flex;gap:6px;flex-wrap:wrap">${d.paired ? `<button class="chip" data-act="revoke" data-slug="${esc(d.slug)}">Zugang entziehen</button>` : ''}${d.slug ? `<button class="chip" data-act="display-remove" data-slug="${esc(d.slug)}">Display löschen</button>` : ''}</div></div>`;
    }).join('');
    return `<div class="cards">${pending}${cards}<div class="card"><h2>Display hinzufügen</h2><p class="hint">Ein benanntes Display bekommt eine eigene Szenenwahl und einen eigenen Zeitplan.</p>
      <input type="text" id="new-display" placeholder="Flur"><div class="bar"><span></span><button class="btn" data-act="display-add">Hinzufügen</button></div></div></div>
      <div class="card"><h2>Datenquellen</h2><p class="hint">Wetter, Kalender, Energie, Drucker, Kameras und Personen wählst du in den Einstellungen der Integration.</p>
      <button class="btn" data-act="sources">Datenquellen öffnen</button>
      <p class="hint" style="margin-top:12px">Adresse für ein Display: <code>${esc(location.origin)}/mission_control/index.html</code></p></div>`;
  }

  // Bedienen --------------------------------------------------------------------

  async onClick(event) {
    const target = event.target.closest('[data-act]');
    if (!target) return;
    const act = target.dataset.act;
    const el = this.draft?.elements[this.selected];
    const rule = this.rules?.[Number(target.closest('[data-rule]')?.dataset.rule)];
    const leave = () => !this.dirty || confirm('Die Änderungen an dieser Szene sind nicht gespeichert. Verwerfen?');

    if (act === 'tab') { this.tab = target.dataset.tab; if (this.tab === 'displays') await this.call('get'); this.render(); return; }
    if (act === 'open') { if (leave()) this.openScene(target.dataset.id); }
    else if (act === 'new') { if (leave()) this.openScene(null); }
    else if (act === 'add') { this.draft.elements.push(createElement(target.dataset.type)); this.selected = this.draft.elements.length - 1; this.dirty = true; }
    else if (act === 'remove') { this.draft.elements.splice(this.selected, 1); this.selected = -1; this.dirty = true; }
    else if (act === 'duplicate') { this.draft.elements.push({ ...structuredClone(el), x: el.x + 3, y: el.y + 3 }); this.selected = this.draft.elements.length - 1; this.dirty = true; }
    else if (act === 'front') { this.draft.elements.push(...this.draft.elements.splice(this.selected, 1)); this.selected = this.draft.elements.length - 1; this.dirty = true; }
    else if (act === 'deselect') { this.selected = -1; }
    else if (act === 'color') { el.color = target.dataset.color; this.dirty = true; }
    else if (act === 'align') { el.align = target.dataset.align; this.dirty = true; }
    else if (act === 'list-remove') { el.entities.splice(Number(target.dataset.i), 1); this.dirty = true; }
    else if (act === 'save') {
      const { id, ...scene } = this.draft;
      const saved = await this.call('save_scene', { scene_id: id || null, scene });
      if (saved) { const keep = this.selected; this.openScene(saved.scene_id); this.selected = keep; this.dirty = false; }
    }
    else if (act === 'delete-scene') { if (confirm(`Szene „${this.draft.name}“ löschen?`)) { await this.call('delete_scene', { scene_id: this.draft.id }); this.draft = null; if (this.state?.scenes.length) this.openScene(this.state.scenes[0].id); } }
    else if (act === 'show') { await this.call('show_scene', { display: this.shadowRoot.querySelector('#show-on').value, scene: this.draft.id }); return; }
    else if (act === 'rule-add') { this.rules.push({ days: [0, 1, 2, 3, 4, 5, 6], from: '06:00', to: '09:00', mode: 'scenes', scenes: [] }); this.rulesDirty = true; }
    else if (act === 'rule-remove') { this.rules.splice(this.rules.indexOf(rule), 1); this.rulesDirty = true; }
    else if (act === 'rule-up') { const i = this.rules.indexOf(rule); this.rules.splice(i - 1, 0, ...this.rules.splice(i, 1)); this.rulesDirty = true; }
    else if (act === 'day') { const d = Number(target.dataset.day); rule.days = rule.days.includes(d) ? rule.days.filter((x) => x !== d) : [...rule.days, d].sort(); this.rulesDirty = true; }
    else if (act === 'rule-scene') { const ref = target.dataset.ref; rule.scenes = rule.scenes.includes(ref) ? rule.scenes.filter((x) => x !== ref) : [...rule.scenes, ref]; this.rulesDirty = true; }
    else if (act === 'rules-save') { if (await this.call('save_schedule', { display: this.display, rules: this.rules })) { this.rules = null; this.rulesDirty = false; } }
    else if (act === 'approve') { const name = this.shadowRoot.querySelector(`[data-name-for="${target.dataset.code}"]`).value.trim(); await this.call('approve', { code: target.dataset.code, name: name || null }); this.shadowRoot.activeElement?.blur(); }
    else if (act === 'revoke') { if (confirm('Diesem Display den Zugang entziehen? Es zeigt danach wieder einen Code.')) await this.call('revoke', { display: target.dataset.slug }); }
    else if (act === 'display-remove') { if (confirm('Dieses Display mit seinem Zeitplan löschen?')) await this.call('delete_display', { display: target.dataset.slug }); }
    else if (act === 'display-add') { const input = this.shadowRoot.querySelector('#new-display'); if (input.value.trim()) { await this.call('add_display', { name: input.value.trim() }); input.blur(); } }
    else if (act === 'sources') { history.pushState(null, '', '/config/integrations/integration/mission_control'); window.dispatchEvent(new CustomEvent('location-changed')); return; }
    this.shadowRoot.activeElement?.blur?.();
    this.render();
  }

  // Tippen und Schieben: Wert uebernehmen und nur die Vorschau neu zeichnen.
  onInput(event) {
    const target = event.target;
    if (target.dataset.f && this.draft) {
      const el = this.draft.elements[this.selected];
      el[target.dataset.f] = target.type === 'checkbox' ? target.checked : target.dataset.num ? Number(target.value) : target.value;
      this.markDirty();
      this.redrawStage();
    } else if (target.dataset.scene && this.draft) {
      this.draft[target.dataset.scene] = target.type === 'checkbox' ? target.checked : target.value;
      this.markDirty();
      this.redrawStage();
    } else if (target.dataset.rf) {
      const rule = this.rules[Number(target.closest('[data-rule]').dataset.rule)];
      rule[target.dataset.rf] = target.value;
      this.rulesDirty = true;
      const save = this.shadowRoot.querySelector('[data-act="rules-save"]');
      if (save) save.disabled = false;
    }
  }

  onChange(event) {
    const target = event.target;
    if (target.id === 'list-add' && target.value.trim()) {
      const el = this.draft.elements[this.selected];
      (el.entities ||= []).push(target.value.trim());
      this.dirty = true;
      this.renderBody();
    } else if (target.dataset.actChange === 'schedule-display') {
      if (this.rulesDirty && !confirm('Die Änderungen am Zeitplan sind nicht gespeichert. Verwerfen?')) { target.value = this.display; return; }
      this.display = target.value;
      this.rules = null;
      this.rulesDirty = false;
      this.renderBody();
    } else if (target.dataset.rf === 'mode') {
      this.renderBody(); // die Szenenauswahl erscheint nur bei "Szenen im Wechsel"
    }
  }
}

if (!customElements.get('mission-control-panel')) customElements.define('mission-control-panel', MissionControlPanel);
