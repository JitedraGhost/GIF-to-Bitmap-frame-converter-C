import JSZip from 'jszip';
import type { ProcessedGifBatch } from './gifEngine';

export interface SavedFolderEntry {
  name: string;
  sizeBytes: number;
  modifiedAt: string;
}

export interface SavedFoldersResponse {
  framesFolderName: string;
  bitmapFolderName: string;
  framesPath: string;
  bitmapPath: string;
  frames: SavedFolderEntry[];
  bitmaps: SavedFolderEntry[];
}

export interface DiskExportSummary {
  ok: boolean;
  framesFolderName: string;
  bitmapFolderName: string;
  framesPath: string;
  bitmapPath: string;
  savedFramesCount: number;
  savedBitmapsCount: number;
  totalBytes: number;
}

export async function saveBatchToDiskFolders(
  batch: ProcessedGifBatch,
  framesFolderName: string,
  bitmapFolderName: string
): Promise<DiskExportSummary> {
  const framesPayload = batch.frames.map((frame) => ({
    filename: frame.frameFileName,
    pngBase64: frame.pngDataUrl,
  }));

  const bitmapsPayload = [
    ...batch.frames.map((frame) => ({
      filename: frame.bitmapFileName,
      content: frame.bitmapCode,
    })),
    {
      filename: batch.combinedHeaderName,
      content: batch.combinedHeaderCode,
    },
    {
      filename: batch.manifestJsonName,
      content: batch.manifestJsonCode,
    },
  ];

  const response = await fetch('/api/export', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      framesFolderName,
      bitmapFolderName,
      clearExisting: true,
      frames: framesPayload,
      bitmaps: bitmapsPayload,
    }),
  });

  const data = await response.json();
  if (!response.ok) {
    throw new Error(typeof data?.error === 'string' ? data.error : 'Failed to save files to disk folders.');
  }
  return data as DiskExportSummary;
}

export async function fetchSavedFolders(
  framesFolderName: string,
  bitmapFolderName: string
): Promise<SavedFoldersResponse> {
  const params = new URLSearchParams({
    framesDir: framesFolderName,
    bitmapDir: bitmapFolderName,
  });
  const response = await fetch(`/api/exports?${params.toString()}`);
  const data = await response.json();
  if (!response.ok) {
    throw new Error(typeof data?.error === 'string' ? data.error : 'Failed to list saved folders.');
  }
  return data as SavedFoldersResponse;
}

export async function clearSavedFolders(
  framesFolderName: string,
  bitmapFolderName: string
): Promise<void> {
  const params = new URLSearchParams({
    framesDir: framesFolderName,
    bitmapDir: bitmapFolderName,
  });
  const response = await fetch(`/api/exports?${params.toString()}`, { method: 'DELETE' });
  const data = await response.json();
  if (!response.ok) {
    throw new Error(typeof data?.error === 'string' ? data.error : 'Failed to clear saved folders.');
  }
}

export async function downloadBatchAsZip(
  batch: ProcessedGifBatch,
  framesFolderName: string,
  bitmapFolderName: string,
  baseName: string
): Promise<void> {
  const zip = new JSZip();
  const framesDir = zip.folder(framesFolderName);
  const bitmapDir = zip.folder(bitmapFolderName);

  if (!framesDir || !bitmapDir) {
    throw new Error('Could not create folders inside ZIP archive.');
  }

  for (const frame of batch.frames) {
    const base64 = frame.pngDataUrl.replace(/^data:image\/png;base64,/, '');
    framesDir.file(frame.frameFileName, base64, { base64: true });
    bitmapDir.file(frame.bitmapFileName, frame.bitmapCode);
  }

  bitmapDir.file(batch.combinedHeaderName, batch.combinedHeaderCode);
  bitmapDir.file(batch.manifestJsonName, batch.manifestJsonCode);

  const blob = await zip.generateAsync({ type: 'blob' });
  const url = URL.createObjectURL(blob);
  const cleanName = baseName.replace(/\.gif$/i, '').replace(/[^a-zA-Z0-9_-]+/g, '_') || 'monoframe';
  const a = document.createElement('a');
  a.href = url;
  a.download = `${cleanName}_frames_and_bitmaps.zip`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
