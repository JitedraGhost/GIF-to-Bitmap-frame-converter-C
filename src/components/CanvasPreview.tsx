import { useEffect, useRef } from 'react';

interface CanvasPreviewProps {
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
  showPixelGrid?: boolean;
  oledStyle?: boolean;
  className?: string;
  label?: string;
}

export function CanvasPreview({
  rgba,
  width,
  height,
  showPixelGrid = false,
  oledStyle = false,
  className = '',
  label,
}: CanvasPreviewProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || width <= 0 || height <= 0) return;

    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const buffer = new Uint8ClampedArray(rgba);
    if (oledStyle) {
      // Simulate subtle phosphor OLED contrast while keeping pure black background
      for (let i = 0; i < buffer.length; i += 4) {
        if (buffer[i] > 127) {
          buffer[i] = 242;
          buffer[i + 1] = 248;
          buffer[i + 2] = 255;
        }
      }
    }

    const imageData = new ImageData(buffer, width, height);
    ctx.putImageData(imageData, 0, 0);
  }, [rgba, width, height, oledStyle]);

  return (
    <div className={`relative flex items-center justify-center overflow-hidden ${className}`}>
      <canvas
        ref={canvasRef}
        aria-label={label ?? 'Frame canvas preview'}
        className="pixelated h-full w-full object-contain"
      />
      {showPixelGrid && width <= 160 && height <= 160 && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-20"
          style={{
            backgroundImage:
              'linear-gradient(to right, rgba(148, 163, 184, 0.35) 1px, transparent 1px), linear-gradient(to bottom, rgba(148, 163, 184, 0.35) 1px, transparent 1px)',
            backgroundSize: `${100 / width}% ${100 / height}%`,
          }}
        />
      )}
    </div>
  );
}
