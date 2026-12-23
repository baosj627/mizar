// Mizar Prism: a shared 32-unit grid, solid silhouettes and softly lit faces.
// No raster filters: the editable originals stay crisp at 24–32 CSS pixels.
export const palette = {
  coral: { anchor: '#FF655C', light: '#FFA799', main: '#FF7468', dark: '#F04B50', pale: '#FFE3DE' },
  blue: { anchor: '#348BEE', light: '#7ACFFF', main: '#49ACFA', dark: '#2579E8', pale: '#D6EFFF' },
  violet: { anchor: '#9060DF', light: '#CEA0FF', main: '#A372F1', dark: '#7444D4', pale: '#ECDEFF' },
  amber: { anchor: '#EAA12C', light: '#FFDC89', main: '#FFBF53', dark: '#F29C29', pale: '#FFF0C6' },
  green: { anchor: '#35A979', light: '#80E8CA', main: '#44C6A0', dark: '#229A79', pale: '#D6F8EC' },
  neutral: { anchor: '#858B95', light: '#E5E9F1', main: '#BBC4D4', dark: '#909CB1', pale: '#F2F4F8' },
};
export const path = (d, fill = 'url(#face)', extra = '') => `<path d="${d}" fill="${fill}" ${extra}/>`;
export const rect = (x, y, w, h, r = 3, fill = 'url(#face)', extra = '') => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}" ${extra}/>`;
export const circle = (x, y, r, fill = 'url(#face)', extra = '') => `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}" ${extra}/>`;
export const line = (d, color = '#FFFFFF', width = 2, extra = '') => `<path d="${d}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round" ${extra}/>`;
export const gradient = (id, from, to) => `<linearGradient id="${id}" x1="0" y1="0" x2=".65" y2="1"><stop stop-color="${from}"/><stop offset="1" stop-color="${to}"/></linearGradient>`;
export const solid = (tone, shapes, extraDefs = '') => {
  const t = palette[tone];
  return { color: t.anchor, viewBox: 32, paths: `<g stroke="none">${shapes}</g>`, defs: gradient('face', t.light, t.dark) + gradient('side', t.main, t.dark) + gradient('light', t.pale, t.light) + extraDefs };
};
export const utility = (paths, color = '#858B95') => ({ color, viewBox: 24, strokeWidth: 1.8, paths });
export const highlight = d => line(d, '#FFFFFF', .9, 'opacity=".48"');
