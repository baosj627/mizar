import { solid, utility, palette, path, rect, circle, line, highlight } from './primitives.mjs';

const white = '#FFFFFF';
const c = palette.coral, v = palette.violet, a = palette.amber, b = palette.blue;
const cubeFaces = path('M14.4 3.4a3.5 3.5 0 0 1 3.2 0l10 5.7L16 16 4.4 9.1Z', 'url(#light)')
  + path('M4.4 9.1 16 16v13a3.4 3.4 0 0 1-1.6-.4l-9-5.2A3.4 3.4 0 0 1 3.7 20.5v-9a3.3 3.3 0 0 1 .7-2.4Z')
  + path('M27.6 9.1a3.3 3.3 0 0 1 .7 2.4v9a3.4 3.4 0 0 1-1.7 2.9l-9 5.2a3.4 3.4 0 0 1-1.6.4V16Z', 'url(#side)')
  + highlight('m5.2 9.8 9.2 5.3q1.6.9 3.2 0l9.2-5.3');
const starShape = 'M14.2 4.3c.7-1.5 2.9-1.5 3.6 0l3 6.1 6.7 1c1.7.2 2.4 2.3 1.1 3.5l-4.8 4.7 1.1 6.7c.3 1.7-1.5 3-3 2.2L16 25.3l-6 3.2c-1.5.8-3.3-.5-3-2.2l1.1-6.7-4.8-4.7c-1.3-1.2-.6-3.3 1.1-3.5l6.7-1Z';
const homeShape = 'M14.3 3.8a2.6 2.6 0 0 1 3.4 0l10 8.4a3.3 3.3 0 0 1 1.2 2.6v10.8a3 3 0 0 1-3 3h-6.2v-7.1a2 2 0 0 0-2-2h-3.4a2 2 0 0 0-2 2v7.1H6.1a3 3 0 0 1-3-3V14.8a3.3 3.3 0 0 1 1.2-2.6Z';
const avatar = circle(16, 9.2, 5.8) + path('M4.3 26.3a11.7 11.7 0 0 1 23.4 0c0 1.5-1.2 2.7-2.7 2.7H7c-1.5 0-2.7-1.2-2.7-2.7Z', 'url(#side)');
const grid = rect(3, 3, 11.5, 11.5, 3.6) + rect(17.5, 3, 11.5, 11.5, 3.6, 'url(#light)')
  + rect(3, 17.5, 11.5, 11.5, 3.6, 'url(#light)') + rect(17.5, 17.5, 11.5, 11.5, 3.6, 'url(#side)');

