import { GifReader } from 'omggif';

export type FitMode = 'contain' | 'cover' | 'stretch';
export type ScaleFilter = 'bilinear' | 'nearest';
export type FrameSamplingMode = 'all' | 'count' | 'step';
export type SegmentationMode = 'motion-median' | 'motion-first' | 'luminance';
export type MorphologyMode = 'none' | 'close' | 'dilate' | 'erode';
export type BitmapPackingMode = 'horizontal-msb' | 'horizontal-lsb' | 'vertical-page';
export type BitmapSyntaxFormat = 'c-header' | 'hex-text' | 'json';

export interface DecodedGifFrame {
  index: number;
  width: number;
  height: number;
  delayMs: number;
  rgba: Uint8ClampedArray;
}

export interface DecodedGifResult {
  fileName: string;
  width: number;
  height: number;
  frameCount: number;
  totalDurationMs: number;
  frames: DecodedGifFrame[];
}

export interface ProcessingConfig {
  targetWidth: number;
  targetHeight: number;
  fitMode: FitMode;
  scaleFilter: ScaleFilter;
  samplingMode: FrameSamplingMode;
  targetFrameCount: number;
  frameStep: number;
  segmentationMode: SegmentationMode;
  threshold: number;
  despeckle: boolean;
  morphology: MorphologyMode;
  invert: boolean;
  packingMode: BitmapPackingMode;
  syntaxFormat: BitmapSyntaxFormat;
}

export interface ProcessedFrame {
  outputIndex: number;
  sourceFrameIndex: number;
  delayMs: number;
  width: number;
  height: number;
  resizedRgba: Uint8ClampedArray;
  bwRgba: Uint8ClampedArray;
  mask: Uint8Array;
  foregroundRatio: number;
  bitmapBytes: Uint8Array;
  pngDataUrl: string;
  frameFileName: string;
  bitmapFileName: string;
  bitmapCode: string;
}

export interface ProcessedGifBatch {
  width: number;
  height: number;
  frames: ProcessedFrame[];
  combinedHeaderName: string;
  combinedHeaderCode: string;
  manifestJsonName: string;
  manifestJsonCode: string;
}

export function decodeGifBytes(bytes: Uint8Array, fileName: string): DecodedGifResult {
  const reader = new GifReader(bytes);
  const width = reader.width;
  const height = reader.height;
  const numFrames = reader.numFrames();

  if (numFrames <= 0 || width <= 0 || height <= 0) {
    throw new Error('The selected file does not contain valid GIF frames.');
  }

  const canvasBuffer = new Uint8ClampedArray(width * height * 4);
  const frames: DecodedGifFrame[] = [];
  let totalDurationMs = 0;

  for (let i = 0; i < numFrames; i++) {
    const info = reader.frameInfo(i);
    const delayMs = info.delay > 0 ? info.delay * 10 : 100;
    const prevSnapshot = info.disposal === 3 ? new Uint8ClampedArray(canvasBuffer) : null;

    reader.decodeAndBlitFrameRGBA(i, canvasBuffer);

    const frameCopy = new Uint8ClampedArray(canvasBuffer);
    frames.push({
      index: i,
      width,
      height,
      delayMs,
      rgba: frameCopy,
    });
    totalDurationMs += delayMs;

    if (info.disposal === 2) {
      for (let y = info.y; y < info.y + info.height; y++) {
        if (y < 0 || y >= height) continue;
        for (let x = info.x; x < info.x + info.width; x++) {
          if (x < 0 || x >= width) continue;
          const p = (y * width + x) * 4;
          canvasBuffer[p] = 0;
          canvasBuffer[p + 1] = 0;
          canvasBuffer[p + 2] = 0;
          canvasBuffer[p + 3] = 0;
        }
      }
    } else if (info.disposal === 3 && prevSnapshot) {
      canvasBuffer.set(prevSnapshot);
    }
  }

  return {
    fileName,
    width,
    height,
    frameCount: numFrames,
    totalDurationMs,
    frames,
  };
}

