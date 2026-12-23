/** vue-lynx 的 withModifiers 在回调上标识原生 catch，分发到 JS 之后再 stop 已经太晚。 */
export function usesLynxCatch(listener: unknown): boolean {
  if (Array.isArray(listener)) return listener.some(usesLynxCatch);
  return typeof listener === 'function' && (listener as { _lynxCatch?: boolean })._lynxCatch === true;
}
