import React, { useRef, useState, useEffect, useCallback } from 'react';
import { VideoClipItem } from '../types';
import {
  X,
  Play,
  Pause,
  Maximize2,
  Minimize2,
  Volume2,
  VolumeX,
  Scissors,
  Music,
  FolderOpen,
  Copy,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Trash2,
} from 'lucide-react';

interface VideoPlayerModalProps {
  clip: VideoClipItem;
  accentColor: string;
  initialTrimMode?: boolean;
  onClose: () => void;
  onExtractToSoundboard: () => void;
  onOpenFolder: () => void;
  onCopyFile?: () => Promise<boolean>;
  onRename?: (newTitle: string) => void;
  onDelete?: () => Promise<void> | void;
  onSaveTrimmedClip?: (startSec: number, endSec: number, saveAsNew: boolean) => Promise<void>;
}

const SPEED_OPTIONS = [0.25, 0.5, 1, 1.5, 2];
const TICK_COUNT = 36;

export const VideoPlayerModal: React.FC<VideoPlayerModalProps> = ({
  clip,
  accentColor,
  onClose,
  onExtractToSoundboard,
  onOpenFolder,
  onCopyFile,
  onRename,
  onDelete,
  onSaveTrimmedClip,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const timelineRef = useRef<HTMLDivElement | null>(null);

  const [isPlaying, setIsPlaying] = useState(true);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(clip.duration || 0);
  const [volume, setVolume] = useState(1);
  const [isMuted, setIsMuted] = useState(false);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [showSpeedMenu, setShowSpeedMenu] = useState(false);
  const [showSaveMenu, setShowSaveMenu] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showOverlayChrome, setShowOverlayChrome] = useState(true);
  const hideTimerRef = useRef<any>(null);

  const [trimStart, setTrimStart] = useState(0);
  const [trimEnd, setTrimEnd] = useState(clip.duration || 15);
  const [draggingHandle, setDraggingHandle] = useState<'start' | 'end' | 'playhead' | null>(null);
  const [isSavingTrim, setIsSavingTrim] = useState(false);

  const [justCopiedFile, setJustCopiedFile] = useState(false);
  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState(clip.title);

  const accent = accentColor || 'var(--accent-color)';
  const frameStep = 1 / (clip.fps || 60);

  useEffect(() => {
    setTitleDraft(clip.title);
    setDuration(clip.duration || 0);
    setTrimStart(0);
    setTrimEnd(clip.duration || 15);
  }, [clip.id, clip.title, clip.duration]);

  const formatTimePrecise = (sec: number) => {
    const safe = Math.max(0, sec || 0);
    const m = Math.floor(safe / 60);
    const s = Math.floor(safe % 60);
    const cs = Math.floor((safe % 1) * 100);
    return `${m}:${s < 10 ? '0' : ''}${s}.${cs < 10 ? '0' : ''}${cs}`;
  };

  const formatTimeShort = (sec: number) => {
    const safe = Math.max(0, sec || 0);
    const m = Math.floor(safe / 60);
    const s = Math.floor(safe % 60);
    return `${m}:${s < 10 ? '0' : ''}${s}`;
  };

  const isTrimmed = duration > 0 && (trimStart > 0.05 || trimEnd < duration - 0.05);

  const handlePointerActivity = () => {
    setShowOverlayChrome(true);
    if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
    if (isPlaying) {
      hideTimerRef.current = setTimeout(() => {
        setShowOverlayChrome(false);
      }, 2200);
    }
  };

  const seekTo = useCallback(
    (t: number) => {
      const clamped = Math.max(0, Math.min(duration || 0, t));
      setCurrentTime(clamped);
      if (videoRef.current) {
        videoRef.current.currentTime = clamped;
      }
    },
    [duration]
  );

  const stepFrame = useCallback(
    (deltaFrames: number) => {
      if (!videoRef.current) return;
      if (!videoRef.current.paused) {
        videoRef.current.pause();
        setIsPlaying(false);
      }
      seekTo(videoRef.current.currentTime + deltaFrames * frameStep);
    },
    [frameStep, seekTo]
  );

  const togglePlayPause = useCallback(() => {
    if (!videoRef.current) return;
    if (videoRef.current.paused) {
      if (videoRef.current.currentTime < trimStart || videoRef.current.currentTime >= trimEnd - 0.05) {
        videoRef.current.currentTime = trimStart;
      }
      videoRef.current.play().catch(() => {});
      setIsPlaying(true);
    } else {
      videoRef.current.pause();
      setIsPlaying(false);
      setShowOverlayChrome(true);
    }
  }, [trimStart, trimEnd]);

  const toggleFullscreen = useCallback(() => {
    if (!containerRef.current) return;
    if (!document.fullscreenElement) {
      containerRef.current.requestFullscreen().catch(() => {});
      setIsFullscreen(true);
    } else {
      document.exitFullscreen().catch(() => {});
      setIsFullscreen(false);
    }
  }, []);

  useEffect(() => {
    const handleFullscreenChange = () => {
      setIsFullscreen(!!document.fullscreenElement);
    };
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', handleFullscreenChange);
  }, []);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const tag = (document.activeElement as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;

      if (e.key === 'Escape') {
        if (isFullscreen) {
          document.exitFullscreen().catch(() => {});
          setIsFullscreen(false);
        } else {
          onClose();
        }
      } else if (e.key === 'f' || e.key === 'F') {
        toggleFullscreen();
      } else if (e.key === ' ') {
        e.preventDefault();
        togglePlayPause();
      } else if (e.key === ',' || e.key === 'ArrowLeft') {
        e.preventDefault();
        stepFrame(e.shiftKey ? -30 : -1);
      } else if (e.key === '.' || e.key === 'ArrowRight') {
        e.preventDefault();
        stepFrame(e.shiftKey ? 30 : 1);
      } else if (e.key === 'i' || e.key === 'I') {
        setTrimStart(Math.min(currentTime, Math.max(0, trimEnd - 0.25)));
      } else if (e.key === 'o' || e.key === 'O') {
        setTrimEnd(Math.max(currentTime, Math.min(duration, trimStart + 0.25)));
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isFullscreen, onClose, toggleFullscreen, togglePlayPause, stepFrame, currentTime, trimStart, trimEnd, duration]);

  // Unified timeline dragging (trim handles & playhead)
  useEffect(() => {
    if (!draggingHandle) return;
    const handlePointerMove = (e: PointerEvent) => {
      if (!timelineRef.current || !duration) return;
      const rect = timelineRef.current.getBoundingClientRect();
      const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      const t = ratio * duration;

      if (draggingHandle === 'playhead') {
        seekTo(Math.max(trimStart, Math.min(trimEnd, t)));
      } else if (draggingHandle === 'start') {
        const clamped = Math.min(t, trimEnd - 0.25);
        setTrimStart(clamped);
        seekTo(clamped);
      } else if (draggingHandle === 'end') {
        const clamped = Math.max(t, trimStart + 0.25);
        setTrimEnd(clamped);
        seekTo(clamped);
      }
    };
    const handlePointerUp = () => setDraggingHandle(null);
    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
    };
  }, [draggingHandle, duration, trimStart, trimEnd, seekTo]);

  const handleTimeUpdate = () => {
    if (!videoRef.current) return;
    const cur = videoRef.current.currentTime;
    setCurrentTime(cur);

    if (cur >= trimEnd && trimEnd > trimStart) {
      videoRef.current.currentTime = trimStart;
      if (!videoRef.current.paused) {
        videoRef.current.play().catch(() => {});
      }
    }
  };

  const handleCopyFileClick = async () => {
    if (!onCopyFile) return;
    const ok = await onCopyFile();
    if (ok) {
      setJustCopiedFile(true);
      setTimeout(() => setJustCopiedFile(false), 1800);
    }
  };

  const handleSaveTrim = async (saveAsNew: boolean) => {
    if (!onSaveTrimmedClip || isSavingTrim) return;
    setShowSaveMenu(false);
    setIsSavingTrim(true);
    try {
      await onSaveTrimmedClip(trimStart, trimEnd, saveAsNew);
    } catch (e) {
      console.error('Trim error:', e);
    } finally {
      setIsSavingTrim(false);
    }
  };

  const commitTitle = () => {
    setIsEditingTitle(false);
    if (titleDraft.trim() && titleDraft.trim() !== clip.title && onRename) {
      onRename(titleDraft.trim());
    } else {
      setTitleDraft(clip.title);
    }
  };

  const safeDur = duration > 0 ? duration : 1;
  const playheadPct = Math.min(100, Math.max(0, (currentTime / safeDur) * 100));
  const startPct = Math.min(100, Math.max(0, (trimStart / safeDur) * 100));
  const endPct = Math.min(100, Math.max(startPct, (trimEnd / safeDur) * 100));

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      onMouseMove={handlePointerActivity}
      className={`fixed inset-0 z-[100] flex items-center justify-center select-none ${
        isFullscreen ? 'p-0 bg-black' : 'p-5 bg-black/75 backdrop-blur-md'
      }`}
    >
      <div
        ref={containerRef}
        onClick={() => {
          setShowSpeedMenu(false);
          setShowSaveMenu(false);
        }}
        style={
          isFullscreen
            ? undefined
            : {
                backgroundColor: 'var(--theme-bg-surface, #0e1219)',
                borderColor: 'var(--theme-border, rgba(255,255,255,0.1))',
              }
        }
        className={`relative flex flex-col shadow-2xl overflow-hidden ${
          isFullscreen
            ? 'w-screen h-screen rounded-none border-none bg-black'
            : 'w-[min(92vw,1680px)] rounded-2xl border max-h-[92vh]'
        }`}
      >
        {/* Edge-to-Edge Video Canvas (with subtle floating top title & close on hover) */}
        <div
          onClick={togglePlayPause}
          onDoubleClick={toggleFullscreen}
          className="relative bg-black flex-1 min-h-[380px] flex items-center justify-center cursor-pointer overflow-hidden"
        >
          {/* Floating Minimal Top Bar (fades out cleanly during playback) */}
          <div
            onClick={(e) => e.stopPropagation()}
            className={`absolute top-0 inset-x-0 z-30 flex items-center justify-between px-4 py-3 bg-gradient-to-b from-black/80 to-transparent transition-opacity duration-200 ${
              showOverlayChrome || !isPlaying || isEditingTitle
                ? 'opacity-100 pointer-events-auto'
                : 'opacity-0 pointer-events-none'
            }`}
          >
            {isEditingTitle ? (
              <input
                type="text"
                value={titleDraft}
                autoFocus
                onChange={(e) => setTitleDraft(e.target.value)}
                onBlur={commitTitle}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') commitTitle();
                  if (e.key === 'Escape') {
                    setIsEditingTitle(false);
                    setTitleDraft(clip.title);
                  }
                }}
                className="bg-black/80 border border-white/25 rounded-lg px-2.5 py-1 text-[13px] font-medium text-white outline-none w-64"
              />
            ) : (
              <button
                type="button"
                onClick={() => onRename && setIsEditingTitle(true)}
                title={onRename ? 'Click to rename' : clip.title}
                className="px-2.5 py-1 rounded-lg bg-black/50 hover:bg-black/75 backdrop-blur-md border border-white/[0.08] text-[12.5px] font-medium text-white/90 hover:text-white truncate max-w-sm transition-colors cursor-pointer"
              >
                {clip.title}
              </button>
            )}

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={toggleFullscreen}
                title={isFullscreen ? 'Exit fullscreen (F)' : 'Fullscreen (F)'}
                className="w-8 h-8 rounded-lg bg-black/50 hover:bg-black/80 backdrop-blur-md border border-white/[0.08] text-white/80 hover:text-white flex items-center justify-center transition-colors cursor-pointer"
              >
                {isFullscreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
              </button>
              <button
                type="button"
                onClick={onClose}
                title="Close (Esc)"
                className="w-8 h-8 rounded-lg bg-black/50 hover:bg-black/80 backdrop-blur-md border border-white/[0.08] text-white/80 hover:text-white flex items-center justify-center transition-colors cursor-pointer"
              >
                <X size={15} />
              </button>
            </div>
          </div>

          <video
            ref={videoRef}
            src={`file:///${clip.filePath.replace(/\\/g, '/')}`}
            autoPlay
            loop
            playsInline
            onTimeUpdate={handleTimeUpdate}
            onLoadedMetadata={() => {
              if (videoRef.current) {
                const d = videoRef.current.duration;
                setDuration(d);
                setTrimStart(0);
                setTrimEnd(d);
              }
            }}
            onPlay={() => setIsPlaying(true)}
            onPause={() => setIsPlaying(false)}
            className={`w-full ${isFullscreen ? 'h-full' : 'max-h-[75vh]'} object-contain`}
          />
        </div>

        {/* Theme-Matched Bottom Timeline + Control Deck */}
        <div
          onClick={(e) => e.stopPropagation()}
          style={{
            backgroundColor: isFullscreen ? '#000000' : 'var(--theme-bg-surface, #0e1219)',
            borderColor: 'var(--theme-border, rgba(255,255,255,0.08))',
          }}
          className="px-5 pt-3 pb-3.5 border-t flex flex-col gap-2.5 shrink-0"
        >
          {/* Always-Active Trim Timeline with Tick Marks */}
          <div className="flex flex-col gap-1">
            <div
              ref={timelineRef}
              onPointerDown={(e) => {
                if (!timelineRef.current || !duration) return;
                const rect = timelineRef.current.getBoundingClientRect();
                const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                const t = Math.max(trimStart, Math.min(trimEnd, ratio * duration));
                seekTo(t);
                setDraggingHandle('playhead');
              }}
              className="relative h-6 flex items-center cursor-pointer touch-none"
            >
              {/* Dimmed Full Track */}
              <div className="relative w-full h-[5px] rounded-full bg-white/[0.14]">
                {/* Active Selected Trim Range (Matched to App Accent) */}
                <div
                  className="absolute inset-y-0 rounded-full"
                  style={{
                    left: `${startPct}%`,
                    width: `${Math.max(0, endPct - startPct)}%`,
                    backgroundColor: accent,
                  }}
                />
              </div>

              {/* Left Trim Handle */}
              <div
                onPointerDown={(e) => {
                  e.stopPropagation();
                  setDraggingHandle('start');
                }}
                title="Drag start to trim (I)"
                style={{ left: `${startPct}%`, backgroundColor: accent }}
                className="absolute -translate-x-1/2 w-2.5 h-5 rounded-full shadow-[0_0_8px_rgba(0,0,0,0.85)] cursor-ew-resize z-20 hover:scale-y-110 transition-transform"
              />

              {/* Right Trim Handle */}
              <div
                onPointerDown={(e) => {
                  e.stopPropagation();
                  setDraggingHandle('end');
                }}
                title="Drag end to trim (O)"
                style={{ left: `${endPct}%`, backgroundColor: accent }}
                className="absolute -translate-x-1/2 w-2.5 h-5 rounded-full shadow-[0_0_8px_rgba(0,0,0,0.85)] cursor-ew-resize z-20 hover:scale-y-110 transition-transform"
              />

              {/* Live Playhead Indicator */}
              <div
                style={{ left: `${playheadPct}%`, borderColor: accent }}
                className="absolute -translate-x-1/2 w-3.5 h-3.5 rounded-full bg-white border-2 shadow-md pointer-events-none z-10"
              />
            </div>

            {/* Subtle Timeline Tick Marks (matching Ombra's ruler) */}
            <div className="flex items-center justify-between px-0.5 pointer-events-none">
              {Array.from({ length: TICK_COUNT }).map((_, i) => (
                <span
                  key={i}
                  className={`w-px ${i % 6 === 0 ? 'h-1.5 bg-white/30' : 'h-1 bg-white/12'}`}
                />
              ))}
            </div>
          </div>

          {/* Single Row Transport & Action Controls (Exact Ombra Layout) */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-0.5">
            {/* Left Cluster: Play, Volume, Timecode, Speed, Frame Step, Extract */}
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={togglePlayPause}
                title={isPlaying ? 'Pause (Space)' : 'Play (Space)'}
                className="w-7 h-7 rounded-md hover:bg-white/[0.08] text-white/90 hover:text-white flex items-center justify-center transition-colors cursor-pointer"
              >
                {isPlaying ? <Pause size={15} /> : <Play size={15} className="ml-0.5 fill-current" />}
              </button>

              {/* Mute + compact inline volume */}
              <div className="group/vol flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    const nextMuted = !isMuted;
                    setIsMuted(nextMuted);
                    if (videoRef.current) videoRef.current.muted = nextMuted;
                  }}
                  title={isMuted ? 'Unmute' : 'Mute'}
                  className="w-7 h-7 rounded-md hover:bg-white/[0.08] text-white/80 hover:text-white flex items-center justify-center transition-colors cursor-pointer"
                >
                  {isMuted || volume === 0 ? <VolumeX size={15} /> : <Volume2 size={15} />}
                </button>
                <input
                  type="range"
                  min="0"
                  max="1"
                  step="0.05"
                  value={isMuted ? 0 : volume}
                  onChange={(e) => {
                    const v = parseFloat(e.target.value);
                    setVolume(v);
                    setIsMuted(false);
                    if (videoRef.current) {
                      videoRef.current.volume = v;
                      videoRef.current.muted = false;
                    }
                  }}
                  style={{ accentColor: accent }}
                  className="w-14 h-1 bg-white/15 rounded-full cursor-pointer hidden sm:block"
                />
              </div>

              {/* Crisp Monospace Timecode */}
              <span className="font-mono text-[12px] text-white/90 tabular-nums px-1">
                {formatTimePrecise(currentTime)}{' '}
                <span className="text-white/40">/ {formatTimeShort(duration)}</span>
              </span>

              {/* Speed Dropdown Pill */}
              <div className="relative">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setShowSpeedMenu((v) => !v);
                    setShowSaveMenu(false);
                  }}
                  className="h-7 px-2.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.11] border border-white/[0.1] text-[12px] font-mono text-white/90 flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <span>{playbackRate}×</span>
                  <ChevronDown size={12} className="text-white/50" />
                </button>
                {showSpeedMenu && (
                  <div
                    style={{ backgroundColor: 'var(--theme-bg-card, #131822)', borderColor: 'var(--theme-border, rgba(255,255,255,0.14))' }}
                    className="absolute left-0 bottom-9 w-24 rounded-lg border p-1 shadow-2xl z-50 flex flex-col gap-0.5"
                  >
                    {SPEED_OPTIONS.map((spd) => (
                      <button
                        key={spd}
                        type="button"
                        onClick={() => {
                          setPlaybackRate(spd);
                          if (videoRef.current) videoRef.current.playbackRate = spd;
                          setShowSpeedMenu(false);
                        }}
                        className={`px-2.5 py-1 rounded text-[11.5px] font-mono text-left cursor-pointer ${
                          playbackRate === spd
                            ? 'bg-white/[0.12] text-white font-semibold'
                            : 'text-slate-300 hover:bg-white/[0.06] hover:text-white'
                        }`}
                      >
                        {spd}×
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Frame Step Buttons */}
              <div className="hidden md:flex items-center gap-0.5 pl-1">
                <button
                  type="button"
                  onClick={() => stepFrame(-1)}
                  title="Previous frame (,)"
                  className="w-6 h-7 rounded-md hover:bg-white/[0.08] text-white/60 hover:text-white flex items-center justify-center transition-colors cursor-pointer"
                >
                  <ChevronLeft size={14} />
                </button>
                <button
                  type="button"
                  onClick={() => stepFrame(1)}
                  title="Next frame (.)"
                  className="w-6 h-7 rounded-md hover:bg-white/[0.08] text-white/60 hover:text-white flex items-center justify-center transition-colors cursor-pointer"
                >
                  <ChevronRight size={14} />
                </button>
              </div>

              {/* Extract Audio to Soundboard Pill */}
              <button
                type="button"
                onClick={onExtractToSoundboard}
                title="Extract audio into your Soundboard"
                className="h-7 px-2.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.11] border border-white/[0.1] text-[12px] text-white/85 hover:text-white flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <Music size={12} className="text-accent" />
                <span className="hidden sm:inline">Extract sound</span>
              </button>
            </div>

            {/* Right Cluster: Save trimmed split button, Copy, Show in folder, Delete */}
            <div className="flex items-center gap-2">
              {onSaveTrimmedClip && (
                <div className="relative flex items-center">
                  <button
                    type="button"
                    disabled={isSavingTrim || !isTrimmed}
                    onClick={() => handleSaveTrim(true)}
                    className="h-8 px-3 rounded-l-lg bg-white/[0.07] hover:bg-white/[0.13] border border-white/[0.12] text-[12px] font-medium text-white flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    <Scissors size={13} />
                    <span>{isSavingTrim ? 'Saving...' : 'Save trimmed'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={isSavingTrim || !isTrimmed}
                    onClick={(e) => {
                      e.stopPropagation();
                      setShowSaveMenu((v) => !v);
                      setShowSpeedMenu(false);
                    }}
                    className="h-8 px-2 rounded-r-lg bg-white/[0.07] hover:bg-white/[0.13] border border-l-0 border-white/[0.12] text-white/70 hover:text-white flex items-center justify-center transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    <ChevronDown size={12} />
                  </button>

                  {showSaveMenu && (
                    <div
                      style={{ backgroundColor: 'var(--theme-bg-card, #131822)', borderColor: 'var(--theme-border, rgba(255,255,255,0.14))' }}
                      className="absolute right-0 bottom-10 w-40 rounded-lg border p-1 shadow-2xl z-50 flex flex-col gap-0.5 text-[12px]"
                    >
                      <button
                        type="button"
                        onClick={() => handleSaveTrim(true)}
                        className="px-2.5 py-1.5 rounded text-left text-slate-200 hover:bg-white/[0.08] hover:text-white cursor-pointer"
                      >
                        Save as new clip
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSaveTrim(false)}
                        className="px-2.5 py-1.5 rounded text-left text-slate-200 hover:bg-white/[0.08] hover:text-white cursor-pointer"
                      >
                        Overwrite original
                      </button>
                    </div>
                  )}
                </div>
              )}

              {onCopyFile && (
                <button
                  type="button"
                  onClick={handleCopyFileClick}
                  className={`h-8 px-3 rounded-lg border text-[12px] font-medium flex items-center gap-1.5 transition-colors cursor-pointer ${
                    justCopiedFile
                      ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                      : 'bg-white/[0.06] hover:bg-white/[0.12] border-white/[0.12] text-white/90 hover:text-white'
                  }`}
                >
                  {justCopiedFile ? <Check size={13} /> : <Copy size={13} />}
                  <span>{justCopiedFile ? 'Copied' : 'Copy'}</span>
                </button>
              )}

              <button
                type="button"
                onClick={onOpenFolder}
                className="h-8 px-3 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.12] text-[12px] font-medium text-white/90 hover:text-white flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <FolderOpen size={13} />
                <span className="hidden sm:inline">Show in folder</span>
              </button>

              {onDelete && (
                <button
                  type="button"
                  onClick={async () => {
                    await onDelete();
                    onClose();
                  }}
                  title="Delete clip"
                  className="w-8 h-8 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/25 text-rose-400 hover:text-rose-300 flex items-center justify-center transition-colors cursor-pointer"
                >
                  <Trash2 size={14} />
                </button>
              )}
            </div>
          </div>

          {/* Subtle Helper Caption */}
          <div className="flex items-center justify-between text-[11px] text-white/40">
            <span>
              {isTrimmed
                ? `Selection: ${formatTimePrecise(trimStart)} – ${formatTimePrecise(trimEnd)} (${(trimEnd - trimStart).toFixed(1)}s)`
                : 'Drag the ends of the timeline to trim'}
            </span>
            {isTrimmed && (
              <button
                type="button"
                onClick={() => {
                  setTrimStart(0);
                  setTrimEnd(duration);
                }}
                className="text-white/55 hover:text-white transition-colors cursor-pointer"
              >
                Reset trim
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