function selectSampledSourceFrames(
  sourceFrames: DecodedGifFrame[],
  config: ProcessingConfig
): DecodedGifFrame[] {
  const total = sourceFrames.length;
  if (total === 0) return [];

  if (config.samplingMode === 'all') {
    return sourceFrames;
  }

  if (config.samplingMode === 'step') {
    const step = Math.max(1, Math.min(total, Math.round(config.frameStep)));
    const selected: DecodedGifFrame[] = [];
    for (let i = 0; i < total; i += step) {
      selected.push(sourceFrames[i]);
    }
    return selected.length > 0 ? selected : [sourceFrames[0]];
  }

  // Time-weighted resampling to exact targetFrameCount
  const targetCount = Math.max(1, Math.min(240, Math.round(config.targetFrameCount)));
  if (targetCount === 1) {
    return [sourceFrames[0]];
  }

  const cumulativeTimes: number[] = [];
  let running = 0;
  for (let i = 0; i < total; i++) {
    running += sourceFrames[i].delayMs;
    cumulativeTimes.push(running);
  }
  const totalTime = running > 0 ? running : total * 100;
  const perSampleDelay = Math.max(20, Math.round(totalTime / targetCount));

  const selected: DecodedGifFrame[] = [];
  for (let k = 0; k < targetCount; k++) {
    const sampleTime = (k + 0.5) * (totalTime / targetCount);
    let idx = cumulativeTimes.findIndex((t) => sampleTime <= t);
    if (idx === -1) idx = total - 1;
    const src = sourceFrames[idx];
    selected.push({
      ...src,
      delayMs: perSampleDelay,
    });
  }
  return selected;
}

function resizeFrameRgba(
  srcFrame: DecodedGifFrame,
  targetWidth: number,
  targetHeight: number,
  fitMode: FitMode,
  scaleFilter: ScaleFilter,
  srcCanvas: HTMLCanvasElement,
  dstCanvas: HTMLCanvasElement
): Uint8ClampedArray {
  srcCanvas.width = srcFrame.width;
  srcCanvas.height = srcFrame.height;
  const srcCtx = srcCanvas.getContext('2d', { willReadFrequently: true });
  if (!srcCtx) throw new Error('Unable to initialize source 2D canvas context.');

  const srcImage = new ImageData(new Uint8ClampedArray(srcFrame.rgba), srcFrame.width, srcFrame.height);
  srcCtx.putImageData(srcImage, 0, 0);

  dstCanvas.width = targetWidth;
  dstCanvas.height = targetHeight;
  const dstCtx = dstCanvas.getContext('2d', { willReadFrequently: true });
  if (!dstCtx) throw new Error('Unable to initialize resize 2D canvas context.');

  dstCtx.clearRect(0, 0, targetWidth, targetHeight);
  dstCtx.imageSmoothingEnabled = scaleFilter === 'bilinear';
  if (scaleFilter === 'bilinear') {
    dstCtx.imageSmoothingQuality = 'high';
  }

  if (fitMode === 'stretch') {
    dstCtx.drawImage(srcCanvas, 0, 0, targetWidth, targetHeight);
  } else {
    const srcAspect = srcFrame.width / srcFrame.height;
    const dstAspect = targetWidth / targetHeight;
    let drawW = targetWidth;
    let drawH = targetHeight;
    let drawX = 0;
    let drawY = 0;

    if (fitMode === 'contain') {
      if (srcAspect > dstAspect) {
        drawW = targetWidth;
        drawH = Math.max(1, Math.round(targetWidth / srcAspect));
        drawY = Math.round((targetHeight - drawH) / 2);
      } else {
        drawH = targetHeight;
        drawW = Math.max(1, Math.round(targetHeight * srcAspect));
        drawX = Math.round((targetWidth - drawW) / 2);
      }
    } else {
      // cover
      if (srcAspect > dstAspect) {
        drawH = targetHeight;
        drawW = Math.max(1, Math.round(targetHeight * srcAspect));
        drawX = Math.round((targetWidth - drawW) / 2);
      } else {
        drawW = targetWidth;
        drawH = Math.max(1, Math.round(targetWidth / srcAspect));
        drawY = Math.round((targetHeight - drawH) / 2);
      }
    }

    dstCtx.drawImage(srcCanvas, drawX, drawY, drawW, drawH);
  }

  return dstCtx.getImageData(0, 0, targetWidth, targetHeight).data;
}

