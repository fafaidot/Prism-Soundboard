import React, { useEffect, useState } from 'react';
import { Pause, Play, Scissors, Check, AlertCircle } from 'lucide-react';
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
  hotkey: string;
  onChangeDuration: (seconds: number) => void;
  onSaveClip: () => Promise<boolean>;
}

const DURATION_OPTIONS = [15, 30, 60, 120];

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
  hotkey,
  onChangeDuration,
  onSaveClip,
}) => {
  const [status, setStatus] = useState<ReplayStatus | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [justSaved, setJustSaved] = useState(false);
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
  const fillPct = Math.min(100, Math.max(0, (buffered / target) * 100));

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

  const handleSave = async () => {
    if (isSaving) return;
    setIsSaving(true);
    try {
      const ok = await onSaveClip();
      if (ok) {
        setJustSaved(true);
        setTimeout(() => setJustSaved(false), 1800);
      }
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <section
      aria-label="Replay buffer controls"
      className="mb-5 rounded-xl bg-white/[0.025] border border-white/[0.07] px-3.5 py-2 flex flex-col gap-1.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        {/* Left: Quiet Live Status + Mini Inline Buffer Bar + Subtle Telemetry */}
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex items-center gap-2">
            <span
              className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                isActive ? 'bg-red-500/90' : 'bg-slate-600'
              }`}
            />
            <span className="text-[12px] font-medium text-slate-300">
              {isActive ? 'Replay' : 'Paused'}
            </span>
          </div>

          {/* Compact inline progress indicator */}
          <div className="flex items-center gap-2">
            <div className="w-16 h-1 rounded-full bg-white/[0.08] overflow-hidden">
              <div
                className="h-full rounded-full bg-slate-300/80 transition-[width] duration-300"
                style={{ width: `${isActive ? fillPct : 0}%` }}
              />
            </div>
            <span className="text-[11px] font-mono text-slate-500 tabular-nums">
              {isActive ? `${Math.min(buffered, target).toFixed(0)}/${target}s` : 'off'}
            </span>
          </div>

          {status && (
            <div className="hidden md:flex items-center gap-2.5 text-[11px] text-slate-500 font-mono tabular-nums pl-2.5 border-l border-white/[0.07]">
              <span>{formatEncoderLabel(status.encoder)}</span>
              <span>
                {formatRes(status.height)} {status.fps}
              </span>
              <span>{formatRam(status.bufferBytes)}</span>
            </div>
          )}
        </div>

        {/* Right: Quiet Duration Pills, Pause Toggle, Subtle Save Button */}
        <div className="flex items-center gap-2">
          <div
            role="group"
            aria-label="Buffer length"
            className="flex items-center bg-black/30 p-0.5 rounded-lg border border-white/[0.06]"
          >
            {DURATION_OPTIONS.map((dur) => (
              <button
                key={dur}
                type="button"
                onClick={() => onChangeDuration(dur)}
                className={`px-2 py-0.5 rounded-md text-[11px] font-mono tabular-nums transition-colors cursor-pointer ${
                  durationSeconds === dur
                    ? 'bg-white/[0.1] text-slate-100'
                    : 'text-slate-500 hover:text-slate-300'
                }`}
              >
                {dur >= 60 ? `${dur / 60}m` : `${dur}s`}
              </button>
            ))}
          </div>

          <button
            type="button"
            disabled={isToggling}
            onClick={handleToggleBuffer}
            title={isActive ? 'Pause replay buffer' : 'Resume replay buffer'}
            className="w-7 h-7 rounded-lg bg-white/[0.03] hover:bg-white/[0.07] border border-white/[0.07] text-slate-400 hover:text-white flex items-center justify-center transition-colors cursor-pointer disabled:opacity-40"
          >
            {isActive ? <Pause size={12} /> : <Play size={12} className="fill-current ml-0.5" />}
          </button>

          <button
            type="button"
            disabled={isSaving || !isActive || buffered < 1.5}
            onClick={handleSave}
            className={`h-7 px-2.5 rounded-lg border text-[11.5px] font-medium flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
              justSaved
                ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300'
                : 'bg-white/[0.05] hover:bg-white/[0.1] border-white/[0.1] hover:border-white/[0.18] text-slate-200 hover:text-white'
            }`}
          >
            {justSaved ? (
              <>
                <Check size={12} />
                <span>Saved</span>
              </>
            ) : (
              <>
                <Scissors size={12} className="text-slate-300" />
                <span>{isSaving ? 'Saving...' : 'Save clip'}</span>
                <kbd className="px-1 py-0.2 rounded bg-white/[0.06] text-[9.5px] font-mono text-slate-400">
                  {hotkey}
                </kbd>
              </>
            )}
          </button>
        </div>
      </div>

      {status?.lastError && !isActive && (
        <div className="flex items-center gap-1.5 text-[11px] text-amber-300/80 pt-1">
          <AlertCircle size={12} className="shrink-0" />
          <span className="truncate">{status.lastError}</span>
        </div>
      )}
    </section>
  );
};
