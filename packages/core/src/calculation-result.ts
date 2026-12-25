/** 只报告本次采用的结果来源，不传入金额、坐标或任务参数。 */
export interface CalculationOptions {
  onBackend?: (backend: 'native' | 'js') => void;
}

export function calculationResult<T>(options: CalculationOptions | undefined, backend: 'native' | 'js', value: T): T {
  try { options?.onBackend?.(backend); } catch { /* 诊断回调不能改变结果或触发重算。 */ }
  return value;
}