function computeTemporalMedianRgba(framesRgba: Uint8ClampedArray[], pixelCount: number): Uint8ClampedArray {
  const median = new Uint8ClampedArray(pixelCount * 4);
  const n = framesRgba.length;
  if (n === 0) return median;
  if (n === 1) {
    median.set(framesRgba[0]);
    return median;
  }

  const rVals = new Uint8Array(n);
  const gVals = new Uint8Array(n);
  const bVals = new Uint8Array(n);
  const aVals = new Uint8Array(n);
  const mid = n >> 1;

  for (let p = 0; p < pixelCount; p++) {
    const off = p * 4;
    for (let f = 0; f < n; f++) {
      const buf = framesRgba[f];
      rVals[f] = buf[off];
      gVals[f] = buf[off + 1];
      bVals[f] = buf[off + 2];
      aVals[f] = buf[off + 3];
    }
    rVals.sort();
    gVals.sort();
    bVals.sort();
    aVals.sort();

    median[off] = rVals[mid];
    median[off + 1] = gVals[mid];
    median[off + 2] = bVals[mid];
    median[off + 3] = aVals[mid];
  }

  return median;
}

function despeckleMask(mask: Uint8Array, width: number, height: number): Uint8Array {
  const out = new Uint8Array(mask);
  if (width < 3 || height < 3) return out;

  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const idx = y * width + x;
      let neighbors = 0;
      neighbors += mask[(y - 1) * width + (x - 1)];
      neighbors += mask[(y - 1) * width + x];
      neighbors += mask[(y - 1) * width + (x + 1)];
      neighbors += mask[y * width + (x - 1)];
      neighbors += mask[y * width + (x + 1)];
      neighbors += mask[(y + 1) * width + (x - 1)];
      neighbors += mask[(y + 1) * width + x];
      neighbors += mask[(y + 1) * width + (x + 1)];

      if (mask[idx] === 1 && neighbors <= 1) {
        out[idx] = 0;
      } else if (mask[idx] === 0 && neighbors >= 7) {
        out[idx] = 1;
      }
    }
  }
  return out;
}

function dilateMask(mask: Uint8Array, width: number, height: number): Uint8Array {
  const out = new Uint8Array(mask.length);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let hit = 0;
      for (let dy = -1; dy <= 1 && !hit; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= height) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          if (nx < 0 || nx >= width) continue;
          if (mask[ny * width + nx] === 1) {
            hit = 1;
            break;
          }
        }
      }
      out[y * width + x] = hit;
    }
  }
  return out;
}

function erodeMask(mask: Uint8Array, width: number, height: number): Uint8Array {
  const out = new Uint8Array(mask.length);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let allSet = 1;
      for (let dy = -1; dy <= 1 && allSet; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= height) {
          allSet = 0;
          break;
        }
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          if (nx < 0 || nx >= width || mask[ny * width + nx] === 0) {
            allSet = 0;
            break;
          }
        }
      }
      out[y * width + x] = allSet;
    }
  }
  return out;
}

function applyMorphology(mask: Uint8Array, width: number, height: number, mode: MorphologyMode): Uint8Array {
  if (mode === 'dilate') return dilateMask(mask, width, height);
  if (mode === 'erode') return erodeMask(mask, width, height);
  if (mode === 'close') return erodeMask(dilateMask(mask, width, height), width, height);
  return mask;
}

