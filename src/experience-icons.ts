import type { DemoIconName } from './icon-assets.ts';

type IconTone = 'coral' | 'blue' | 'violet' | 'amber' | 'green' | 'neutral';
type ExperienceIcon = Readonly<{ name: DemoIconName; tone: IconTone }>;
const icon = (name: DemoIconName, tone: IconTone): ExperienceIcon => ({ name, tone });

// The compound key distinguishes repeated child IDs such as info, base and watch.
// Navigation metadata and detail panels stay independent of this visual mapping.
export const experienceIconMap: Readonly<Record<string, ExperienceIcon>> = {
  'storage:color': icon('demo-palette', 'coral'),
  'storage:advanced': icon('demo-backup', 'green'),
  'storage:database': icon('storage', 'amber'),
  'storage:secure': icon('demo-lock', 'violet'),
  'storage:sandbox': icon('demo-folder', 'amber'),
  'storage:base': icon('demo-copy', 'blue'),
  'storage:documents': icon('demo-type', 'violet'),
  'drawing:canvas': icon('drawing', 'blue'),
  'drawing:workbench': icon('demo-crop', 'coral'),
  'drawing:capture': icon('demo-capture', 'blue'),
  'drawing:cache': icon('demo-image-cache', 'amber'),
  'device:info': icon('device', 'blue'),
  'device:preferences': icon('demo-preferences', 'violet'),
  'window:info': icon('window', 'blue'),
  'window:controls': icon('demo-window-style', 'coral'),
  'window:navigation': icon('demo-navbar', 'blue'),
  'network:status': icon('demo-connection', 'green'),
  'network:wifi': icon('network', 'blue'),
  'network:socket': icon('demo-chat', 'blue'),
  'network:watch': icon('demo-signal', 'violet'),
  'performance:performance': icon('performance', 'amber'),
  'performance:diagnostics': icon('demo-memory', 'violet'),
  'tools:foundation': icon('demo-data-flow', 'blue'),
  'tools:crypto': icon('demo-key', 'amber'),
  'tools:queue': icon('demo-queue', 'blue'),
  'plugin:info': icon('plugin', 'green'),
  'plugin:base': icon('code', 'violet'),
  'overlay:base': icon('overlay', 'violet'),
  'overlay:launchScreen': icon('demo-launch', 'coral'),
  'media:album': icon('demo-album', 'coral'),
  'media:audio': icon('demo-audio', 'violet'),
  'media:video': icon('demo-video', 'blue'),
  'media:camera': icon('demo-camera', 'coral'),
  'media:imageActions': icon('demo-image-save', 'blue'),
  'media:composition': icon('demo-composite', 'violet'),
  'transfer:transfer': icon('transfer', 'blue'),
  'transfer:document': icon('demo-document', 'blue'),
  'transfer:preview': icon('demo-document-preview', 'violet'),
  'system:actions': icon('system', 'violet'),
  'system:share': icon('demo-share', 'blue'),
  'system:notification': icon('demo-bell', 'amber'),
  'location:current': icon('location', 'coral'),
  'location:watch': icon('demo-route', 'green'),
  'location:map': icon('demo-map', 'blue'),
  'location:mapContext': icon('demo-map-controls', 'blue'),
};
const fallback = icon('empty', 'neutral');
export function getExperienceIcon(category: string, item: string): ExperienceIcon {
  const key = category + ':' + item;
  return Object.prototype.hasOwnProperty.call(experienceIconMap, key) ? experienceIconMap[key]! : fallback;
}
