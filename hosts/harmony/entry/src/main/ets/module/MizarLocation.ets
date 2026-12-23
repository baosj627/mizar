import { geoLocationManager } from '@kit.LocationKit';
import { BusinessError, systemDateTime } from '@kit.BasicServicesKit';

export interface LocationArgs { requestId?: string; subscriptionId?: string; accuracy?: string; timeout?: number; latitude?: number; longitude?: number; maxAge?: number; maxAccuracy?: number }
export interface LocationInfo {
  latitude: number; longitude: number; accuracy: number; altitude: number | null;
  altitudeAccuracy: number | null; heading: number | null; speed: number | null;
  timestamp: number | null; coordinateSystem: string;
}
interface LocationFailure { code: string; message: string }
export interface LocationEvent { subscriptionId: string; location?: LocationInfo; error?: LocationFailure }
interface Subscribed { subscribed: boolean }
interface LocationState { available: boolean; enabled: boolean }
interface AddressResult { province: string; city: string; district: string; address: string; formattedAddress: string }
class GeocodeJob {
  settled: boolean = false;
  timer: number = -1;
  resolve: (value: Object | null) => void;
  reject: (error: MizarLocationError) => void;
  constructor(resolve: (value: Object | null) => void, reject: (error: MizarLocationError) => void) { this.resolve = resolve; this.reject = reject; }
}

export class MizarLocationError extends Error {
  code: string;
  constructor(code: string, message: string) { super(message); this.code = code; }
}

class LocationSession {
  key: string;
  id: string;
  watch: boolean;
  accuracy: string;
  started: number;
  established: boolean = false;
  timer: number = -1;
  listener: ((location: geoLocationManager.Location) => void) | null = null;
  resolve: (value: Object | null) => void;
  reject: (error: MizarLocationError) => void;
  constructor(key: string, id: string, watch: boolean, accuracy: string, resolve: (value: Object | null) => void, reject: (error: MizarLocationError) => void) {
    this.key = key; this.id = id; this.watch = watch; this.accuracy = accuracy;
    this.resolve = resolve; this.reject = reject;
    this.started = systemDateTime.getUptime(systemDateTime.TimeType.STARTUP, true);
  }
}

/** Foreground-only system fixes. All cancellation paths detach exact callbacks. */
export class MizarLocation {
  private sessions: Map<string, LocationSession> = new Map();
  private geocodes: Map<string, GeocodeJob> = new Map();
  private disposed: boolean = false;
  private observingErrors: boolean = false;
  private authorization: Promise<boolean> | null = null;
  private authorize: () => Promise<boolean>;
  private checkAuthorization: (() => Promise<boolean>) | undefined;
  private lifecycle: number = 0;
  private emit: (event: LocationEvent) => void;
  private onError: (error: geoLocationManager.LocationError) => void = (error: geoLocationManager.LocationError): void => {
    const denied = error === geoLocationManager.LocationError.LOCATING_FAILED_LOCATION_PERMISSION_DENIED ||
      error === geoLocationManager.LocationError.LOCATING_FAILED_BACKGROUND_PERMISSION_DENIED;
    this.failAll(denied ? 'PERMISSION_DENIED' : 'SYSTEM_ERROR', 'System location service failed.');
  };
  private onEnabled: (enabled: boolean) => void = (enabled: boolean): void => {
    if (!enabled) this.failAll('SYSTEM_ERROR', 'Location services were disabled.');
  };

  constructor(authorize: () => Promise<boolean>, emit: (event: LocationEvent) => void, checkAuthorization?: () => Promise<boolean>) { this.authorize = authorize; this.emit = emit; this.checkAuthorization = checkAuthorization; }

  static handles(action: string): boolean {
    return action === 'getLocation' || action === 'watchLocation' || action === 'cancelLocationRequest' || action === 'unwatchLocation' || action === 'getLocationState' || action === 'getLastKnownLocation' || action === 'reverseGeocode' || action === 'cancelReverseGeocode';
  }

