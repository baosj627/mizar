import { sandboxFields, sandboxFailure, sandboxUtf8Size } from './sandbox-files.mjs';

import { wgs84ToGcj02 } from './geo-conversion.mjs';

/** 在任何异步等待之前读取有界自有数据字段，不执行属性 getter 或透传任意 URL。 */
export function snapshotMapNavigationWire(input) {
  const value = sandboxFields(input, ['requestId', 'latitude', 'longitude', 'coordinateSystem', 'name', 'address', 'title', 'timeout', 'signal']);
  const invalid = () => { throw sandboxFailure('INVALID_ARGUMENT', '导航目的地参数无效'); };
  if (typeof value.requestId !== 'string' || !/^[A-Za-z0-9_.:-]{1,160}$/.test(value.requestId)
      || typeof value.latitude !== 'number' || !Number.isFinite(value.latitude) || Math.abs(value.latitude) > 90
      || typeof value.longitude !== 'number' || !Number.isFinite(value.longitude) || Math.abs(value.longitude) > 180
      || !['wgs84', 'gcj02'].includes(value.coordinateSystem)
      || !Number.isInteger(value.timeout) || value.timeout < 1 || value.timeout > 600000) invalid();
  if (value.signal !== undefined && (!value.signal || typeof value.signal.addEventListener !== 'function' || typeof value.signal.removeEventListener !== 'function')) invalid();
  for (const key of ['name', 'address', 'title']) {
    if (typeof value[key] !== 'string' || sandboxUtf8Size(value[key]) > (key === 'title' ? 80 : 1000)
        || /[\u0000-\u001f\u007f-\u009f]/.test(value[key])) invalid();
  }
  return value;
}

/** 只构造固定服务商的 HTTPS 路线入口，不接受 URL、scheme、Key 或任意跳转目标。 */
export function mapNavigationURL(input) {
  const value = snapshotMapNavigationWire(input);
  const point = value.coordinateSystem === 'wgs84' ? wgs84ToGcj02(value.latitude, value.longitude) : value;
  // 目的地协议用半角逗号分段；只规整导航端展示名称，不修改业务保存的门店名。
  const name = (value.name.trim() || value.address.trim() || '目的地').replace(/,/g, '，');
  // URI 路线接口默认使用 GCJ-02；起点留空，由导航端自行取得当前位置和所需权限。
  // callnative 仅请求尝试交给客户端，不能据此宣称地图 App 已打开或导航已开始。
  return `https://uri.amap.com/navigation?to=${point.longitude.toFixed(6)},${point.latitude.toFixed(6)},${encodeURIComponent(name)}&mode=car&callnative=1&src=mizar`;
}
