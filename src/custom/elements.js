// Bausteine eigener Szenen. Dieselben Funktionen zeichnen die Szene auf dem Display und
// in der Vorschau des Editors, damit beide gleich aussehen.
//
// Lage und Groesse eines Bausteins stehen in Prozent der Bildflaeche (x, y, w, h), Schrift-
// groessen in Prozent der Bildhoehe. Die Buehne setzt dafuer --u auf ein Prozent ihrer Hoehe
// (auf dem Display 1vh, im Editor entsprechend kleiner).

export const BACKGROUNDS = {
  blue: { label: 'Blau', a: 0x274690, b: 0x0d6b62, css: 'radial-gradient(120% 90% at 20% 20%, #1c3a78 0%, #0a1c2c 55%, #04070c 100%)' },
  violet: { label: 'Violett', a: 0x3b2a78, b: 0x0f5c7a, css: 'radial-gradient(120% 90% at 20% 20%, #35256b 0%, #101a33 55%, #04070c 100%)' },
  warm: { label: 'Warm', a: 0x7a3b1d, b: 0x6b1d4a, css: 'radial-gradient(120% 90% at 20% 20%, #6b3418 0%, #2a1020 55%, #060406 100%)' },
  green: { label: 'Grün', a: 0x0d6b3a, b: 0x1d4a6b, css: 'radial-gradient(120% 90% at 20% 20%, #0c5c33 0%, #0a2630 55%, #04070c 100%)' },
  sky: { label: 'Himmel (Wetter)', css: 'linear-gradient(#274a86 0%, #6d8fb8 60%, #1b2531 61%, #0c1118 100%)' },
  black: { label: 'Schwarz', css: '#000' },
};

export const COLORS = ['#eef3f8', '#9fb4c8', '#3fe0d0', '#7cc4ff', '#ffd166', '#ff8f6b', '#ff6b8a', '#7dffa1'];

// Felder je Baustein: [Name, Art, Beschriftung, Zusatz]. Der Editor baut daraus sein Formular.
export const TYPES = {
  text: {
    label: 'Text', icon: 'mdi:format-text',
    defaults: { w: 40, text: 'Text', size: 5, weight: 300 },
    fields: [['text', 'text', 'Text'], ['size', 'range', 'Größe', [1.5, 30, 0.5]], ['weight', 'select', 'Schrift', [[200, 'Fein'], [300, 'Leicht'], [500, 'Kräftig']]], ['align', 'align', 'Ausrichtung'], ['color', 'color', 'Farbe']],
  },
  value: {
    label: 'Wert', icon: 'mdi:numeric',
    defaults: { w: 30, entity: '', label: '', decimals: 1, unit: true, size: 10, weight: 200 },
    fields: [['entity', 'entity', 'Entität'], ['attribute', 'text', 'Attribut (leer = Zustand)'], ['label', 'text', 'Beschriftung'], ['decimals', 'select', 'Nachkommastellen', [[0, '0'], [1, '1'], [2, '2']]], ['unit', 'check', 'Einheit zeigen'], ['size', 'range', 'Größe', [1.5, 40, 0.5]], ['align', 'align', 'Ausrichtung'], ['color', 'color', 'Farbe']],
  },
  clock: {
    label: 'Uhr', icon: 'mdi:clock-outline',
    defaults: { w: 30, mode: 'time', size: 12, weight: 200 },
    fields: [['mode', 'select', 'Anzeige', [['time', 'Uhrzeit'], ['date', 'Datum'], ['weekday', 'Wochentag und Datum']]], ['size', 'range', 'Größe', [1.5, 40, 0.5]], ['align', 'align', 'Ausrichtung'], ['color', 'color', 'Farbe']],
  },
  image: {
    label: 'Bild', icon: 'mdi:camera-outline',
    defaults: { w: 36, h: 36, entity: '', url: '', fit: 'cover', radius: 2 },
    fields: [['entity', 'entity', 'Kamera oder Entität mit Bild'], ['url', 'text', 'oder Adresse eines Bildes'], ['fit', 'select', 'Zuschnitt', [['cover', 'Füllen'], ['contain', 'Ganz zeigen']]], ['radius', 'range', 'Ecken', [0, 10, 0.5]]],
  },
  graph: {
    label: 'Kurve', icon: 'mdi:chart-line',
    defaults: { w: 40, h: 22, entity: '', hours: 24, fill: true, color: '#ffd166' },
    fields: [['entity', 'entity', 'Entität'], ['hours', 'select', 'Zeitraum', [[6, '6 Stunden'], [24, '24 Stunden'], [72, '3 Tage'], [168, '7 Tage']]], ['fill', 'check', 'Fläche füllen'], ['color', 'color', 'Farbe']],
  },
  bar: {
    label: 'Balken', icon: 'mdi:progress-helper',
    defaults: { w: 30, h: 5, entity: '', min: 0, max: 100, shape: 'bar', color: '#3fe0d0' },
    fields: [['entity', 'entity', 'Entität'], ['min', 'number', 'Kleinster Wert'], ['max', 'number', 'Größter Wert'], ['shape', 'select', 'Form', [['bar', 'Balken'], ['ring', 'Ring']]], ['color', 'color', 'Farbe']],
  },
  list: {
    label: 'Liste', icon: 'mdi:format-list-bulleted',
    defaults: { w: 36, entities: [], size: 2.6 },
    fields: [['entities', 'entities', 'Entitäten'], ['size', 'range', 'Größe', [1.5, 8, 0.1]], ['color', 'color', 'Farbe']],
  },
};

