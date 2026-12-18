import { weatherIcon } from '../icons.js';

// Wettervorhersage: Temperaturkurve der naechsten 24 Stunden mit Niederschlag, darunter
// die naechsten Tage. Der Himmel der ersten Szene laeuft abgedunkelt als Hintergrund weiter.

const W = 1000, H = 300, TOP = 40, BOTTOM = 210;

// Glatte Kurve durch die Punkte (Catmull-Rom als Bezier).
function smoothPath(points) {
  let d = `M${points[0][0]},${points[0][1]}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[Math.max(0, i - 1)], p1 = points[i], p2 = points[i + 1], p3 = points[Math.min(points.length - 1, i + 2)];
    d += ` C${p1[0] + (p2[0] - p0[0]) / 6},${p1[1] + (p2[1] - p0[1]) / 6} ${p2[0] - (p3[0] - p1[0]) / 6},${p2[1] - (p3[1] - p1[1]) / 6} ${p2[0]},${p2[1]}`;
  }
  return d;
}

export class ForecastScene {
  constructor(renderer, sky) {
    this.title = 'Vorhersage';
    this.sky = sky;
    this.hud = document.getElementById('hud-forecast');
    this.el = Object.fromEntries(['now', 'sub', 'chart', 'hours', 'days'].map((k) => [k, document.getElementById('f-' + k)]));
    this.signature = '';
    this.hudTimer = 0;
  }

  isRelevant(state) { return state.forecast.hourly.length > 1 || state.forecast.daily.length > 0; }
  enter() { this.sky.dim = 0.55; }
  leave() { this.sky.dim = 0; }
  resize() {}

  update(dt, t, state) {
    this.sky.update(dt, t, state);
    this.hudTimer -= dt;
    if (this.hudTimer > 0) return;
    this.hudTimer = 2;

    this.el.now.textContent = `${Math.round(state.weather.temperature)}°`;
    this.el.sub.textContent = state.weather.label;

    const hourly = state.forecast.hourly.slice(0, 24);
    const daily = state.forecast.daily.slice(0, 7);
    const signature = JSON.stringify([hourly.map((h) => [h.temperature, h.precipitation]), daily.map((d) => [d.temperature, d.condition])]);
    if (signature === this.signature) return;
    this.signature = signature;

    if (hourly.length > 1) {
      const temps = hourly.map((h) => h.temperature);
      const min = Math.min(...temps), max = Math.max(...temps), span = Math.max(1, max - min);
      const x = (i) => (i / (hourly.length - 1)) * W;
      const y = (temp) => BOTTOM - ((temp - min) / span) * (BOTTOM - TOP);
      const points = hourly.map((h, i) => [x(i), y(h.temperature)]);
      const line = smoothPath(points);
      const maxRain = Math.max(1, ...hourly.map((h) => h.precipitation));
      const barWidth = (W / hourly.length) * 0.5;
      const rain = hourly.map((h, i) => {
        const height = (h.precipitation / maxRain) * 60;
        return height > 0.5 ? `<rect x="${x(i) - barWidth / 2}" y="${H - height}" width="${barWidth}" height="${height}" rx="3" fill="#5db4ff" opacity=".75"/>` : '';
      }).join('');
      const labels = points.map(([px, py], i) => (i % 3 === 0
        ? `<circle cx="${px}" cy="${py}" r="5" fill="#fff"/><text x="${px}" y="${py - 16}" text-anchor="middle" font-size="22" fill="#fff" style="font-weight:300">${Math.round(hourly[i].temperature)}°</text>`
        : '')).join('');
      this.el.chart.innerHTML = `
        <defs>
          <linearGradient id="f-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffd166" stop-opacity=".38"/><stop offset="1" stop-color="#ffd166" stop-opacity="0"/></linearGradient>
          <linearGradient id="f-line" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#ffd166"/><stop offset="1" stop-color="#ff8f6b"/></linearGradient>
          <filter id="f-glow" x="-5%" y="-40%" width="110%" height="180%"><feGaussianBlur stdDeviation="6"/></filter>
        </defs>
        ${rain}
        <path d="${line} L${W},${BOTTOM + 30} L0,${BOTTOM + 30} Z" fill="url(#f-fill)"/>
        <path d="${line}" fill="none" stroke="url(#f-line)" stroke-width="8" opacity=".55" filter="url(#f-glow)" vector-effect="non-scaling-stroke"/>
        <path d="${line}" fill="none" stroke="url(#f-line)" stroke-width="3.5" stroke-linecap="round" vector-effect="non-scaling-stroke"/>
        ${labels}`;
      this.el.hours.innerHTML = hourly.map((h, i) => (i % 3 === 0
        ? `<span style="left:${(i / (hourly.length - 1)) * 100}%">${h.time.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}</span>`
        : '')).join('');
    } else {
      this.el.chart.innerHTML = '';
      this.el.hours.innerHTML = '';
    }

    this.el.days.innerHTML = daily.map((d) => `
      <div class="day">
        <div class="wd">${d.time.toLocaleDateString('de-DE', { weekday: 'short' })}</div>
        ${weatherIcon(d.condition)}
        <div class="hi">${Math.round(d.temperature)}°</div>
        <div class="lo">${d.low != null ? Math.round(d.low) + '°' : ''}</div>
        <div class="pr">${d.precipitation > 0.05 ? d.precipitation.toLocaleString('de-DE', { maximumFractionDigits: 1 }) + ' mm' : ''}</div>
      </div>`).join('');
  }

  render() { this.sky.render(); }
}