function segmentFrameToBinaryMask(
  frameRgba: Uint8ClampedArray,
  referenceRgba: Uint8ClampedArray | null,
  prevRgba: Uint8ClampedArray | null,
  width: number,
  height: number,
  config: ProcessingConfig
): Uint8Array {
  const pixelCount = width * height;
  const rawMask = new Uint8Array(pixelCount);

  if (config.segmentationMode === 'luminance') {
    const thresh = config.threshold;
    for (let p = 0; p < pixelCount; p++) {
      const off = p * 4;
      const a = frameRgba[off + 3];
      if (a < 64) {
        rawMask[p] = 0;
        continue;
      }
      const luma = 0.299 * frameRgba[off] + 0.587 * frameRgba[off + 1] + 0.114 * frameRgba[off + 2];
      rawMask[p] = luma >= thresh ? 1 : 0;
    }
  } else {
    const bg = referenceRgba ?? prevRgba ?? frameRgba;
    const thresh = config.threshold;

    for (let p = 0; p < pixelCount; p++) {
      const off = p * 4;
      const a = frameRgba[off + 3];
      const bgA = bg[off + 3];

      // Handle transparent GIF background cleanly
      if (bgA < 64) {
        rawMask[p] = a >= 96 ? 1 : 0;
        continue;
      }
      if (a < 64) {
        rawMask[p] = 0;
        continue;
      }

      const dR = Math.abs(frameRgba[off] - bg[off]);
      const dG = Math.abs(frameRgba[off + 1] - bg[off + 1]);
      const dB = Math.abs(frameRgba[off + 2] - bg[off + 2]);

      const perceptualDist = Math.sqrt(0.299 * dR * dR + 0.587 * dG * dG + 0.114 * dB * dB);
      const maxChanDiff = Math.max(dR, dG, dB);
      let score = 0.65 * perceptualDist + 0.35 * maxChanDiff;

      // In motion-first mode, also blend neighbor frame difference so moving subjects remain active
      if (config.segmentationMode === 'motion-first' && prevRgba) {
        const pR = Math.abs(frameRgba[off] - prevRgba[off]);
        const pG = Math.abs(frameRgba[off + 1] - prevRgba[off + 1]);
        const pB = Math.abs(frameRgba[off + 2] - prevRgba[off + 2]);
        const prevDist = Math.sqrt(0.299 * pR * pR + 0.587 * pG * pG + 0.114 * pB * pB);
        score = Math.max(score, prevDist * 0.9);
      }

      rawMask[p] = score >= thresh ? 1 : 0;
    }
  }

  let processed = config.despeckle ? despeckleMask(rawMask, width, height) : rawMask;
  processed = applyMorphology(processed, width, height, config.morphology);

  if (config.invert) {
    for (let i = 0; i < processed.length; i++) {
      processed[i] = processed[i] === 1 ? 0 : 1;
    }
  }

  return processed;
}

export function packMonochromeBitmap(
  mask: Uint8Array,
  width: number,
  height: number,
  packingMode: BitmapPackingMode
): Uint8Array {
  if (packingMode === 'vertical-page') {
    const pages = Math.ceil(height / 8);
    const bytes = new Uint8Array(pages * width);
    for (let page = 0; page < pages; page++) {
      for (let x = 0; x < width; x++) {
        let byteVal = 0;
        for (let bit = 0; bit < 8; bit++) {
          const y = page * 8 + bit;
          if (y < height && mask[y * width + x] === 1) {
            byteVal |= 1 << bit;
          }
        }
        bytes[page * width + x] = byteVal;
      }
    }
    return bytes;
  }

  const bytesPerRow = Math.ceil(width / 8);
  const bytes = new Uint8Array(bytesPerRow * height);
  const isMsb = packingMode === 'horizontal-msb';

  for (let y = 0; y < height; y++) {
    for (let byteCol = 0; byteCol < bytesPerRow; byteCol++) {
      let byteVal = 0;
      for (let bit = 0; bit < 8; bit++) {
        const x = byteCol * 8 + bit;
        if (x < width && mask[y * width + x] === 1) {
          byteVal |= isMsb ? 1 << (7 - bit) : 1 << bit;
        }
      }
      bytes[y * bytesPerRow + byteCol] = byteVal;
    }
  }

  return bytes;
}

function formatHexBytes(bytes: Uint8Array, bytesPerLine = 16): string {
  const lines: string[] = [];
  for (let i = 0; i < bytes.length; i += bytesPerLine) {
    const chunk: string[] = [];
    const end = Math.min(i + bytesPerLine, bytes.length);
    for (let j = i; j < end; j++) {
      chunk.push(`0x${bytes[j].toString(16).padStart(2, '0').toUpperCase()}`);
    }
    lines.push('  ' + chunk.join(', '));
  }
  return lines.join(',\n');
}

