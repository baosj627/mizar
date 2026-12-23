import { solid, palette, path, rect, circle, line, highlight } from './primitives.mjs';

// Mizar Prism component metaphors, drawn on the same optical 32-unit grid.
// Distinct silhouettes carry the meaning; category colors are only secondary.
const white = '#FFFFFF', c = palette.coral, b = palette.blue, v = palette.violet, a = palette.amber, g = palette.green;
const panel = (fill = 'url(#face)') => rect(3, 4, 26, 24, 4.5, fill);
const pencil = (x, y) => `<g transform="translate(${x} ${y})">${path('m1 10 8-8a2 2 0 0 1 3 3l-8 8-5 1Z', 'url(#side)')}${line('m8 3 3 3', white, 1.2)}</g>`;
const avatar = (x, y) => circle(x, y, 3, white) + path(`M${x - 4.5} ${y + 8}a4.5 4.5 0 0 1 9 0Z`, white);
const ticket = (x, y, fill = 'url(#face)') => `<g transform="translate(${x} ${y})">${path('M3 0h18a3 3 0 0 1 3 3v3a3 3 0 0 0 0 6v3a3 3 0 0 1-3 3H3a3 3 0 0 1-3-3v-3a3 3 0 0 0 0-6V3a3 3 0 0 1 3-3Z', fill)}</g>`;

