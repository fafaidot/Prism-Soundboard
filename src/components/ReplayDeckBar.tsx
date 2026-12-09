import React, { useEffect, useState } from 'react';
import { Pause, Play } from 'lucide-react';
import { videoClipper } from '../services/videoClipper';

interface ReplayStatus {
  active: boolean;
  encoder: string;
  captureBackend: string;
  durationSeconds: number;
  bufferedSeconds: number;
  bufferBytes: number;
  gopCount: number;
  fps: number;
  width: number;
  height: number;
  lastError: string | null;
}

interface ReplayDeckBarProps {
  durationSeconds: number;
  hotkey?: string;
  onChangeDuration?: (seconds: number) => void;
  onSaveClip?: () => Promise<boolean>;
}

function formatEncoderLabel(encoder: string): string {
  switch (encoder) {
    case 'h264_nvenc':
      return 'NVENC';
    case 'h264_amf':
      return 'AMF';
    case 'h264_qsv':
      return 'QSV';
    case 'libx264':
      return 'x264';
    default:
      return 'GPU';
  }
}

function formatRes(height: number): string {
  if (!height) return '1080p';
  if (height >= 2160) return '4K';
  if (height >= 1440) return '1440p';
  if (height >= 1080) return '1080p';
  return `${height}p`;
}

function formatRam(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 MB';
  const mb = bytes / (1024 * 1024);
  return mb >= 100 ? `${Math.round(mb)} MB` : `${mb.toFixed(1)} MB`;
}

export const ReplayDeckBar: React.FC<ReplayDeckBarProps> = ({
  durationSeconds,
}) => {
  const [status, setStatus] = useState<ReplayStatus | null>(null);
  const [isToggling, setIsToggling] = useState(false);

  useEffect(() => {
    let mounted = true;
    const poll = async () => {
      const s = await videoClipper.getStatus();
      if (mounted && s) {
        setStatus(s);
      }
    };
    poll();
    const id = setInterval(poll, 1000);
    return () => {
      mounted = false;
      clearInterval(id);
    };
  }, []);

  const isActive = status?.active ?? false;
  const buffered = status?.bufferedSeconds ?? 0;
  const target = status?.durationSeconds || durationSeconds || 30;

  const handleToggleBuffer = async () => {
    if (isToggling) return;
    setIsToggling(true);
    try {
      if (isActive) {
        videoClipper.stopBuffer();
      } else {
        await videoClipper.startBuffer(durationSeconds);
      }
      const next = await videoClipper.getStatus();
      if (next) setStatus(next);
    } finally {
      setIsToggling(false);
    }
  };

  return (
    <div
      aria-label="Replay buffer status"
      className="flex items-center gap-2.5 text-[11.5px] tabular-nums"
      title={status?.lastError && !isActive ? status.lastError : undefined}
    >
      <div className="flex items-center gap-1.5">
        <span
          className={`w-1.5 h-1.5 rounded-full shrink-0 ${
            isActive ? 'bg-rose-500' : 'bg-zinc-600'
          }`}
        />
        <span className="text-zinc-300 font-medium">
          {isActive ? `${Math.min(buffered, target).toFixed(0)}/${target}s` : 'Paused'}
        </span>
      </div>

      {status && (
        <span className="hidden lg:inline text-zinc-500">
          {formatEncoderLabel(status.encoder)} · {formatRes(status.height)} {status.fps} · {formatRam(status.bufferBytes)}
        </span>
      )}

      <button
        type="button"
        disabled={isToggling}
        onClick={handleToggleBuffer}
        title={isActive ? 'Pause replay buffer' : 'Resume replay buffer'}
        aria-label={isActive ? 'Pause replay buffer' : 'Resume replay buffer'}
        className="w-7.5 h-7.5 rounded-[20px] bg-[#0e0e12] hover:bg-[#16161b] border border-white/[0.075] hover:border-white/[0.14] text-zinc-400 hover:text-white flex items-center justify-center transition-colors cursor-pointer disabled:opacity-40"
      >
        {isActive ? <Pause size={11.5} /> : <Play size={11.5} className="fill-current ml-0.5" />}
      </button>
    </div>
  );
};
