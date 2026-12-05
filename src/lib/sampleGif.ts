import { GifWriter } from 'omggif';

export type SamplePresetId = 'walking-person' | 'jumping-runner';

/**
 * Generates a real animated binary GIF file in memory using omggif's GifWriter,
 * depicting a moving human figure across a static textured background so the
 * full GIF decode -> resize -> motion segmentation -> bitmap pipeline runs authentically.
 */
export function createSampleGifBytes(preset: SamplePresetId): {
  bytes: Uint8Array;
  fileName: string;
} {
  const width = 160;
  const height = 120;
  const frameCount = 24;

  // Palette indices:
  // 0: Sky blue (#5B8FB9)
  // 1: Distant building slate (#3E546D)
  // 2: Sidewalk warm gray (#8A8E94)
  // 3: Sidewalk seam dark (#64686E)
  // 4: Sun/lamp accent (#D8C27A)
  // 5: Person jacket/body (#D93829)
  // 6: Person skin/head (#F2C9A0)
  // 7: Person pants/shoes (#1E2430)
  const palette = [
    0x5b8fb9,
    0x3e546d,
    0x8a8e94,
    0x64686e,
    0xd8c27a,
    0xd93829,
    0xf2c9a0,
    0x1e2430,
  ];

  // Allocate generous buffer for LZW-encoded GIF
  const outBuf = new Uint8Array(width * height * frameCount * 2);
  const writer = new GifWriter(outBuf, width, height, { loop: 0, palette });

  const drawFilledRect = (
    grid: number[],
    x0: number,
    y0: number,
    w: number,
    h: number,
    colorIdx: number
  ) => {
    const xStart = Math.max(0, Math.round(x0));
    const yStart = Math.max(0, Math.round(y0));
    const xEnd = Math.min(width, Math.round(x0 + w));
    const yEnd = Math.min(height, Math.round(y0 + h));
    for (let y = yStart; y < yEnd; y++) {
      for (let x = xStart; x < xEnd; x++) {
        grid[y * width + x] = colorIdx;
      }
    }
  };

  const drawFilledCircle = (
    grid: number[],
    cx: number,
    cy: number,
    r: number,
    colorIdx: number
  ) => {
    const r2 = r * r;
    for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++) {
      if (y < 0 || y >= height) continue;
      for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
        if (x < 0 || x >= width) continue;
        const dx = x - cx;
        const dy = y - cy;
        if (dx * dx + dy * dy <= r2) {
          grid[y * width + x] = colorIdx;
        }
      }
    }
  };

  const drawThickLine = (
    grid: number[],
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    radius: number,
    colorIdx: number
  ) => {
    const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1) * 2;
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const x = x0 + (x1 - x0) * t;
      const y = y0 + (y1 - y0) * t;
      drawFilledCircle(grid, x, y, radius, colorIdx);
    }
  };

  // Pre-build static street/studio background
  const baseBg = new Array<number>(width * height).fill(0);
  // Skyline silhouettes
  drawFilledRect(baseBg, 8, 34, 28, 52, 1);
  drawFilledRect(baseBg, 44, 24, 34, 62, 1);
  drawFilledRect(baseBg, 92, 38, 26, 48, 1);
  drawFilledRect(baseBg, 126, 28, 26, 58, 1);
  // Subtle lit window & lamp posts
  drawFilledRect(baseBg, 54, 34, 5, 6, 4);
  drawFilledRect(baseBg, 64, 34, 5, 6, 4);
  drawFilledRect(baseBg, 134, 38, 5, 6, 4);
  // Ground sidewalk
  drawFilledRect(baseBg, 0, 86, width, 34, 2);
  drawFilledRect(baseBg, 0, 86, width, 2, 3);
  for (let gx = 20; gx < width; gx += 36) {
    drawFilledRect(baseBg, gx, 88, 2, 32, 3);
  }

  for (let f = 0; f < frameCount; f++) {
    const pixels = baseBg.slice();
    const progress = f / frameCount;
    const phase = progress * Math.PI * 2;

    if (preset === 'walking-person') {
      const cx = 24 + progress * (width - 48);
      const bob = Math.abs(Math.sin(phase * 2)) * 2.5;
      const hipY = 66 - bob;
      const shoulderY = 44 - bob;
      const headY = 32 - bob;

      const stride = Math.sin(phase * 2) * 12;
      const armSwing = Math.sin(phase * 2 + Math.PI) * 10;

      // Back arm & back leg
      drawThickLine(pixels, cx, shoulderY + 3, cx - armSwing, shoulderY + 18, 2.5, 5);
      drawThickLine(pixels, cx, hipY, cx - stride, 88, 3.2, 7);
      drawFilledRect(pixels, cx - stride - 2, 87, 7, 4, 7);

      // Torso
      drawThickLine(pixels, cx, shoulderY, cx, hipY, 6, 5);
      // Head
      drawFilledCircle(pixels, cx + 1, headY, 6.5, 6);
      drawFilledCircle(pixels, cx, headY - 2, 6, 7);
      drawFilledCircle(pixels, cx + 2, headY + 1, 5, 6);

      // Front leg & front arm
      drawThickLine(pixels, cx, hipY, cx + stride, 88, 3.2, 7);
      drawFilledRect(pixels, cx + stride - 2, 87, 7, 4, 7);
      drawThickLine(pixels, cx, shoulderY + 3, cx + armSwing, shoulderY + 18, 2.5, 5);
    } else {
      // Jumping runner
      const cx = 22 + progress * (width - 44);
      const jumpArc = Math.max(0, Math.sin(progress * Math.PI * 2)) * 20;
      const hipY = 66 - jumpArc;
      const shoulderY = 45 - jumpArc;
      const headY = 33 - jumpArc;
      const legKick = Math.sin(phase * 3) * 13;
      const armLift = Math.cos(phase * 3) * 11;

      drawThickLine(pixels, cx - 2, shoulderY + 3, cx - 10, shoulderY + 10 - armLift, 2.5, 5);
      drawThickLine(pixels, cx - 1, hipY, cx - legKick, hipY + 21, 3.2, 7);
      drawThickLine(pixels, cx + 2, shoulderY, cx, hipY, 6, 5);
      drawFilledCircle(pixels, cx + 3, headY, 6.5, 6);
      drawThickLine(pixels, cx + 1, hipY, cx + legKick, hipY + 20, 3.2, 7);
      drawThickLine(pixels, cx + 3, shoulderY + 3, cx + 12, shoulderY + 8 + armLift, 2.5, 5);
    }

    writer.addFrame(0, 0, width, height, pixels, { delay: 6 });
  }

  const len = writer.end();
  return {
    bytes: outBuf.slice(0, len),
    fileName: preset === 'walking-person' ? 'walking_person_sample.gif' : 'jumping_runner_sample.gif',
  };
}
