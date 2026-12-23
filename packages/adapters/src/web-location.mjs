/** Browser-owned foreground geolocation. No polling, maps, keys or background resume. */
export function createWebLocationRuntime(browser, options = {}) {
  const geo = browser?.navigator?.geolocation; const doc = browser?.document;
  const error = (code, message) => Object.assign(new Error(message), { code });
  const supported = !!geo?.watchPosition && !!geo?.clearWatch && !!doc?.addEventListener && !!doc?.removeEventListener && browser?.isSecureContext !== false;
  let disposed = false;
  const leases = new Set(); const requests = new Map(); const subscriptions = new Map();
  const hidden = () => { if (doc.visibilityState === 'hidden' || doc.hidden === true) for (const lease of [...leases]) lease.cancel(error('CANCELLED', 'Location ended when the application left the foreground')); };
  const normalize = position => {
    const c = position?.coords;
    const number = value => typeof value === 'number' && Number.isFinite(value) ? value : null;
    const nonnegative = value => number(value) !== null && value >= 0 ? value : null;
    if (!c || number(c.latitude) === null || Math.abs(c.latitude) > 90 || number(c.longitude) === null || Math.abs(c.longitude) > 180 || nonnegative(c.accuracy) === null) throw error('SYSTEM_ERROR', 'Browser returned invalid location coordinates');
    return { latitude: c.latitude, longitude: c.longitude, accuracy: c.accuracy, altitude: number(c.altitude), altitudeAccuracy: nonnegative(c.altitudeAccuracy),
      heading: nonnegative(c.heading) !== null && c.heading < 360 ? c.heading : null, speed: nonnegative(c.speed), timestamp: nonnegative(position.timestamp), coordinateSystem: 'wgs84' };
  };
  const create = (listener, input = {}) => {
    if (disposed) throw error('CANCELLED', 'Location runtime was disposed');
    if (!supported) throw error('UNSUPPORTED', 'Foreground geolocation requires a secure browser and watchPosition/clearWatch');
    if (doc.visibilityState === 'hidden' || doc.hidden === true) throw error('CANCELLED', 'Location requires a foreground application');
    const accuracy = input.accuracy ?? 'balanced'; const timeout = input.timeout ?? 15000;
    if (!['balanced', 'high'].includes(accuracy) || !Number.isInteger(timeout) || timeout < 1 || timeout > 120000 || typeof listener !== 'function') throw error('INVALID_ARGUMENT', 'Invalid location options');
    let stopped = false; let established = false; let registrationResolved = false; let watchId; let resolve; let reject;
    const ready = new Promise((done, fail) => { resolve = done; reject = fail; });
    const deliver = callback => { try { Promise.resolve(callback()).catch(() => {}); } catch { /* Callback errors are consumer owned. */ } };
    const finish = cause => {
      if (stopped) return;
      stopped = true; clearTimeout(timer); input.signal?.removeEventListener('abort', abort);
      if (watchId !== undefined) { try { geo.clearWatch(watchId); } catch { /* Detach the JS owner even if the browser is tearing down. */ } }
      leases.delete(lease); if (!leases.size) doc.removeEventListener('visibilitychange', hidden);
      if (!registrationResolved) reject(cause ?? error('CANCELLED', 'Location was cancelled'));
      else if (cause) deliver(() => input.onError?.(cause));
    };
    const abort = () => finish(error('CANCELLED', 'Location was cancelled'));
    const lease = { ready, stop: () => finish(), cancel: finish };
    const timer = setTimeout(() => finish(error('TIMEOUT', 'Initial location acquisition timed out')), timeout);
    if (!leases.size) doc.addEventListener('visibilitychange', hidden); leases.add(lease);
    input.signal?.addEventListener('abort', abort, { once: true });
    Promise.resolve().then(() => {
      if (stopped) return;
      if (input.signal?.aborted) { abort(); return; }
      try {
        watchId = geo.watchPosition(position => {
          if (stopped) return;
          let location; try { location = normalize(position); } catch (cause) { finish(cause); return; }
          const first = !established; established = true; clearTimeout(timer);
          deliver(() => listener(location));
          if (first) { if (stopped) reject(error('CANCELLED', 'Location was cancelled')); else { registrationResolved = true; resolve(lease.stop); } }
        }, cause => finish(error(cause?.code === 1 ? 'PERMISSION_DENIED' : cause?.code === 3 ? 'TIMEOUT' : 'SYSTEM_ERROR', cause?.message || 'Browser geolocation failed')),
        { enableHighAccuracy: accuracy === 'high', timeout, maximumAge: 0 });
        // Defend synchronous test/provider callbacks and cancellation during startup.
        if (stopped) geo.clearWatch(watchId);
      } catch (cause) { finish(error(cause?.name === 'SecurityError' || cause?.name === 'NotAllowedError' ? 'PERMISSION_DENIED' : 'SYSTEM_ERROR', cause?.message || String(cause))); }
    });
    return lease;
  };
  const validId = id => { if (typeof id !== 'string' || !id || id.length > 128) throw error('INVALID_ARGUMENT', 'Location id must contain 1 to 128 characters'); };
  const getLocation = async input => { let location; const lease = create(value => { location = value; }, input); try { await lease.ready; return location; } finally { lease.stop(); } };
  return {
    supported,
    getLocation,
    async watchLocation(listener, input) { return create(listener, input).ready; },
    async invoke(action, payload = {}) {
      if (action === 'cancelLocationRequest') { requests.get(payload.requestId)?.cancel(error('CANCELLED', 'Location acquisition was cancelled')); requests.delete(payload.requestId); return null; }
      if (action === 'unwatchLocation') { subscriptions.get(payload.subscriptionId)?.stop(); subscriptions.delete(payload.subscriptionId); return null; }
      if (action === 'getLocation') {
        validId(payload.requestId); if (requests.has(payload.requestId)) throw error('INVALID_ARGUMENT', 'Duplicate location request id');
        let location; const lease = create(value => { location = value; }, payload); requests.set(payload.requestId, lease);
        try { await lease.ready; return location; } finally { lease.stop(); if (requests.get(payload.requestId) === lease) requests.delete(payload.requestId); }
      }
      if (action === 'watchLocation') {
        validId(payload.subscriptionId); if (subscriptions.has(payload.subscriptionId)) throw error('INVALID_ARGUMENT', 'Duplicate location subscription id');
        if (!options.onLocationChange) throw error('UNSUPPORTED', 'Location event bridge is unavailable');
        const lease = create(location => options.onLocationChange({ subscriptionId: payload.subscriptionId, location }), { ...payload,
          onError: cause => { if (subscriptions.get(payload.subscriptionId) === lease) subscriptions.delete(payload.subscriptionId); options.onLocationChange({ subscriptionId: payload.subscriptionId, error: { code: cause.code || 'SYSTEM_ERROR', message: cause.message } }); },
        });
        subscriptions.set(payload.subscriptionId, lease);
        try { await lease.ready; return { subscribed: true }; } catch (cause) { if (subscriptions.get(payload.subscriptionId) === lease) subscriptions.delete(payload.subscriptionId); throw cause; }
      }
      throw error('UNSUPPORTED', 'Unknown location operation');
    },
    dispose() { if (disposed) return; disposed = true; for (const lease of [...leases]) lease.cancel(error('CANCELLED', 'Location runtime was disposed')); requests.clear(); subscriptions.clear(); },
  };
}