export const catalogIcons = {
  cube: solid('coral', cubeFaces),
  home: solid('coral', path(homeShape) + highlight('m6 12.5 9-7.3q1-.8 2 0l9 7.3')),
  grid: solid('coral', grid),
  user: solid('coral', avatar),
  star: solid('amber', path(starShape) + highlight('m5 13 7-1.1 3.7-7.4')),
  code: solid('violet', rect(3, 4, 26, 25, 5) + rect(3, 4, 26, 6, 5, 'url(#light)')
    + rect(3, 7, 26, 3, 0, 'url(#light)') + line('m9.5 15 4 4-4 4M18 23h5', white, 2.7) + highlight('M8 5h15')),
  window: solid('blue', path('M13.5 22h5l.8 5h-6.6Z', 'url(#side)') + rect(9, 27, 14, 2.5, 1.25)
    + rect(2, 4, 28, 20, 4) + rect(4, 6, 24, 15, 2.5, 'url(#face)')
    + path('M2 21h28v.3a2.7 2.7 0 0 1-2.7 2.7H4.7A2.7 2.7 0 0 1 2 21.3Z', 'url(#side)') + highlight('M6 6h19')),
  navigation: solid('blue', path('m26.5 3.2-22.2 8c-2.1.8-2.1 3.7.1 4.4l8.9 2.7 2.9 9.2c.7 2 3.6 2 4.3 0l8.3-21.7c.7-1.9-.4-3.5-2.3-2.6Z')
    + path('m13.3 18.3 15-14.4-8.2 22.8c-.7 2.3-3.1 2.7-3.9.8L13.3 18.3Z', 'url(#side)') + highlight('M5 12.8 25.7 5')),
  storage: solid('amber', path('M4 8h24v17c0 6-24 6-24 0Z')
    + '<ellipse cx="16" cy="8" rx="12" ry="5" fill="url(#light)"/>'
    + line('M4.7 15c4.4 4.8 18.2 4.8 22.6 0M4.7 22c4.4 4.8 18.2 4.8 22.6 0', a.pale, 1.7)
    + highlight('M5 8c1 5.6 20.9 5.6 22 0')),
  overlay: solid('violet', path('M14 4h5c6 0 10 4.2 10 10v1c0 6-4 10-10 10h-7l-5.4 4c-1.1.8-2.6 0-2.4-1.4L5 21.4A12 12 0 0 1 3 15V14C3 8.2 7 4 14 4Z')
    + [9, 16, 23].map(x => circle(x, 15, 1.9, v.pale)).join('') + highlight('M7 9c1.4-2.2 4-3 7-3')),
  plugin: solid('green', path('M6 10h6V8a4 4 0 1 1 8 0v2h4a3 3 0 0 1 3 3v5h1a3 3 0 1 1 0 6h-1v5H19v-2a4 4 0 1 0-8 0v2H6a3 3 0 0 1-3-3V13a3 3 0 0 1 3-3Z')
    + highlight('M5 24V14a2 2 0 0 1 2-2h6')),
  request: solid('coral', '<g transform="translate(3.2 3.2) scale(.8)">' + line('M19 13.2 21.4 11a5.1 5.1 0 0 0-7.2-7.2l-5.7 5.7a5.1 5.1 0 0 0 0 7.2', 'url(#light)', 5.5)
    + line('M13 18.8 10.6 21a5.1 5.1 0 0 0 7.2 7.2l5.7-5.7a5.1 5.1 0 0 0 0-7.2', 'url(#face)', 5.5)
    + line('m12.2 19.8 7.6-7.6', c.dark, 4.2) + highlight('m10.3 9.5 5.3-5.3') + '</g>'),
  history: solid('violet', circle(16, 16, 12) + path('M4.3 5v8h8Z', v.light)
    + line('M16 8.5V16l5 3', white, 2.2) + highlight('M8.5 8a10.9 10.9 0 0 1 16 1')),
  // Utility geometry has one fixed optical centre across operating systems.
  search: utility('<circle cx="10.5" cy="10.5" r="6.3"/><path d="m15.3 15.3 4.9 4.9"/>'),
  info: utility('<circle cx="12" cy="12" r="8.3"/><circle cx="12" cy="8" r=".9" fill="#858B95" stroke="none"/><path d="M12 11.5v5"/>'),
  back: utility('<path d="m10.5 5-7 7 7 7M4 12h16"/>', '#242629'),
  chevron: utility('<path d="m9 6 6 6-6 6"/>'),
  refresh: utility('<path d="M20 4v5h-5M4 20v-5h5M19.5 8.5A8 8 0 0 0 6 5M4.5 15.5A8 8 0 0 0 18 19"/>', c.anchor),
  trash: utility('<path d="M5.5 7.5 6.3 19A2 2 0 0 0 8.3 21h7.4a2 2 0 0 0 2-2l.8-11.5M3.5 5h17M9 5V3h6v2M10 9v8M14 9v8"/>'),
  check: solid('green', circle(16, 16, 12) + line('m10 16 4 4 8-8', white, 2.6) + highlight('M8.8 8.5a10.4 10.4 0 0 1 11.7-1.7')),
  empty: solid('neutral', rect(7, 3, 18, 24, 3, 'url(#light)', 'transform="rotate(7 16 16)"')
    + path('M6 10h12l7 7v11H6a3 3 0 0 1-3-3V13a3 3 0 0 1 3-3Z')
    + path('M18 10v4a3 3 0 0 0 3 3h4Z', '#F8FAFC') + line('M8 18h7M8 22h10', '#F5F7FC', 1.7)),
  sparkle: solid('coral', path('M14.3 4.2c.5-1.8 2.9-1.8 3.4 0l2.6 8 7.5 2.1c1.9.5 1.9 2.9 0 3.4l-7.5 2.1-2.6 8c-.5 1.8-2.9 1.8-3.4 0l-2.6-8-7.5-2.1c-1.9-.5-1.9-2.9 0-3.4l7.5-2.1Z')
    + highlight('m15.7 5.4-2.6 8-7.7 2.2')),
  button: solid('coral', rect(3, 6, 26, 17, 6) + line('M8 12h11', c.pale, 2)
    + path('m18.4 16.8 9 5.1c.8.5.6 1.6-.3 1.8l-3.5.8-1.3 4c-.3.9-1.5.9-1.8-.1L17 18c-.3-.9.6-1.7 1.4-1.2Z', v.dark) + highlight('M8 8h13')),
  list: solid('blue', rect(4, 3, 24, 26, 4)
    + [9, 16, 23].map(y => circle(9, y, 1.4, b.pale) + line(`M14 ${y}h9`, white, 2)).join('') + highlight('M8 5h15')),
  input: solid('violet', rect(3, 6, 26, 20, 4) + rect(6, 10, 20, 12, 2.5, '#F8F3FF')
    + line('M9 16h6', v.light, 2.5) + line('M21 9v14M19 9h4M19 23h4', v.dark, 1.7) + highlight('M7 8h10')),
  calendar: solid('coral', rect(3, 5, 26, 24, 4, 'url(#light)') + path('M7 5h18a4 4 0 0 1 4 4v5H3V9a4 4 0 0 1 4-4Z')
    + rect(8, 2, 3.4, 9, 1.7, 'url(#side)') + rect(20.6, 2, 3.4, 9, 1.7, 'url(#side)')
    + [9, 16, 23].map(x => rect(x - 1.7, 17, 3.4, 3.4, .9, c.main) + rect(x - 1.7, 23, 3.4, 3.4, .9, c.dark)).join('')),
  sliders: solid('violet', [7, 16, 25].map(y => rect(3, y - 1.7, 26, 3.4, 1.7, 'url(#light)')).join('')
    + circle(21, 7, 4.5) + circle(10, 16, 4.5) + circle(19, 25, 4.5)
    + highlight('M19 4.2a3.4 3.4 0 0 1 3.7 0M8 13.2a3.4 3.4 0 0 1 3.7 0M17 22.2a3.4 3.4 0 0 1 3.7 0')),
  tabs: solid('blue', rect(3, 7, 26, 22, 4, 'url(#light)') + rect(3, 3, 12, 10, 3)
    + rect(17, 4, 12, 7, 3, b.pale) + rect(3, 10, 26, 19, 4) + line('M8 16h10M8 22h16', white, 2)),
  layers: solid('violet', path('m4 20 10-5.5a4 4 0 0 1 4 0L28 20a1.4 1.4 0 0 1 0 2.5L18 28a4 4 0 0 1-4 0L4 22.5A1.4 1.4 0 0 1 4 20Z', 'url(#side)')
    + path('m4 13.8 10-5.5a4 4 0 0 1 4 0l10 5.5a1.4 1.4 0 0 1 0 2.5l-10 5.5a4 4 0 0 1-4 0L4 16.3a1.4 1.4 0 0 1 0-2.5Z')
    + path('m4 7.6 10-5.5a4 4 0 0 1 4 0l10 5.5a1.4 1.4 0 0 1 0 2.5l-10 5.5a4 4 0 0 1-4 0L4 10.1a1.4 1.4 0 0 1 0-2.5Z', 'url(#light)') + highlight('m6 10.5 9 4.6q1 .5 2 0l9-4.6')),
  progress: solid('green', circle(16, 16, 12, 'none', 'stroke="#D6F8EC" stroke-width="4"')
    + line('M16 4a12 12 0 1 1-12 12', 'url(#face)', 4) + line('m10.5 16 3.7 3.7 7.3-7.4', palette.green.dark, 2.4)),
  gesture: solid('coral', path('M12 15V8a2.2 2.2 0 0 1 4.4 0v6l3.3-1.4a4 4 0 0 1 5.6 3.3l.5 7.1A5.5 5.5 0 0 1 20.3 29h-6a5.5 5.5 0 0 1-4.4-2.2l-5-6.4a2.3 2.3 0 0 1 3.4-3L12 20Z')
    + line('M8.5 6.3a6.5 6.5 0 0 1 11.5 0', v.light, 2) + highlight('M13.5 9v10')),
  picker: solid('violet', rect(4, 3, 24, 26, 4, 'url(#light)') + line('M10 8h12M10 25h12', v.light, 2)
    + rect(3, 12, 26, 9, 3) + line('m7 16.5 2 2 4-4M17 16.5h7', white, 1.7)),
  sheet: solid('coral', rect(4, 3, 24, 26, 4, 'url(#light)') + rect(3, 12, 26, 17, 4)
    + rect(12, 14, 8, 1.8, .9, c.pale) + line('M9 21h14M9 25h9', white, 1.6)),
  skeleton: solid('blue', rect(3, 3, 26, 26, 4, 'url(#light)') + rect(6, 7, 8, 8, 2)
    + rect(17, 7, 9, 2.7, 1.35, b.main) + rect(17, 12.3, 6, 2.7, 1.35, b.light)
    + rect(6, 19, 20, 2.7, 1.35, b.main) + rect(6, 24, 13, 2.7, 1.35, b.light)),
  scroll: solid('green', rect(4, 3, 20, 26, 4, 'url(#light)') + line('M8 9h11M8 15h8M8 21h7', palette.green.main, 2.3)
    + line('M27 8v16m-3-13 3-3 3 3m-6 10 3 3 3-3', palette.green.dark, 1.9)),
  swiper: solid('blue', rect(1, 9, 9, 14, 3, 'url(#light)') + rect(22, 9, 9, 14, 3, 'url(#light)')
    + rect(7, 5, 18, 20, 4) + path('m12 19 4-7 4 7Z', b.pale)
    + circle(12, 29, 1.2, b.light) + rect(15, 27.8, 5, 2.4, 1.2, b.dark) + circle(23, 29, 1.2, b.light)),
};

