/** 一套 App 基座在同一个 JS 运行期不换渲染器。并发控件共用一次探测，无网络、
 * 无滚动/触摸监听。旧基座的缺省字段是正常结果，不重试；临时调用失败允许下次挂载再试。 */
export type MaterialSupport = 'none' | 'dark' | 'both';
interface MaterialCapabilities { tone: MaterialSupport; live: boolean }
const unavailable: MaterialCapabilities = Object.freeze({ tone: 'none', live: false });
export function createMaterialCapability(read: () => Promise<{ platform: string | null; supportsMaterialBackdrop?: boolean; supportsLightMaterialBackdrop?: boolean; supportsLiveMaterialBackdrop?: boolean }>) {
  let pending: Promise<MaterialCapabilities> | undefined;
  return () => pending ??= Promise.resolve().then(read).then(
    (info): MaterialCapabilities => {
      if (info?.supportsMaterialBackdrop !== true || (info.platform !== 'ios' && info.platform !== 'harmony')) return unavailable;
      // iOS 原生材质负责响应低电量与辅助功能。鸿蒙普通 UI 能模糊，不代表推流时有足够余量。
      return { tone: info.supportsLightMaterialBackdrop === true ? 'both' : 'dark',
        live: info.platform === 'ios' || info.supportsLiveMaterialBackdrop === true };
    },
    () => { pending = undefined; return unavailable; }
  );
}
