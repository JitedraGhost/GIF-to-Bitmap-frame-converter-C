import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  FolderCheck,
  Pause,
  Play,
  Upload,
} from 'lucide-react';
import { CanvasPreview } from './components/CanvasPreview';
import { SavedFoldersView } from './components/SavedFoldersView';
import { SidebarControls } from './components/SidebarControls';
import {
  clearSavedFolders,
  downloadBatchAsZip,
  fetchSavedFolders,
  saveBatchToDiskFolders,
  type DiskExportSummary,
  type SavedFoldersResponse,
} from './lib/exportClient';
import {
  decodeGifBytes,
  processDecodedGif,
  type DecodedGifResult,
  type ProcessedGifBatch,
  type ProcessingConfig,
} from './lib/gifEngine';
import { createSampleGifBytes } from './lib/sampleGif';

type WorkspaceTab = 'preview' | 'bitmap' | 'folders';

const FRAMES_FOLDER = 'frames';
const BITMAP_FOLDER = 'bitmap_frames';

const DEFAULT_CONFIG: ProcessingConfig = {
  targetWidth: 128,
  targetHeight: 64,
  fitMode: 'stretch',
  scaleFilter: 'bilinear',
  samplingMode: 'all',
  targetFrameCount: 24,
  frameStep: 1,
  segmentationMode: 'motion-median',
  threshold: 38,
  despeckle: true,
  morphology: 'close',
  invert: false,
  packingMode: 'horizontal-msb',
  syntaxFormat: 'c-header',
};

