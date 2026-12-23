export interface PeekWindow {
  width: number;
  height: number;
  safeTop?: number;
  safeBottom?: number;
  safeLeft?: number;
  safeRight?: number;
}

// 预览和飞图共用同一份逻辑像素坐标。首帧不等待查询节点，也不随内容回填而变化。
export function peekGeometry(screen: PeekWindow) {
  const x = screen.safeLeft ?? 0;
  const y = screen.safeTop ?? 0;
  const roomWidth = Math.max(1, screen.width - x - (screen.safeRight ?? 0) - 32);
  const roomHeight = Math.max(1, screen.height - y - (screen.safeBottom ?? 0) - 32);
  const horizontal = roomHeight < 474 && roomWidth >= 480;
  const compact = !horizontal && roomHeight < 444;
  const infoHeight = compact ? 88 : 110;
  const toolbarHeight = 60;
  const gap = 12;
  const width = horizontal
    ? Math.min(608, roomWidth, roomHeight + 280)
    : Math.min(386, roomWidth, Math.max(288, Math.round(roomWidth * 0.92)));
  // 给横屏的快捷操作保留足够触区，尤其是较窄的分屏窗。
  const imageWidth = horizontal ? Math.min(Math.round(width / 2), width - 258, roomHeight) : width;
  const imageHeight = horizontal ? imageWidth : Math.max(1, Math.min(width, roomHeight - infoHeight - gap - toolbarHeight));
  const cardHeight = horizontal ? imageHeight : imageHeight + infoHeight;
  const height = horizontal ? cardHeight : cardHeight + gap + toolbarHeight;
  const left = x + Math.round((roomWidth + 32 - width) / 2);
  const top = y + Math.round((roomHeight + 32 - height) / 2);
  return {
    imageFrame: { left, top, width: imageWidth, height: imageHeight },
    card: { left, top, width, height: cardHeight },
    toolbar: {
      left: horizontal ? left + imageWidth + 10 : left,
      top: horizontal ? top + cardHeight - toolbarHeight - 12 : top + cardHeight + gap,
      width: horizontal ? width - imageWidth - 20 : width,
      height: toolbarHeight
    },
    safeFrame: { left: x, top: y, width: roomWidth + 32, height: roomHeight + 32 },
    horizontal,
    compact
  };
}
