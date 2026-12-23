/** Native WeChat page options retain URI escapes, unlike public Mizar queries. */
export function normalizeTaroPageQuery(options: Record<string, unknown> | null | undefined): Record<string, string> {
  const decode = (value: string) => {
    try { return decodeURIComponent(value); } catch { return value; }
  };
  // Decode exactly once. A literal "+" is not a form-encoded space, and a
  // business value such as "%2F" must survive when the URL carried "%252F".
  // fromEntries keeps "__proto__" an ordinary own field.
  // Taro 为 $taroPath 生成实例身份时注入此字段；它不属于原生 URL 的业务参数。
  // 不能让 useLoad 比 page.options 多一个键，导致宿主再次认领为新业务页面。
  return Object.fromEntries(Object.entries(options ?? {}).filter(([name]) => name !== '$taroTimestamp')
    .map(([name, value]) => [decode(name), decode(String(value))]));
}
