export type ModuleName = 'faceDetection' | 'svga' | 'map' | 'nativeTasks' | 'lunar' | 'regionData' | 'database' | 'audio' | 'videoPlayer' | 'videoProcessing' | 'camera' | 'scan' | 'imageProcessing';
export interface ModulePlan {
  schema: 1;
  enabled: Readonly<Record<ModuleName, boolean>>;
  enabledModules: readonly ModuleName[];
  disabledModules: readonly ModuleName[];
  fingerprint: string;
}
export function resolveModulePlan(configuration?: unknown): ModulePlan;
export function readModulePlan(root: string, configurationFile?: string): ModulePlan;
export const moduleNames: readonly ModuleName[];
export const catalog: Readonly<Record<ModuleName, { label: string; methods: readonly string[]; capabilities: readonly string[]; features?: readonly string[] }>>;
