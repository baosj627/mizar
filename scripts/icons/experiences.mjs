import { solid, palette, path, rect, circle, line, highlight } from './primitives.mjs';

// Each child experience has its own silhouette, not a recoloured category mark.
// Keep the same Prism grid and lit surfaces as the existing catalog artwork.
const white = '#FFFFFF', b = palette.blue, v = palette.violet, c = palette.coral, g = palette.green;
const paper = () => path('M8 3h11l7 7v15a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4V7a4 4 0 0 1 4-4Z')
  + path('M19 3v5a2 2 0 0 0 2 2h5Z', 'url(#light)');
const photo = () => rect(3, 5, 26, 23, 4, 'url(#light)') + circle(22, 11, 2.5, white)
  + path('m3 23 7-8 7 8 4-4 8 8H7a4 4 0 0 1-4-4Z');
const pencil = () => path('m24 12-11 12 4 3 11-12a2.5 2.5 0 0 0-4-3Z', v.dark)
  + path('m13 24-1 5 5-2Z', v.main) + line('m24.5 15 2 1.7', white, 1.3);
const pin = (x, y) => path(`M${x} ${y}a4 4 0 0 1 4 4c0 2.5-4 6-4 6s-4-3.5-4-6a4 4 0 0 1 4-4Z`, c.main) + circle(x, y + 4, 1.3, white);