export const tabIcons = {
  home: { outline: utility('<path d="m10.9 3.5-7 5.7a2 2 0 0 0-.7 1.6V19a1.8 1.8 0 0 0 1.8 1.8h4.2v-5.2a1.2 1.2 0 0 1 1.2-1.2h3.2a1.2 1.2 0 0 1 1.2 1.2v5.2H19a1.8 1.8 0 0 0 1.8-1.8v-8.2a2 2 0 0 0-.7-1.6l-7-5.7a1.7 1.7 0 0 0-2.2 0Z"/>', '#757A83'), active: catalogIcons.home },
  cube: { outline: utility('<path d="m10.5 3.4-6 3.5A2.6 2.6 0 0 0 3.2 9v6.9A2.6 2.6 0 0 0 4.5 18l6 3.5a3 3 0 0 0 3 0l6-3.5a2.6 2.6 0 0 0 1.3-2.1V9a2.6 2.6 0 0 0-1.3-2.1l-6-3.5a3 3 0 0 0-3 0ZM4 7.5l8 4.6 8-4.6M12 12.1v9.8"/>', '#757A83'), active: catalogIcons.cube },
  grid: { outline: utility('<rect x="3.2" y="3.2" width="6.5" height="6.5" rx="1.9"/><rect x="14.3" y="3.2" width="6.5" height="6.5" rx="1.9"/><rect x="3.2" y="14.3" width="6.5" height="6.5" rx="1.9"/><rect x="14.3" y="14.3" width="6.5" height="6.5" rx="1.9"/>', '#757A83'), active: solid('coral', rect(3, 3, 11.5, 11.5, 3.6) + rect(17.5, 3, 11.5, 11.5, 3.6) + rect(3, 17.5, 11.5, 11.5, 3.6) + rect(17.5, 17.5, 11.5, 11.5, 3.6)) },
  user: { outline: utility('<circle cx="12" cy="7.2" r="4.2"/><path d="M4 20.7a8 8 0 0 1 16 0H4Z"/>', '#757A83'), active: catalogIcons.user },
};