export const componentDetailIcons = {
  'ui-form-controls': solid('violet', panel('url(#light)') + rect(6, 7, 20, 7, 2.5) + circle(11, 10.5, 1.6, white) + line('m12.3 11.8 2 2', white, 1.2)
    + circle(9, 21, 3.5) + circle(9, 21, 1.6, white) + rect(15, 18, 11, 6, 2) + line('M18 21h5', white, 1.8)),
  'ui-date-picker': solid('blue', rect(4, 5, 23, 24, 4, 'url(#light)') + rect(4, 5, 23, 7, 3) + line('M10 3v6M21 3v6', b.dark, 2.5)
    + line('M9 17h5M9 23h5', b.light, 2) + circle(23, 23, 7, 'url(#side)') + line('m19.5 23 2.5 2.5 4-5', white, 1.9)),
  'ui-dropdown': solid('blue', path('M5 4h22a2 2 0 0 1 1.5 3.3L20 17v9a2 2 0 0 1-3 1.8l-4-2.2V17L3.5 7.3A2 2 0 0 1 5 4Z')
    + highlight('M7 6h17') + line('m12 10 4 4 4-4', white, 2)),
  'ui-toast': solid('coral', rect(2.5, 8, 27, 17, 8.5) + circle(10, 16.5, 4, 'url(#light)') + line('m8 16.5 1.4 1.5 2.5-3', c.dark, 1.5)
    + line('M17 14h7M17 19h4', white, 1.9) + highlight('M18 10h4')),
  'ui-loading-toast': solid('violet', rect(3, 6, 26, 21, 6) + circle(16, 14, 4.7, 'none', `stroke="${v.light}" stroke-width="2.4"`)
    + line('M16 9.3a4.7 4.7 0 0 1 4.7 4.7', white, 2.4) + line('M10 22h12', white, 1.7)),
  'ui-confirm-dialog': solid('coral', panel('url(#light)') + circle(16, 12, 4.5) + line('m14 12 1.4 1.4 2.7-3', white, 1.5)
    + rect(6, 20, 9, 4.5, 2, '#FFFFFF') + rect(17, 20, 9, 4.5, 2, 'url(#side)')),
  'ui-action-menu': solid('coral', rect(5, 2, 22, 28, 5, 'url(#light)') + rect(3, 9, 26, 21, 5)
    + [14, 20, 26].map(y => circle(9, y, 1.3, white) + line(`M14 ${y}h9`, white, 1.8)).join('')),
  'ui-notice': solid('coral', path('M4 13h5l13-8v23L9 20H4a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2Z') + path('m8 20 3 9h5l-4-9Z', 'url(#side)')
    + line('M26 10l3-2M26 16h4M26 22l3 2', c.dark, 1.9) + highlight('m11 14 8-5')),
  'ui-fab': solid('coral', rect(7, 26, 18, 3, 1.5, 'url(#light)') + circle(16, 14, 11) + line('M16 8v12M10 14h12', white, 2.8) + highlight('M8.5 9a9 9 0 0 1 7.5-4')),
  'ui-multi-check': solid('green', rect(3, 4, 11, 11, 3) + rect(3, 18, 11, 11, 3, 'url(#side)') + line('m6 9 2 2 3-4m-5 16 2 2 3-4', white, 1.8)
    + line('M19 9h9M19 23h9', g.main, 2.7)),
  'ui-steps': solid('green', rect(5, 15, 22, 3, 1.5, 'url(#light)') + circle(6, 16.5, 4) + circle(16, 16.5, 4, 'url(#side)') + circle(26, 16.5, 4, 'url(#light)')
    + line('m4.5 16.5 1 1 2-2', white, 1.3) + rect(3, 24, 6, 2, 1, g.light) + rect(13, 24, 6, 2, 1, g.light) + rect(23, 24, 6, 2, 1, g.light)),
  'ui-collapse': solid('amber', panel('url(#light)') + rect(3, 4, 26, 8, 4.5) + rect(3, 8, 26, 4, 0) + line('M8 8h10m4-2 2 2-2 2', white, 1.7)
    + line('M8 17h11M8 22h7m14-5-2 2-2-2', a.dark, 1.8)),
  'ui-pagination': solid('blue', rect(10, 10, 12, 13, 3) + rect(14.5, 13, 3, 7, 1, white) + line('m6 12-4 4 4 4m20-8 4 4-4 4', b.main, 2.4)
    + circle(12, 27, 1, b.light) + circle(16, 27, 1.3, b.dark) + circle(20, 27, 1, b.light)),
  'ui-linear-progress': solid('green', rect(2, 12, 28, 9, 4.5, 'url(#light)') + rect(2, 12, 18, 9, 4.5) + line('M7 16.5h8', white, 1.7)
    + rect(4, 25, 7, 2, 1, g.light) + rect(23, 25, 5, 2, 1, g.main)),
  'ui-offline': solid('amber', line('M4 10a19 19 0 0 1 23 1M8 16a12 12 0 0 1 16 1', 'url(#face)', 4)
    + circle(16, 24, 2.5, 'url(#side)') + line('M5 4 28 28', a.dark, 3) + line('M5 3 28 27', white, 1)),
  'ui-transition': solid('violet', rect(3, 8, 10, 18, 3, 'url(#light)') + rect(19, 4, 10, 18, 3) + line('M8 3h16m-4-2 4 2-4 2M24 29H8m4-2-4 2 4 2', v.main, 1.8)),
  'ui-layout': solid('violet', rect(3, 4, 26, 24, 4, 'url(#light)') + rect(6, 7, 20, 4, 1.5) + rect(6, 14, 7, 11, 2, 'url(#side)') + rect(16, 14, 10, 5, 2)
    + rect(16, 22, 10, 3, 1.5, 'url(#side)')),
  'ui-swipe-actions': solid('coral', rect(2, 7, 28, 20, 4, 'url(#light)') + rect(2, 7, 19, 20, 4) + line('M7 12h8M7 17h5', white, 1.8)
    + line('M22 19h6m-3-3 3 3-3 3', c.dark, 1.7)),
  'ui-space': solid('coral', rect(3, 5, 8, 22, 3) + rect(21, 5, 8, 22, 3, 'url(#side)') + line('M14 10h4m-3-2-2 2 2 2m2-4 2 2-2 2M14 22h4', c.main, 1.4)),
  'ui-style': solid('coral', path('M5 4h22v12H5a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3Z') + rect(5, 6, 18, 3, 1.5, 'url(#light)')
    + line('M27 8h3v11H17v4', c.dark, 2.5) + rect(13.5, 22, 7, 8, 2.5, 'url(#side)')),
  'ui-field': solid('violet', line('M5 5h11', v.light, 2.7) + rect(3, 11, 26, 15, 4) + line('M8 18h8M21 14v9', white, 2)
    + circle(27, 5, 1.8, v.dark)),
  'ui-password': solid('violet', rect(3, 12, 26, 16, 4) + line('M10 12V8a6 6 0 0 1 12 0v4', 'url(#side)', 3)
    + [9, 16, 23].map(x => circle(x, 20, 1.8, white)).join('') + highlight('M6 16v7')),
  'ui-picker-group': solid('blue', rect(2, 4, 13, 24, 4, 'url(#light)') + rect(17, 4, 13, 24, 4, 'url(#light)') + rect(1, 12, 30, 9, 3)
    + line('M6 16.5h5M21 16.5h5M7 8h3M22 8h3M7 25h3M22 25h3', white, 1.7)),
  'ui-time': solid('blue', circle(16, 16, 13, 'url(#light)') + circle(16, 16, 10) + line('M16 9v7l5 3', white, 2.3)
    + [0, 90, 180, 270].map(angle => `<g transform="rotate(${angle} 16 16)">${rect(15.2, 4, 1.6, 2.8, .8, b.dark)}</g>`).join('')),
  'ui-action-bar': solid('violet', panel('url(#light)') + rect(3, 19, 26, 9, 4.5) + rect(3, 19, 26, 4.5, 0)
    + circle(8, 23.5, 1.5, white) + circle(13, 23.5, 1.5, white) + rect(18, 21, 8, 5, 2.5, white) + line('M8 9h16M8 13h10', v.light, 1.9)),
  'ui-sidebar': solid('violet', panel('url(#light)') + rect(3, 4, 9, 24, 4.5) + rect(8, 4, 4, 24, 0)
    + rect(5.5, 8, 4, 3, 1, white) + line('M6 16h3M6 22h3M17 10h8M17 17h6', v.pale, 1.8)),
  'ui-tree-select': solid('blue', line('M9 8v16h11M9 16h11', b.light, 2.5) + rect(3, 3, 10, 8, 2.5) + rect(20, 12, 9, 8, 2.5, 'url(#side)')
    + rect(20, 23, 9, 7, 2.5) + line('m23 16 1 1 2-2m-3 10 1 1 2-2', white, 1.3)),
  'ui-status-toast': solid('green', path('M7 4h18a4 4 0 0 1 4 4v13a4 4 0 0 1-4 4H14l-6 4v-4H7a4 4 0 0 1-4-4V8a4 4 0 0 1 4-4Z')
    + circle(16, 14, 6, 'url(#light)') + line('m12.5 14 2.5 2.5 4.5-5', g.dark, 1.9)),
  'ui-controlled-dialog': solid('violet', panel('url(#light)') + rect(3, 4, 26, 7, 4.5) + rect(3, 8, 26, 3, 0) + circle(25, 7.5, 1.3, white)
    + line('M8 16h15', v.main, 2) + rect(8, 21, 16, 5, 2.5, 'url(#side)') + circle(20.5, 23.5, 1.5, white)),
  'ui-spinner': solid('coral', Array.from({ length: 8 }, (_, index) => `<g transform="rotate(${index * 45} 16 16)" opacity="${(index + 2) / 10}">${rect(14.5, 2, 3, 7, 1.5)}</g>`).join('')),
  'ui-barrage': solid('coral', rect(2, 4, 22, 6, 3) + rect(8, 13, 22, 6, 3, 'url(#side)') + rect(2, 22, 22, 6, 3, 'url(#light)')
    + line('M7 7h11M13 16h11M7 25h10', white, 1.5)),
  'ui-floating-panel': solid('coral', rect(5, 2, 22, 27, 4, 'url(#light)') + rect(2, 14, 28, 16, 5)
    + rect(11, 17, 10, 2, 1, white) + line('M8 23h16M8 27h10', white, 1.5) + line('m13 9 3-3 3 3', c.dark, 1.8)),
  'ui-floating-bubble': solid('blue', circle(16, 14, 11) + path('m8 23-2 7 10-5Z', 'url(#side)') + circle(12, 13, 1.5, white) + circle(20, 13, 1.5, white)
    + line('M11 18q5 4 10 0', white, 1.6)),
  'ui-overlay': solid('violet', rect(2, 2, 28, 28, 5, 'url(#light)') + rect(2, 2, 28, 28, 5, 'url(#side)', 'opacity=".52"')
    + rect(7, 10, 18, 12, 4, '#FFFFFF') + line('M12 16h8', v.light, 2)),
  'ui-pull-refresh': solid('blue', rect(6, 12, 20, 17, 4, 'url(#light)') + line('M16 2v10m-4-4 4 4 4-4', b.dark, 2.4)
    + line('M21 23a6 6 0 0 1-10-5m-1 4 1-4 4 1', b.main, 2)),
  'ui-share-sheet': solid('coral', rect(3, 15, 26, 15, 5) + [9, 16, 23].map(x => circle(x, 23, 2, white)).join('')
    + line('M16 3v13m-5-8 5-5 5 5', c.dark, 2.4) + rect(10, 27, 12, 1.4, .7, c.pale)),
  'ui-highlight': solid('amber', panel('url(#light)') + rect(5, 13, 22, 7, 2) + line('M8 9h14M8 16.5h16M8 24h10', a.dark, 1.8)),
  'ui-load-list': solid('blue', rect(4, 3, 24, 25, 4, 'url(#light)') + line('M9 8h14M9 14h11', b.main, 2.2)
    + circle(16, 23, 6) + line('M16 19v7m-3-3 3 3 3-3', white, 1.8)),
  'ui-popover': solid('blue', rect(2, 3, 28, 19, 6) + path('m20 21 6 8v-9Z', 'url(#side)') + line('M8 10h16M8 16h10', white, 2)),
  'ui-rolling-text': solid('blue', rect(3, 3, 26, 26, 5, 'url(#light)') + rect(3, 10, 26, 12, 4) + line('M10 16h12', white, 2.5)
    + line('m13 7 3-3 3 3m-6 18 3 3 3-3', b.dark, 1.8)),
  'ui-text-ellipsis': solid('blue', line('M4 7h24M4 13h20M4 19h12', b.main, 3)
    + [19, 24, 29].map(x => circle(x, 25, 1.6, 'url(#side)')).join('')),
  'ui-watermark': solid('blue', panel('url(#light)') + '<g transform="rotate(-25 16 16)">' + rect(5, 12, 22, 9, 3)
    + line('M9 16.5h14', white, 1.8) + '</g>' + line('M8 6h6M19 26h6', b.light, 1.7)),
  'ui-product': solid('amber', rect(3, 3, 26, 26, 5, 'url(#light)') + path('M9 9h14l-1 12H10Z') + line('M12 9V7a4 4 0 0 1 8 0v2', a.dark, 1.8)
    + rect(7, 24, 9, 2, 1, a.main) + circle(24, 25, 4.5, 'url(#side)') + line('M22 25h4', white, 1.8)),
  'ui-address-list': solid('amber', panel('url(#light)') + path('M10 7a4 4 0 0 1 4 4c0 3-4 7-4 7s-4-4-4-7a4 4 0 0 1 4-4Z') + circle(10, 11, 1.5, white)
    + line('M18 10h7M18 15h5M7 22h18M7 26h12', a.main, 1.8)),
  'ui-address-edit': solid('coral', path('M13 3a9 9 0 0 1 9 9c0 5-6 11-9 14-3-3-9-9-9-14a9 9 0 0 1 9-9Z') + circle(13, 12, 3.5, white)
    + pencil(18, 15)),
  'ui-contact-card': solid('blue', rect(2, 6, 28, 22, 5, 'url(#light)') + rect(2, 6, 28, 5, 3) + avatar(10, 16)
    + line('M18 15h7M18 20h5M18 25h6', b.main, 1.7)),
  'ui-contact-list': solid('blue', rect(4, 2, 24, 28, 4) + [7, 16, 25].map(y => circle(10, y, 2, white) + line(`M16 ${y}h7`, white, 2)).join('')
    + rect(2, 5, 4, 5, 1.4, 'url(#side)') + rect(2, 14, 4, 5, 1.4, 'url(#side)')),
  'ui-contact-edit': solid('blue', circle(13, 9, 6) + path('M3 29v-3a10 10 0 0 1 20 0v3Z', 'url(#light)') + pencil(18, 15)
    + highlight('M8.5 7a5 5 0 0 1 4.5-3')),
  'ui-coupon': solid('coral', ticket(4, 7) + line('M19 9v2m0 3v2m0 3v2m0 3v1', c.pale, 1.3)
    + circle(11, 13, 1.5, white) + circle(14, 20, 1.5, white) + line('m10 20 5-7', white, 1.6)),
  'ui-coupon-list': solid('coral', ticket(6, 3, 'url(#light)') + ticket(2, 11) + line('M10 16h10M10 22h7', white, 2)
    + line('M21 13v2m0 3v2m0 3v2', c.pale, 1.3)),
  'ui-submit-bar': solid('coral', panel('url(#light)') + line('M8 9h16M8 14h9', c.light, 1.8) + rect(2, 20, 28, 10, 4)
    + rect(18, 22, 10, 6, 3, white) + line('m20.5 25 1.5 1.5 3-3', c.dark, 1.6) + line('M7 24h6M7 27h4', white, 1.5)),
  'ui-area': solid('blue', path('m2 7 9-4 10 4 9-4v22l-9 4-10-4-9 4Z', 'url(#light)') + path('m11 3 10 4v22l-10-4Z')
    + circle(21, 11, 3, white) + circle(9, 23, 2, b.dark) + line('m9 21 3-6 6-3', b.dark, 1.5)),
};
