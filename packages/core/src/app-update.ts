import { MizarError } from './errors.ts';
import { createCancellationController } from './cancellation.ts';
import { sandboxMizarError } from './sandbox.ts';
import { sandboxFields } from './sandbox-files.mjs';
import { validateOpenURL } from './system-validation.mjs';
import { checkAppUpdateOptions, appUpdateManifest, parseUpdateVersion } from './app-update-policy.mjs';
import type { Mizar, MizarErrorCode } from './types.ts';
export function createAppUpdateAPI(api: Pick<Mizar, 'request' | 'getHostAppInfo' | 'getCapabilities' | 'openURL'>, appId: string, environment: string,
  run: <T>(operation: string, code: MizarErrorCode, work: () => T | Promise<T>) => Promise<T>): Pick<Mizar, 'checkAppUpdate' | 'openAppUpdate' | 'getAppUpdateCapabilities'> & { dispose(): void } {
  const pending = new Set<() => void>(); let disposed = false;
  function controlled<T>(value: ReturnType<typeof checkAppUpdateOptions>, work: (signal: AbortSignal | undefined, check: () => void) => Promise<T>): Promise<T> {
    return new Promise((resolve, reject) => {
      const controller = createCancellationController(); let settled = false; let stopped: MizarError;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const cleanup = () => { if (timer !== undefined) clearTimeout(timer); pending.delete(cancel); value.signal?.removeEventListener('abort', cancel); };
      const fail = (error: MizarError) => { if (settled) return; settled = true; stopped = error; cleanup(); controller?.abort(error); reject(error); };
      const cancel = () => fail(new MizarError('CANCELLED', 'Update check cancelled'));
      const check = () => { if (settled) throw stopped; if (disposed || value.signal?.aborted) { cancel(); throw stopped; } };
      if (disposed || value.signal?.aborted) { cancel(); return; }
      pending.add(cancel); value.signal?.addEventListener('abort', cancel, { once: true });
      if (value.signal?.aborted) { cancel(); return; }
      if (value.timeout > 0) timer = setTimeout(() => fail(new MizarError('TIMEOUT', 'Update check deadline exceeded')), value.timeout);
      Promise.resolve().then(() => { check(); return work(controller?.signal ?? value.signal, check); }).then(result => {
        if (settled) return;
        try { check(); settled = true; cleanup(); resolve(result); }
        catch (error) { fail(error instanceof MizarError ? error : sandboxMizarError(error, 'checkAppUpdate')); }
      }, error => fail(error instanceof MizarError ? error : sandboxMizarError(error, 'checkAppUpdate')));
    });
  }
  return {
    getAppUpdateCapabilities() { const caps = api.getCapabilities(); return { check: caps.request, external: caps.operations.openURL === true, nativeInstall: caps.features?.apkInstallation === true, bundleActivation: caps.features?.bundleUpdate === true }; },
    async checkAppUpdate(options) {
      let value: ReturnType<typeof checkAppUpdateOptions>;
      try { value = checkAppUpdateOptions(options); } catch (error) { throw sandboxMizarError(error, 'checkAppUpdate'); }
      return run('checkAppUpdate', 'NETWORK_ERROR', () => controlled(value, async (signal, check) => {
        check();
        let currentVersion = value.currentVersion;
        if (currentVersion === undefined) {
          const host = await api.getHostAppInfo(); check();
          if (!host.appVersion) throw new MizarError('UNSUPPORTED', 'Current application version is unknown; pass currentVersion');
          try { parseUpdateVersion(host.appVersion); } catch { throw new MizarError('UNSUPPORTED', 'Host version is not SemVer; explicitly map currentVersion'); }
          currentVersion = host.appVersion;
        }
        check();
        const response = await api.request({ url: value.url, method: 'GET', effect: 'read', headers: { accept: 'application/json' }, responseType: 'json', timeout: value.timeout, signal }); check();
        if (response.statusCode < 200 || response.statusCode >= 300) throw new MizarError('NETWORK_ERROR', 'Update service returned a non-success response');
        try { return appUpdateManifest(response.data, appId, environment, currentVersion); }
        catch (error) {
          const typed = sandboxMizarError(error, 'checkAppUpdate');
          if (typed.code === 'RESOURCE_EXHAUSTED') throw typed;
          throw new MizarError('SYSTEM_ERROR', 'Update service returned an invalid manifest');
        }
      }));
    },
    async openAppUpdate(options) {
      let value: { url: string };
      try { value = validateOpenURL({ ...sandboxFields(options, ['url']), allowedSchemes: ['https'] }); } catch (error) { throw sandboxMizarError(error, 'openAppUpdate'); }
      return run('openAppUpdate', 'SYSTEM_ERROR', () => api.openURL(value));
    },
    dispose() { if (disposed) return; disposed = true; for (const cancel of [...pending]) cancel(); },
  };
}