  invoke(action: string, args: LocationArgs): Promise<Object | null> {
    if (action === 'getLastKnownLocation') return this.lastKnownLocation(args);
    if (action === 'getLocationState') {
      if (this.disposed) return Promise.reject(new MizarLocationError('CANCELLED', 'Location owner ended.'));
      try { const value: LocationState = {available: true, enabled: geoLocationManager.isLocationEnabled()}; return Promise.resolve(value); }
      catch (_) { return Promise.reject(new MizarLocationError('SYSTEM_ERROR', 'Location state is unavailable.')); }
    }
    if (action === 'reverseGeocode' || action === 'cancelReverseGeocode') return this.geocode(action, args);
    const watch = action === 'watchLocation' || action === 'unwatchLocation';
    const id = watch ? args?.subscriptionId : args?.requestId;
    if (typeof id !== 'string' || id.length === 0 || id.length > 128) return Promise.reject(new MizarLocationError('INVALID_ARGUMENT', 'Location id must contain 1 to 128 characters.'));
    const key = `${watch ? 'watch' : 'request'}:${id}`;
    if (action === 'cancelLocationRequest' || action === 'unwatchLocation') {
      const session = this.sessions.get(key);
      if (session) this.finish(session, 'CANCELLED', 'Location operation cancelled.', false);
      return Promise.resolve(null);
    }
    const accuracy = args.accuracy ?? 'balanced'; const timeout = args.timeout ?? 15000;
    if ((accuracy !== 'balanced' && accuracy !== 'high') || !Number.isInteger(timeout) || timeout < 1 || timeout > 120000) {
      return Promise.reject(new MizarLocationError('INVALID_ARGUMENT', 'Invalid location accuracy or timeout.'));
    }
    if (this.disposed || !this.foreground()) return Promise.reject(new MizarLocationError('CANCELLED', 'Location is available only while the app is in the foreground.'));
    if (this.sessions.has(key)) return Promise.reject(new MizarLocationError('INVALID_ARGUMENT', 'Location id is already active.'));
    return new Promise<Object | null>((resolve: (value: Object | null) => void, reject: (error: MizarLocationError) => void): void => {
      const session = new LocationSession(key, id, watch, accuracy, resolve, reject);
      this.sessions.set(key, session);
      session.timer = setTimeout((): void => { this.finish(session, 'TIMEOUT', 'Initial location timed out.', true); }, timeout);
      if (this.authorization === null) {
        this.authorization = this.authorize();
        this.authorization.then((): void => { this.authorization = null; }, (): void => { this.authorization = null; });
      }
      this.authorization.then((granted: boolean): void => {
        if (!this.active(session)) return;
        if (!granted) this.finish(session, 'PERMISSION_DENIED', 'Location permission was denied.', true);
        else this.start(session);
      }, (error: Error): void => {
        if (this.active(session)) this.finish(session, (error as BusinessError).code === 201 ? 'PERMISSION_DENIED' : 'SYSTEM_ERROR', 'Location authorization failed.', true);
      });
    });
  }

