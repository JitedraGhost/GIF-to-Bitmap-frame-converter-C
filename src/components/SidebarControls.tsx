import { useEffect, useRef, useState } from 'react';
import { Upload } from 'lucide-react';
import type { DecodedGifResult, ProcessingConfig } from '../lib/gifEngine';

interface SidebarControlsProps {
  decodedGif: DecodedGifResult | null;
  config: ProcessingConfig;
  onChangeConfig: (patch: Partial<ProcessingConfig>) => void;
  onUploadFile: (file: File) => void;
  onLoadSample: () => void;
}

export function SidebarControls({
  decodedGif,
  config,
  onChangeConfig,
  onUploadFile,
  onLoadSample,
}: SidebarControlsProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [widthDraft, setWidthDraft] = useState(String(config.targetWidth));
  const [heightDraft, setHeightDraft] = useState(String(config.targetHeight));
  const [framesDraft, setFramesDraft] = useState(String(config.targetFrameCount));

  useEffect(() => {
    setWidthDraft(String(config.targetWidth));
  }, [config.targetWidth]);

  useEffect(() => {
    setHeightDraft(String(config.targetHeight));
  }, [config.targetHeight]);

  useEffect(() => {
    setFramesDraft(
      String(
        config.samplingMode === 'all'
          ? decodedGif?.frameCount ?? config.targetFrameCount
          : config.targetFrameCount
      )
    );
  }, [config.samplingMode, config.targetFrameCount, decodedGif?.frameCount]);

  const commitDimension = (
    raw: string,
    key: 'targetWidth' | 'targetHeight',
    setDraft: (val: string) => void,
    fallback: number
  ) => {
    const parsed = Math.round(Number(raw));
    if (!raw.trim() || Number.isNaN(parsed) || parsed < 1) {
      setDraft(String(fallback));
      return;
    }
    const clamped = Math.max(1, Math.min(1024, parsed));
    setDraft(String(clamped));
    onChangeConfig({ [key]: clamped });
  };

  const commitFrameCount = (raw: string) => {
    const parsed = Math.round(Number(raw));
    const fallback =
      config.samplingMode === 'all'
        ? decodedGif?.frameCount ?? config.targetFrameCount
        : config.targetFrameCount;
    if (!raw.trim() || Number.isNaN(parsed) || parsed < 1) {
      setFramesDraft(String(fallback));
      return;
    }
    const clamped = Math.max(1, Math.min(240, parsed));
    setFramesDraft(String(clamped));
    onChangeConfig({ samplingMode: 'count', targetFrameCount: clamped });
  };

  return (
    <aside className="w-full lg:w-[290px] shrink-0 bg-white border-b lg:border-b-0 lg:border-r border-slate-200 p-5 space-y-6">
      {/* 1. Upload GIF */}
      <div className="space-y-2.5">
        <h2 className="text-sm font-semibold text-slate-900">1. Input GIF</h2>
        <input
          ref={fileInputRef}
          type="file"
          accept="image/gif,.gif"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) onUploadFile(file);
            e.target.value = '';
          }}
        />
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="w-full flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Upload className="w-4 h-4" />
          <span>{decodedGif ? 'Change GIF' : 'Upload GIF'}</span>
        </button>

        <button
          type="button"
          onClick={onLoadSample}
          className="w-full py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors cursor-pointer"
        >
          Load Sample Walking GIF
        </button>

        {decodedGif && (
          <div className="text-xs text-slate-500 pt-1">
            <div className="font-medium text-slate-800 truncate">{decodedGif.fileName}</div>
            <div className="font-mono tabular-nums mt-0.5">
              {decodedGif.width}×{decodedGif.height}px · {decodedGif.frameCount} frames
            </div>
          </div>
        )}
      </div>

      {/* 2. Custom Resize (exact W x H, no aspect ratio lock) */}
      <div className="space-y-2.5 pt-5 border-t border-slate-200">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900">2. Resize</h2>
          <div className="flex items-center gap-1">
            {[
              { label: '64×64', w: 64, h: 64 },
              { label: '128×64', w: 128, h: 64 },
            ].map((p) => (
              <button
                key={p.label}
                type="button"
                onClick={() => onChangeConfig({ targetWidth: p.w, targetHeight: p.h })}
                className={`px-2 py-0.5 text-[11px] font-mono tabular-nums rounded cursor-pointer transition-colors ${
                  config.targetWidth === p.w && config.targetHeight === p.h
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <label className="block space-y-1">
            <span className="text-xs text-slate-600">Width (px)</span>
            <input
              type="text"
              inputMode="numeric"
              value={widthDraft}
              onChange={(e) => {
                const digits = e.target.value.replace(/[^0-9]/g, '');
                setWidthDraft(digits);
                const parsed = Number(digits);
                if (digits && parsed >= 4 && parsed <= 1024) {
                  onChangeConfig({ targetWidth: parsed });
                }
              }}
              onBlur={() => commitDimension(widthDraft, 'targetWidth', setWidthDraft, config.targetWidth)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  commitDimension(widthDraft, 'targetWidth', setWidthDraft, config.targetWidth);
                }
              }}
              className="w-full px-3 py-1.5 text-sm font-mono tabular-nums text-slate-900 border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-sky-600"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-xs text-slate-600">Height (px)</span>
            <input
              type="text"
              inputMode="numeric"
              value={heightDraft}
              onChange={(e) => {
                const digits = e.target.value.replace(/[^0-9]/g, '');
                setHeightDraft(digits);
                const parsed = Number(digits);
                if (digits && parsed >= 4 && parsed <= 1024) {
                  onChangeConfig({ targetHeight: parsed });
                }
              }}
              onBlur={() =>
                commitDimension(heightDraft, 'targetHeight', setHeightDraft, config.targetHeight)
              }
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  commitDimension(heightDraft, 'targetHeight', setHeightDraft, config.targetHeight);
                }
              }}
              className="w-full px-3 py-1.5 text-sm font-mono tabular-nums text-slate-900 border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-sky-600"
            />
          </label>
        </div>

        <p className="text-xs text-slate-500">
          Direct custom size (no aspect ratio lock)
        </p>
      </div>

      {/* 3. Frame Count */}
      <div className="space-y-2.5 pt-5 border-t border-slate-200">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900">3. Frames</h2>
          <button
            type="button"
            onClick={() =>
              onChangeConfig({
                samplingMode: config.samplingMode === 'all' ? 'count' : 'all',
              })
            }
            className={`px-2 py-0.5 text-[11px] font-medium rounded cursor-pointer transition-colors ${
              config.samplingMode === 'all'
                ? 'bg-slate-900 text-white'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            {config.samplingMode === 'all' ? 'Using All' : 'Use All'}
          </button>
        </div>

        <label className="block space-y-1">
          <span className="text-xs text-slate-600">Number of frames to generate</span>
          <input
            type="text"
            inputMode="numeric"
            value={framesDraft}
            onChange={(e) => {
              const digits = e.target.value.replace(/[^0-9]/g, '');
              setFramesDraft(digits);
              const parsed = Number(digits);
              if (digits && parsed >= 1 && parsed <= 240) {
                onChangeConfig({ samplingMode: 'count', targetFrameCount: parsed });
              }
            }}
            onBlur={() => commitFrameCount(framesDraft)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commitFrameCount(framesDraft);
            }}
            className="w-full px-3 py-1.5 text-sm font-mono tabular-nums text-slate-900 border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-sky-600"
          />
        </label>
      </div>

      {/* 4. Black & White Subject Separation */}
      <div className="space-y-2.5 pt-5 border-t border-slate-200">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900">4. B&amp;W Sensitivity</h2>
          <span className="text-xs font-mono tabular-nums text-slate-700">{config.threshold}</span>
        </div>
        <input
          type="range"
          min={8}
          max={160}
          value={config.threshold}
          onChange={(e) => onChangeConfig({ threshold: Number(e.target.value) })}
          className="w-full accent-slate-900 cursor-pointer"
        />
        <p className="text-xs text-slate-500">
          White = moving person · Black = background
        </p>
      </div>
    </aside>
  );
}