export default function App() {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('preview');
  const [decodedGif, setDecodedGif] = useState<DecodedGifResult | null>(null);
  const [config, setConfig] = useState<ProcessingConfig>(DEFAULT_CONFIG);

  const [currentFrameIdx, setCurrentFrameIdx] = useState(0);
  const [isPlaying, setIsPlaying] = useState(true);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);

  const [parseError, setParseError] = useState<string | null>(null);
  const [exportStatus, setExportStatus] = useState<{
    saving: boolean;
    error: string | null;
    summary: DiskExportSummary | null;
  }>({ saving: false, error: null, summary: null });

  const [savedFolders, setSavedFolders] = useState<SavedFoldersResponse | null>(null);
  const [foldersLoading, setFoldersLoading] = useState(false);
  const [foldersError, setFoldersError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const loadGifBytes = useCallback((bytes: Uint8Array, fileName: string) => {
    try {
      setParseError(null);
      const decoded = decodeGifBytes(bytes, fileName);
      setDecodedGif(decoded);
      setConfig((prev) => ({ ...prev, targetFrameCount: decoded.frameCount }));
      setCurrentFrameIdx(0);
      setIsPlaying(true);
      setExportStatus({ saving: false, error: null, summary: null });
    } catch (err) {
      setParseError(err instanceof Error ? err.message : 'Unable to decode GIF file.');
    }
  }, []);

  const handleUploadFile = useCallback(
    async (file: File) => {
      if (!file.name.toLowerCase().endsWith('.gif') && file.type !== 'image/gif') {
        setParseError('Please upload a .gif file.');
        return;
      }
      const buf = new Uint8Array(await file.arrayBuffer());
      loadGifBytes(buf, file.name);
    },
    [loadGifBytes]
  );

  const handleLoadSample = useCallback(() => {
    const sample = createSampleGifBytes('walking-person');
    loadGifBytes(sample.bytes, sample.fileName);
  }, [loadGifBytes]);

  const processedBatch: ProcessedGifBatch | null = useMemo(() => {
    if (!decodedGif) return null;
    return processDecodedGif(decodedGif, config);
  }, [decodedGif, config]);

  const safeFrameIdx = processedBatch
    ? Math.min(currentFrameIdx, Math.max(0, processedBatch.frames.length - 1))
    : 0;

  const activeFrame = processedBatch?.frames[safeFrameIdx] ?? null;

  useEffect(() => {
    if (!isPlaying || !processedBatch || processedBatch.frames.length <= 1) return;
    if (activeTab !== 'preview') return;

    const timeoutMs = Math.max(25, activeFrame?.delayMs ?? 100);
    const timer = window.setTimeout(() => {
      setCurrentFrameIdx((prev) => (prev + 1) % processedBatch.frames.length);
    }, timeoutMs);

    return () => window.clearTimeout(timer);
  }, [isPlaying, processedBatch, safeFrameIdx, activeFrame, activeTab]);

  const refreshFolders = useCallback(async () => {
    setFoldersLoading(true);
    setFoldersError(null);
    try {
      const data = await fetchSavedFolders(FRAMES_FOLDER, BITMAP_FOLDER);
      setSavedFolders(data);
    } catch (err) {
      setFoldersError(err instanceof Error ? err.message : 'Unable to load saved folders.');
    } finally {
      setFoldersLoading(false);
    }
  }, []);

  useEffect(() => {
    if (activeTab === 'folders') {
      refreshFolders();
    }
  }, [activeTab, refreshFolders]);

  const handleSaveToFolders = async () => {
    if (!processedBatch) {
      fileInputRef.current?.click();
      return;
    }

    setExportStatus({ saving: true, error: null, summary: null });
    try {
      const summary = await saveBatchToDiskFolders(processedBatch, FRAMES_FOLDER, BITMAP_FOLDER);
      setExportStatus({ saving: false, error: null, summary });
      const folderData = await fetchSavedFolders(FRAMES_FOLDER, BITMAP_FOLDER);
      setSavedFolders(folderData);
    } catch (err) {
      setExportStatus({
        saving: false,
        error: err instanceof Error ? err.message : 'Failed to save folders.',
        summary: null,
      });
    }
  };

  const handleDownloadZip = async () => {
    if (!processedBatch || !decodedGif) return;
    await downloadBatchAsZip(processedBatch, FRAMES_FOLDER, BITMAP_FOLDER, decodedGif.fileName);
  };

  const handleClearFolders = async () => {
    setFoldersLoading(true);
    setFoldersError(null);
    try {
      await clearSavedFolders(FRAMES_FOLDER, BITMAP_FOLDER);
      await refreshFolders();
    } catch (err) {
      setFoldersError(err instanceof Error ? err.message : 'Failed to clear folders.');
      setFoldersLoading(false);
    }
  };

  const handleCopyCode = async () => {
    if (!processedBatch) return;
    await navigator.clipboard.writeText(processedBatch.combinedHeaderCode);
    setCopiedCode(true);
    window.setTimeout(() => setCopiedCode(false), 1800);
  };

  return (
    <div
      className="min-h-screen flex flex-col bg-[#F6F7F9] text-slate-900"
      onDragOver={(e) => {
        e.preventDefault();
        setIsDraggingFile(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setIsDraggingFile(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setIsDraggingFile(false);
        const file = e.dataTransfer.files?.[0];
        if (file) handleUploadFile(file);
      }}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept="image/gif,.gif"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) handleUploadFile(file);
          e.target.value = '';
        }}
      />

      {/* Simple 3-Zone Top Bar */}
      <header className="bg-white border-b border-slate-200 px-6 py-3.5 flex items-center justify-between gap-8 shrink-0">
        <a
          href="/"
          onClick={(e) => {
            e.preventDefault();
            setActiveTab('preview');
          }}
          className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
        >
          MonoFrame
        </a>

        <nav className="flex items-center gap-6 text-sm font-medium">
          {(
            [
              { id: 'preview', label: 'Preview' },
              { id: 'bitmap', label: 'Bitmap Array' },
              { id: 'folders', label: 'Saved Folders' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === tab.id
                  ? 'border-slate-900 text-slate-900 font-semibold'
                  : 'border-transparent text-slate-500 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </nav>

        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={handleSaveToFolders}
            disabled={exportStatus.saving}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-sky-600 hover:bg-sky-700 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {processedBatch ? (
              <>
                <FolderCheck className="w-4 h-4" />
                <span>{exportStatus.saving ? 'Saving...' : 'Save to Folders'}</span>
              </>
            ) : (
              <>
                <Upload className="w-4 h-4" />
                <span>Upload GIF</span>
              </>
            )}
          </button>
        </div>
      </header>

      <div className="flex-1 flex flex-col lg:flex-row min-h-0">
        <SidebarControls
          decodedGif={decodedGif}
          config={config}
          onChangeConfig={(patch) => setConfig((prev) => ({ ...prev, ...patch }))}
          onUploadFile={handleUploadFile}
          onLoadSample={handleLoadSample}
        />

        <main className="flex-1 min-w-0 flex flex-col">
          {parseError && (
            <div className="mx-6 mt-4 px-4 py-2.5 text-xs text-rose-800 bg-rose-50 border border-rose-200 rounded-lg">
              {parseError}
            </div>
          )}

          {exportStatus.error && (
            <div className="mx-6 mt-4 px-4 py-2.5 text-xs text-rose-800 bg-rose-50 border border-rose-200 rounded-lg">
              {exportStatus.error}
            </div>
          )}

          {exportStatus.summary && (
            <div className="mx-6 mt-4 px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs text-emerald-900 bg-emerald-50 border border-emerald-200 rounded-lg">
              <span>
                Saved {exportStatus.summary.savedFramesCount} PNG frames to{' '}
                <strong className="font-mono">{exportStatus.summary.framesPath}/</strong> and{' '}
                {exportStatus.summary.savedBitmapsCount} bitmap array files to{' '}
                <strong className="font-mono">{exportStatus.summary.bitmapPath}/</strong>.
              </span>
              <button
                type="button"
                onClick={() => setActiveTab('folders')}
                className="font-medium underline hover:no-underline whitespace-nowrap shrink-0 cursor-pointer"
              >
                Open Saved Folders
              </button>
            </div>
          )}

          {activeTab === 'folders' ? (
            <SavedFoldersView
              savedFolders={savedFolders}
              loading={foldersLoading}
              error={foldersError}
              onRefresh={refreshFolders}
              onClear={handleClearFolders}
            />
          ) : !processedBatch || !activeFrame ? (
            <div className="flex-1 p-6 flex items-center justify-center">
              <div
                className={`w-full max-w-xl p-10 bg-white border-2 border-dashed rounded-2xl text-center space-y-5 transition-colors ${
                  isDraggingFile ? 'border-sky-600 bg-sky-50/40' : 'border-slate-300'
                }`}
              >
                <div className="mx-auto w-11 h-11 rounded-xl bg-slate-900 text-white flex items-center justify-center">
                  <Upload className="w-5 h-5" />
                </div>

                <div className="space-y-1.5">
                  <h1 className="text-xl font-bold text-slate-900 text-balance">
                    Drop a GIF to resize and convert to black &amp; white
                  </h1>
                  <p className="text-sm text-slate-600">
                    Saves PNG frames in <span className="font-mono">./frames/</span> and monochrome
                    bitmap arrays in <span className="font-mono">./bitmap_frames/</span>.
                  </p>
                </div>

                <div className="flex flex-wrap items-center justify-center gap-3">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Upload className="w-4 h-4" />
                    <span>Choose GIF</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleLoadSample}
                    className="px-4 py-2.5 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Try Sample GIF
                  </button>
                </div>
              </div>
            </div>
          ) : activeTab === 'bitmap' ? (
            <div className="p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h2 className="text-lg font-semibold text-slate-900">
                    Monochrome Bitmap Array
                  </h2>
                  <p className="text-sm text-slate-500">
                    {processedBatch.frames.length} frames · {processedBatch.width}×
                    {processedBatch.height}px · {activeFrame.bitmapBytes.length} bytes per frame
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleCopyCode}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {copiedCode ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedCode ? 'Copied' : 'Copy C Array'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadZip}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Download ZIP</span>
                  </button>
                </div>
              </div>

              <pre className="p-4 bg-slate-950 text-slate-100 rounded-xl text-xs font-mono overflow-auto max-h-[600px] thin-scroll leading-relaxed">
                {processedBatch.combinedHeaderCode}
              </pre>
            </div>
          ) : (
            /* Main Simple Preview */
            <div className="flex-1 flex flex-col min-h-0">
              <div className="bg-white border-b border-slate-200 px-6 py-2.5 flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setIsPlaying((p) => !p)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                    <span>{isPlaying ? 'Pause' : 'Play'}</span>
                  </button>
                  <span className="text-xs font-mono tabular-nums text-slate-600">
                    Frame {safeFrameIdx + 1} / {processedBatch.frames.length} ·{' '}
                    {processedBatch.width}×{processedBatch.height}px
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleDownloadZip}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Download ZIP</span>
                  </button>
                </div>
              </div>

              <div className="flex-1 p-6 stage-grid-bg flex flex-col justify-center min-h-[340px]">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6 max-w-4xl w-full mx-auto">
                  <div className="space-y-2">
                    <div className="text-xs font-medium text-slate-300">Resized GIF</div>
                    <div className="h-[260px] sm:h-[300px] rounded-xl border border-slate-800 bg-black/70 p-4 flex items-center justify-center">
                      <CanvasPreview
                        rgba={activeFrame.resizedRgba}
                        width={processedBatch.width}
                        height={processedBatch.height}
                        className="w-full h-full"
                        label="Resized input GIF frame"
                      />
                    </div>
                  </div>

                  <div className="space-y-2">
                    <div className="text-xs font-medium text-slate-300">
                      Black &amp; White (White = Moving Person)
                    </div>
                    <div className="h-[260px] sm:h-[300px] rounded-xl border border-slate-800 bg-black p-4 flex items-center justify-center">
                      <CanvasPreview
                        rgba={activeFrame.bwRgba}
                        width={processedBatch.width}
                        height={processedBatch.height}
                        className="w-full h-full"
                        label="Black and white frame output"
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* Simple Frame Strip */}
              <div className="bg-white border-t border-slate-200 px-6 py-3">
                <div className="flex items-center gap-2 overflow-x-auto pb-1 thin-scroll">
                  {processedBatch.frames.map((frame, idx) => (
                    <button
                      key={frame.outputIndex}
                      type="button"
                      onClick={() => {
                        setIsPlaying(false);
                        setCurrentFrameIdx(idx);
                      }}
                      className={`shrink-0 rounded-lg border p-1 transition-all cursor-pointer ${
                        idx === safeFrameIdx
                          ? 'border-sky-600 ring-2 ring-sky-600/25 bg-sky-50'
                          : 'border-slate-200 bg-slate-50 hover:border-slate-400'
                      }`}
                    >
                      <div className="w-16 h-10 bg-black rounded overflow-hidden flex items-center justify-center">
                        <img
                          src={frame.pngDataUrl}
                          alt={frame.frameFileName}
                          referrerPolicy="no-referrer"
                          className="pixelated max-w-full max-h-full object-contain"
                        />
                      </div>
                      <div className="mt-0.5 text-[10px] font-mono tabular-nums text-slate-600 text-center">
                        {String(idx + 1).padStart(3, '0')}
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
