export interface ContentRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Computes the rendered image rectangle inside a container using AspectRatio "contain".
 * Matches React Native <Image resizeMode="contain" /> and Qt VideoDisplayWidget::videoContentRect().
 */
export function computeContainRect(
  viewWidth: number,
  viewHeight: number,
  streamWidth: number,
  streamHeight: number
): ContentRect {
  if (viewWidth <= 0 || viewHeight <= 0) {
    return { x: 0, y: 0, width: 0, height: 0 };
  }
  if (streamWidth <= 0 || streamHeight <= 0) {
    return { x: 0, y: 0, width: viewWidth, height: viewHeight };
  }
  const scale = Math.min(viewWidth / streamWidth, viewHeight / streamHeight);
  const contentW = streamWidth * scale;
  const contentH = streamHeight * scale;
  const padX = (viewWidth - contentW) / 2;
  const padY = (viewHeight - contentH) / 2;
  return { x: padX, y: padY, width: contentW, height: contentH };
}

/**
 * Maps a point in container coordinates to normalized [0, 65535] coordinates
 * matching Desktop InputInjector and VideoDisplayWidget.
 */
export function mapPointToNormalized(
  pointX: number,
  pointY: number,
  rect: ContentRect
): { nx: number; ny: number } {
  if (rect.width <= 1 || rect.height <= 1) {
    return { nx: 32768, ny: 32768 };
  }
  const relX = Math.max(0, Math.min(1, (pointX - rect.x) / rect.width));
  const relY = Math.max(0, Math.min(1, (pointY - rect.y) / rect.height));
  return {
    nx: Math.max(0, Math.min(65535, Math.round(relX * 65535))),
    ny: Math.max(0, Math.min(65535, Math.round(relY * 65535))),
  };
}

/**
 * Maps normalized [0, 65535] coordinates back to container pixel coordinates.
 */
export function mapNormalizedToPoint(
  nx: number,
  ny: number,
  rect: ContentRect
): { x: number; y: number } {
  const clampedX = Math.max(0, Math.min(65535, nx));
  const clampedY = Math.max(0, Math.min(65535, ny));
  return {
    x: rect.x + (clampedX / 65535) * rect.width,
    y: rect.y + (clampedY / 65535) * rect.height,
  };
}
