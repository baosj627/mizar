import type { RegionOption } from '@mizar/core';

export type MzBusinessId = string | number;
export interface MzContactItem { id: MzBusinessId; name: string; tel: string; isDefault?: boolean; disabled?: boolean }
export interface MzAddressItem extends MzContactItem { address: string }
export interface MzContactEditInfo { id?: MzBusinessId; name: string; tel: string; isDefault?: boolean }
export interface MzAddressEditInfo extends MzContactEditInfo { province: string; city: string; county: string; areaCode: string; addressDetail: string }
export interface MzCouponInfo {
  id: MzBusinessId; name: string; value: number; condition?: string; description?: string; reason?: string;
  /** Seconds since Unix epoch; omitted dates are not inferred. */
  startAt?: number; endAt?: number; valueDesc?: string; unitDesc?: string; disabled?: boolean;
}
export interface MzBusinessValidation { valid: boolean; errors: Record<string, string> }
export interface MzAreaSelection { selectedValues: string[]; selectedOptions: RegionOption[]; selectedIndexes: number[]; columnIndex?: number }

/** Ambiguous IDs never select a different record. No list mutation or reordering. */
export function businessItems<T extends { id: MzBusinessId }>(items: readonly T[] | undefined): T[] {
  if (!Array.isArray(items) || items.length > 2000) return [];
  const used = new Set<string>();
  for (const item of items) {
    if (!item || (typeof item.id !== 'string' && typeof item.id !== 'number') || (typeof item.id === 'number' && !Number.isFinite(item.id)) || String(item.id).length > 200) return [];
    const key = `${typeof item.id}:${item.id}`;
    if (used.has(key)) return [];
    used.add(key);
  }
  return items.slice();
}
/** Amounts for Coupon and SubmitBar are integer cents; reject NaN/negative/fractional values. */
export function businessMoney(cents: unknown, decimals = 2): string | null {
  if (typeof cents !== 'number' || !Number.isSafeInteger(cents) || cents < 0) return null;
  const length = Number.isInteger(decimals) && decimals >= 0 && decimals <= 4 ? decimals : 2;
  // Build the standard 2-digit fraction as a string to avoid losing a cent at MAX_SAFE_INTEGER.
  const integer = Math.floor(cents / 100); const fraction = String(cents % 100).padStart(2, '0');
  if (length >= 2) return `${integer}.${fraction}${'0'.repeat(length - 2)}`;
  const divisor = length === 1 ? 10 : 100;
  const rounded = Math.floor(cents / divisor) + (cents % divisor >= divisor / 2 ? 1 : 0);
  return length === 1 ? `${Math.floor(rounded / 10)}.${rounded % 10}` : String(rounded);
}
/** ProductCard follows display-price-in-yuan conventions, rather than the cents API. */
export function productPrice(price: unknown): string | null {
  if (typeof price !== 'string' && typeof price !== 'number') return null;
  const text = String(price);
  if (!/^\d{1,12}(?:\.\d{1,2})?$/.test(text)) return null;
  const [whole, fraction = ''] = text.split('.'); return `${whole.replace(/^0+(?=\d)/, '')}.${fraction.padEnd(2, '0')}`;
}
export function copyContact(info: Partial<MzContactEditInfo> | undefined): MzContactEditInfo {
  return { ...(info?.id === undefined ? {} : { id: info.id }), name: typeof info?.name === 'string' ? info.name : '', tel: typeof info?.tel === 'string' ? info.tel : '', isDefault: info?.isDefault === true };
}
export function copyAddress(info: Partial<MzAddressEditInfo> | undefined): MzAddressEditInfo {
  return { ...copyContact(info), province: info?.province ?? '', city: info?.city ?? '', county: info?.county ?? '', areaCode: info?.areaCode ?? '', addressDetail: info?.addressDetail ?? '' };
}
export function validateContact(info: MzContactEditInfo, telValidator?: (tel: string) => boolean): MzBusinessValidation {
  const errors: Record<string, string> = {};
  if (!info.name.trim()) errors.name = '请填写姓名';
  let validTel = false;
  try { validTel = telValidator ? telValidator(info.tel.trim()) === true : /^1[3-9]\d{9}$/.test(info.tel.trim()); } catch { validTel = false; }
  if (!validTel) errors.tel = '请填写正确的手机号码';
  return { valid: !Object.keys(errors).length, errors };
}
export function validateAddress(info: MzAddressEditInfo, options: { showArea: boolean; showDetail: boolean; telValidator?: (tel: string) => boolean }): MzBusinessValidation {
  const result = validateContact(info, options.telValidator);
  if (options.showArea && !info.areaCode) result.errors.areaCode = '请选择省 / 市 / 区';
  if (options.showDetail && !info.addressDetail.trim()) result.errors.addressDetail = '请填写详细地址';
  result.valid = !Object.keys(result.errors).length; return result;
}
export function regionPath(regions: readonly RegionOption[], code: string, depth = 3): RegionOption[] {
  if (!code || depth < 1) return [];
  for (const option of regions) {
    if (option.value === code) return [option];
    if (depth > 1 && Array.isArray(option.children)) { const found = regionPath(option.children, code, depth - 1); if (found.length) return [option, ...found]; }
  }
  return [];
}
export function areaSelection(regions: readonly RegionOption[], values: readonly string[], depth: number, columnIndex?: number): MzAreaSelection {
  const selectedOptions: RegionOption[] = [], selectedIndexes: number[] = []; let siblings = regions;
  for (const value of values.slice(0, depth)) {
    const index = siblings.findIndex(option => option.value === value); if (index < 0) break;
    const item = siblings[index]; selectedOptions.push(item); selectedIndexes.push(index); siblings = item.children ?? [];
  }
  return { selectedValues: selectedOptions.map(item => item.value), selectedOptions, selectedIndexes, ...(columnIndex === undefined ? {} : { columnIndex }) };
}
export function couponDates(info: MzCouponInfo): string {
  function date(seconds?: number) { if (typeof seconds !== 'number' || !Number.isFinite(seconds) || Math.abs(seconds) > 8640000000000) return ''; const value = new Date(seconds * 1000); if (!Number.isFinite(value.getTime())) return ''; return `${value.getUTCFullYear()}.${String(value.getUTCMonth() + 1).padStart(2, '0')}.${String(value.getUTCDate()).padStart(2, '0')}`; }
  const start = date(info.startAt), end = date(info.endAt); return start && end ? `${start} - ${end}` : end ? `有效期至 ${end}` : start ? `生效日期 ${start}` : '';
}
