import { definePlugin } from '@mizar/plugin-sdk';
import type { PluginCallContext, PluginContext, PluginImplementation } from '@mizar/plugin-sdk';
import { MizarError } from '@mizar/core';
import type { LocationInfo } from '@mizar/core';
import { createCityResolver, type CityProvider } from './city.ts';
export type { CityProvider } from './city.ts';
// #ifdef MP-WEIXIN
import Taro from '@tarojs/taro';
// #endif

interface NativePort { invoke(action: string, args: string, callback: (value: unknown) => void): void }
declare const NativeModules: { MizarRuntime?: NativePort } | undefined;
let sequence = 0;
function nativeCall(action: string, input: Record<string, unknown>, call?: Pick<PluginCallContext, 'signal'>, ownCancel?: (cancel: () => void) => () => void): Promise<unknown> {
  const module = typeof NativeModules !== 'undefined' ? NativeModules?.MizarRuntime
    : (globalThis as {NativeModules?: {MizarRuntime?: NativePort}}).NativeModules?.MizarRuntime;
  if (!module?.invoke) return Promise.reject(new MizarError('UNSUPPORTED', 'System location extension is not installed in this base'));
  const requestId = `geocode-${Date.now()}-${++sequence}`;
  return new Promise((resolve, reject) => {
    let settled = false;
    let releaseOwner: (() => void) | undefined;
    const finish = (error?: MizarError, value?: unknown) => { if(settled)return;settled=true;clearTimeout(timer);call?.signal.removeEventListener('abort', cancel);releaseOwner?.();error?reject(error):resolve(value); };
    // 只有地理编码创建了可取消任务，状态/缓存读取不得误取消其他定位操作。
    const cancelNative = () => { if (action === 'reverseGeocode') { try { module.invoke('cancelReverseGeocode', JSON.stringify({requestId}), () => {}); } catch {} } };
    // 先终结当前任务，再通知原生；同步回执也不能把取消或超时反转为成功。
    const cancel = () => { if(settled)return; finish(new MizarError('CANCELLED', 'Location request cancelled')); cancelNative(); };
    const timer = setTimeout(() => { if(settled)return; finish(new MizarError('TIMEOUT', '系统定位扩展响应超时')); cancelNative(); }, 15000);
    releaseOwner = ownCancel?.(cancel);
    if (call?.signal.aborted) { cancel(); return; }
    call?.signal.addEventListener('abort', cancel, {once:true});
    try { module.invoke(action, JSON.stringify({...input,requestId}), value => {
      const result = value as {data?:unknown;error?:{code?:string;message?:string}} | null;
      if (result?.error) finish(new MizarError(result.error.code === 'CANCELLED' ? 'CANCELLED' : result.error.code === 'TIMEOUT' ? 'TIMEOUT' : result.error.code === 'PERMISSION_DENIED' ? 'PERMISSION_DENIED' : result.error.code === 'INVALID_ARGUMENT' ? 'INVALID_ARGUMENT' : result.error.code === 'UNSUPPORTED' ? 'UNSUPPORTED' : result.error.code === 'RESOURCE_EXHAUSTED' ? 'RESOURCE_EXHAUSTED' : 'SYSTEM_ERROR', result.error.message || '系统定位扩展调用失败'));
      else if (result && Object.prototype.hasOwnProperty.call(result,'data')) finish(undefined,result.data);
      else finish(new MizarError('SYSTEM_ERROR','Malformed system geocoder receipt'));
    }); } catch { finish(new MizarError('SYSTEM_ERROR','System geocoder bridge failed')); }
  });
}

function cachedLocation(value: unknown, maxAge: number, maxAccuracy: number): LocationInfo | null {
  if (value === null) return null;
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new MizarError('SYSTEM_ERROR', '系统位置缓存返回的数据无效');
  const raw = value as Record<string, unknown>;
  const finite = (item: unknown): item is number => typeof item === 'number' && Number.isFinite(item);
  const nullable = (item: unknown, minimum = -Infinity, maximum = Infinity) => item === null || (finite(item) && item >= minimum && item <= maximum);
  if (!finite(raw.latitude) || Math.abs(raw.latitude) > 90 || !finite(raw.longitude) || Math.abs(raw.longitude) > 180 ||
    !finite(raw.accuracy) || raw.accuracy < 0 || raw.coordinateSystem !== 'wgs84' ||
    !nullable(raw.altitude) || !nullable(raw.altitudeAccuracy, 0) || !nullable(raw.speed, 0) ||
    !(raw.heading === null || (finite(raw.heading) && raw.heading >= 0 && raw.heading < 360))) {
    throw new MizarError('SYSTEM_ERROR', '系统位置缓存返回的数据无效');
  }
  // 不给未知时间补当前时间；桥接返回后仍重新核对年龄和精度，避免延迟回调穿透限制。
  if (!finite(raw.timestamp) || raw.timestamp <= 0 || raw.timestamp > Date.now() || Date.now() - raw.timestamp > maxAge || raw.accuracy > maxAccuracy) return null;
  return {latitude: raw.latitude, longitude: raw.longitude, accuracy: raw.accuracy, altitude: raw.altitude as number | null,
    altitudeAccuracy: raw.altitudeAccuracy as number | null, heading: raw.heading as number | null, speed: raw.speed as number | null,
    timestamp: raw.timestamp, coordinateSystem: 'wgs84'};
}

