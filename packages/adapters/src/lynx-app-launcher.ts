import { MizarError } from '../../core/src/errors.ts';
import { appLauncherOperations, validateAppLauncherCapabilities, validateAppLaunch, validateAppOpenAvailability } from '../../core/src/app-launcher.ts';
import type { AppLauncherPort } from '../../core/src/app-launcher.ts';
import { createBridgeCaller } from './shared.ts';
import type { MizarRuntimeBridge } from './shared.ts';
export function createLynxAppLauncher(bridge: MizarRuntimeBridge | null | undefined, ready: Promise<void>, operations: Set<string>): AppLauncherPort & { capabilities(): Record<typeof appLauncherOperations[number], boolean>; dispose(): void } {
  const caller = bridge ? createBridgeCaller(bridge, 5000) : undefined; let disposed = false;
  const active = () => { if (disposed) throw new MizarError('CANCELLED', 'App launcher adapter was retired'); };
  const available = (op: typeof appLauncherOperations[number]) => !disposed && !!caller && operations.has(op);
  async function invoke(op: typeof appLauncherOperations[number], options: object) { await ready; active(); if (!available(op)) throw new MizarError('UNSUPPORTED', 'Host configured app operation is not declared'); const raw = await caller!.call('invoke', [op, JSON.stringify(options)]); active(); return raw; }
  return {
    capabilities: () => Object.fromEntries(appLauncherOperations.map(op => [op, available(op)])) as Record<typeof appLauncherOperations[number], boolean>,
    getAppLauncherCapabilities: async () => validateAppLauncherCapabilities(await invoke('getAppLauncherCapabilities', {})),
    canOpenApp: async input => validateAppOpenAvailability(await invoke('canOpenApp', input), input.target),
    launchApp: async input => validateAppLaunch(await invoke('launchApp', input), input.target),
    dispose() { if (disposed) return; disposed = true; caller?.dispose(); },
  };
}
