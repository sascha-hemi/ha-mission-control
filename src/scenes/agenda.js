import { Backdrop } from './backdrop.js';
import { daysLabel } from '../ha.js';

// Kalender und Muell: grosse Tagesanzeige, Termine der naechsten Tage, Abfuhrtermine.

const escapeHtml = (text) => String(text).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export class AgendaScene {
  constructor(renderer) {
    this.title = 'Kalender';
    this.backdrop = new Backdrop(renderer, 0x3b2a78, 0x0f5c7a);
    this.hud = document.getElementById('hud-agenda');
    this.el = Object.fromEntries(['num', 'wd', 'mo', 'events', 'waste'].map((k) => [k, document.getElementById('a-' + k)]));
    this.hudTimer = 0;
  }

  isRelevant(state) { return state.agenda.events.length > 0 || state.agenda.waste.length > 0; }
  resize() { this.backdrop.resize(); }

  update(dt, t, state) {
    this.t = t;
    this.hudTimer -= dt;
    if (this.hudTimer > 0) return;
    this.hudTimer = 1;

    const now = new Date();
    this.el.num.textContent = now.getDate();
    this.el.wd.textContent = now.toLocaleDateString('de-DE', { weekday: 'long' });
    this.el.mo.textContent = now.toLocaleDateString('de-DE', { month: 'long', year: 'numeric' });

    const midnight = new Date(now);
    midnight.setHours(0, 0, 0, 0);
    const dayOf = (date) => Math.floor((date - midnight) / 86400000);
    const groupName = (days, date) => (days <= 0 ? 'Heute' : days === 1 ? 'Morgen' : date.toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' }));

    let html = '', lastGroup = null;
    for (const ev of state.agenda.events.filter((e) => e.end > now).slice(0, 8)) {
      const days = Math.max(0, dayOf(ev.start));
      if (days !== lastGroup) {
        html += `<div class="grp">${groupName(days, ev.start)}</div>`;
        lastGroup = days;
      }
      const time = ev.allDay ? 'ganztägig' : ev.start.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
      html += `<div class="ev"><div class="tm">${time}</div><div class="tt">${escapeHtml(ev.title)}</div></div>`;
    }
    this.el.events.innerHTML = html || '<div class="grp">Keine Termine in den nächsten Tagen</div>';

    this.el.waste.innerHTML = state.agenda.waste.length
      ? '<div class="h" style="margin-bottom:1.6vh">Müllabfuhr</div>' + state.agenda.waste.slice(0, 6).map((w) => `
        <div class="w ${w.days <= 1 ? 'soon' : ''}"><div class="ty">${escapeHtml(w.type)}</div><div class="dy">${daysLabel(w.days)}</div></div>`).join('')
      : '';
  }

  render() { this.backdrop.render(this.t || 0); }
}
