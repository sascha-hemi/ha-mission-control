// Einfache Wettersymbole als SVG, gezeichnet statt geladen, damit das Dashboard
// ohne Schriften oder Bilder aus dem Netz auskommt.

const CLOUD = '<path d="M17 38a9 9 0 0 1 1-18 12 12 0 0 1 23 2 8 8 0 0 1 0 16z" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linejoin="round"/>';
const SUN = (cx, cy, r) => {
  let rays = '';
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    rays += `<line x1="${cx + Math.cos(a) * (r + 4)}" y1="${cy + Math.sin(a) * (r + 4)}" x2="${cx + Math.cos(a) * (r + 9)}" y2="${cy + Math.sin(a) * (r + 9)}"/>`;
  }
  return `<g stroke="#ffd166" stroke-width="2.6" stroke-linecap="round" fill="none"><circle cx="${cx}" cy="${cy}" r="${r}"/>${rays}</g>`;
};
const drops = (color, dash) => `<g stroke="${color}" stroke-width="2.6" stroke-linecap="round" ${dash}><line x1="20" y1="44" x2="17" y2="52"/><line x1="29" y1="44" x2="26" y2="52"/><line x1="38" y1="44" x2="35" y2="52"/></g>`;

const ICONS = {
  sunny: SUN(30, 30, 11),
  'clear-night': '<path d="M38 36a15 15 0 0 1-15-22 16 16 0 1 0 15 22z" fill="none" stroke="#cfe0ff" stroke-width="2.6" stroke-linejoin="round"/>',
  partlycloudy: `<g transform="translate(8 -8) scale(.8)">${SUN(30, 30, 10)}</g><g transform="translate(-2 6)">${CLOUD}</g>`,
  cloudy: CLOUD,
  fog: `${CLOUD}<g stroke="currentColor" stroke-width="2.6" stroke-linecap="round" opacity=".7"><line x1="14" y1="46" x2="46" y2="46"/><line x1="18" y1="53" x2="42" y2="53"/></g>`,
  rainy: `${CLOUD}${drops('#7cc4ff', '')}`,
  pouring: `${CLOUD}${drops('#7cc4ff', '')}<line x1="24.5" y1="47" x2="22" y2="55" stroke="#7cc4ff" stroke-width="2.6" stroke-linecap="round"/>`,
  snowy: `${CLOUD}<g fill="#e8f4ff"><circle cx="19" cy="47" r="2.2"/><circle cx="29" cy="51" r="2.2"/><circle cx="39" cy="47" r="2.2"/></g>`,
  'snowy-rainy': `${CLOUD}<g fill="#e8f4ff"><circle cx="19" cy="48" r="2.2"/><circle cx="39" cy="48" r="2.2"/></g><line x1="30" y1="44" x2="27" y2="52" stroke="#7cc4ff" stroke-width="2.6" stroke-linecap="round"/>`,
  hail: `${CLOUD}<g fill="#bfe3ff"><circle cx="19" cy="47" r="2.6"/><circle cx="29" cy="52" r="2.6"/><circle cx="39" cy="47" r="2.6"/></g>`,
  lightning: `${CLOUD}<path d="M31 41l-7 10h6l-3 8 9-12h-6l3-6z" fill="#ffd166"/>`,
  'lightning-rainy': `${CLOUD}<path d="M31 41l-7 10h6l-3 8 9-12h-6l3-6z" fill="#ffd166"/><line x1="18" y1="44" x2="15" y2="52" stroke="#7cc4ff" stroke-width="2.6" stroke-linecap="round"/>`,
  windy: '<g stroke="currentColor" stroke-width="2.6" stroke-linecap="round" fill="none"><path d="M10 24h26a6 6 0 1 0-6-6"/><path d="M10 34h36a6 6 0 1 1-6 6"/><line x1="10" y1="44" x2="26" y2="44"/></g>',
};
ICONS['windy-variant'] = ICONS.windy;
ICONS.exceptional = ICONS.lightning;

export function weatherIcon(condition) {
  return `<svg viewBox="0 0 60 60" xmlns="http://www.w3.org/2000/svg">${ICONS[condition] || ICONS.cloudy}</svg>`;
}
