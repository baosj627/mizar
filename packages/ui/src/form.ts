/** Portable validation: no renderer, platform event or business endpoint. */
export type FormModel = Record<string, unknown>;
export interface FormRule {
  required?: boolean;
  min?: number;
  max?: number;
  pattern?: RegExp;
  message?: string;
  validator?: (value: unknown, model: Readonly<FormModel>) => boolean | string | void | Promise<boolean | string | void>;
}
export type FormRules = Record<string, FormRule | FormRule[]>;
export interface FormValidationResult { valid: boolean; errors: Record<string, string>; cancelled?: boolean }
export function isEmptyFormValue(value: unknown): boolean {
  return value == null || value === false || (typeof value === 'string' && !value.trim()) || (Array.isArray(value) && value.length === 0);
}
export async function validateFormValue(value: unknown, rules: FormRule[], model: Readonly<FormModel>): Promise<string | undefined> {
  for (const rule of rules) {
    if (rule.required && isEmptyFormValue(value)) return rule.message || '请填写此项';
    if (!rule.required && isEmptyFormValue(value)) continue;
    const size = typeof value === 'number' ? value : typeof value === 'string' || Array.isArray(value) ? value.length : undefined;
    if (rule.min !== undefined && size !== undefined && size < rule.min) return rule.message || `不得小于 ${rule.min}`;
    if (rule.max !== undefined && size !== undefined && size > rule.max) return rule.message || `不得大于 ${rule.max}`;
    if (rule.pattern && !new RegExp(rule.pattern.source, rule.pattern.flags).test(String(value))) return rule.message || '格式不正确';
    if (rule.validator) {
      try {
        const result = await rule.validator(value, model);
        if (result === false || typeof result === 'string') return typeof result === 'string' ? result || rule.message || '校验未通过' : rule.message || '校验未通过';
      } catch (error) { return rule.message || (error instanceof Error && error.message ? error.message : '校验未完成'); }
    }
  }
}
export function createFormValidator(getModel: () => FormModel, getRules: () => FormRules, changed: (errors: Record<string, string>) => void = () => {}) {
  let errors: Record<string, string> = {};
  const versions = new Map<string, number>();
  let disposed = false;
  let epoch = 0;
  const bump = (name: string) => { const version = (versions.get(name) ?? 0) + 1; versions.set(name, version); return version; };
  async function validate(names = Object.keys(getRules())): Promise<FormValidationResult> {
    if (disposed) return { valid: false, errors: {}, cancelled: true };
    const startEpoch = epoch;
    const snapshot = { ...getModel() };
    const rules = getRules();
    const requests = names.map(name => ({ name, version: bump(name), rules: Array.isArray(rules[name]) ? rules[name] as FormRule[] : rules[name] ? [rules[name] as FormRule] : [] }));
    const results = await Promise.all(requests.map(async request => ({ ...request, error: await validateFormValue(snapshot[request.name], request.rules, snapshot) })));
    if (disposed || startEpoch !== epoch || results.some(result => versions.get(result.name) !== result.version || !Object.is(getModel()[result.name], snapshot[result.name]))) return { valid: false, errors: { ...errors }, cancelled: true };
    const next = { ...errors };
    for (const result of results) { if (result.error) next[result.name] = result.error; else delete next[result.name]; }
    errors = next; changed({ ...errors });
    const selected = Object.fromEntries(names.filter(name => errors[name]).map(name => [name, errors[name]]));
    return { valid: Object.keys(selected).length === 0, errors: selected };
  }
  function clearValidate(names?: string[]) {
    if (disposed) return;
    if (!names) { epoch += 1; errors = {}; } else for (const name of names) { bump(name); delete errors[name]; }
    changed({ ...errors });
  }
  return { validate: () => validate(), validateField: (name: string) => validate([name]), clearValidate, dispose() { disposed = true; epoch += 1; errors = {}; } };
}
