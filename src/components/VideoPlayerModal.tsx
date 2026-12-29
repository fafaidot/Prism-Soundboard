import React, { useRef, useState, useEffect, useLayoutEffect, useCallback } from 'react';
import { VideoClipItem } from '../types';
import { toMediaUrl } from '../services/mediaUrl';
import { ClipOriginRect } from './ClipCard';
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
  Gamepad2,
} from 'lucide-react';

interface VideoPlayerModalProps {
  clip: VideoClipItem;
  accentColor: string;
  initialTrimMode?: boolean;
  originRect?: ClipOriginRect | null;
  onClose: () => void;
  onExtractToSoundboard: () => void;
  onOpenFolder: () => void;
  onCopyFile?: () => Promise<boolean>;
  onRename?: (newTitle: string) => void;
  onChangeGame?: (newGame: string) => void;
  availableGames?: string[];
  onDelete?: () => Promise<void> | void;
  onSaveTrimmedClip?: (startSec: number, endSec: number, saveAsNew: boolean) => Promise<void>;
}

const SPEED_OPTIONS = [0.25, 0.5, 1, 1.5, 2];
const TICK_COUNT = 36;

export const VideoPlayerModal: React.FC<VideoPlayerModalProps> = ({
  clip,
  accentColor,
  originRect,
  onClose,
  onExtractToSoundboard,
  onOpenFolder,
  onCopyFile,
  onRename,
  onChangeGame,
  availableGames = [],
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

  const [trimStart, setTrimStart] = useState(0);
  const [trimEnd, setTrimEnd] = useState(clip.duration || 15);
  const [draggingHandle, setDraggingHandle] = useState<'start' | 'end' | 'playhead' | null>(null);
  const [isSavingTrim, setIsSavingTrim] = useState(false);

  const [justCopiedFile, setJustCopiedFile] = useState(false);
  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState(clip.title);
  const [isEditingGame, setIsEditingGame] = useState(false);
  const [gameDraft, setGameDraft] = useState(clip.game || '');
  const gameEditorRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setGameDraft(clip.game || '');
  }, [clip.game]);

  useEffect(() => {
    if (!isEditingGame) return;
    const handleOutside = (e: MouseEvent) => {
      if (gameEditorRef.current && !gameEditorRef.current.contains(e.target as Node)) {
        setIsEditingGame(false);
        setGameDraft(clip.game || '');
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [isEditingGame, clip.game]);

  // Grow-from-card FLIP open/close animation
  const [backdropVisible, setBackdropVisible] = useState(false);
  const [modalAnimStyle, setModalAnimStyle] = useState<React.CSSProperties>({
    opacity: 0,
  });
  const isClosingRef = useRef(false);
  const closeTimerRef = useRef<number | null>(null);

  const computeOriginTransform = useCallback((): string => {
    const el = containerRef.current;
    if (!originRect || !el) return 'scale(0.94)';
    const modalRect = el.getBoundingClientRect();
    if (!modalRect.width || !modalRect.height) return 'scale(0.94)';
    const dx = originRect.left + originRect.width / 2 - (modalRect.left + modalRect.width / 2);
    const dy = originRect.top + originRect.height / 2 - (modalRect.top + modalRect.height / 2);
    const sx = Math.max(0.12, Math.min(1, originRect.width / modalRect.width));
    const sy = Math.max(0.12, Math.min(1, originRect.height / modalRect.height));
    return `translate3d(${dx}px, ${dy}px, 0) scale(${sx}, ${sy})`;
  }, [originRect]);

  useLayoutEffect(() => {
    const startTransform = computeOriginTransform();
    setModalAnimStyle({
      transform: startTransform,
      opacity: originRect ? 0.35 : 0,
      transition: 'none',
      willChange: 'transform, opacity',
    });

    let raf2 = 0;
    let settleTimer = 0;
    const raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => {
        setBackdropVisible(true);
        setModalAnimStyle({
          transform: 'translate3d(0, 0, 0) scale(1, 1)',
          opacity: 1,
          transition: 'transform 300ms cubic-bezier(0.22, 1, 0.36, 1), opacity 220ms ease-out',
          willChange: 'transform, opacity',
        });
        settleTimer = window.setTimeout(() => {
          if (!isClosingRef.current) {
            setModalAnimStyle({
              transform: undefined,
              opacity: 1,
              transition: undefined,
              willChange: undefined,
            });
          }
        }, 320);
      });
    });

    return () => {
      cancelAnimationFrame(raf1);
      cancelAnimationFrame(raf2);
      if (settleTimer) clearTimeout(settleTimer);
      if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
    };
  }, [computeOriginTransform, originRect]);

  const handleAnimatedClose = useCallback(() => {
    if (isClosingRef.current) return;
    if (isFullscreen) {
      onClose();
      return;
    }
    isClosingRef.current = true;
    const targetTransform = computeOriginTransform();
    setBackdropVisible(false);
    setModalAnimStyle({
      transform: targetTransform,
      opacity: 0,
      transition: 'transform 200ms cubic-bezier(0.4, 0, 0.2, 1), opacity 170ms ease-in',
      willChange: 'transform, opacity',
    });
    closeTimerRef.current = window.setTimeout(() => {
      onClose();
    }, 205);
  }, [computeOriginTransform, isFullscreen, onClose]);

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
        if (isEditingGame) {
          setIsEditingGame(false);
          setGameDraft(clip.game || '');
          return;
        }
        if (isFullscreen) {
          document.exitFullscreen().catch(() => {});
          setIsFullscreen(false);
        } else {
          handleAnimatedClose();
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
  }, [isFullscreen, handleAnimatedClose, toggleFullscreen, togglePlayPause, stepFrame, currentTime, trimStart, trimEnd, duration]);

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

  const commitGame = (nextValue?: string) => {
    const clean = (nextValue !== undefined ? nextValue : gameDraft).trim();
    setIsEditingGame(false);
    if (onChangeGame && clean !== (clip.game || '').trim()) {
      onChangeGame(clean);
    } else {
      setGameDraft(clip.game || '');
    }
  };

  const filteredGameOptions = availableGames.filter((g) => {
    const q = gameDraft.trim().toLowerCase();
    if (!q) return true;
    return g.toLowerCase().includes(q);
  });

  const safeDur = duration > 0 ? duration : 1;
  const playheadPct = Math.min(100, Math.max(0, (currentTime / safeDur) * 100));
  const startPct = Math.min(100, Math.max(0, (trimStart / safeDur) * 100));
  const endPct = Math.min(100, Math.max(startPct, (trimEnd / safeDur) * 100));

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) handleAnimatedClose();
      }}
      className={`fixed inset-0 z-[100] flex items-center justify-center select-none transition-colors duration-250 ease-out ${
        isFullscreen
          ? 'p-0 bg-black'
          : backdropVisible
            ? 'p-5 bg-black/80'
            : 'p-5 bg-black/0'
      }`}
    >
      <div
        ref={containerRef}
        style={isFullscreen ? undefined : modalAnimStyle}
        onClick={() => {
          setShowSpeedMenu(false);
          setShowSaveMenu(false);
        }}
        className={`relative flex flex-col overflow-hidden ${
          isFullscreen
            ? 'w-screen h-screen rounded-none border-none bg-black'
            : 'w-[min(92vw,1680px)] rounded-[20px] bg-[#0d0d10] border border-white/[0.1] max-h-[92vh]'
        }`}
      >
        {/* Edge-to-Edge Video Canvas — Clean, Zero Top Overlays */}
        <div
          onClick={togglePlayPause}
          onDoubleClick={toggleFullscreen}
          className="relative bg-black flex-1 min-h-[380px] flex items-center justify-center overflow-hidden"
        >
          <video
            ref={videoRef}
            src={toMediaUrl(clip.filePath)}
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

            {/* Subtle Timeline Tick Marks */}
            <div className="flex items-center justify-between px-0.5 pointer-events-none">
              {Array.from({ length: TICK_COUNT }).map((_, i) => (
                <span
                  key={i}
                  className={`w-px ${i % 6 === 0 ? 'h-1.5 bg-white/30' : 'h-1 bg-white/12'}`}
                />
              ))}
            </div>
          </div>

          {/* Single Row Transport & Action Controls */}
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
                    handleAnimatedClose();
                  }}
                  aria-label="Delete clip"
                  className="w-8 h-8 rounded-[20px] bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/25 text-rose-400 hover:text-rose-300 flex items-center justify-center active:scale-90 transition-all"
                >
                  <Trash2 size={14} />
                </button>
              )}

              <div className="w-px h-5 bg-white/[0.09] mx-0.5" />

              <button
                type="button"
                onClick={toggleFullscreen}
                aria-label={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
                className="w-8 h-8 rounded-[20px] bg-[#16161b] hover:bg-[#1f1f27] border border-white/[0.09] text-zinc-300 hover:text-white flex items-center justify-center active:scale-90 transition-all"
              >
                {isFullscreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
              </button>

              <button
                type="button"
                onClick={handleAnimatedClose}
                aria-label="Close"
                className="w-8 h-8 rounded-[20px] bg-[#16161b] hover:bg-[#c42b1c] border border-white/[0.09] hover:border-[#c42b1c] text-zinc-300 hover:text-white flex items-center justify-center active:scale-90 transition-all"
              >
                <X size={15} />
              </button>
            </div>
          </div>

          {/* Bottom Title + Trim Status Row */}
          <div className="flex items-center justify-between gap-3 text-[11.5px] text-zinc-400">
            <div className="flex items-center gap-3 min-w-0">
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
                  className="bg-[#09090c] border border-white/[0.22] rounded-[20px] px-3 py-0.5 text-[12px] font-medium text-white outline-none w-56"
                />
              ) : (
                <button
                  type="button"
                  onClick={() => onRename && setIsEditingTitle(true)}
                  className="text-[12px] font-medium text-zinc-200 hover:text-white truncate max-w-xs transition-colors"
                >
                  {clip.title}
                </button>
              )}

              {onChangeGame && (
                <div ref={gameEditorRef} className="relative">
                  <button
                    type="button"
                    onClick={() => {
                      setGameDraft(clip.game || '');
                      setIsEditingGame((v) => !v);
                    }}
                    title="Change connected app / game"
                    className="h-6 px-2.5 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.1] text-[11px] font-medium text-zinc-300 hover:text-white flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <Gamepad2 size={11} className="text-accent shrink-0" />
                    <span className="max-w-[140px] truncate">{clip.game || 'Set app / game'}</span>
                  </button>

                  {isEditingGame && (
                    <div
                      onClick={(e) => e.stopPropagation()}
                      className="absolute left-0 bottom-8 w-60 rounded-xl frosted-dropdown bg-[#0b0d12]/95 border border-white/[0.14] p-2.5 shadow-2xl z-50 flex flex-col gap-2 text-[12px]"
                    >
                      <div className="flex items-center gap-1.5 text-[11px] font-medium text-zinc-400">
                        <Gamepad2 size={12} className="text-accent shrink-0" />
                        <span>Connected app / game</span>
                      </div>
                      <input
                        type="text"
                        value={gameDraft}
                        autoFocus
                        placeholder="e.g. VALORANT, Desktop..."
                        onChange={(e) => setGameDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') commitGame();
                          if (e.key === 'Escape') {
                            e.stopPropagation();
                            setIsEditingGame(false);
                            setGameDraft(clip.game || '');
                          }
                        }}
                        className="w-full bg-black/60 text-white text-[12px] px-2.5 py-1.5 rounded-lg outline-none border border-white/[0.14] focus:border-accent placeholder:text-zinc-600"
                      />
                      {filteredGameOptions.length > 0 && (
                        <div className="max-h-28 overflow-y-auto flex flex-wrap gap-1">
                          {filteredGameOptions.slice(0, 12).map((g) => (
                            <button
                              key={g}
                              type="button"
                              onClick={() => commitGame(g)}
                              className={`px-2 py-0.5 rounded-md text-[11px] border transition-colors cursor-pointer truncate max-w-full ${
                                (clip.game || '').toLowerCase() === g.toLowerCase()
                                  ? 'bg-white/[0.14] border-white/[0.28] text-white font-medium'
                                  : 'bg-white/[0.04] hover:bg-white/[0.1] border-white/[0.08] text-zinc-300 hover:text-white'
                              }`}
                            >
                              {g}
                            </button>
                          ))}
                        </div>
                      )}
                      <div className="flex items-center justify-end gap-1.5 pt-0.5">
                        <button
                          type="button"
                          onClick={() => {
                            setIsEditingGame(false);
                            setGameDraft(clip.game || '');
                          }}
                          className="px-2.5 py-1 rounded-lg text-[11px] text-zinc-400 hover:text-white hover:bg-white/[0.06] cursor-pointer"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={() => commitGame()}
                          className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-accent text-accent-contrast hover:brightness-110 cursor-pointer"
                        >
                          Save
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {isTrimmed && (
                <span className="font-mono text-[11px] text-zinc-400 tabular-nums">
                  {formatTimePrecise(trimStart)} – {formatTimePrecise(trimEnd)} ({(trimEnd - trimStart).toFixed(1)}s)
                </span>
              )}
            </div>

            {isTrimmed && (
              <button
                type="button"
                onClick={() => {
                  setTrimStart(0);
                  setTrimEnd(duration);
                }}
                className="text-zinc-300 hover:text-white transition-colors"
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
