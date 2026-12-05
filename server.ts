import express from 'express';
import type { Request, Response } from 'express';
import fs from 'fs';
import path from 'path';
import { createServer as createViteServer } from 'vite';

const WORKSPACE_ROOT = path.resolve(process.cwd());
const RESERVED_DIRS = new Set([
  'src',
  'dist',
  'node_modules',
  'public',
  'server',
  'skills',
  'build',
  'coverage',
]);
const FOLDER_NAME_RE = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,39}$/;
const FILE_NAME_RE = /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,79}$/;
const ALLOWED_EXTENSIONS = new Set(['.png', '.h', '.c', '.txt', '.json']);
const MAX_FRAME_COUNT = 500;
const MAX_PNG_BYTES = 4 * 1024 * 1024;
const MAX_TEXT_BYTES = 4 * 1024 * 1024;

interface ExportFramePayload {
  filename: string;
  pngBase64: string;
}

interface ExportTextPayload {
  filename: string;
  content: string;
}

interface ExportRequestBody {
  framesFolderName?: string;
  bitmapFolderName?: string;
  clearExisting?: boolean;
  frames?: ExportFramePayload[];
  bitmaps?: ExportTextPayload[];
}

interface SavedFileEntry {
  name: string;
  sizeBytes: number;
  modifiedAt: string;
}

function resolveSafeExportFolder(folderName: unknown): string {
  if (typeof folderName !== 'string' || !FOLDER_NAME_RE.test(folderName)) {
    throw new Error('Invalid folder name. Use letters, numbers, hyphens, or underscores only.');
  }
  if (RESERVED_DIRS.has(folderName.toLowerCase())) {
    throw new Error(`Folder name "${folderName}" is reserved.`);
  }
  const resolved = path.resolve(WORKSPACE_ROOT, folderName);
  if (!resolved.startsWith(WORKSPACE_ROOT + path.sep) || path.dirname(resolved) !== WORKSPACE_ROOT) {
    throw new Error('Folder path outside workspace.');
  }
  return resolved;
}

function resolveSafeFilePath(folderPath: string, filename: unknown, expectedExts: string[]): string {
  if (typeof filename !== 'string' || !FILE_NAME_RE.test(filename) || filename.includes('..')) {
    throw new Error('Invalid filename.');
  }
  const ext = path.extname(filename).toLowerCase();
  if (!ALLOWED_EXTENSIONS.has(ext) || !expectedExts.includes(ext)) {
    throw new Error(`Disallowed file extension "${ext}".`);
  }
  const resolved = path.resolve(folderPath, filename);
  if (!resolved.startsWith(folderPath + path.sep)) {
    throw new Error('File path escapes target folder.');
  }
  return resolved;
}

function listFolderFiles(folderPath: string): SavedFileEntry[] {
  if (!fs.existsSync(folderPath)) {
    return [];
  }
  const stat = fs.statSync(folderPath);
  if (!stat.isDirectory()) {
    return [];
  }
  const entries = fs.readdirSync(folderPath, { withFileTypes: true });
  const results: SavedFileEntry[] = [];
  for (const entry of entries) {
    if (!entry.isFile()) {
      continue;
    }
    const ext = path.extname(entry.name).toLowerCase();
    if (!ALLOWED_EXTENSIONS.has(ext)) {
      continue;
    }
    const fullPath = path.resolve(folderPath, entry.name);
    if (!fullPath.startsWith(folderPath + path.sep)) {
      continue;
    }
    const fileStat = fs.statSync(fullPath);
    results.push({
      name: entry.name,
      sizeBytes: fileStat.size,
      modifiedAt: fileStat.mtime.toISOString(),
    });
  }
  results.sort((a, b) => a.name.localeCompare(b.name));
  return results;
}

function clearAllowedFilesInFolder(folderPath: string): void {
  if (!fs.existsSync(folderPath)) {
    return;
  }
  const entries = fs.readdirSync(folderPath, { withFileTypes: true });
  for (const entry of entries) {
    if (!entry.isFile()) {
      continue;
    }
    const ext = path.extname(entry.name).toLowerCase();
    if (!ALLOWED_EXTENSIONS.has(ext)) {
      continue;
    }
    const fullPath = path.resolve(folderPath, entry.name);
    if (fullPath.startsWith(folderPath + path.sep)) {
      fs.unlinkSync(fullPath);
    }
  }
}