function formatSingleBitmapCode(
  bytes: Uint8Array,
  frameNumber: number,
  width: number,
  height: number,
  delayMs: number,
  packingMode: BitmapPackingMode,
  syntaxFormat: BitmapSyntaxFormat
): { extension: string; code: string } {
  const padded = String(frameNumber).padStart(3, '0');
  const symbol = `frame_${padded}`;

  if (syntaxFormat === 'json') {
    const hexArray = Array.from(bytes, (b) => `0x${b.toString(16).padStart(2, '0').toUpperCase()}`);
    return {
      extension: 'json',
      code: JSON.stringify(
        {
          frame: frameNumber,
          symbol,
          width,
          height,
          delayMs,
          packingMode,
          byteCount: bytes.length,
          bytes: Array.from(bytes),
          hex: hexArray,
        },
        null,
        2
      ),
    };
  }

  if (syntaxFormat === 'hex-text') {
    return {
      extension: 'txt',
      code: [
        `Frame ${padded} | ${width}x${height} | ${bytes.length} bytes | ${packingMode} | ${delayMs}ms`,
        formatHexBytes(bytes, 16),
        '',
      ].join('\n'),
    };
  }

  return {
    extension: 'h',
    code: [
      `#pragma once`,
      `#include <stdint.h>`,
      ``,
      `// Frame ${padded} (${width}x${height}, ${bytes.length} bytes, ${packingMode}, delay ${delayMs}ms)`,
      `// Bit 1 = White moving subject, Bit 0 = Black background`,
      `const uint16_t ${symbol}_width = ${width};`,
      `const uint16_t ${symbol}_height = ${height};`,
      `const uint16_t ${symbol}_delay_ms = ${delayMs};`,
      `const uint8_t ${symbol}_bitmap[${bytes.length}] = {`,
      formatHexBytes(bytes, 16),
      `};`,
      ``,
    ].join('\n'),
  };
}

function buildCombinedHeader(
  frames: ProcessedFrame[],
  width: number,
  height: number,
  packingMode: BitmapPackingMode
): string {
  const bytesPerFrame = frames[0]?.bitmapBytes.length ?? 0;
  const delays = frames.map((f) => f.delayMs).join(', ');

  const frameBlocks = frames
    .map((f, idx) => {
      const comma = idx < frames.length - 1 ? ',' : '';
      return `  {\n  ${formatHexBytes(f.bitmapBytes, 16).replace(/\n/g, '\n  ')}\n  }${comma}`;
    })
    .join('\n');

  return [
    `#pragma once`,
    `#include <stdint.h>`,
    ``,
    `// Monochrome Animation Bitmap Array (${frames.length} frames, ${width}x${height}, ${packingMode})`,
    `// Bit 1 = White moving subject (#FFFFFF), Bit 0 = Black background (#000000)`,
    `#define MONOFRAME_WIDTH ${width}`,
    `#define MONOFRAME_HEIGHT ${height}`,
    `#define MONOFRAME_COUNT ${frames.length}`,
    `#define MONOFRAME_BYTES_PER_FRAME ${bytesPerFrame}`,
    ``,
    `const uint16_t monoframe_delays_ms[MONOFRAME_COUNT] = { ${delays} };`,
    ``,
    `const uint8_t monoframe_bitmaps[MONOFRAME_COUNT][MONOFRAME_BYTES_PER_FRAME] = {`,
    frameBlocks,
    `};`,
    ``,
  ].join('\n');
}