export function createElement(type) {
  return { type, x: 8, y: 12, color: COLORS[0], align: 'left', ...structuredClone(TYPES[type].defaults) };
}

const MISSING = ['unavailable', 'unknown', undefined, null, ''];

// Zustand oder Attribut einer Entitaet als Zahl (oder null) und als Text fuer die Anzeige.
export function readValue(entities, el) {
  const entity = entities?.[el.entity];
  if (!entity) return { number: null, text: el.entity ? '–' : 'Entität wählen', unit: '' };
  const raw = el.attribute ? entity.attributes?.[el.attribute] : entity.state;
  if (MISSING.includes(raw)) return { number: null, text: '–', unit: '' };
  const number = raw !== '' && Number.isFinite(Number(raw)) ? Number(raw) : null;
  const unit = el.attribute ? '' : entity.attributes?.unit_of_measurement || '';
  if (number === null) {
    const text = raw === 'on' ? 'An' : raw === 'off' ? 'Aus' : raw === 'home' ? 'Zuhause' : raw === 'not_home' ? 'Unterwegs' : String(raw);
    return { number, text, unit: '' };
  }
  const decimals = Number(el.decimals ?? 1);
  return { number, text: number.toLocaleString('de-DE', { minimumFractionDigits: decimals, maximumFractionDigits: decimals }), unit };
}

const friendly = (entities, id) => entities?.[id]?.attributes?.friendly_name || id;

function imageUrl(el, ctx) {
  if (el.url) return el.url;
  const entity = ctx.entities?.[el.entity];
  if (!entity) return '';
  const base = ctx.baseUrl || '';
  if (el.entity.startsWith('camera.') && entity.attributes.access_token) {
    // Standbild der Kamera, alle zehn Sekunden neu.
    return `${base}/api/camera_proxy/${el.entity}?token=${entity.attributes.access_token}&t=${Math.floor(Date.now() / 10000)}`;
  }
  const picture = entity.attributes.entity_picture_local || entity.attributes.entity_picture;
  return picture ? (picture.startsWith('http') ? picture : base + picture) : '';
}

const SVG = 'http://www.w3.org/2000/svg';

