import {
  computeContainRect,
  mapPointToNormalized,
  mapNormalizedToPoint,
} from '../src/utils/touchMapping';

describe('touchMapping', () => {
  test('computes letterboxed contain rect for 16:9 stream in taller viewport', () => {
    // 1920x1080 (16:9) inside 800x600 -> scaled to 800x450, padY = 75
    const rect = computeContainRect(800, 600, 1920, 1080);
    expect(rect.x).toBeCloseTo(0);
    expect(rect.y).toBeCloseTo(75);
    expect(rect.width).toBeCloseTo(800);
    expect(rect.height).toBeCloseTo(450);
  });

  test('computes pillarboxed contain rect for portrait mobile stream in landscape/square viewport', () => {
    // 540x960 inside 360x340 -> scale = 340/960, width = 191.25, padX = 84.375
    const rect = computeContainRect(360, 340, 540, 960);
    expect(rect.height).toBeCloseTo(340);
    expect(rect.width).toBeCloseTo(191.25);
    expect(rect.x).toBeCloseTo(84.375);
    expect(rect.y).toBeCloseTo(0);
  });

  test('maps corners, center, and clamps out-of-bounds letterbox margins accurately', () => {
    const rect = computeContainRect(800, 600, 1920, 1080); // y: 75..525, x: 0..800

    expect(mapPointToNormalized(0, 75, rect)).toEqual({ nx: 0, ny: 0 });
    expect(mapPointToNormalized(800, 525, rect)).toEqual({ nx: 65535, ny: 65535 });
    expect(mapPointToNormalized(400, 300, rect)).toEqual({ nx: 32768, ny: 32768 });

    // Top-left margin above image clamps to y = 0
    expect(mapPointToNormalized(200, 10, rect)).toEqual({ nx: 16384, ny: 0 });
    // Bottom margin below image clamps to y = 65535
    expect(mapPointToNormalized(600, 590, rect)).toEqual({ nx: 49151, ny: 65535 });
  });

  test('round-trips normalized coordinates back to container coordinates', () => {
    const rect = computeContainRect(1000, 500, 1920, 1080);
    const norm = mapPointToNormalized(350, 125, rect);
    const pt = mapNormalizedToPoint(norm.nx, norm.ny, rect);
    expect(pt.x).toBeCloseTo(350, 0);
    expect(pt.y).toBeCloseTo(125, 0);
  });
});