export function processDecodedGif(
  decoded: DecodedGifResult,
  config: ProcessingConfig
): ProcessedGifBatch {
  const targetWidth = Math.max(1, Math.min(1024, Math.round(config.targetWidth)));
  const targetHeight = Math.max(1, Math.min(1024, Math.round(config.targetHeight)));

  const sampledSources = selectSampledSourceFrames(decoded.frames, config);
  const srcCanvas = document.createElement('canvas');
  const dstCanvas = document.createElement('canvas');
  const bwCanvas = document.createElement('canvas');
  bwCanvas.width = targetWidth;
  bwCanvas.height = targetHeight;
  const bwCtx = bwCanvas.getContext('2d', { willReadFrequently: true });
  if (!bwCtx) throw new Error('Unable to initialize monochrome output canvas.');

  const resizedFramesRgba = sampledSources.map((src) =>
    resizeFrameRgba(src, targetWidth, targetHeight, config.fitMode, config.scaleFilter, srcCanvas, dstCanvas)
  );

  // Build background reference using all resized frames (or all decoded frames resized if few sampled)
  let referencePool = resizedFramesRgba;
  if (config.segmentationMode === 'motion-median' && resizedFramesRgba.length < 4 && decoded.frames.length >= 4) {
    referencePool = decoded.frames
      .slice(0, Math.min(24, decoded.frames.length))
      .map((src) =>
        resizeFrameRgba(src, targetWidth, targetHeight, config.fitMode, config.scaleFilter, srcCanvas, dstCanvas)
      );
  }

  const pixelCount = targetWidth * targetHeight;
  const referenceRgba =
    config.segmentationMode === 'motion-median'
      ? computeTemporalMedianRgba(referencePool, pixelCount)
      : config.segmentationMode === 'motion-first'
        ? resizedFramesRgba[0] ?? null
        : null;

  const processedFrames: ProcessedFrame[] = [];

  for (let i = 0; i < sampledSources.length; i++) {
    const src = sampledSources[i];
    const resizedRgba = resizedFramesRgba[i];
    const prevRgba = i > 0 ? resizedFramesRgba[i - 1] : resizedFramesRgba[resizedFramesRgba.length - 1] ?? null;

    const mask = segmentFrameToBinaryMask(
      resizedRgba,
      referenceRgba,
      prevRgba,
      targetWidth,
      targetHeight,
      config
    );

    const bwRgba = new Uint8ClampedArray(pixelCount * 4);
    let fgCount = 0;
    for (let p = 0; p < pixelCount; p++) {
      const val = mask[p] === 1 ? 255 : 0;
      if (mask[p] === 1) fgCount++;
      const off = p * 4;
      bwRgba[off] = val;
      bwRgba[off + 1] = val;
      bwRgba[off + 2] = val;
      bwRgba[off + 3] = 255;
    }

    const bwImg = new ImageData(new Uint8ClampedArray(bwRgba), targetWidth, targetHeight);
    bwCtx.putImageData(bwImg, 0, 0);
    const pngDataUrl = bwCanvas.toDataURL('image/png');

    const bitmapBytes = packMonochromeBitmap(mask, targetWidth, targetHeight, config.packingMode);
    const frameNumber = i + 1;
    const padded = String(frameNumber).padStart(3, '0');
    const formatted = formatSingleBitmapCode(
      bitmapBytes,
      frameNumber,
      targetWidth,
      targetHeight,
      src.delayMs,
      config.packingMode,
      config.syntaxFormat
    );

    processedFrames.push({
      outputIndex: i,
      sourceFrameIndex: src.index,
      delayMs: src.delayMs,
      width: targetWidth,
      height: targetHeight,
      resizedRgba,
      bwRgba,
      mask,
      foregroundRatio: pixelCount > 0 ? fgCount / pixelCount : 0,
      bitmapBytes,
      pngDataUrl,
      frameFileName: `frame_${padded}.png`,
      bitmapFileName: `frame_${padded}.${formatted.extension}`,
      bitmapCode: formatted.code,
    });
  }

  const combinedHeaderCode = buildCombinedHeader(
    processedFrames,
    targetWidth,
    targetHeight,
    config.packingMode
  );

  const manifestJsonCode = JSON.stringify(
    {
      sourceFile: decoded.fileName,
      width: targetWidth,
      height: targetHeight,
      frameCount: processedFrames.length,
      packingMode: config.packingMode,
      bytesPerFrame: processedFrames[0]?.bitmapBytes.length ?? 0,
      frames: processedFrames.map((f) => ({
        index: f.outputIndex + 1,
        frameFile: f.frameFileName,
        bitmapFile: f.bitmapFileName,
        delayMs: f.delayMs,
        foregroundPercent: Number((f.foregroundRatio * 100).toFixed(2)),
        bytes: Array.from(f.bitmapBytes),
      })),
    },
    null,
    2
  );

  return {
    width: targetWidth,
    height: targetHeight,
    frames: processedFrames,
    combinedHeaderName: 'all_frames_bitmap.h',
    combinedHeaderCode,
    manifestJsonName: 'bitmaps.json',
    manifestJsonCode,
  };
}
