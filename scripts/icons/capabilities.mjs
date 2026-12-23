import { solid, palette, path, rect, circle, line, highlight, gradient } from './primitives.mjs';

// Capability marks share the Prism grid: generous silhouettes, lit faces, and
// restrained white details that remain recognizable at the 24 px display size.
export const capabilityIcons = {
  device: solid('blue',
    rect(7, 3, 18, 26, 4.5) +
    rect(9.5, 6, 13, 17.5, 2.5, 'url(#light)') +
    rect(13, 5.5, 6, 2, 1, 'url(#side)') +
    rect(13.5, 25.5, 5, 1.5, .75, '#FFFFFF', 'opacity=".9"') +
    highlight('M8.3 12V7.6c0-2 1.1-3.1 3.1-3.1')),

  network: solid('blue',
    path('M3.6 9.4a19.6 19.6 0 0 1 24.8 0 1.8 1.8 0 0 1 .1 2.7l-.4.4a1.7 1.7 0 0 1-2.2.1 15.4 15.4 0 0 0-19.8 0 1.7 1.7 0 0 1-2.2-.1l-.4-.4a1.8 1.8 0 0 1 .1-2.7Z') +
    path('M7.8 15.1a13 13 0 0 1 16.4 0 1.7 1.7 0 0 1 .1 2.6l-.4.4a1.7 1.7 0 0 1-2.2.1 8.8 8.8 0 0 0-11.4 0 1.7 1.7 0 0 1-2.2-.1l-.4-.4a1.7 1.7 0 0 1 .1-2.6Z', 'url(#side)') +
    path('M12 20.7a6.7 6.7 0 0 1 8 0 1.8 1.8 0 0 1 .1 2.7l-2.8 2.8a1.8 1.8 0 0 1-2.6 0l-2.8-2.8a1.8 1.8 0 0 1 .1-2.7Z', 'url(#face)') +
    highlight('M6.1 9.4A18.3 18.3 0 0 1 16 6.5')),

  permission: solid('green',
    path('M16 3.2 27.1 8a1.7 1.7 0 0 1 1 1.7c-.3 9-3.9 15.3-11.3 19a1.8 1.8 0 0 1-1.6 0C7.8 25 4.2 18.7 3.9 9.7A1.7 1.7 0 0 1 4.9 8Z') +
    path('M16 3.2v25.7l.8-.2c7.4-3.7 11-10 11.3-19a1.7 1.7 0 0 0-1-1.7Z', 'url(#side)', 'opacity=".55"') +
    line('m10.5 15.8 3.7 3.8 7.5-8', '#FFFFFF', 2.8) +
    highlight('m6.1 9.2 9.3-4.1')),

  media: solid('coral',
    rect(3.5, 4, 25, 24, 6) +
    circle(22, 11, 3, '#FFFFFF', 'opacity=".95"') +
    path('m4.1 21.8 5.6-6.3a2.5 2.5 0 0 1 3.8.1l4.7 5.4 2.9-2.9a2.2 2.2 0 0 1 3.3.2l4.1 4.8v.9a4 4 0 0 1-4 4H8a4.5 4.5 0 0 1-4.5-4.5Z', 'url(#mountain)') +
    highlight('M5.4 12V9a3.2 3.2 0 0 1 3.2-3.2h8.8'),
    gradient('mountain', palette.violet.light, palette.violet.dark)),

  clipboard: solid('amber',
    rect(5.5, 5.5, 21, 23, 4) +
    rect(8.5, 9, 15, 16.5, 2, '#FFFFFF', 'opacity=".94"') +
    rect(10.5, 3, 11, 7, 2.5, 'url(#side)') +
    rect(13, 4.9, 6, 1.6, .8, '#FFFFFF', 'opacity=".76"') +
    rect(11, 14, 10, 2, 1, palette.amber.main) +
    rect(11, 19, 7, 2, 1, palette.amber.light) +
    highlight('M7 12v11.5')),

  keyboard: solid('violet',
    rect(3, 7, 26, 19, 4.5) +
    rect(6.5, 11, 4, 3, 1, '#FFFFFF', 'opacity=".92"') +
    rect(14, 11, 4, 3, 1, '#FFFFFF', 'opacity=".92"') +
    rect(21.5, 11, 4, 3, 1, '#FFFFFF', 'opacity=".92"') +
    rect(6.5, 16.5, 4, 3, 1, '#FFFFFF', 'opacity=".92"') +
    rect(14, 16.5, 4, 3, 1, '#FFFFFF', 'opacity=".92"') +
    rect(21.5, 16.5, 4, 3, 1, '#FFFFFF', 'opacity=".92"') +
    rect(10.5, 22, 11, 1.5, .75, '#FFFFFF', 'opacity=".88"') +
    highlight('M5 12v-1a2 2 0 0 1 2-2h11')),

  location: solid('coral',
    path('M16 3a10.5 10.5 0 0 1 10.5 10.5c0 6.1-6.2 12.2-9.2 15a1.9 1.9 0 0 1-2.6 0c-3-2.8-9.2-8.9-9.2-15A10.5 10.5 0 0 1 16 3Z') +
    path('M16 3v25.9a1.9 1.9 0 0 0 1.3-.4c3-2.8 9.2-8.9 9.2-15A10.5 10.5 0 0 0 16 3Z', 'url(#side)', 'opacity=".34"') +
    circle(16, 13.3, 4.3, '#FFFFFF') +
    highlight('M8.1 12.5a8 8 0 0 1 5.5-7')),

  transfer: solid('blue',
    path('M3.5 12.2 9.9 5a1.5 1.5 0 0 1 2.2 0l6.4 7.2c.9 1 .2 2.6-1.1 2.6H14v10.7a2.5 2.5 0 0 1-5 0V14.8H4.6c-1.3 0-2-1.6-1.1-2.6Z') +
    path('m28.5 19.8-6.4 7.2a1.5 1.5 0 0 1-2.2 0l-6.4-7.2c-.9-1-.2-2.6 1.1-2.6H18V6.5a2.5 2.5 0 0 1 5 0v10.7h4.4c1.3 0 2 1.6 1.1 2.6Z', 'url(#side)') +
    highlight('m6.5 11.5 4.5-5')),

  scan: solid('violet',
    rect(3.5, 3.5, 25, 25, 6, 'url(#light)') +
    line('M6 11V7a1 1 0 0 1 1-1h4m10 0h4a1 1 0 0 1 1 1v4M6 21v4a1 1 0 0 0 1 1h4m10 0h4a1 1 0 0 0 1-1v-4', palette.violet.dark, 2.2) +
    rect(10, 10, 5, 5, 1, 'url(#side)') +
    rect(18, 10, 4, 5, 1, 'url(#face)') +
    rect(10, 18, 5, 4, 1, 'url(#face)') +
    rect(18, 18, 4, 4, 1, 'url(#side)')),

  drawing: solid('blue',
    rect(3.5, 5.5, 23, 23, 4.5) +
    rect(6.5, 8.5, 17, 17, 2, '#FFFFFF', 'opacity=".95"') +
    line('M9.5 20.5c1.7-4.5 3.3-1.5 5-4.2', palette.coral.main, 2.7) +
    path('m25 3.7-9.8 13.5 3.4 2.4L28.1 6a1.8 1.8 0 0 0-3.1-2.3Z', 'url(#brush)') +
    path('m15.2 17.2-2 5.6 5.4-3.2Z', palette.violet.dark) +
    highlight('M5 13V10a3 3 0 0 1 3-3h8'),
    gradient('brush', palette.violet.light, palette.violet.dark)),

  performance: solid('amber',
    path('M3 18.5a13 13 0 0 1 26 0 12.8 12.8 0 0 1-2 7H5a12.8 12.8 0 0 1-2-7Z') +
    path('M7 18.5a9 9 0 0 1 18 0 8.8 8.8 0 0 1-.6 3.2H7.6a8.8 8.8 0 0 1-.6-3.2Z', '#FFFFFF', 'opacity=".92"') +
    path('m14.2 18.3 7.5-6.5c.5-.5 1.2.1.9.7L18 21a2.5 2.5 0 1 1-3.8-2.7Z', palette.coral.dark) +
    highlight('M5.2 15.8a11 11 0 0 1 8.6-7.5')),

  webview: solid('blue',
    rect(3, 5, 26, 23, 4.5) +
    path('M7.5 5h17A4.5 4.5 0 0 1 29 9.5V12H3V9.5A4.5 4.5 0 0 1 7.5 5Z', 'url(#light)') +
    circle(7.5, 8.5, 1, palette.blue.dark) +
    rect(11, 7.5, 13, 2, 1, '#FFFFFF', 'opacity=".92"') +
    circle(16, 19.5, 5.5, 'none', 'stroke="#FFFFFF" stroke-width="1.65"') +
    line('M10.5 19.5h11m-5.5-5.4c-3 2.9-3 7.9 0 10.8m0-10.8c3 2.9 3 7.9 0 10.8', '#FFFFFF', 1.25)),

  editor: solid('coral',
    path('M8 3h11l6 6v15.5A4.5 4.5 0 0 1 20.5 29h-12A4.5 4.5 0 0 1 4 24.5v-17A4.5 4.5 0 0 1 8.5 3Z') +
    path('M19 3v4a2 2 0 0 0 2 2h4Z', 'url(#light)') +
    rect(8, 12, 9, 2, 1, '#FFFFFF', 'opacity=".94"') +
    rect(8, 17, 6, 2, 1, '#FFFFFF', 'opacity=".94"') +
    path('m24.3 12.6-9.5 11 3.5 3 9.5-11a2.3 2.3 0 0 0-3.5-3Z', 'url(#pen)') +
    path('m14.8 23.6-1 4.9 4.5-1.9Z', palette.violet.dark) +
    highlight('M6 10V7.7A2.7 2.7 0 0 1 8.7 5H15'),
    gradient('pen', palette.violet.light, palette.violet.dark)),

  tools: solid('blue',
    path('M24.8 3.9a7.4 7.4 0 0 0-9.8 9.3L4.8 23.4a3 3 0 0 0 4.2 4.2l10.2-10.2a7.4 7.4 0 0 0 9.1-9.9l-4.2 4.2-4-1.1-1.1-4Z') +
    path('m6.8 4 4 2.1.8 4.1 13.9 13.9a2.4 2.4 0 0 1-3.4 3.4L8.2 13.6l-4.1-.8L3 8.7Z', 'url(#driver)') +
    circle(7, 25.5, 1, '#FFFFFF', 'opacity=".9"') +
    highlight('m18.4 12.9 2.1 2.2'),
    gradient('driver', palette.violet.light, palette.violet.dark)),

  system: solid('violet',
    path('M13.5 3h5l1.1 3.4a10 10 0 0 1 2.2 1.3l3.5-.7 2.5 4.3-2.3 2.7a10 10 0 0 1 0 2.6l2.3 2.7-2.5 4.3-3.5-.7a10 10 0 0 1-2.2 1.3L18.5 28h-5l-1.1-3.8a10 10 0 0 1-2.2-1.3l-3.5.7-2.5-4.3 2.3-2.7a10 10 0 0 1 0-2.6l-2.3-2.7L6.7 7l3.5.7a10 10 0 0 1 2.2-1.3Z') +
    circle(16, 15.5, 6, 'url(#side)') +
    circle(16, 15.5, 4.4, '#FFFFFF', 'opacity=".96"') +
    highlight('M9 10.2a9.1 9.1 0 0 1 5-2.9')),

  haptics: solid('violet',
    rect(9, 5, 14, 23, 3.5) +
    rect(11.4, 8, 9.2, 13.5, 1.8, 'url(#light)') +
    rect(14, 24, 4, 1.5, .75, '#FFFFFF', 'opacity=".95"') +
    line('M5.5 10.5a12 12 0 0 0 0 11M26.5 10.5a12 12 0 0 1 0 11', palette.violet.main, 2.5) +
    highlight('M10.5 13V9')),

  accessibility: solid('green',
    circle(16, 16, 13) +
    path('M16 3a13 13 0 0 1 0 26V3Z', 'url(#side)', 'opacity=".35"') +
    circle(16, 8.8, 2.5, '#FFFFFF') +
    line('M8.5 13.4 16 15l7.5-1.6M16 14.4V20m0-1-4 6m4-6 4 6', '#FFFFFF', 2.6) +
    highlight('M5.9 13a10.4 10.4 0 0 1 6.4-6.8')),

  animation: solid('violet',
    rect(3, 3.5, 20, 20, 4, 'url(#light)') +
    rect(6, 6, 21, 21, 4.5, 'url(#face)') +
    rect(9, 9, 20, 20, 4.5, 'url(#side)') +
    path('m16 14.1 7 4.1a1 1 0 0 1 0 1.6l-7 4.1a1 1 0 0 1-1.5-.8v-8.2a1 1 0 0 1 1.5-.8Z', '#FFFFFF') +
    highlight('M10.5 15v-1.2a3 3 0 0 1 3-3h9')),

  updates: solid('blue',
    path('M13.5 5.5a2.5 2.5 0 0 1 5 0V15h4a1.4 1.4 0 0 1 1 2.4l-6.4 6.3a1.5 1.5 0 0 1-2.2 0l-6.4-6.3A1.4 1.4 0 0 1 9.5 15h4Z') +
    path('M5.5 19a2 2 0 0 1 2 2v3.5h17V21a2 2 0 0 1 4 0v4.5A3.5 3.5 0 0 1 25 29H7a3.5 3.5 0 0 1-3.5-3.5V21a2 2 0 0 1 2-2Z', 'url(#side)') +
    highlight('M15 12V5.5')),
};