async function startServer(): Promise<void> {
  const app = express();
  app.use(express.json({ limit: '50mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ status: 'ok' });
  });

  app.get('/api/exports', (req: Request, res: Response) => {
    try {
      const framesFolderName = typeof req.query.framesDir === 'string' && req.query.framesDir.trim()
        ? req.query.framesDir.trim()
        : 'frames';
      const bitmapFolderName = typeof req.query.bitmapDir === 'string' && req.query.bitmapDir.trim()
        ? req.query.bitmapDir.trim()
        : 'bitmap_frames';

      const framesDir = resolveSafeExportFolder(framesFolderName);
      const bitmapDir = resolveSafeExportFolder(bitmapFolderName);

      res.json({
        framesFolderName,
        bitmapFolderName,
        framesPath: `./${framesFolderName}`,
        bitmapPath: `./${bitmapFolderName}`,
        frames: listFolderFiles(framesDir),
        bitmaps: listFolderFiles(bitmapDir),
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid folder query.' });
    }
  });

  app.get('/api/exports/file', (req: Request, res: Response) => {
    try {
      const folderName = req.query.dir;
      const fileName = req.query.name;
      const folderPath = resolveSafeExportFolder(folderName);
      const filePath = resolveSafeFilePath(folderPath, fileName, ['.png', '.h', '.c', '.txt', '.json']);
      if (!fs.existsSync(filePath)) {
        res.status(404).json({ error: 'File not found.' });
        return;
      }
      const ext = path.extname(filePath).toLowerCase();
      const mimeMap: Record<string, string> = {
        '.png': 'image/png',
        '.h': 'text/plain; charset=utf-8',
        '.c': 'text/plain; charset=utf-8',
        '.txt': 'text/plain; charset=utf-8',
        '.json': 'application/json; charset=utf-8',
      };
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Type', mimeMap[ext] ?? 'application/octet-stream');
      res.sendFile(filePath);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid file request.' });
    }
  });

  app.post('/api/export', (req: Request, res: Response) => {
    try {
      const body = req.body as ExportRequestBody;
      const framesFolderName = (body.framesFolderName ?? 'frames').trim();
      const bitmapFolderName = (body.bitmapFolderName ?? 'bitmap_frames').trim();

      if (framesFolderName === bitmapFolderName) {
        res.status(400).json({ error: 'Frames folder and bitmap folder must have distinct names.' });
        return;
      }

      const framesDir = resolveSafeExportFolder(framesFolderName);
      const bitmapDir = resolveSafeExportFolder(bitmapFolderName);

      const frames = Array.isArray(body.frames) ? body.frames : [];
      const bitmaps = Array.isArray(body.bitmaps) ? body.bitmaps : [];

      if (frames.length === 0 || bitmaps.length === 0) {
        res.status(400).json({ error: 'Both frames and bitmap arrays are required for export.' });
        return;
      }
      if (frames.length > MAX_FRAME_COUNT || bitmaps.length > MAX_FRAME_COUNT + 4) {
        res.status(400).json({ error: `Export exceeds maximum ${MAX_FRAME_COUNT} frames.` });
        return;
      }

      fs.mkdirSync(framesDir, { recursive: true });
      fs.mkdirSync(bitmapDir, { recursive: true });

      if (body.clearExisting !== false) {
        clearAllowedFilesInFolder(framesDir);
        clearAllowedFilesInFolder(bitmapDir);
      }

      let totalBytes = 0;
      const savedFrames: string[] = [];
      for (const frame of frames) {
        const filePath = resolveSafeFilePath(framesDir, frame.filename, ['.png']);
        if (typeof frame.pngBase64 !== 'string') {
          throw new Error('Invalid frame PNG payload.');
        }
        const cleanedBase64 = frame.pngBase64.replace(/^data:image\/png;base64,/, '');
        const buffer = Buffer.from(cleanedBase64, 'base64');
        if (buffer.length === 0 || buffer.length > MAX_PNG_BYTES) {
          throw new Error(`Invalid PNG size for ${frame.filename}.`);
        }
        // Verify PNG magic signature
        const isPng =
          buffer.length >= 8 &&
          buffer[0] === 0x89 &&
          buffer[1] === 0x50 &&
          buffer[2] === 0x4e &&
          buffer[3] === 0x47;
        if (!isPng) {
          throw new Error(`Invalid PNG header for ${frame.filename}.`);
        }
        fs.writeFileSync(filePath, buffer);
        totalBytes += buffer.length;
        savedFrames.push(frame.filename);
      }

      const savedBitmaps: string[] = [];
      for (const item of bitmaps) {
        const filePath = resolveSafeFilePath(bitmapDir, item.filename, ['.h', '.c', '.txt', '.json']);
        if (typeof item.content !== 'string' || Buffer.byteLength(item.content, 'utf8') > MAX_TEXT_BYTES) {
          throw new Error(`Invalid bitmap array payload for ${item.filename}.`);
        }
        fs.writeFileSync(filePath, item.content, 'utf8');
        totalBytes += Buffer.byteLength(item.content, 'utf8');
        savedBitmaps.push(item.filename);
      }

      res.json({
        ok: true,
        framesFolderName,
        bitmapFolderName,
        framesPath: `./${framesFolderName}`,
        bitmapPath: `./${bitmapFolderName}`,
        savedFramesCount: savedFrames.length,
        savedBitmapsCount: savedBitmaps.length,
        totalBytes,
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Export failed.' });
    }
  });

  app.delete('/api/exports', (req: Request, res: Response) => {
    try {
      const framesFolderName = typeof req.query.framesDir === 'string' && req.query.framesDir.trim()
        ? req.query.framesDir.trim()
        : 'frames';
      const bitmapFolderName = typeof req.query.bitmapDir === 'string' && req.query.bitmapDir.trim()
        ? req.query.bitmapDir.trim()
        : 'bitmap_frames';

      const framesDir = resolveSafeExportFolder(framesFolderName);
      const bitmapDir = resolveSafeExportFolder(bitmapFolderName);
      clearAllowedFilesInFolder(framesDir);
      clearAllowedFilesInFolder(bitmapDir);

      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Clear failed.' });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(WORKSPACE_ROOT, 'dist');
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`MonoFrame server listening on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
