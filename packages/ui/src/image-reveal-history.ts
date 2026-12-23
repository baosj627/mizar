/** 仅保存最近成功显示的地址，不保存图片内容；有界 LRU 避免列表滚动导致内存增长。 */
export function createImageRevealHistory(limit = 256) {
  const displayed = new Set<string>();
  return {
    /** 查询候选不代表已经显示，也不改变 LRU；只有真实 load 才登记成功。 */
    hasDisplayed(source: string): boolean { return displayed.has(source); },
    firstDisplay(source: string): boolean {
      // 本地图片、内嵌图标和临时文件直接显示；缓存文件由调用者提供原始网络地址识别。
      if (!/^https?:\/\//i.test(source)) return false;
      const seen = displayed.delete(source);
      displayed.add(source);
      if (displayed.size > limit) displayed.delete(displayed.values().next().value!);
      return !seen;
    },
  };
}

export const imageRevealHistory = createImageRevealHistory();