export const experienceIcons = {
  'demo-palette': solid('coral', path('M16 3a13 13 0 0 0 0 26h2a3 3 0 0 0 2.3-5c-1-1.2-.2-3 1.4-3H24a5 5 0 0 0 5-5A13 13 0 0 0 16 3Z')
    + circle(9, 11, 2.1, white) + circle(17, 8, 2.1, v.pale) + circle(23, 13, 2.1, b.pale) + circle(9, 20, 2.1, palette.amber.pale) + highlight('M5.8 13a10.7 10.7 0 0 1 6-6.8')),
  'demo-backup': solid('green', path('M14 3 25 8v8c0 6-6 10-11 13C9 26 3 22 3 16V8Z')
    + line('M10 15v-3a4 4 0 0 1 8 0v3', white, 1.7) + rect(9, 14, 10, 8, 2, white)
    + line('M26 5a9 9 0 0 1 3 15m-3-4 3 4 2-4', b.dark, 2.4)),
  'demo-lock': solid('violet', line('M9 14V9a7 7 0 0 1 14 0v5', v.main, 4)
    + rect(4, 12, 24, 17, 5) + circle(16, 19, 2.2, white) + rect(15, 19, 2, 5, 1, white) + highlight('M7 20v-3a2 2 0 0 1 2-2h9')),
  'demo-folder': solid('amber', path('M3 9V7a3 3 0 0 1 3-3h6l4 4h10a3 3 0 0 1 3 3v14a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3Z', 'url(#light)')
    + path('M3 12h26v13a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3Z') + highlight('M6 14h19')),
  'demo-copy': solid('blue', rect(3, 3, 18, 23, 4, 'url(#light)') + rect(10, 8, 19, 23, 4)
    + line('M15 14h9M15 19h7M15 24h9', white, 1.8) + highlight('M12 16v-3a3 3 0 0 1 3-3')),
  'demo-type': solid('violet', path('M4 6c5-3 8-3 12-1 4-2 7-2 12 1v22c-5-3-8-3-12-1-4-2-7-2-12 1Z', 'url(#light)')
    + path('M16 5c4-2 7-2 12 1v22c-5-3-8-3-12-1Z') + line('M8 10h5m-2.5 0v10M20 10h5M20 15h5M20 20h3', v.dark, 1.8) + line('M16 8v16', white, 1.3)),
  'demo-crop': solid('coral', rect(7, 7, 18, 18, 3, 'url(#light)')
    + line('M9 3v20h20M3 9h20v20', 'url(#face)', 4) + highlight('M9 5v16')),
  'demo-capture': solid('blue', rect(7, 7, 18, 18, 3, 'url(#light)') + rect(9, 10, 14, 3, 1, b.main)
    + line('M3 10V5a2 2 0 0 1 2-2h5m12 0h5a2 2 0 0 1 2 2v5M3 22v5a2 2 0 0 0 2 2h5m12 0h5a2 2 0 0 0 2-2v-5', b.dark, 2.7)
    + circle(16, 19, 3, b.main)),
  'demo-image-cache': solid('amber', photo() + rect(17, 19, 13, 11, 3, 'url(#side)')
    + line('M21 23h5M21 26h5', white, 1.6) + circle(26.5, 28, .7, white)),
  'demo-preferences': solid('violet', circle(16, 16, 12, 'url(#light)')
    + path('M16 4a12 12 0 0 1 0 24Z') + line('M16 8v16', white, 1.5)
    + circle(10, 16, 3, white) + line('M10 11v-2M10 23v-2M5 16h2', v.dark, 1.5)),
  'demo-window-style': solid('coral', rect(3, 4, 26, 24, 5, 'url(#light)')
    + path('M8 4h16a5 5 0 0 1 5 5v3H3V9a5 5 0 0 1 5-5Z') + circle(8, 8, 1, white) + circle(12, 8, 1, white)
    + pencil()),
  'demo-navbar': solid('blue', rect(4, 3, 24, 26, 4, 'url(#light)') + rect(3, 7, 26, 10, 3)
    + line('m9 10-3 2 3 2M13 12h10', white, 1.9) + line('M9 23h14', b.main, 1.8)),
  'demo-connection': solid('green', line('M9 3v7M17 3v7', g.main, 3.5)
    + path('M4 9h18v6a7 7 0 0 1-7 7h-4a7 7 0 0 1-7-7Z') + line('M13 22v7', g.dark, 3)
    + circle(25, 25, 6, b.main) + line('m22 25 2 2 4-4', white, 1.8)),
  'demo-chat': solid('blue', path('M7 3h17a5 5 0 0 1 5 5v13a5 5 0 0 1-5 5H13l-7 4v-5a5 5 0 0 1-4-5V8a5 5 0 0 1 5-5Z')
    + path('m17 8-6 9h5l-1 6 7-10h-5Z', white) + highlight('M5 13V9a3 3 0 0 1 3-3h12')),
  'demo-signal': solid('violet', rect(3, 4, 26, 24, 4, 'url(#light)')
    + line('M5 18h5l3-9 5 15 3-9h6', 'url(#side)', 2.7) + circle(27, 15, 2, c.main)),
  'demo-memory': solid('violet', rect(7, 7, 18, 18, 4) + rect(11, 11, 10, 10, 2, 'url(#light)')
    + line('M11 3v4M16 3v4M21 3v4M11 25v4M16 25v4M21 25v4M3 11h4M3 16h4M3 21h4M25 11h4M25 16h4M25 21h4', v.main, 2)),
  'demo-data-flow': solid('blue', rect(3, 3, 14, 14, 3, 'url(#light)') + rect(5, 6, 10, 2, 1, b.main)
    + line('M20 7h5v12M17 25H7v-5', b.dark, 2) + path('m22 16 3 4 3-4Z', b.dark)
    + rect(16, 19, 14, 10, 3) + line('M19 23h8M19 26h5', white, 1.5)),
  'demo-key': solid('amber', circle(11, 11, 8) + circle(11, 11, 3.2, palette.amber.pale)
    + path('m16 16 4-4 10 10v5h-5v-4h-4Z', 'url(#side)') + highlight('M5.5 11a5.5 5.5 0 0 1 5.5-5.5')),
  'demo-queue': solid('blue', rect(3, 3, 22, 7, 2, 'url(#light)') + rect(3, 12, 22, 7, 2) + rect(3, 21, 22, 7, 2, 'url(#side)')
    + line('M7 6.5h10M7 15.5h10M7 24.5h10', white, 1.6) + line('M29 6v19m-3-3 3 3 2-3', b.dark, 1.9)),
  'demo-launch': solid('coral', path('M10 19c-1-8 4-14 14-16 2 10-1 16-9 19Z')
    + circle(19, 10, 3, white) + path('m10 14-6 3v9l8-5m6-3-2 10h-7l5-8', 'url(#side)')
    + line('m10 24-4 4m8-3-3 4', palette.amber.main, 2.2)),
  'demo-album': solid('coral', rect(3, 3, 22, 23, 4, 'url(#light)')
    + rect(7, 7, 22, 23, 4) + circle(22, 13, 2.3, white) + path('m9 25 6-7 4 4 3-3 5 6Z', white)
    + highlight('M10 15v-4a1 1 0 0 1 1-1h7')),
  'demo-audio': solid('violet', rect(11, 3, 10, 17, 5)
    + line('M7 14v2a9 9 0 0 0 18 0v-2M16 25v4M12 29h8', v.dark, 2.3)
    + line('M14 8h4M14 12h4', white, 1.4)),
  'demo-video': solid('blue', rect(3, 5, 26, 23, 5) + rect(3, 7, 26, 4, 0, 'url(#side)')
    + [7, 14, 21].map(x => line(`m${x} 6 2 4`, b.pale, 2)).join('')
    + path('m13 15 8 4-8 5Z', white) + highlight('M5 17v-3')),
  'demo-camera': solid('coral', path('M6 8h4l2-4h8l2 4h4a4 4 0 0 1 4 4v13a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4V12a4 4 0 0 1 4-4Z')
    + circle(16, 18, 7, 'url(#light)') + circle(16, 18, 4, c.dark) + circle(25, 12, 1.2, white)
    + highlight('M5 17v-4a2 2 0 0 1 2-2h4')),
  'demo-image-adjust': solid('violet', photo() + line('M8 7v16M15 7v16M22 7v16', white, 1.4)
    + circle(8, 12, 2.2, v.dark) + circle(15, 19, 2.2, v.dark) + circle(22, 15, 2.2, v.dark)),
  'demo-image-save': solid('blue', photo() + circle(24, 24, 7, 'url(#side)')
    + line('M24 19v9m-3-3 3 3 3-3', white, 1.8)),
  'demo-composite': solid('violet', rect(3, 3, 20, 20, 4, 'url(#light)') + rect(9, 9, 20, 20, 4)
    + circle(23, 15, 2, white) + path('m11 25 6-7 4 4 3-2 3 5Z', white)
    + line('M4 8h6M7 5v6', v.dark, 1.6)),
  'demo-document': solid('blue', paper() + line('M9 14h12M9 19h12M9 24h8', white, 1.9)),
  'demo-document-preview': solid('violet', paper() + line('M9 13h9M9 18h6', white, 1.8)
    + circle(23, 23, 5.5, 'url(#light)', `stroke="${v.dark}" stroke-width="1.7"`) + line('m27 27 3 3', v.dark, 2.6)),
  'demo-share': solid('blue', rect(4, 13, 24, 16, 4, 'url(#light)')
    + path('m13 5 5-4 11 10-11 9v-6c-7-1-11 1-14 6 0-9 4-13 14-13V1Z')
    + highlight('M9 14c2-3 6-4 11-4')),
  'demo-bell': solid('amber', path('M16 4a9 9 0 0 1 9 9v7l3 4H4l3-4v-7a9 9 0 0 1 9-9Z')
    + circle(16, 27, 3, 'url(#side)') + rect(14.5, 2, 3, 5, 1.5, 'url(#side)') + highlight('M10 14a6 6 0 0 1 4-6')),
  'demo-route': solid('green', line('M8 24h13a6 6 0 0 0 0-12h-9a4 4 0 0 1 0-8h13', 'url(#face)', 3.5)
    + circle(8, 24, 4.5, 'url(#light)') + circle(8, 24, 2, g.dark) + pin(24, 2)),
  'demo-map': solid('blue', path('m3 7 9-4 9 4 8-4v22l-8 4-9-4-9 4Z', 'url(#light)')
    + path('m12 3 9 4v22l-9-4Z') + line('M6 12h3m8 5 6 5 3-3', white, 1.5) + pin(23, 7)),
  'demo-map-controls': solid('blue', path('m3 7 9-4 9 4 8-4v22l-8 4-9-4-9 4Z', 'url(#light)')
    + path('m12 3 9 4v22l-9-4Z') + circle(23, 23, 7, v.dark)
    + line('M23 19v8M19 23h8', white, 1.8)),
};
