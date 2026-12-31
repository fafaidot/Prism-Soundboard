import React, { useRef, useState, useEffect } from 'react';
import { VideoClipItem } from '../types';
import { toMediaUrl } from '../services/mediaUrl';
import {
  Star,
  MoreHorizontal,
  FolderOpen,
  Edit2,
  Music,
  Trash2,
  Scissors,
  Copy,
  Check,
  Gamepad2,
} from 'lucide-react';

export interface ClipOriginRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

interface ClipCardProps {
  clip: VideoClipItem;
  accentColor: string;
  onClick: (originRect?: ClipOriginRect) => void;
  onToggleFavorite: () => void;
  onOpenFolder: () => void;
  onCopyFile?: () => Promise<boolean>;
  onRename: (newTitle: string) => void;
  onChangeGame?: (newGame: string) => void;
  availableGames?: string[];
  onExtractToSoundboard: () => void;
  onTrim: (originRect?: ClipOriginRect) => void;
  onDelete: () => void;
}

// Module-level memory cache so switching back to the Video tab renders cached thumbnails on frame 1
const clipThumbCache = new Map<string, string>();

const ClipCardComponent: React.FC<ClipCardProps> = ({
  clip,
  onClick,
  onToggleFavorite,
  onOpenFolder,
  onCopyFile,
  onRename,
  onChangeGame,
  availableGames = [],
  onExtractToSoundboard,
  onTrim,
  onDelete,
}) => {
  const [isHovered, setIsHovered] = useState(false);
  const [shouldPlayPreview, setShouldPlayPreview] = useState(false);
  const [thumbPath, setThumbPath] = useState<string>(() => {
    if (clip.thumbnailPath) return clip.thumbnailPath;
    if (clip.filePath && clipThumbCache.has(clip.filePath)) {
      return clipThumbCache.get(clip.filePath) || '';
    }
    return '';
  });
  const [playbackPct, setPlaybackPct] = useState(0);
  const [liveTime, setLiveTime] = useState<number | null>(null);
  const [showMenu, setShowMenu] = useState(false);
  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [titleInput, setTitleInput] = useState(clip.title);
  const [isEditingGame, setIsEditingGame] = useState(false);
  const [gameInput, setGameInput] = useState(clip.game || '');
  const [justCopied, setJustCopied] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const cardRef = useRef<HTMLElement | null>(null);

  // Lazy-fetch lightweight 480p JPEG thumbnail only when the card is near the viewport
  useEffect(() => {
    if (thumbPath || !clip.filePath) return;
    const cached = clipThumbCache.get(clip.filePath);
    if (cached) {
      setThumbPath(cached);
      return;
    }
    let cancelled = false;
    const fetchThumb = () => {
      window.soundboardAPI?.getVideoThumbnail?.(clip.filePath).then((res) => {
        if (cancelled || !res) return;
        clipThumbCache.set(clip.filePath, res);
        setThumbPath(res);
      }).catch(() => {});
    };

    const el = cardRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      fetchThumb();
      return () => { cancelled = true; };
    }

    const obs = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          obs.disconnect();
          fetchThumb();
        }
      },
      { rootMargin: '250px' }
    );
    obs.observe(el);
    return () => {
      cancelled = true;
      obs.disconnect();
    };
  }, [clip.filePath, thumbPath]);

  // Mount <video> preview only after hovering briefly (prevents spinning up decoders on mouse sweeps)
  useEffect(() => {
    if (!isHovered) {
      setShouldPlayPreview(false);
      setPlaybackPct(0);
      setLiveTime(null);
      return;
    }
    const timer = setTimeout(() => {
      setShouldPlayPreview(true);
    }, 140);
    return () => clearTimeout(timer);
  }, [isHovered]);

  useEffect(() => {
    if (!showMenu && !isEditingGame) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (cardRef.current && !cardRef.current.contains(e.target as Node)) {
        setShowMenu(false);
        setIsEditingGame(false);
        setGameInput(clip.game || '');
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowMenu(false);
        setIsEditingGame(false);
        setGameInput(clip.game || '');
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKey);
    };
  }, [showMenu, isEditingGame, clip.game]);

  useEffect(() => {
    setTitleInput(clip.title);
  }, [clip.title]);

  useEffect(() => {
    setGameInput(clip.game || '');
  }, [clip.game]);

  const formatDuration = (sec: number) => {
    const safe = Math.max(0, sec || 0);
    const m = Math.floor(safe / 60);
    const s = Math.floor(safe % 60);
    return `${m}:${s < 10 ? '0' : ''}${s}`;
  };

  const formatSize = (bytes: number) => {
    if (!bytes) return '—';
    const mb = bytes / (1024 * 1024);
    return `${mb.toFixed(1)} MB`;
  };

  const formatDate = (timestamp: number) => {
    if (!timestamp) return 'Today';
    const d = new Date(timestamp);
    const datePart = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
    const timePart = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    return `${datePart} · ${timePart}`;
  };

  const resolutionLabel = clip.height
    ? `${clip.height >= 2160 ? '4K' : clip.height >= 1440 ? '1440p' : clip.height >= 1080 ? '1080p' : `${clip.height}p`}${clip.fps ? ` ${clip.fps}` : ''}`
    : null;

  // Auto-play the hover preview video once mounted
  useEffect(() => {
    if (!shouldPlayPreview) return;
    const vid = videoRef.current;
    if (!vid) return;
    vid.currentTime = 0;
    vid.play().catch(() => {});
  }, [shouldPlayPreview]);

  const handleTimeUpdate = () => {
    const vid = videoRef.current;
    if (!vid || !vid.duration || !isFinite(vid.duration) || !isHovered) return;
    setPlaybackPct((vid.currentTime / vid.duration) * 100);
    setLiveTime(vid.currentTime);
  };

  const handleCopy = async (e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    if (!onCopyFile) return;
    const ok = await onCopyFile();
    if (ok) {
      setJustCopied(true);
      setTimeout(() => setJustCopied(false), 1600);
    }
  };

  const getCardOriginRect = (): ClipOriginRect | undefined => {
    const r = cardRef.current?.getBoundingClientRect();
    if (!r || r.width === 0 || r.height === 0) return undefined;
    return { left: r.left, top: r.top, width: r.width, height: r.height };
  };

  const handleSaveTitle = () => {
    setIsEditingTitle(false);
    if (titleInput.trim() && titleInput !== clip.title) {
      onRename(titleInput.trim());
    } else {
      setTitleInput(clip.title);
    }
  };

  const handleSaveGame = (nextValue?: string) => {
    const finalVal = (nextValue !== undefined ? nextValue : gameInput).trim();
    setIsEditingGame(false);
    if (onChangeGame && finalVal !== (clip.game || '').trim()) {
      onChangeGame(finalVal);
    } else {
      setGameInput(clip.game || '');
    }
  };

  const filteredGameSuggestions = availableGames.filter((g) => {
    const q = gameInput.trim().toLowerCase();
    if (!q) return true;
    return g.toLowerCase().includes(q);
  });

  return (
    <article
      ref={cardRef}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => {
        setIsHovered(false);
        setShowMenu(false);
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        setShowMenu(true);
      }}
      className="frosted-card group relative bg-white/[0.025] hover:bg-white/[0.05] border border-white/[0.07] hover:border-white/[0.15] rounded-2xl overflow-visible flex flex-col transition-all duration-200 select-none"
    >
      {/* 16:9 Clean Video Preview Frame (lightweight cached JPEG by default; <video> only mounts on hover) */}
      <div
        onClick={() => onClick(getCardOriginRect())}
        className="relative w-full aspect-video bg-[#0b0d12] rounded-t-2xl cursor-pointer overflow-hidden"
      >
        {thumbPath ? (
          <img
            src={toMediaUrl(thumbPath)}
            alt={clip.title}
            loading="lazy"
            decoding="async"
            className="w-full h-full object-cover pointer-events-none"
          />
        ) : (
          <div className="w-full h-full bg-white/[0.03]" />
        )}
        {shouldPlayPreview && clip.filePath && (
          <video
            ref={videoRef}
            src={toMediaUrl(clip.filePath)}
            muted
            loop
            playsInline
            autoPlay
            preload="auto"
            onTimeUpdate={handleTimeUpdate}
            className="absolute inset-0 w-full h-full object-cover"
          />
        )}

        {/* Subtle bottom scrim so overlays sit naturally without clunky black boxes */}
        <div className="absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-black/75 via-black/25 to-transparent pointer-events-none" />

        {/* Top-right Floating Actions */}
        <div
          className={`absolute top-2.5 right-2.5 z-20 flex items-center gap-1.5 transition-opacity duration-150 ${
            isHovered || clip.isFavorite || justCopied ? 'opacity-100' : 'opacity-0'
          }`}
        >
          {onCopyFile && isHovered && (
            <button
              type="button"
              onClick={handleCopy}
              title="Copy file (Ctrl+V in Discord)"
              className={`h-7 px-2 rounded-lg bg-black/60 backdrop-blur-md border border-white/[0.12] flex items-center gap-1 text-[11px] font-medium transition-colors cursor-pointer ${
                justCopied ? 'text-emerald-400 border-emerald-400/40' : 'text-slate-100 hover:bg-black/80'
              }`}
            >
              {justCopied ? <Check size={11} /> : <Copy size={11} />}
              <span>{justCopied ? 'Copied' : 'Copy'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggleFavorite();
            }}
            title={clip.isFavorite ? 'Remove favorite' : 'Favorite'}
            className="w-7 h-7 rounded-lg bg-black/60 hover:bg-black/80 backdrop-blur-md border border-white/[0.12] flex items-center justify-center text-slate-200 hover:text-amber-400 transition-colors cursor-pointer"
          >
            <Star
              size={12}
              className={clip.isFavorite ? 'fill-amber-400 text-amber-400' : ''}
            />
          </button>
        </div>

        {/* Bottom Metadata Overlay (Integrated cleanly over scrim) */}
        <div className="absolute inset-x-3 bottom-2.5 flex items-center justify-between pointer-events-none">
          {resolutionLabel ? (
            <span className="text-[10px] font-mono text-white/75 tracking-tight tabular-nums">
              {resolutionLabel}
            </span>
          ) : (
            <span />
          )}

          <span className="px-1.5 py-0.5 rounded-md bg-black/55 backdrop-blur-sm text-[10.5px] font-mono text-white/95 font-medium tabular-nums">
            {liveTime !== null ? formatDuration(liveTime) : formatDuration(clip.duration)}
          </span>
        </div>

        {/* Smooth Real-Time Playback Progress Line (follows actual video time, never cursor) */}
        <div
          className={`absolute bottom-0 left-0 right-0 h-[2px] bg-white/10 transition-opacity duration-150 pointer-events-none ${
            isHovered ? 'opacity-100' : 'opacity-0'
          }`}
        >
          <div
            className="h-full bg-white/90 transition-[width] duration-100 ease-linear"
            style={{ width: `${playbackPct}%` }}
          />
        </div>
      </div>

      {/* Sleek Compact Footer */}
      <div className="px-2.5 py-2 flex items-center justify-between gap-1.5">
        <div className="min-w-0 flex-1">
          {isEditingTitle ? (
            <input
              type="text"
              value={titleInput}
              autoFocus
              onChange={(e) => setTitleInput(e.target.value)}
              onBlur={handleSaveTitle}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleSaveTitle();
                if (e.key === 'Escape') {
                  setIsEditingTitle(false);
                  setTitleInput(clip.title);
                }
              }}
              className="w-full bg-black/50 text-white text-[12px] font-medium px-2 py-0.5 rounded-md outline-none border border-accent"
            />
          ) : (
            <h3
              onClick={() => onClick(getCardOriginRect())}
              title={clip.title}
              className="text-[12px] font-medium text-slate-100 truncate cursor-pointer hover:text-white transition-colors leading-snug"
            >
              {clip.title}
            </h3>
          )}
          <div className="flex items-center gap-1.5 text-[10.5px] text-slate-500 mt-0.5 tabular-nums truncate">
            {clip.game && <span className="text-zinc-400 font-medium shrink-0">{clip.game}</span>}
            {clip.game && <span className="text-zinc-600">·</span>}
            <span className="truncate">{formatDate(clip.dateAdded)}</span>
            <span className="text-zinc-600">·</span>
            <span className="font-mono text-[10px] text-slate-500/80 shrink-0">{formatSize(clip.fileSize)}</span>
          </div>
        </div>

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setShowMenu(!showMenu);
          }}
          aria-label="Clip options"
          className="text-slate-500 hover:text-white w-6 h-6 rounded-lg hover:bg-white/[0.06] flex items-center justify-center transition-colors cursor-pointer shrink-0"
        >
          <MoreHorizontal size={14} />
        </button>
      </div>

      {/* Context Menu Popup */}
      {showMenu && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="absolute right-2.5 bottom-12 w-44 rounded-xl frosted-dropdown bg-[#0b0d12]/95 backdrop-blur-2xl border border-white/[0.12] p-1.5 shadow-2xl z-50 flex flex-col gap-0.5 text-[12px]"
        >
          {onCopyFile && (
            <button
              type="button"
              onClick={() => {
                setShowMenu(false);
                handleCopy();
              }}
              className="flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-slate-200 hover:bg-white/[0.07] hover:text-white cursor-pointer text-left"
            >
              <Copy size={13} className="text-accent" />
              <span>Copy file</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setShowMenu(false);
              onTrim(getCardOriginRect());
            }}
            className="flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-slate-200 hover:bg-white/[0.07] hover:text-white cursor-pointer text-left"
          >
            <Scissors size={13} className="text-accent" />
            <span>Trim clip</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setShowMenu(false);
              onExtractToSoundboard();
            }}
            className="flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-slate-200 hover:bg-white/[0.07] hover:text-white cursor-pointer text-left"
          >
            <Music size={13} className="text-accent" />
            <span>Extract sound</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setShowMenu(false);
              onOpenFolder();
            }}
            className="flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-slate-200 hover:bg-white/[0.07] hover:text-white cursor-pointer text-left"
          >
            <FolderOpen size={13} className="text-slate-400" />
            <span>Show in folder</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setShowMenu(false);
              setIsEditingTitle(true);
            }}
            className="flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-slate-200 hover:bg-white/[0.07] hover:text-white cursor-pointer text-left"
          >
            <Edit2 size={13} className="text-slate-400" />
            <span>Rename</span>
          </button>
          {onChangeGame && (
            <button
              type="button"
              onClick={() => {
                setShowMenu(false);
                setGameInput(clip.game || '');
                setIsEditingGame(true);
              }}
              className="flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-slate-200 hover:bg-white/[0.07] hover:text-white cursor-pointer text-left"
            >
              <Gamepad2 size={13} className="text-slate-400" />
              <span>Change app / game</span>
            </button>
          )}
          <div className="my-1 border-t border-white/[0.08]" />
          <button
            type="button"
            onClick={() => {
              setShowMenu(false);
              onDelete();
            }}
            className="flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-rose-400 hover:bg-rose-500/10 cursor-pointer text-left"
          >
            <Trash2 size={13} />
            <span>Delete clip</span>
          </button>
        </div>
      )}

      {/* Change App / Game Popover */}
      {isEditingGame && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="absolute right-2.5 bottom-12 w-56 rounded-xl frosted-dropdown bg-[#0b0d12]/95 border border-white/[0.12] p-2.5 shadow-2xl z-50 flex flex-col gap-2 text-[12px]"
        >
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-zinc-400">
            <Gamepad2 size={12} className="text-accent shrink-0" />
            <span>Connected app / game</span>
          </div>
          <input
            type="text"
            value={gameInput}
            autoFocus
            placeholder="e.g. VALORANT, Desktop..."
            onChange={(e) => setGameInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleSaveGame();
              if (e.key === 'Escape') {
                setIsEditingGame(false);
                setGameInput(clip.game || '');
              }
            }}
            className="w-full bg-black/60 text-white text-[12px] px-2.5 py-1.5 rounded-lg outline-none border border-white/[0.14] focus:border-accent placeholder:text-zinc-600"
          />
          {filteredGameSuggestions.length > 0 && (
            <div className="max-h-28 overflow-y-auto flex flex-wrap gap-1">
              {filteredGameSuggestions.slice(0, 12).map((g) => (
                <button
                  key={g}
                  type="button"
                  onClick={() => handleSaveGame(g)}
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
                setGameInput(clip.game || '');
              }}
              className="px-2.5 py-1 rounded-lg text-[11px] text-zinc-400 hover:text-white hover:bg-white/[0.06] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => handleSaveGame()}
              className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-accent text-accent-contrast hover:brightness-110 cursor-pointer"
            >
              Save
            </button>
          </div>
        </div>
      )}
    </article>
  );
};

export const ClipCard = React.memo(ClipCardComponent);
