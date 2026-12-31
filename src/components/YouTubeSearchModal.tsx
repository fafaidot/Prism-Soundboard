import React, { useState, useEffect, useRef } from 'react';
import {
  Search,
  X,
  Play,
  Square,
  Download,
  Loader2,
  Check,
  Layers,
  Music2,
  AlertCircle,
} from 'lucide-react';
import { YouTubeSearchResult, DownloadedYouTubeAudio } from '../types';
import { toMediaUrl } from '../services/mediaUrl';
import prismLogo from '../assets/Prism.png';

interface YouTubeSearchModalProps {
  isOpen: boolean;
  onClose: () => void;
  accentColor: string;
  onDownloadSound: (
    result: YouTubeSearchResult,
    openTrimmer?: boolean,
    prefetched?: DownloadedYouTubeAudio
  ) => Promise<void>;
  isHUD?: boolean;
}

export const YouTubeSearchModal: React.FC<YouTubeSearchModalProps> = ({
  isOpen,
  onClose,
  accentColor,
  onDownloadSound,
  isHUD = false,
}) => {
  const accent = accentColor || 'var(--accent-color)';
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<YouTubeSearchResult[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [downloadingIds, setDownloadingIds] = useState<string[]>([]);
  const [previewDownloadingIds, setPreviewDownloadingIds] = useState<string[]>([]);
  const [previewingId, setPreviewingId] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const [downloadProgressMap, setDownloadProgressMap] = useState<
    Record<string, { percent: number; stage: string }>
  >({});
  const [prefetchedMap, setPrefetchedMap] = useState<Record<string, DownloadedYouTubeAudio>>({});
  const [addedIds, setAddedIds] = useState<string[]>([]);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);

  const stopPreviewAudio = () => {
    if (previewAudioRef.current) {
      previewAudioRef.current.pause();
      previewAudioRef.current.currentTime = 0;
      previewAudioRef.current = null;
    }
    setPreviewingId(null);
  };

  useEffect(() => {
    if (!isOpen) return;
    setDownloadError(null);

    const cleanupProgress = window.soundboardAPI?.onYouTubeDownloadProgress?.((payload) => {
      if (!payload?.url) return;
      setDownloadProgressMap((prev) => {
        if (payload.stage === 'done' || payload.stage === 'error') {
          const next = { ...prev };
          delete next[payload.url];
          return next;
        }
        return {
          ...prev,
          [payload.url]: { percent: payload.percent, stage: payload.stage },
        };
      });
    });

    return () => {
      cleanupProgress?.();
      stopPreviewAudio();
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const handleSearch = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const trimmed = query.trim();
    if (!trimmed) {
      setResults([]);
      setSelectedIds([]);
      return;
    }
    if (!window.soundboardAPI) return;

    setIsSearching(true);
    setDownloadError(null);
    try {
      const res = await window.soundboardAPI.searchYouTube(trimmed);
      setResults(res || []);
      setSelectedIds([]);
    } catch (err) {
      console.error('Search failed:', err);
    } finally {
      setIsSearching(false);
    }
  };

  const playDownloadedPreview = (itemId: string, downloaded: DownloadedYouTubeAudio) => {
    stopPreviewAudio();
    const rawSrc = downloaded.filePath || downloaded.audioData;
    if (!rawSrc) return;
    const audio = new Audio(toMediaUrl(rawSrc));
    audio.onended = () => {
      if (previewAudioRef.current === audio) {
        previewAudioRef.current = null;
        setPreviewingId(null);
      }
    };
    audio.onerror = () => {
      if (previewAudioRef.current === audio) {
        previewAudioRef.current = null;
        setPreviewingId(null);
      }
    };
    previewAudioRef.current = audio;
    setPreviewingId(itemId);
    audio.play().catch(() => {
      if (previewAudioRef.current === audio) {
        previewAudioRef.current = null;
        setPreviewingId(null);
      }
    });
  };

  const handleTogglePreview = async (item: YouTubeSearchResult) => {
    if (previewingId === item.id) {
      stopPreviewAudio();
      return;
    }

    const cached = prefetchedMap[item.url];
    if (cached) {
      playDownloadedPreview(item.id, cached);
      return;
    }

    if (previewDownloadingIds.includes(item.id) || downloadingIds.includes(item.id)) {
      return;
    }
    if (!window.soundboardAPI) return;

    stopPreviewAudio();
    setDownloadError(null);
    setPreviewDownloadingIds((prev) => [...prev, item.id]);
    try {
      const downloaded = await window.soundboardAPI.downloadYouTubeAudio(item.url, item.title);
      setPrefetchedMap((prev) => ({ ...prev, [item.url]: downloaded }));
      playDownloadedPreview(item.id, downloaded);
    } catch (err: any) {
      const raw = String(err?.message || err || 'Failed to load preview from YouTube.');
      if (!/cancel/i.test(raw)) {
        const cleaned = raw.replace(/^Error invoking remote method '[^']+':\s*(Error:\s*)?/i, '').trim();
        setDownloadError(cleaned || 'Failed to load preview from YouTube.');
      }
    } finally {
      setPreviewDownloadingIds((prev) => prev.filter((id) => id !== item.id));
    }
  };

  const handleClose = () => {
    stopPreviewAudio();
    onClose();
  };

  const handleDownload = async (item: YouTubeSearchResult, openTrimmer = false) => {
    const cached = prefetchedMap[item.url];
    setDownloadError(null);
    if (!cached) {
      stopPreviewAudio();
    }
    setDownloadingIds((prev) => (prev.includes(item.id) ? prev : [...prev, item.id]));
    try {
      await onDownloadSound(item, openTrimmer, cached);
      setAddedIds((prev) => (prev.includes(item.id) ? prev : [...prev, item.id]));
    } catch (err: any) {
      const raw = String(err?.message || err || 'Failed to download audio from YouTube.');
      if (!/cancel/i.test(raw)) {
        const cleaned = raw.replace(/^Error invoking remote method '[^']+':\s*(Error:\s*)?/i, '').trim();
        setDownloadError(cleaned || 'Failed to download audio from YouTube.');
      }
    } finally {
      setDownloadingIds((prev) => prev.filter((id) => id !== item.id));
      setSelectedIds((prev) => prev.filter((id) => id !== item.id));
    }
  };

  const handleToggleSelect = (item: YouTubeSearchResult) => {
    setSelectedIds((prev) =>
      prev.includes(item.id) ? prev.filter((id) => id !== item.id) : [...prev, item.id]
    );
  };

  const handleDownloadSelected = async () => {
    if (selectedIds.length === 0) return;
    const itemsToDownload = results.filter((r) => selectedIds.includes(r.id));
    await Promise.all(itemsToDownload.map((item) => handleDownload(item, false)));
  };

  const isDirectUrl = query.trim().startsWith('http://') || query.trim().startsWith('https://');

  return (
    <div
      data-hud-modal="true"
      onClick={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
      className={`fixed inset-0 z-50 flex items-center justify-center p-4 animate-in fade-in duration-150 select-none frosted-backdrop ${
        isHUD ? 'bg-black/30' : 'bg-black/35'
      }`}
    >
      <div
        data-hud-modal="true"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-3xl frosted-modal bg-[#0e1219]/42 backdrop-blur-2xl border border-white/[0.14] rounded-3xl shadow-[0_25px_80px_rgba(0,0,0,0.65),inset_0_1px_0_0_rgba(255,255,255,0.12)] flex flex-col overflow-hidden h-[640px] max-h-[90vh]"
      >
        {/* Header */}
        <header className="h-16 px-6 border-b border-white/[0.08] flex items-center justify-between frosted-modal-chrome shrink-0 gap-3">
          <div className="min-w-0">
            <h3 className="text-[15px] font-bold text-white tracking-tight">
              YouTube audio search
            </h3>
            <p className="text-[11px] text-slate-400">
              Search songs or paste a YouTube link
            </p>
          </div>

          <button
            type="button"
            onClick={handleClose}
            className="w-8 h-8 rounded-full bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] text-slate-400 hover:text-white flex items-center justify-center transition-colors cursor-pointer"
            title="Close (Esc)"
          >
            <X size={15} />
          </button>
        </header>

        {/* Search Bar */}
        <form onSubmit={handleSearch} className="px-5 py-3 bg-white/[0.015] border-b border-white/[0.08] shrink-0 space-y-2.5">
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search
                size={13}
                className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
              />
              <input
                type="text"
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search YouTube or paste a link..."
                className="w-full h-9 pl-9 pr-8 bg-white/[0.04] border border-white/[0.08] focus:border-accent/70 rounded-full text-[12px] text-white placeholder-slate-500 focus:outline-none transition-colors"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => {
                    setQuery('');
                    setResults([]);
                    setSelectedIds([]);
                  }}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white cursor-pointer"
                >
                  <X size={12} />
                </button>
              )}
            </div>

            <button
              type="submit"
              disabled={isSearching}
              className="h-9 px-4 rounded-full text-[12px] font-semibold text-slate-950 bg-accent hover:brightness-110 active:scale-95 flex items-center gap-1.5 transition-all cursor-pointer shadow-xs disabled:opacity-40"
            >
              {isSearching ? (
                <Loader2 size={13} className="animate-spin" />
              ) : isDirectUrl ? (
                <Download size={13} />
              ) : (
                <Search size={13} />
              )}
              <span>{isDirectUrl ? 'Download' : 'Search'}</span>
            </button>
          </div>

          {selectedIds.length > 0 && (
            <div className="flex items-center justify-end gap-2 text-[11px] px-1">
              <span className="text-accent font-medium flex items-center gap-1 tabular-nums">
                <Layers size={11} />
                <span>{selectedIds.length} selected</span>
              </span>
              <button
                type="button"
                onClick={() => setSelectedIds([])}
                className="text-slate-400 hover:text-white cursor-pointer underline text-[10.5px]"
              >
                Deselect
              </button>
              <button
                type="button"
                onClick={handleDownloadSelected}
                className="px-3 py-0.5 rounded-full font-semibold hover:brightness-110 active:scale-95 transition-all cursor-pointer shadow-xs flex items-center gap-1 text-slate-950 bg-accent text-[11px]"
              >
                <Download size={11} />
                <span>Download ({selectedIds.length})</span>
              </button>
            </div>
          )}
        </form>

        {/* Download Error Banner */}
        {downloadError && (
          <div className="mx-5 mt-3 px-3.5 py-2.5 rounded-xl bg-rose-500/12 border border-rose-500/30 flex items-center justify-between gap-3 shrink-0">
            <div className="flex items-start gap-2.5 min-w-0">
              <AlertCircle size={15} className="text-rose-400 shrink-0 mt-0.5" />
              <p className="text-[11.5px] font-medium text-rose-100 leading-snug">
                {downloadError}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setDownloadError(null)}
              className="p-1 rounded-full text-rose-300/80 hover:text-white hover:bg-white/[0.08] cursor-pointer shrink-0"
              title="Dismiss"
            >
              <X size={13} />
            </button>
          </div>
        )}

        {/* Scrollable Tracks List */}
        <div className="flex-1 overflow-y-auto px-4 py-3 space-y-2 bg-transparent">
          {isSearching ? (
            <div className="py-20 flex flex-col items-center justify-center text-center space-y-2.5">
              <Loader2 size={24} className="animate-spin text-accent" />
              <p className="text-[12px] text-slate-400">Searching YouTube...</p>
            </div>
          ) : results.length === 0 ? (
            <div className="py-20 flex flex-col items-center justify-center text-center space-y-2.5">
              <div className="w-11 h-11 rounded-2xl bg-white/[0.04] border border-white/[0.08] flex items-center justify-center text-slate-400">
                <Music2 size={20} />
              </div>
              <p className="text-[12.5px] font-medium text-slate-200">
                {query.trim() ? 'No songs found' : 'Search YouTube'}
              </p>
              <p className="text-[11px] text-slate-400 max-w-xs">
                Type a song name, artist, or paste a YouTube link above.
              </p>
            </div>
          ) : (
            results.map((item) => {
              const isDownloading = downloadingIds.includes(item.id);
              const isPreviewDownloading = previewDownloadingIds.includes(item.id);
              const isBusyDownloading = isDownloading || isPreviewDownloading;
              const isPreviewing = previewingId === item.id;
              const isCached = !!prefetchedMap[item.url];
              const isAdded = addedIds.includes(item.id);
              const isSelected = selectedIds.includes(item.id);
              const dlProg = downloadProgressMap[item.url];
              const pct = isBusyDownloading ? Math.round(dlProg?.percent ?? 0) : 0;
              const isProcessing = isBusyDownloading && dlProg?.stage === 'processing';

              return (
                <div
                  key={item.id}
                  onClick={() => handleToggleSelect(item)}
                  className={`relative overflow-hidden px-3.5 py-3 rounded-2xl border transition-all flex items-center justify-between gap-4 cursor-pointer group ${
                    isSelected
                      ? 'bg-accent/10 border-accent/35'
                      : 'bg-white/[0.025] border-white/[0.06] hover:bg-white/[0.055] hover:border-white/[0.11]'
                  }`}
                >
                  {/* Download progress background & bottom bar */}
                  {isBusyDownloading && (
                    <>
                      <div
                        className="absolute inset-y-0 left-0 bg-accent/[0.08] transition-all duration-200 pointer-events-none"
                        style={{ width: `${Math.max(2, pct)}%` }}
                      />
                      <div className="absolute bottom-0 left-0 right-0 h-[3px] bg-white/[0.06] pointer-events-none">
                        <div
                          className="h-full bg-accent transition-all duration-200"
                          style={{ width: `${Math.max(2, pct)}%` }}
                        />
                      </div>
                    </>
                  )}

                  {/* Left: Checkbox + Larger Thumbnail & Title */}
                  <div className="relative z-10 flex items-center gap-3.5 min-w-0">
                    <div
                      onClick={(e) => {
                        e.stopPropagation();
                        handleToggleSelect(item);
                      }}
                      className={`w-4.5 h-4.5 rounded-md flex items-center justify-center transition-colors shrink-0 cursor-pointer ${
                        isSelected
                          ? 'bg-accent text-slate-950 font-bold'
                          : 'border border-white/20 bg-white/[0.03]'
                      }`}
                    >
                      {isSelected && <Check size={11} strokeWidth={3} />}
                    </div>

                    <div
                      className="relative w-24 h-14 rounded-xl overflow-hidden bg-[#0e1219] border border-white/[0.08] shrink-0 cursor-pointer"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleTogglePreview(item);
                      }}
                    >
                      <img
                        src={item.thumbnail}
                        alt={item.title}
                        className="w-full h-full object-cover"
                      />
                      <div
                        className={`absolute inset-0 flex items-center justify-center transition-opacity ${
                          isPreviewing || isPreviewDownloading
                            ? 'bg-black/60 text-accent opacity-100'
                            : 'bg-black/40 text-white opacity-0 group-hover:opacity-100'
                        }`}
                      >
                        {isPreviewDownloading ? (
                          <Loader2 size={16} className="animate-spin" />
                        ) : isPreviewing ? (
                          <Square size={15} className="fill-current" />
                        ) : (
                          <Play size={16} className="fill-current ml-0.5" />
                        )}
                      </div>
                    </div>

                    <div className="min-w-0">
                      <h4
                        className="text-[13.5px] font-semibold text-white truncate leading-snug"
                        title={item.title}
                      >
                        {item.title}
                      </h4>
                      <p className="text-[12px] text-slate-400 truncate mt-1 tabular-nums">
                        {isBusyDownloading ? (
                          <span className="text-accent font-medium">
                            {isProcessing
                              ? 'Extracting audio...'
                              : `${isPreviewDownloading ? 'Loading preview' : 'Downloading'} ${pct}%`}
                          </span>
                        ) : (
                          <>
                            {item.channel || 'YouTube'} {item.duration ? `· ${item.duration}` : ''}
                            {isCached && !isAdded && (
                              <span className="text-accent/80 ml-1.5">· Ready</span>
                            )}
                          </>
                        )}
                      </p>
                    </div>
                  </div>

                  {/* Right Actions */}
                  <div
                    className="relative z-10 flex items-center gap-2 shrink-0"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      disabled={isBusyDownloading}
                      onClick={() => handleTogglePreview(item)}
                      title={
                        isPreviewDownloading
                          ? `Loading preview ${pct}%`
                          : isPreviewing
                          ? 'Stop preview'
                          : isCached
                          ? 'Play preview (instant)'
                          : 'Download & preview'
                      }
                      className={`w-9 h-9 rounded-full border flex items-center justify-center transition-colors cursor-pointer disabled:opacity-70 ${
                        isPreviewing || isPreviewDownloading
                          ? 'bg-accent/20 border-accent/60 text-accent'
                          : 'bg-white/[0.04] border-white/[0.08] text-slate-200 hover:text-white hover:bg-white/[0.08]'
                      }`}
                    >
                      {isPreviewDownloading ? (
                        <Loader2 size={14} className="animate-spin" />
                      ) : isPreviewing ? (
                        <Square size={12} className="fill-current" />
                      ) : (
                        <Play size={13} className="fill-current ml-0.5" />
                      )}
                    </button>

                    {isBusyDownloading ? (
                      <button
                        type="button"
                        onClick={() => {
                          window.soundboardAPI?.cancelYouTubeDownload?.(item.url).catch(() => {});
                        }}
                        title="Stop download"
                        className="h-9 px-3.5 rounded-full bg-rose-500/20 hover:bg-rose-500/35 border border-rose-500/40 text-rose-200 text-[12px] font-semibold flex items-center gap-1.5 transition-all cursor-pointer active:scale-95 tabular-nums"
                      >
                        <X size={13} />
                        <span>{isProcessing ? 'Saving...' : `Stop (${pct}%)`}</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={isBusyDownloading && !isCached}
                        onClick={() => handleDownload(item, false)}
                        className={`h-9 px-4 rounded-full text-[12px] font-semibold flex items-center gap-1.5 transition-all cursor-pointer active:scale-95 shadow-xs tabular-nums ${
                          isAdded
                            ? 'bg-emerald-500/20 border border-emerald-500/35 text-emerald-200 hover:bg-emerald-500/30'
                            : 'bg-accent text-slate-950 hover:brightness-110 disabled:opacity-80'
                        }`}
                      >
                        {isAdded ? (
                          <>
                            <Check size={13} />
                            <span>Added</span>
                          </>
                        ) : (
                          <>
                            <Download size={12} />
                            <span>Add</span>
                          </>
                        )}
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Footer */}
        <footer className="h-16 px-6 border-t border-white/[0.08] flex items-center justify-between frosted-modal-chrome shrink-0">
          <span className="text-[11.5px] text-slate-400 tabular-nums">
            {results.length} tracks loaded
          </span>

          <button
            type="button"
            onClick={handleClose}
            className="px-6 py-2 rounded-xl text-[12px] font-bold text-slate-950 bg-accent hover:brightness-110 active:scale-95 transition-all cursor-pointer shadow-md"
          >
            Done
          </button>
        </footer>
      </div>
    </div>
  );
};