// Baut den Baustein als Element. Die Rueckgabe traegt update(ctx), das seine Werte auffrischt.
// ctx: { entities, baseUrl, history(entityId, hours) -> Promise<[{t, v}]> }
export function buildElement(el) {
  const node = document.createElement('div');
  node.className = `mc-el mc-${el.type}`;
  const style = node.style;
  style.position = 'absolute';
  style.left = `${el.x}%`;
  style.top = `${el.y}%`;
  if (el.w) style.width = `${el.w}%`;
  if (el.h) style.height = `${el.h}%`;
  style.color = el.color || COLORS[0];
  style.textAlign = el.align || 'left';
  style.lineHeight = '1.1';
  if (el.size) style.fontSize = `calc(var(--u) * ${el.size})`;
  if (el.weight) style.fontWeight = el.weight;
  style.fontVariantNumeric = 'tabular-nums';

  const small = (text) => {
    const label = document.createElement('div');
    label.textContent = text;
    label.style.cssText = 'font-size: calc(var(--u) * 1.8); letter-spacing: .16em; text-transform: uppercase; opacity: .62; font-weight: 400; margin-bottom: calc(var(--u) * .6);';
    return label;
  };

  if (el.type === 'text') {
    node.textContent = el.text;
    node.style.whiteSpace = 'pre-wrap';
    node.update = () => {};
  } else if (el.type === 'value') {
    if (el.label) node.append(small(el.label));
    const value = document.createElement('span');
    const unit = document.createElement('span');
    unit.style.cssText = 'font-size: .45em; opacity: .7; margin-left: .2em;';
    node.append(value, unit);
    node.update = (ctx) => {
      const read = readValue(ctx.entities, el);
      value.textContent = read.text;
      unit.textContent = el.unit !== false ? read.unit : '';
    };
  } else if (el.type === 'clock') {
    node.update = () => {
      const now = new Date();
      node.textContent = el.mode === 'date' ? now.toLocaleDateString('de-DE', { day: 'numeric', month: 'long', year: 'numeric' })
        : el.mode === 'weekday' ? now.toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' })
        : now.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
    };
  } else if (el.type === 'image') {
    style.borderRadius = `calc(var(--u) * ${el.radius ?? 2})`;
    style.overflow = 'hidden';
    style.background = 'rgba(255,255,255,.06)';
    const img = document.createElement('img');
    img.alt = '';
    img.style.cssText = `width: 100%; height: 100%; display: block; object-fit: ${el.fit || 'cover'};`;
    node.append(img);
    node.update = (ctx) => {
      const url = imageUrl(el, ctx);
      img.style.visibility = url ? 'visible' : 'hidden';
      if (url && img.getAttribute('src') !== url) img.src = url;
    };
  } else if (el.type === 'graph') {
    const svg = document.createElementNS(SVG, 'svg');
    svg.setAttribute('viewBox', '0 0 100 40');
    svg.setAttribute('preserveAspectRatio', 'none');
    svg.style.cssText = 'width: 100%; height: 100%; display: block; overflow: visible;';
    const area = document.createElementNS(SVG, 'path');
    const line = document.createElementNS(SVG, 'path');
    area.setAttribute('fill', 'currentColor');
    area.setAttribute('opacity', '.16');
    line.setAttribute('fill', 'none');
    line.setAttribute('stroke', 'currentColor');
    line.setAttribute('stroke-width', '2.5');
    line.setAttribute('stroke-linejoin', 'round');
    line.setAttribute('vector-effect', 'non-scaling-stroke');
    svg.append(area, line);
    node.append(svg);
    let nextFetch = 0;
    node.update = (ctx) => {
      if (!el.entity || !ctx.history || Date.now() < nextFetch) return;
      nextFetch = Date.now() + 300000; // alle fuenf Minuten neu
      ctx.history(el.entity, Number(el.hours) || 24).then((points) => {
        if (!points || points.length < 2) { line.setAttribute('d', ''); area.setAttribute('d', ''); return; }
        const t0 = points[0].t, t1 = points[points.length - 1].t;
        const values = points.map((p) => p.v);
        const min = Math.min(...values), max = Math.max(...values), span = max - min || 1;
        const d = points.map((p, i) => `${i ? 'L' : 'M'}${(((p.t - t0) / (t1 - t0 || 1)) * 100).toFixed(2)},${(38 - ((p.v - min) / span) * 36).toFixed(2)}`).join(' ');
        line.setAttribute('d', d);
        area.setAttribute('d', el.fill !== false ? `${d} L100,40 L0,40 Z` : '');
      }).catch(() => { nextFetch = Date.now() + 30000; });
    };
  } else if (el.type === 'bar') {
    const fraction = (ctx) => {
      const read = readValue(ctx.entities, el);
      const min = Number(el.min) || 0, max = Number(el.max ?? 100);
      return read.number === null ? 0 : Math.max(0, Math.min(1, (read.number - min) / (max - min || 1)));
    };
    if (el.shape === 'ring') {
      const svg = document.createElementNS(SVG, 'svg');
      svg.setAttribute('viewBox', '0 0 100 100');
      svg.style.cssText = 'width: 100%; height: 100%; display: block;';
      const circle = (opacity) => {
        const c = document.createElementNS(SVG, 'circle');
        c.setAttribute('cx', '50'); c.setAttribute('cy', '50'); c.setAttribute('r', '44');
        c.setAttribute('fill', 'none'); c.setAttribute('stroke', 'currentColor'); c.setAttribute('stroke-width', '8');
        c.setAttribute('opacity', opacity); c.setAttribute('transform', 'rotate(-90 50 50)'); c.setAttribute('stroke-linecap', 'round');
        return c;
      };
      const track = circle('.16'), fill = circle('1');
      const length = 2 * Math.PI * 44;
      fill.setAttribute('stroke-dasharray', `${length}`);
      svg.append(track, fill);
      node.append(svg);
      node.update = (ctx) => fill.setAttribute('stroke-dashoffset', `${length * (1 - fraction(ctx))}`);
    } else {
      style.background = 'rgba(255,255,255,.14)';
      style.borderRadius = '999px';
      style.overflow = 'hidden';
      const fill = document.createElement('div');
      fill.style.cssText = 'height: 100%; width: 0; background: currentColor; border-radius: 999px; transition: width 1s;';
      node.append(fill);
      node.update = (ctx) => { fill.style.width = `${fraction(ctx) * 100}%`; };
    }
  } else if (el.type === 'list') {
    node.update = (ctx) => {
      const rows = (el.entities || []).map((id) => {
        const whole = Number.isInteger(Number(ctx.entities?.[id]?.state));
        const read = readValue(ctx.entities, { entity: id, decimals: whole ? 0 : 1 });
        return [friendly(ctx.entities, id), `${read.text}${read.unit ? ' ' + read.unit : ''}`];
      });
      const signature = JSON.stringify(rows);
      if (signature === node.dataset.signature) return;
      node.dataset.signature = signature;
      node.replaceChildren(...(rows.length ? rows : [['Entitäten wählen', '']]).map(([name, value]) => {
        const row = document.createElement('div');
        row.style.cssText = 'display: flex; justify-content: space-between; gap: 1em; padding: .35em 0; border-bottom: 1px solid rgba(238,243,248,.14);';
        const left = document.createElement('span'), right = document.createElement('span');
        left.textContent = name;
        left.style.cssText = 'overflow: hidden; text-overflow: ellipsis; white-space: nowrap; opacity: .8;';
        right.textContent = value;
        right.style.whiteSpace = 'nowrap';
        row.append(left, right);
        return row;
      }));
    };
  }
  return node;
}

// Zeichnet alle Bausteine einer Szene in die Buehne und gibt eine Funktion zum Auffrischen zurueck.
export function renderScene(stage, scene) {
  const nodes = (scene.elements || []).filter((el) => TYPES[el.type]).map((el) => buildElement(el));
  stage.replaceChildren(...nodes);
  return (ctx) => { for (const node of nodes) node.update(ctx); };
}
