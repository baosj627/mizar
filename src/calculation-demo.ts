import type { Mizar } from '@mizar/core';

// 仅在用户点示例时构造固定样本，不读取业务金额或设备定位。
export async function runCalculationDemo(api: Pick<Mizar, 'decimal' | 'geo'>) {
  let decimal = 'JS', geo = 'JS';
  const amounts = Array.from({ length: 128 }, (_, i) => i % 2 ? '-0.01' : '19.99');
  // 折返点各停留一次。预期删除重复采样，保留全部折点和首尾原记录。
  const track = Array.from({ length: 512 }, (_, i) => ({
    latitude: (Math.floor(i / 2) % 2) * 0.001,
    longitude: Math.floor(i / 2) * 0.0001,
    coordinateSystem: 'wgs84' as const
  }));
  const [sum, kept] = await Promise.all([
    api.decimal.sumAsync(amounts, { onBackend: value => { if (value === 'native') decimal = 'Rust'; } }),
    api.geo.simplifyAsync(track, 5, { onBackend: value => { if (value === 'native') geo = 'Rust'; } })
  ]);
  const valid = sum === '1278.72' && kept.length === 256 && kept[0] === track[0] && kept[255] === track[511]
    && kept.every((point, i) => point === track[2 * i] || point === track[2 * i + 1]);
  return (valid ? '校验通过' : '结果异常') + ' · 金额 ' + sum + '（' + decimal + '）· 轨迹 512 → ' + kept.length + ' 点（' + geo + '）';
}