  private foreground(): boolean { return AppStorage.get<boolean>('mizarLocationForeground') === true; }
  private async lastKnownLocation(args: LocationArgs): Promise<LocationInfo | null> {
    const maxAge = args?.maxAge, maxAccuracy = args?.maxAccuracy;
    if (typeof maxAge !== 'number' || !Number.isInteger(maxAge) || maxAge < 1 || maxAge > 300000 ||
      typeof maxAccuracy !== 'number' || !Number.isFinite(maxAccuracy) || maxAccuracy <= 0 || maxAccuracy > 10000) {
      throw new MizarLocationError('INVALID_ARGUMENT', '位置缓存的时效或精度限制无效。');
    }
    if (this.disposed || !this.foreground()) throw new MizarLocationError('CANCELLED', '只能在有效的前台页面读取位置缓存。');
    if (!this.checkAuthorization) throw new MizarLocationError('UNSUPPORTED', '当前基座不支持只读检查定位授权。');
    const lifecycle = this.lifecycle;
    // 只查询现有授权，不复用会弹窗的 authorize，也不发起新定位采样。
    const granted = await this.checkAuthorization();
    if (this.disposed || !this.foreground() || lifecycle !== this.lifecycle) throw new MizarLocationError('CANCELLED', '位置缓存读取所属的页面已离开前台或结束。');
    if (!granted) throw new MizarLocationError('PERMISSION_DENIED', '尚未获得定位权限。');
    try {
      if (!geoLocationManager.isLocationEnabled()) throw new MizarLocationError('SYSTEM_ERROR', '系统定位服务未开启。');
      const raw = geoLocationManager.getLastLocation();
      if (!raw) return null;
      const now = Date.now(), boot = systemDateTime.getUptime(systemDateTime.TimeType.STARTUP, true);
      const age = now - raw.timeStamp, bootAge = (boot - raw.timeSinceBoot) / 1000000;
      // 同时校验真实采样时间和单调时钟，拒绝未来、过期、跨重启或时钟异常的缓存。
      if (!Number.isFinite(raw.latitude) || Math.abs(raw.latitude) > 90 || !Number.isFinite(raw.longitude) || Math.abs(raw.longitude) > 180 ||
        !Number.isFinite(raw.accuracy) || raw.accuracy < 0 || raw.accuracy > maxAccuracy ||
        !Number.isFinite(raw.timeStamp) || raw.timeStamp <= 0 || !Number.isFinite(age) || age < 0 || age > maxAge ||
        !Number.isFinite(raw.timeSinceBoot) || raw.timeSinceBoot <= 0 || !Number.isFinite(bootAge) || bootAge < 0 || bootAge > maxAge || Math.abs(age - bootAge) > 1000) return null;
      const vertical = raw.altitudeAccuracy;
      return {latitude: raw.latitude, longitude: raw.longitude, accuracy: raw.accuracy,
        altitude: Number.isFinite(raw.altitude) ? raw.altitude : null,
        altitudeAccuracy: vertical !== undefined && Number.isFinite(vertical) && vertical >= 0 ? vertical : null,
        heading: Number.isFinite(raw.direction) && raw.direction >= 0 && raw.direction < 360 ? raw.direction : null,
        speed: Number.isFinite(raw.speed) && raw.speed >= 0 ? raw.speed : null,
        timestamp: raw.timeStamp, coordinateSystem: 'wgs84'};
    } catch (error) {
      if (error instanceof MizarLocationError) throw error;
      const code = (error as BusinessError).code;
      // 系统没有缓存时不伪造坐标，交由业务继续进行实时定位。
      if (code === 3301200) return null;
      throw new MizarLocationError(code === 201 ? 'PERMISSION_DENIED' : code === 801 ? 'UNSUPPORTED' : 'SYSTEM_ERROR', '系统位置缓存暂不可用。');
    }
  }
  private finishGeocode(job: GeocodeJob, error?: MizarLocationError, result?: AddressResult): void {
    if (job.settled) return; job.settled = true; clearTimeout(job.timer);
    if (error) job.reject(error); else job.resolve(result ?? null);
  }
  private geocode(action: string, args: LocationArgs): Promise<Object | null> {
    const id = args.requestId ?? '';
    if (!id || id.length > 128) return Promise.reject(new MizarLocationError('INVALID_ARGUMENT', 'Invalid geocoder request id.'));
    if (action === 'cancelReverseGeocode') {
      const job = this.geocodes.get(id); if (job) this.finishGeocode(job, new MizarLocationError('CANCELLED', 'Reverse geocode cancelled.'));
      return Promise.resolve(null);
    }
    if (this.disposed || !this.foreground()) return Promise.reject(new MizarLocationError('CANCELLED', 'Geocoder requires an active foreground owner.'));
    const lat = args.latitude, lng = args.longitude;
    if (typeof lat !== 'number' || typeof lng !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return Promise.reject(new MizarLocationError('INVALID_ARGUMENT', 'Invalid WGS84 coordinates.'));
    if (this.geocodes.size >= 4 || this.geocodes.has(id)) return Promise.reject(new MizarLocationError('RESOURCE_EXHAUSTED', 'System geocoder is busy.'));
    return new Promise<Object | null>((resolve: (value: Object | null) => void, reject: (error: MizarLocationError) => void): void => {
      const job = new GeocodeJob(resolve, reject); this.geocodes.set(id, job);
      // LocationKit has no public cancellation method for this promise. Keep
      // its physical slot until completion, suppressing retired-owner results.
      job.timer = setTimeout((): void => { this.finishGeocode(job, new MizarLocationError('TIMEOUT', 'System geocoder timed out.')); }, 14000);
      const request: geoLocationManager.ReverseGeoCodeRequest = {latitude: lat, longitude: lng, locale: 'zh', maxItems: 1};
      try {
        geoLocationManager.getAddressesFromLocation(request).then((addresses: Array<geoLocationManager.GeoAddress>): void => {
          this.geocodes.delete(id);
          if (this.disposed || !this.foreground()) { this.finishGeocode(job, new MizarLocationError('CANCELLED', 'Geocoder owner ended.')); return; }
          if (addresses.length === 0) { this.finishGeocode(job, new MizarLocationError('SYSTEM_ERROR', 'System geocoder returned no address.')); return; }
          const address = addresses[0]; const province = address.administrativeArea ?? '';
          let city = address.locality ?? address.subAdministrativeArea ?? '';
          if (!city && ['北京市', '天津市', '上海市', '重庆市'].includes(province)) city = province;
          const district = address.subLocality ?? address.subAdministrativeArea ?? '';
          const formatted = [province, city === province ? '' : city, district, address.roadName ?? '', address.subRoadName ?? ''].join('');
          const result: AddressResult = {province, city, district, address: formatted, formattedAddress: formatted};
          this.finishGeocode(job, undefined, result);
        }, (_error: BusinessError): void => { this.geocodes.delete(id); this.finishGeocode(job, new MizarLocationError('SYSTEM_ERROR', 'System reverse geocoding failed.')); });
      } catch (_) { this.geocodes.delete(id); this.finishGeocode(job, new MizarLocationError('SYSTEM_ERROR', 'System reverse geocoding failed.')); }
    });
  }
  private active(session: LocationSession): boolean { return !this.disposed && this.sessions.get(session.key) === session; }

  private start(session: LocationSession): void {
    if (!this.active(session)) return;
    if (!this.foreground()) { this.finish(session, 'CANCELLED', 'App entered background.', true); return; }
    try {
      if (!geoLocationManager.isLocationEnabled()) { this.finish(session, 'SYSTEM_ERROR', 'Location services are disabled.', true); return; }
      if (!this.observingErrors) {
        geoLocationManager.on('locationError', this.onError);
        try { geoLocationManager.on('locationEnabledChange', this.onEnabled); }
        catch (error) { geoLocationManager.off('locationError', this.onError); throw error as Error; }
        this.observingErrors = true;
      }
      const request: geoLocationManager.LocationRequest = {
        priority: session.accuracy === 'high' ? geoLocationManager.LocationRequestPriority.ACCURACY : geoLocationManager.LocationRequestPriority.LOW_POWER,
        timeInterval: 1, distanceInterval: 0, maxAccuracy: 0
      };
      const listener = (location: geoLocationManager.Location): void => { this.receive(session, location); };
      session.listener = listener;
      geoLocationManager.on('locationChange', request, listener);
    } catch (error) {
      const code = (error as BusinessError).code;
      this.finish(session, code === 201 ? 'PERMISSION_DENIED' : code === 801 ? 'UNSUPPORTED' : 'SYSTEM_ERROR', 'Location request could not start.', true);
    }
  }

  private receive(session: LocationSession, raw: geoLocationManager.Location): void {
    if (!this.active(session)) return;
    if (!this.foreground()) { this.finish(session, 'CANCELLED', 'App entered background.', true); return; }
    // Official LocationKit uses WGS84, UTC milliseconds and boot-time nanoseconds.
    // Reject cached/invalid fixes instead of manufacturing a current timestamp.
    if (!Number.isFinite(raw.timeSinceBoot) || raw.timeSinceBoot < session.started ||
      !Number.isFinite(raw.latitude) || Math.abs(raw.latitude) > 90 || !Number.isFinite(raw.longitude) || Math.abs(raw.longitude) > 180 ||
      !Number.isFinite(raw.accuracy) || raw.accuracy < 0) return;
    const vertical = raw.altitudeAccuracy;
    const location: LocationInfo = {
      latitude: raw.latitude, longitude: raw.longitude, accuracy: raw.accuracy,
      altitude: Number.isFinite(raw.altitude) ? raw.altitude : null,
      altitudeAccuracy: vertical !== undefined && Number.isFinite(vertical) && vertical >= 0 ? vertical : null,
      heading: Number.isFinite(raw.direction) && raw.direction >= 0 && raw.direction <= 360 ? raw.direction % 360 : null,
      speed: Number.isFinite(raw.speed) && raw.speed >= 0 ? raw.speed : null,
      timestamp: Number.isFinite(raw.timeStamp) && raw.timeStamp > 0 ? raw.timeStamp : null, coordinateSystem: 'wgs84'
    };
    if (session.timer !== -1) { clearTimeout(session.timer); session.timer = -1; }
    if (session.watch) {
      const event: LocationEvent = { subscriptionId: session.id, location: location }; this.send(event);
      if (!session.established) { session.established = true; const value: Subscribed = { subscribed: true }; session.resolve(value); }
    } else { this.remove(session); session.resolve(location); }
  }

  private remove(session: LocationSession): void {
    this.sessions.delete(session.key);
    if (session.timer !== -1) clearTimeout(session.timer);
    const listener = session.listener; session.listener = null;
    if (listener !== null) { try { geoLocationManager.off('locationChange', listener); } catch (_) {} }
    if (this.sessions.size === 0 && this.observingErrors) {
      this.observingErrors = false;
      try { geoLocationManager.off('locationError', this.onError); } catch (_) {}
      try { geoLocationManager.off('locationEnabledChange', this.onEnabled); } catch (_) {}
    }
  }

  private finish(session: LocationSession, code: string, message: string, notify: boolean): void {
    if (this.sessions.get(session.key) !== session) return;
    this.remove(session);
    if (session.watch && session.established) {
      if (notify) { const error: LocationFailure = { code: code, message: message }; const event: LocationEvent = { subscriptionId: session.id, error: error }; this.send(event); }
    } else session.reject(new MizarLocationError(code, message));
  }

  private send(event: LocationEvent): void { try { this.emit(event); } catch (_) {} }
  private failAll(code: string, message: string): void {
    for (const job of this.geocodes.values()) this.finishGeocode(job, new MizarLocationError(code, message));
    const sessions = Array.from(this.sessions.values());
    for (const session of sessions) this.finish(session, code, message, true);
  }
  background(): void { this.lifecycle++; this.failAll('CANCELLED', 'App entered background.'); }
  dispose(): void { if (!this.disposed) { this.disposed = true; this.lifecycle++; this.failAll('CANCELLED', 'Runtime disposed.'); } }
}
