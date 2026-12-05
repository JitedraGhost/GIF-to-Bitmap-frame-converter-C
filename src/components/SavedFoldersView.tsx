import { useState } from 'react';
import { FolderOpen, RefreshCw, Trash2, ExternalLink } from 'lucide-react';
import type { SavedFoldersResponse } from '../lib/exportClient';

interface SavedFoldersViewProps {
  savedFolders: SavedFoldersResponse | null;
  loading: boolean;
  error: string | null;
  onRefresh: () => void;
  onClear: () => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function SavedFoldersView({
  savedFolders,
  loading,
  error,
  onRefresh,
  onClear,
}: SavedFoldersViewProps) {
  const [previewFrameName, setPreviewFrameName] = useState<string | null>(null);
  const [previewBitmapText, setPreviewBitmapText] = useState<{ name: string; content: string } | null>(null);

  const inspectBitmapFile = async (dir: string, name: string) => {
    try {
      const params = new URLSearchParams({ dir, name });
      const res = await fetch(`/api/exports/file?${params.toString()}`);
      if (!res.ok) return;
      const content = await res.text();
      setPreviewBitmapText({ name, content });
    } catch {
      // Ignore transient read error
    }
  };

  return (
    <div className="p-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">Saved Output Folders</h2>
          <p className="text-sm text-slate-500">
            Files written directly to workspace directories for frames and monochrome bitmap arrays.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            onClick={onClear}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-rose-700 bg-white border border-rose-200 hover:bg-rose-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Clear Folders</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3 text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg">
          {error}
        </div>
      )}

      {savedFolders && (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
          {/* Frames Folder Table */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <FolderOpen className="w-4 h-4 text-slate-500" />
                <span className="text-sm font-semibold font-mono text-slate-900">
                  {savedFolders.framesPath}/
                </span>
              </div>
              <span className="text-xs text-slate-500 tabular-nums">
                {savedFolders.frames.length} PNG files
              </span>
            </div>

            {savedFolders.frames.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">
                No frames saved yet. Click Save to Folders to write PNG frames here.
              </div>
            ) : (
              <div className="max-h-[420px] overflow-y-auto thin-scroll divide-y divide-slate-100">
                {savedFolders.frames.map((entry) => {
                  const fileUrl = `/api/exports/file?dir=${encodeURIComponent(
                    savedFolders.framesFolderName
                  )}&name=${encodeURIComponent(entry.name)}`;
                  return (
                    <div
                      key={entry.name}
                      className="px-4 py-2.5 flex items-center justify-between gap-4 hover:bg-slate-50 text-xs"
                    >
                      <button
                        type="button"
                        onClick={() => setPreviewFrameName(entry.name)}
                        className="font-mono text-slate-800 hover:text-sky-700 truncate text-left cursor-pointer"
                      >
                        {entry.name}
                      </button>
                      <div className="flex items-center gap-4 shrink-0">
                        <span className="font-mono tabular-nums text-slate-500">
                          {formatBytes(entry.sizeBytes)}
                        </span>
                        <a
                          href={fileUrl}
                          download={entry.name}
                          className="text-slate-500 hover:text-slate-900"
                          title={`Download ${entry.name}`}
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Bitmap Folder Table */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <FolderOpen className="w-4 h-4 text-slate-500" />
                <span className="text-sm font-semibold font-mono text-slate-900">
                  {savedFolders.bitmapPath}/
                </span>
              </div>
              <span className="text-xs text-slate-500 tabular-nums">
                {savedFolders.bitmaps.length} array files
              </span>
            </div>

            {savedFolders.bitmaps.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">
                No bitmap arrays saved yet. Click Save to Folders to write monochrome arrays here.
              </div>
            ) : (
              <div className="max-h-[420px] overflow-y-auto thin-scroll divide-y divide-slate-100">
                {savedFolders.bitmaps.map((entry) => {
                  const fileUrl = `/api/exports/file?dir=${encodeURIComponent(
                    savedFolders.bitmapFolderName
                  )}&name=${encodeURIComponent(entry.name)}`;
                  return (
                    <div
                      key={entry.name}
                      className="px-4 py-2.5 flex items-center justify-between gap-4 hover:bg-slate-50 text-xs"
                    >
                      <button
                        type="button"
                        onClick={() => inspectBitmapFile(savedFolders.bitmapFolderName, entry.name)}
                        className="font-mono text-slate-800 hover:text-sky-700 truncate text-left cursor-pointer"
                      >
                        {entry.name}
                      </button>
                      <div className="flex items-center gap-4 shrink-0">
                        <span className="font-mono tabular-nums text-slate-500">
                          {formatBytes(entry.sizeBytes)}
                        </span>
                        <a
                          href={fileUrl}
                          download={entry.name}
                          className="text-slate-500 hover:text-slate-900"
                          title={`Download ${entry.name}`}
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Optional inline inspection drawer for clicked saved file */}
      {savedFolders && previewFrameName && (
        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-mono font-medium text-slate-800">
              {savedFolders.framesPath}/{previewFrameName}
            </span>
            <button
              type="button"
              onClick={() => setPreviewFrameName(null)}
              className="text-xs text-slate-500 hover:text-slate-900 cursor-pointer"
            >
              Close Preview
            </button>
          </div>
          <div className="stage-grid-bg rounded-lg p-6 flex items-center justify-center">
            <img
              src={`/api/exports/file?dir=${encodeURIComponent(
                savedFolders.framesFolderName
              )}&name=${encodeURIComponent(previewFrameName)}`}
              alt={previewFrameName}
              referrerPolicy="no-referrer"
              className="pixelated max-h-64 object-contain bg-black border border-slate-700"
            />
          </div>
        </div>
      )}

      {savedFolders && previewBitmapText && (
        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-mono font-medium text-slate-800">
              {savedFolders.bitmapPath}/{previewBitmapText.name}
            </span>
            <button
              type="button"
              onClick={() => setPreviewBitmapText(null)}
              className="text-xs text-slate-500 hover:text-slate-900 cursor-pointer"
            >
              Close Inspector
            </button>
          </div>
          <pre className="p-4 bg-slate-950 text-slate-100 rounded-lg text-xs font-mono overflow-x-auto max-h-72 thin-scroll">
            {previewBitmapText.content}
          </pre>
        </div>
      )}
    </div>
  );
}