function geocodeOwnerId(value: unknown): string {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_.:-]{1,128}$/.test(value)) {
    throw new MizarError('INVALID_ARGUMENT', '地址解析任务标识须为 1 到 128 位字母、数字或 _.:-');
  }
  return value;
}

export function createLocationPlugin(options: { cityProvider?: CityProvider } = {}) {
  return definePlugin({name:'location', version:'0.1.0', setup: context => setupLocation(context, options.cityProvider)});
}

function setupLocation(context: PluginContext, provider?: CityProvider): PluginImplementation {
  // 调用方标识只索引本插件拥有的任务，绝不直接用作可取消任意原生任务的桥接标识。
  const geocodeOwners = new Map<string | symbol, () => void>();
  const { resolveCity, clearCache } = createCityResolver(context.api, provider,
    (point, signal) => nativeCall('reverseGeocode', point, { signal }));
  context.onDispose?.(() => {
    for (const cancel of geocodeOwners.values()) cancel();
    clearCache();
  });
  function geocodeRequest(args: unknown) {
    const input = args as {latitude?:unknown; longitude?:unknown; requestId?:unknown; accuracy?:unknown; cacheScope?:unknown};
    if (typeof input?.latitude !== 'number' || !Number.isFinite(input.latitude) || Math.abs(input.latitude) > 90 ||
      typeof input.longitude !== 'number' || !Number.isFinite(input.longitude) || Math.abs(input.longitude) > 180)
      throw new MizarError('INVALID_ARGUMENT', 'Expected WGS84 latitude and longitude');
    if (context.target !== 'lynx') throw new MizarError('UNSUPPORTED', 'This target does not expose a system reverse geocoder');
    const ownerId = input.requestId === undefined ? Symbol() : geocodeOwnerId(input.requestId);
    if (geocodeOwners.has(ownerId)) throw new MizarError('INVALID_ARGUMENT', '地址解析任务标识正在使用中');
    const own = (cancel: () => void) => {
      geocodeOwners.set(ownerId, cancel);
      return () => { if (geocodeOwners.get(ownerId) === cancel) geocodeOwners.delete(ownerId); };
    };
    return { point: { latitude: input.latitude, longitude: input.longitude }, accuracy: input.accuracy, cacheScope: input.cacheScope, own };
  }
  return {methods:{
  async getLastKnownLocation(args, call){
    const input = args as {maxAge?: unknown; maxAccuracy?: unknown};
    if (typeof input?.maxAge !== 'number' || !Number.isInteger(input.maxAge) || input.maxAge < 1 || input.maxAge > 300000 ||
      typeof input.maxAccuracy !== 'number' || !Number.isFinite(input.maxAccuracy) || input.maxAccuracy <= 0 || input.maxAccuracy > 10000) {
      throw new MizarError('INVALID_ARGUMENT', 'maxAge 必须为 1 到 300000 毫秒的整数，maxAccuracy 必须大于 0 且不超过 10000 米');
    }
    if(context.target !== 'lynx') throw new MizarError('UNSUPPORTED', '当前平台不提供系统位置缓存');
    const value = await nativeCall('getLastKnownLocation', {maxAge: input.maxAge, maxAccuracy: input.maxAccuracy}, call);
    return cachedLocation(value, input.maxAge, input.maxAccuracy);
  },
  async getState(_args, call){
    if(context.target==='lynx')return nativeCall('getLocationState',{},call);
    // #ifdef MP-WEIXIN
    const setting = Taro.getSystemSetting();
    return {available:context.api.canIUse('getLocation'), enabled:typeof setting.locationEnabled==='boolean'?setting.locationEnabled:null};
    // #endif
    // #ifndef MP-WEIXIN
    // Browsers expose geolocation availability, not the system's GPS switch.
    return {available:context.api.canIUse('getLocation'),enabled:null};
    // #endif
  },
  async reverseGeocode(args,call){
    const { point, own } = geocodeRequest(args);
    return nativeCall('reverseGeocode', point, call, own);
  },
  async resolveCity(args,call){
    const { point, accuracy, cacheScope, own } = geocodeRequest(args);
    return resolveCity({ ...point, accuracy, cacheScope }, call?.signal, own);
  },
  async cancelReverseGeocode(args){
    const ownerId = geocodeOwnerId((args as {requestId?:unknown})?.requestId);
    if(context.target!=='lynx')throw new MizarError('UNSUPPORTED','当前平台不提供系统逆地理编码');
    const cancel = geocodeOwners.get(ownerId);
    cancel?.();
    return {cancelled: cancel !== undefined};
  }
  }};
}

export const locationPlugin = createLocationPlugin();
