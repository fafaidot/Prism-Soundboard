import React, { useState, useMemo, useEffect } from 'react';
import {
  ListMusic,
  Plus,
  Play,
  Square,
  Shuffle,
  Trash2,
  ArrowLeft,
  ChevronUp,
  ChevronDown,
  Search,
  Check,
  X,
  Pencil,
  Music2,
  Tv,
  FolderOpen,
  Volume2,
  Copy,
  Image as ImageIcon,
  Link2,
  Loader2,
  AudioLines,
} from 'lucide-react';
import {
  PlaylistItem,
  PlaylistQueueState,
  PlaylistTrack,
  SoundItem,
  YouTubeSearchResult,
  DownloadedYouTubeAudio,
} from '../types';
import { YouTubeSearchModal } from './YouTubeSearchModal';
import { Slider } from './Slider';

interface PlaylistsViewProps {
  playlists: PlaylistItem[];
  sounds: SoundItem[];
  activeSoundIds: string[];
  pausedSoundIds?: string[];
  activeQueue: PlaylistQueueState | null;
  searchQuery?: string;
  accentColor?: string;
  initialSelectedPlaylistId?: string | null;
  onClearInitialSelectedPlaylist?: () => void;
  onCreatePlaylist: (name: string) => PlaylistItem | void;
  onDuplicatePlaylist?: (playlist: PlaylistItem) => void;
  onUpdatePlaylist: (playlist: PlaylistItem) => void;
  onDeletePlaylist: (playlistId: string) => void;
  onPlayPlaylist: (playlist: PlaylistItem, startIndex?: number, shuffle?: boolean) => void;
  onStopPlaylist?: () => void;
  onImportYouTubePlaylist?: (
    entries: YouTubeSearchResult[],
    playlistName: string,
    targetPlaylistId?: string,
    coverImage?: string
  ) => void;
  compact?: boolean;
}

function formatTotalDuration(sec: number): string {
  if (!sec || !isFinite(sec) || sec <= 0) return '0:00';
  const total = Math.round(sec);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

export const PlaylistCover: React.FC<{
  tracks: PlaylistTrack[];
  coverImage?: string;
  sizeClass?: string;
}> = ({ tracks, coverImage, sizeClass = 'w-full aspect-square' }) => {
  if (coverImage) {
    return (
      <div className={`${sizeClass} rounded-xl overflow-hidden bg-[#111115] border border-white/[0.06]`}>
        <img src={coverImage} alt="" className="w-full h-full object-cover" />
      </div>
    );
  }

  const thumbs = tracks
    .map((t) => t.thumbnail)
    .filter(Boolean)
    .slice(0, 4);

  if (thumbs.length >= 4) {
    return (
      <div className={`${sizeClass} grid grid-cols-2 grid-rows-2 rounded-xl overflow-hidden bg-[#111115] border border-white/[0.06]`}>
        {thumbs.map((src, i) => (
          <img key={i} src={src} alt="" className="w-full h-full object-cover" />
        ))}
      </div>
    );
  }

  if (thumbs.length >= 1) {
    return (
      <div className={`${sizeClass} rounded-xl overflow-hidden bg-[#111115] border border-white/[0.06]`}>
        <img src={thumbs[0]} alt="" className="w-full h-full object-cover" />
      </div>
    );
  }

  return (
    <div
      className={`${sizeClass} rounded-xl bg-white/[0.04] border border-white/[0.07] flex items-center justify-center text-zinc-500`}
    >
      <ListMusic size={28} strokeWidth={1.6} />
    </div>
  );
};

export const PlaylistsView: React.FC<PlaylistsViewProps> = ({
  playlists,
  sounds,
  activeSoundIds,
  pausedSoundIds = [],
  activeQueue,
  searchQuery = '',
  accentColor = '#38bdf8',
  initialSelectedPlaylistId = null,
  onClearInitialSelectedPlaylist,
  onCreatePlaylist,
  onDuplicatePlaylist,
  onUpdatePlaylist,
  onDeletePlaylist,
  onPlayPlaylist,
  onStopPlaylist,
  onImportYouTubePlaylist,
  compact = false,
}) => {
  const [selectedPlaylistId, setSelectedPlaylistId] = useState<string | null>(initialSelectedPlaylistId);
  const [isCreating, setIsCreating] = useState(false);
  const [newName, setNewName] = useState('');
  const [isRenaming, setIsRenaming] = useState(false);
  const [renameValue, setRenameValue] = useState('');
  const [showYouTubePicker, setShowYouTubePicker] = useState(false);
  const [showLibraryPicker, setShowLibraryPicker] = useState(false);
  const [showYtPlaylistModal, setShowYtPlaylistModal] = useState(false);
  const [ytPlaylistUrl, setYtPlaylistUrl] = useState('');
  const [isImportingYtPlaylist, setIsImportingYtPlaylist] = useState(false);
  const [ytImportError, setYtImportError] = useState<string | null>(null);
  const [fetchedYtPlaylist, setFetchedYtPlaylist] = useState<{
    title: string;
    coverImage?: string;
    entries: YouTubeSearchResult[];
  } | null>(null);
  const [fetchedPlaylistName, setFetchedPlaylistName] = useState('');
  const [selectedYtEntryIds, setSelectedYtEntryIds] = useState<Set<string>>(new Set());
  const [pickerQuery, setPickerQuery] = useState('');
  const [trackSearchQuery, setTrackSearchQuery] = useState('');
  const [pendingDelete, setPendingDelete] = useState<
    | { kind: 'playlist'; playlist: PlaylistItem }
    | { kind: 'track'; track: PlaylistTrack }
    | null
  >(null);

  useEffect(() => {
    if (initialSelectedPlaylistId) {
      setSelectedPlaylistId(initialSelectedPlaylistId);
      onClearInitialSelectedPlaylist?.();
    }
  }, [initialSelectedPlaylistId]);

  const selectedPlaylist = useMemo(
    () => playlists.find((p) => p.id === selectedPlaylistId) || null,
    [playlists, selectedPlaylistId]
  );

  const visiblePlaylists = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return playlists;
    return playlists.filter((p) => p.name.toLowerCase().includes(q));
  }, [playlists, searchQuery]);

  const matchingTracks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [] as Array<{ playlist: PlaylistItem; track: PlaylistTrack; trackIndex: number }>;
    const hits: Array<{ playlist: PlaylistItem; track: PlaylistTrack; trackIndex: number }> = [];
    for (const pl of playlists) {
      const tracks = Array.isArray(pl.tracks) ? pl.tracks : [];
      tracks.forEach((track, trackIndex) => {
        if (
          (track.title || '').toLowerCase().includes(q) ||
          (track.author || '').toLowerCase().includes(q)
        ) {
          hits.push({ playlist: pl, track, trackIndex });
        }
      });
    }
    return hits;
  }, [playlists, searchQuery]);

  const handleConfirmCreate = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) return;
    onCreatePlaylist(trimmed);
    setNewName('');
    setIsCreating(false);
  };

  const resetYtPlaylistModal = () => {
    setShowYtPlaylistModal(false);
    setYtPlaylistUrl('');
    setYtImportError(null);
    setFetchedYtPlaylist(null);
    setFetchedPlaylistName('');
    setSelectedYtEntryIds(new Set());
  };

  const handleFetchYtPlaylist = async (e: React.FormEvent) => {
    e.preventDefault();
    const url = ytPlaylistUrl.trim();
    if (!url || isImportingYtPlaylist) return;
    if (!window.soundboardAPI?.fetchYouTubePlaylist) {
      setYtImportError('YouTube playlist import is not available.');
      return;
    }
    setIsImportingYtPlaylist(true);
    setYtImportError(null);
    try {
      const fetched = await window.soundboardAPI.fetchYouTubePlaylist(url);
      if (!fetched?.entries?.length) {
        setYtImportError('No songs found in that playlist URL.');
      } else {
        setFetchedYtPlaylist(fetched);
        setFetchedPlaylistName(fetched.title || 'YouTube Playlist');
        setSelectedYtEntryIds(new Set(fetched.entries.map((it) => it.id)));
      }
    } catch (err: any) {
      setYtImportError(err?.message || 'Failed to load YouTube playlist.');
    } finally {
      setIsImportingYtPlaylist(false);
    }
  };

  const handleConfirmYtPlaylistImport = () => {
    if (!fetchedYtPlaylist || !onImportYouTubePlaylist) return;
    const chosen = fetchedYtPlaylist.entries.filter((it) => selectedYtEntryIds.has(it.id));
    if (chosen.length === 0) return;
    onImportYouTubePlaylist(
      chosen,
      fetchedPlaylistName.trim() || fetchedYtPlaylist.title || 'Playlist',
      selectedPlaylist?.id,
      fetchedYtPlaylist.coverImage
    );
    resetYtPlaylistModal();
  };

  const renderYtPlaylistModal = () => {
    if (!showYtPlaylistModal) return null;
    const allCount = fetchedYtPlaylist?.entries.length || 0;
    const selectedCount = selectedYtEntryIds.size;
    const allSelected = allCount > 0 && selectedCount === allCount;

    return (
      <div
        data-hud-modal="true"
        onClick={() => !isImportingYtPlaylist && resetYtPlaylistModal()}
        className="fixed inset-0 z-50 frosted-backdrop bg-black/55 flex items-center justify-center p-4"
      >
        <div
          onClick={(e) => e.stopPropagation()}
          className={`w-full ${fetchedYtPlaylist ? 'max-w-xl max-h-[82vh]' : 'max-w-md'} frosted-modal bg-[#0d0d10] border border-white/[0.1] rounded-3xl flex flex-col overflow-hidden shadow-2xl`}
        >
          <div className="px-5 py-4 border-b border-white/[0.08] frosted-modal-chrome flex items-center justify-between shrink-0">
            <div className="min-w-0">
              <h3 className="text-[14px] font-bold text-white truncate">
                {fetchedYtPlaylist ? 'Select Songs to Import' : 'Import YouTube or Spotify Playlist'}
              </h3>
              <p className="text-[11px] text-zinc-400 truncate">
                {fetchedYtPlaylist
                  ? selectedPlaylist
                    ? `Adding to "${selectedPlaylist.name}"`
                    : 'Choose which tracks to match & download into your new playlist'
                  : 'Paste a public Spotify or YouTube playlist URL to preview and choose songs'}
              </p>
            </div>
            <button
              type="button"
              disabled={isImportingYtPlaylist}
              onClick={resetYtPlaylistModal}
              className="w-8 h-8 rounded-full bg-white/[0.05] hover:bg-white/[0.1] text-zinc-300 flex items-center justify-center cursor-pointer shrink-0"
            >
              <X size={14} />
            </button>
          </div>

          {!fetchedYtPlaylist ? (
            <form onSubmit={handleFetchYtPlaylist} className="p-5 space-y-4">
              <input
                autoFocus
                type="url"
                required
                value={ytPlaylistUrl}
                onChange={(e) => setYtPlaylistUrl(e.target.value)}
                placeholder="https://open.spotify.com/playlist/... or https://www.youtube.com/playlist?list=..."
                className="w-full h-10 px-4 rounded-full bg-white/[0.05] border border-white/[0.1] focus:border-accent text-[12px] text-white placeholder-zinc-500 focus:outline-none"
              />
              {ytImportError && <p className="text-[11.5px] text-rose-400">{ytImportError}</p>}
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  disabled={isImportingYtPlaylist}
                  onClick={resetYtPlaylistModal}
                  className="h-9 px-4 rounded-full bg-white/[0.05] text-zinc-300 text-[12px] font-medium cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isImportingYtPlaylist || !ytPlaylistUrl.trim()}
                  className="h-9 px-5 rounded-full bg-accent text-accent-contrast text-[12px] font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {isImportingYtPlaylist && <Loader2 size={13} className="animate-spin" />}
                  <span>{isImportingYtPlaylist ? 'Loading playlist...' : 'Load Playlist'}</span>
                </button>
              </div>
            </form>
          ) : (
            <>
              <div className="px-5 py-3 border-b border-white/[0.06] space-y-2.5 shrink-0">
                {!selectedPlaylist && (
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] font-medium text-zinc-400 shrink-0">Playlist name</span>
                    <input
                      type="text"
                      value={fetchedPlaylistName}
                      onChange={(e) => setFetchedPlaylistName(e.target.value)}
                      placeholder="Playlist name..."
                      className="flex-1 h-8 px-3 rounded-full bg-white/[0.05] border border-white/[0.1] focus:border-accent text-[12px] font-semibold text-white focus:outline-none"
                    />
                  </div>
                )}
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11.5px] text-zinc-300 tabular-nums">
                    <strong className="text-white">{selectedCount}</strong> of {allCount} songs selected
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        if (allSelected) {
                          setSelectedYtEntryIds(new Set());
                        } else {
                          setSelectedYtEntryIds(new Set(fetchedYtPlaylist.entries.map((it) => it.id)));
                        }
                      }}
                      className="text-[11px] font-medium text-accent hover:underline cursor-pointer"
                    >
                      {allSelected ? 'Deselect all' : 'Select all'}
                    </button>
                    <span className="text-zinc-600">·</span>
                    <button
                      type="button"
                      onClick={() => {
                        setFetchedYtPlaylist(null);
                        setYtImportError(null);
                      }}
                      className="text-[11px] text-zinc-400 hover:text-white cursor-pointer"
                    >
                      Change URL
                    </button>
                  </div>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto px-3 py-2 space-y-1">
                {fetchedYtPlaylist.entries.map((entry, idx) => {
                  const isChecked = selectedYtEntryIds.has(entry.id);
                  return (
                    <button
                      key={`${entry.id}_${idx}`}
                      type="button"
                      onClick={() => {
                        setSelectedYtEntryIds((prev) => {
                          const next = new Set(prev);
                          if (next.has(entry.id)) next.delete(entry.id);
                          else next.add(entry.id);
                          return next;
                        });
                      }}
                      className={`w-full px-3 py-2 rounded-xl flex items-center justify-between gap-3 transition-colors cursor-pointer text-left ${
                        isChecked
                          ? 'bg-accent/12 border border-accent/35'
                          : 'bg-white/[0.015] hover:bg-white/[0.04] border border-transparent opacity-65'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span
                          className={`w-5 h-5 rounded-md flex items-center justify-center shrink-0 border transition-colors ${
                            isChecked
                              ? 'bg-accent border-accent text-accent-contrast'
                              : 'bg-white/[0.04] border-white/[0.18] text-transparent'
                          }`}
                        >
                          <Check size={12} strokeWidth={3} />
                        </span>
                        <div className="w-10 h-10 rounded-lg overflow-hidden bg-[#15151b] shrink-0 flex items-center justify-center">
                          {entry.thumbnail ? (
                            <img src={entry.thumbnail} alt="" className="w-full h-full object-cover" />
                          ) : (
                            <Music2 size={14} className="text-zinc-500" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <p className="text-[12px] font-medium text-white truncate">{entry.title}</p>
                          <p className="text-[10.5px] text-zinc-400 truncate tabular-nums">
                            {entry.channel || 'YouTube'}
                            {entry.duration ? ` · ${entry.duration}` : ''}
                          </p>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>

              <div className="px-5 py-3.5 border-t border-white/[0.08] frosted-modal-chrome flex items-center justify-end gap-2 shrink-0">
                <button
                  type="button"
                  onClick={resetYtPlaylistModal}
                  className="h-9 px-4 rounded-full bg-white/[0.05] text-zinc-300 text-[12px] font-medium cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={selectedCount === 0}
                  onClick={handleConfirmYtPlaylistImport}
                  className="h-9 px-5 rounded-full bg-accent text-accent-contrast text-[12px] font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
                >
                  <span>Import {selectedCount} {selectedCount === 1 ? 'Song' : 'Songs'}</span>
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    );
  };

  // Detail View for a selected playlist
  if (selectedPlaylist) {
    const allTracks = Array.isArray(selectedPlaylist.tracks) ? selectedPlaylist.tracks : [];
    const activeTrackQuery = (trackSearchQuery.trim() || searchQuery.trim()).toLowerCase();
    const filteredTracks = activeTrackQuery
      ? allTracks.filter((t) => {
          return (
            t.title.toLowerCase().includes(activeTrackQuery) ||
            (t.author || '').toLowerCase().includes(activeTrackQuery)
          );
        })
      : allTracks;

    const totalDur = allTracks.reduce((sum, s) => sum + (s.duration || 0), 0);
    const isQueueThisPlaylist = activeQueue?.playlistId === selectedPlaylist.id;
    const plVolume = selectedPlaylist.volume ?? 100;
    const crossfade = selectedPlaylist.crossfadeSeconds ?? 1.5;

    const handleMove = (index: number, delta: -1 | 1) => {
      const nextIdx = index + delta;
      if (nextIdx < 0 || nextIdx >= allTracks.length) return;
      const copy = [...allTracks];
      const [item] = copy.splice(index, 1);
      copy.splice(nextIdx, 0, item);
      onUpdatePlaylist({ ...selectedPlaylist, tracks: copy, updatedAt: Date.now() });
    };

    const handleRemoveTrack = (trackId: string) => {
      onUpdatePlaylist({
        ...selectedPlaylist,
        tracks: allTracks.filter((t) => t.id !== trackId),
        updatedAt: Date.now(),
      });
    };

    const handleTrackVolume = (trackId: string, vol: number) => {
      onUpdatePlaylist({
        ...selectedPlaylist,
        tracks: allTracks.map((t) => (t.id === trackId ? { ...t, volume: vol } : t)),
        updatedAt: Date.now(),
      });
    };

    const handlePickCoverImage = async () => {
      if (!window.soundboardAPI?.selectImageFile) return;
      const dataUrl = await window.soundboardAPI.selectImageFile();
      if (dataUrl) {
        onUpdatePlaylist({ ...selectedPlaylist, coverImage: dataUrl, updatedAt: Date.now() });
      }
    };

    const handleCycleCrossfade = () => {
      const next = crossfade === 0 ? 1.5 : crossfade <= 1.5 ? 3 : 0;
      onUpdatePlaylist({ ...selectedPlaylist, crossfadeSeconds: next, updatedAt: Date.now() });
    };

    const handleDownloadYouTubeToPlaylist = async (
      item: YouTubeSearchResult,
      _openTrimmer?: boolean,
      prefetched?: DownloadedYouTubeAudio
    ) => {
      if (!window.soundboardAPI) return;
      const downloaded =
        prefetched ||
        (await window.soundboardAPI.downloadYouTubeAudio(item.url, item.title, true, selectedPlaylist.name));
      const newTrack: PlaylistTrack = {
        id: `plt_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        title: downloaded.title,
        author: downloaded.author,
        audioPath: downloaded.filePath,
        audioData: '',
        thumbnail: downloaded.thumbnail || item.thumbnail,
        duration: downloaded.duration || item.durationSec || 0,
        volume: 100,
        dateAdded: Date.now(),
      };
      onUpdatePlaylist({
        ...selectedPlaylist,
        tracks: [...allTracks, newTrack],
        updatedAt: Date.now(),
      });
    };

    const getBasename = (p?: string) => (p ? p.split(/[\\/]/).pop()?.toLowerCase() || '' : '');

    const handleCopyFromLibrary = async (sound: SoundItem) => {
      const soundBase = getBasename(sound.audioPath);
      const alreadyHas = allTracks.some(
        (t) =>
          (t.audioPath && sound.audioPath && t.audioPath === sound.audioPath) ||
          (soundBase && getBasename(t.audioPath) === soundBase)
      );
      if (alreadyHas) {
        onUpdatePlaylist({
          ...selectedPlaylist,
          tracks: allTracks.filter(
            (t) =>
              t.audioPath !== sound.audioPath &&
              (!soundBase || getBasename(t.audioPath) !== soundBase)
          ),
          updatedAt: Date.now(),
        });
        return;
      }
      let targetPath = sound.audioPath;
      if (targetPath && window.soundboardAPI?.copyAudioToPlaylists) {
        try {
          const copiedPath = await window.soundboardAPI.copyAudioToPlaylists(
            targetPath,
            selectedPlaylist.name
          );
          if (copiedPath) targetPath = copiedPath;
        } catch (_) {}
      }
      const copied: PlaylistTrack = {
        id: `plt_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        title: sound.title,
        author: sound.author,
        audioPath: targetPath,
        audioData: '',
        thumbnail: sound.thumbnail,
        duration: sound.duration || 0,
        volume: sound.volume ?? 100,
        dateAdded: Date.now(),
      };
      onUpdatePlaylist({
        ...selectedPlaylist,
        tracks: [...allTracks, copied],
        updatedAt: Date.now(),
      });
    };

    const pickerSounds = sounds.filter((s) => {
      const q = pickerQuery.trim().toLowerCase();
      if (!q) return true;
      return (
        s.title.toLowerCase().includes(q) ||
        (s.author || '').toLowerCase().includes(q)
      );
    });

    return (
      <div className="flex-1 flex flex-col min-h-0 overflow-hidden px-5 pt-4 pb-3 gap-3.5">
        {/* Back + Header */}
        <div className="flex flex-wrap items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3.5 min-w-0">
            <button
              type="button"
              onClick={() => {
                setSelectedPlaylistId(null);
                setIsRenaming(false);
                setTrackSearchQuery('');
              }}
              className="w-9 h-9 rounded-full bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.08] text-zinc-300 hover:text-white flex items-center justify-center transition-colors shrink-0 cursor-pointer"
              title="Back to playlists"
            >
              <ArrowLeft size={16} />
            </button>

            <div className="relative group shrink-0">
              <PlaylistCover
                tracks={allTracks}
                coverImage={selectedPlaylist.coverImage}
                sizeClass={compact ? 'w-14 h-14' : 'w-20 h-20'}
              />
              <button
                type="button"
                onClick={handlePickCoverImage}
                title="Change playlist cover image"
                className="absolute inset-0 rounded-xl bg-black/60 opacity-0 group-hover:opacity-100 flex items-center justify-center text-white transition-opacity cursor-pointer"
              >
                <ImageIcon size={16} />
              </button>
              {selectedPlaylist.coverImage && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onUpdatePlaylist({ ...selectedPlaylist, coverImage: undefined, updatedAt: Date.now() });
                  }}
                  title="Reset to auto cover"
                  className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-black/85 border border-white/20 text-zinc-300 hover:text-white opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity cursor-pointer"
                >
                  <X size={10} />
                </button>
              )}
            </div>

            <div className="min-w-0">
              {isRenaming ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (renameValue.trim()) {
                      onUpdatePlaylist({
                        ...selectedPlaylist,
                        name: renameValue.trim().slice(0, 64),
                        updatedAt: Date.now(),
                      });
                    }
                    setIsRenaming(false);
                  }}
                  className="flex items-center gap-2"
                >
                  <input
                    autoFocus
                    type="text"
                    value={renameValue}
                    onChange={(e) => setRenameValue(e.target.value)}
                    onBlur={() => setIsRenaming(false)}
                    className="h-9 px-3 rounded-xl bg-white/[0.06] border border-accent/60 text-white text-[15px] font-bold focus:outline-none"
                  />
                </form>
              ) : (
                <div className="flex items-center gap-2">
                  <h2 className="text-[20px] font-bold text-white truncate tracking-tight">
                    {selectedPlaylist.name}
                  </h2>
                  <button
                    type="button"
                    onClick={() => {
                      setRenameValue(selectedPlaylist.name);
                      setIsRenaming(true);
                    }}
                    className="p-1.5 rounded-full text-zinc-400 hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer"
                    title="Rename playlist"
                  >
                    <Pencil size={13} />
                  </button>
                </div>
              )}
              <p className="text-[12px] text-zinc-400 tabular-nums mt-0.5">
                {allTracks.length} {allTracks.length === 1 ? 'track' : 'tracks'} · {formatTotalDuration(totalDur)}
                {isQueueThisPlaylist && (
                  <span className="ml-2 text-accent font-medium">· Active queue</span>
                )}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
            {isQueueThisPlaylist && onStopPlaylist && (
              <button
                type="button"
                onClick={onStopPlaylist}
                className="h-9 px-3.5 rounded-full bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/40 text-rose-200 text-[12px] font-semibold flex items-center gap-1.5 active:scale-95 transition-all cursor-pointer"
                title="Stop playlist"
              >
                <Square size={12} className="fill-current" />
                <span>Stop</span>
              </button>
            )}
            <button
              type="button"
              disabled={allTracks.length === 0}
              onClick={() => onPlayPlaylist(selectedPlaylist, 0, false)}
              className="h-9 px-4 rounded-full bg-accent text-accent-contrast text-[12px] font-semibold flex items-center gap-1.5 hover:opacity-90 active:scale-95 transition-all cursor-pointer disabled:opacity-40"
            >
              <Play size={13} className="fill-current" />
              <span>Play</span>
            </button>
            <button
              type="button"
              disabled={allTracks.length === 0}
              onClick={() => onPlayPlaylist(selectedPlaylist, 0, true)}
              className={`h-9 px-3 rounded-full border text-[12px] flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-40 ${
                isQueueThisPlaylist && activeQueue?.isShuffle
                  ? 'bg-accent/20 hover:bg-accent/30 border-accent/55 text-accent font-semibold shadow-[0_0_16px_rgba(56,189,248,0.18)]'
                  : 'bg-white/[0.05] hover:bg-white/[0.1] border-white/[0.09] text-zinc-200 font-medium'
              }`}
              title={isQueueThisPlaylist && activeQueue?.isShuffle ? 'Shuffle is On (click to reshuffle)' : 'Play shuffled'}
            >
              <Shuffle size={13} />
              <span>Shuffle</span>
              {isQueueThisPlaylist && activeQueue?.isShuffle && (
                <span className="w-1.5 h-1.5 rounded-full bg-accent" />
              )}
            </button>
            <button
              type="button"
              onClick={() => setShowYouTubePicker(true)}
              className="h-9 px-3 rounded-full bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.09] text-zinc-200 text-[12px] font-medium flex items-center gap-1.5 transition-colors cursor-pointer"
              title="Search YouTube and add directly to this playlist"
            >
              <Tv size={13} className="text-accent" />
              <span>Add YouTube</span>
            </button>
            {onImportYouTubePlaylist && (
              <button
                type="button"
                onClick={() => {
                  setYtImportError(null);
                  setShowYtPlaylistModal(true);
                }}
                className="h-9 px-3 rounded-full bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.08] text-zinc-300 text-[12px] font-medium flex items-center gap-1.5 transition-colors cursor-pointer"
                title="Import a YouTube or Spotify playlist URL"
              >
                <Link2 size={13} />
                <span>Import URL</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setPickerQuery('');
                setShowLibraryPicker(true);
              }}
              className="h-9 px-3 rounded-full bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.08] text-zinc-300 text-[12px] font-medium flex items-center gap-1.5 transition-colors cursor-pointer"
              title="Copy a song from your Sounds library"
            >
              <FolderOpen size={13} />
              <span>Library</span>
            </button>
            {onDuplicatePlaylist && (
              <button
                type="button"
                onClick={() => onDuplicatePlaylist(selectedPlaylist)}
                className="w-9 h-9 rounded-full bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.08] text-zinc-400 hover:text-white flex items-center justify-center transition-colors cursor-pointer"
                title="Duplicate playlist"
              >
                <Copy size={14} />
              </button>
            )}
            <button
              type="button"
              onClick={() => setPendingDelete({ kind: 'playlist', playlist: selectedPlaylist })}
              className="w-9 h-9 rounded-full bg-white/[0.04] hover:bg-rose-500/20 border border-white/[0.08] hover:border-rose-500/40 text-zinc-400 hover:text-rose-300 flex items-center justify-center transition-colors cursor-pointer"
              title="Delete playlist"
            >
              <Trash2 size={14} />
            </button>
          </div>
        </div>

        {/* Playlist Controls Strip: Search Inside Playlist + Playlist Volume + Crossfade */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2 rounded-2xl bg-white/[0.025] border border-white/[0.065] shrink-0">
          <div className="relative flex-1 min-w-[160px] max-w-xs">
            <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500 pointer-events-none" />
            <input
              type="text"
              value={trackSearchQuery}
              onChange={(e) => setTrackSearchQuery(e.target.value)}
              placeholder="Search in playlist..."
              className="w-full h-8 pl-8 pr-7 rounded-full bg-white/[0.04] border border-white/[0.07] text-[12px] text-white placeholder-zinc-500 focus:outline-none focus:border-accent/60"
            />
            {trackSearchQuery && (
              <button
                type="button"
                onClick={() => setTrackSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-white cursor-pointer"
              >
                <X size={11} />
              </button>
            )}
          </div>

          <div className="flex items-center gap-4 shrink-0">
            {/* Playlist-level Volume */}
            <div className="flex items-center gap-2" title="Playlist volume (scales all tracks in this playlist)">
              <Volume2 size={13} className="text-zinc-400 shrink-0" />
              <span className="text-[11px] text-zinc-400">Playlist Vol</span>
              <Slider
                min={0}
                max={200}
                step={1}
                value={plVolume}
                fillColor="var(--accent-color)"
                onChange={(val) =>
                  onUpdatePlaylist({ ...selectedPlaylist, volume: val, updatedAt: Date.now() })
                }
                className="w-24"
              />
              <button
                type="button"
                onClick={() =>
                  onUpdatePlaylist({ ...selectedPlaylist, volume: 100, updatedAt: Date.now() })
                }
                title="Click to reset playlist volume to 100%"
                className="font-mono text-[11px] text-zinc-300 hover:text-white min-w-[34px] text-right tabular-nums cursor-pointer"
              >
                {plVolume}%
              </button>
            </div>

            {/* Crossfade toggle */}
            <button
              type="button"
              onClick={handleCycleCrossfade}
              title="Fade-out transition between tracks (click to cycle 0s / 1.5s / 3s)"
              className={`h-7 px-2.5 rounded-full text-[11px] font-medium border flex items-center gap-1.5 transition-colors cursor-pointer ${
                crossfade > 0
                  ? 'bg-accent/12 border-accent/35 text-accent'
                  : 'bg-white/[0.03] border-white/[0.08] text-zinc-400 hover:text-white'
              }`}
            >
              <AudioLines size={12} />
              <span>Fade {crossfade > 0 ? `${crossfade}s` : 'Off'}</span>
            </button>
          </div>
        </div>

        {/* Track List */}
        <div className="flex-1 overflow-y-auto space-y-1.5 pr-1">
          {filteredTracks.length === 0 ? (
            <div className="py-16 flex flex-col items-center justify-center text-center space-y-3">
              <div className="w-12 h-12 rounded-2xl bg-white/[0.04] border border-white/[0.08] flex items-center justify-center text-zinc-500">
                <Music2 size={22} />
              </div>
              <div>
                <p className="text-[13px] font-medium text-zinc-200">
                  {trackSearchQuery.trim() ? 'No matching tracks' : 'This playlist is empty'}
                </p>
                <p className="text-[11.5px] text-zinc-500 mt-0.5">
                  {trackSearchQuery.trim()
                    ? 'Try a different search term.'
                    : 'Add songs from YouTube directly here — they stay separate from your Sounds board.'}
                </p>
              </div>
              {!trackSearchQuery.trim() && (
                <button
                  type="button"
                  onClick={() => setShowYouTubePicker(true)}
                  className="h-8 px-4 rounded-full bg-accent text-accent-contrast text-[12px] font-semibold flex items-center gap-1.5 hover:opacity-90 cursor-pointer"
                >
                  <Plus size={13} />
                  <span>Add from YouTube</span>
                </button>
              )}
            </div>
          ) : (
            filteredTracks.map((track) => {
              const realIdx = allTracks.findIndex((t) => t.id === track.id);
              const isPlaying = activeSoundIds.includes(track.id);
              const isPaused = isPlaying && pausedSoundIds.includes(track.id);
              const trackVol = track.volume ?? 100;
              return (
                <div
                  key={`${track.id}_${realIdx}`}
                  onClick={() => onPlayPlaylist(selectedPlaylist, realIdx, false)}
                  className={`group px-3 py-2 rounded-2xl border flex items-center justify-between gap-3 cursor-pointer transition-all ${
                    isPlaying
                      ? 'bg-accent/15 border-accent/50 shadow-[0_0_20px_rgba(56,189,248,0.12)]'
                      : 'bg-white/[0.02] border-white/[0.06] hover:bg-white/[0.055] hover:border-white/[0.11]'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <span className="w-5 flex items-center justify-center font-mono text-[11px] text-zinc-500 tabular-nums shrink-0">
                      {isPlaying ? (
                        isPaused ? (
                          <span className="flex items-center gap-[2px] h-3">
                            <span className="w-[2.5px] h-2.5 bg-accent rounded-full opacity-75" />
                            <span className="w-[2.5px] h-2.5 bg-accent rounded-full opacity-75" />
                          </span>
                        ) : (
                          <span className="flex items-end gap-[2px] h-3.5 w-3.5 justify-center">
                            <span className="w-[2.5px] bg-accent rounded-full animate-[bounce_0.55s_infinite_alternate]" style={{ height: '55%' }} />
                            <span className="w-[2.5px] bg-accent rounded-full animate-[bounce_0.75s_infinite_alternate]" style={{ height: '100%' }} />
                            <span className="w-[2.5px] bg-accent rounded-full animate-[bounce_0.45s_infinite_alternate]" style={{ height: '70%' }} />
                          </span>
                        )
                      ) : (
                        realIdx + 1
                      )}
                    </span>
                    <div className={`relative w-10 h-10 rounded-lg overflow-hidden bg-[#111115] border shrink-0 flex items-center justify-center ${isPlaying ? 'border-accent/60' : 'border-white/[0.07]'}`}>
                      {track.thumbnail ? (
                        <img src={track.thumbnail} alt="" className="w-full h-full object-cover" />
                      ) : (
                        <Music2 size={15} className="text-zinc-500" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 min-w-0">
                        <p className={`text-[12.5px] font-semibold truncate ${isPlaying ? 'text-accent' : 'text-zinc-100'}`}>
                          {track.title}
                        </p>
                        {isPlaying && (
                          <span className="px-1.5 py-0.5 rounded-full bg-accent/20 border border-accent/40 text-accent text-[9.5px] font-bold uppercase tracking-wider shrink-0">
                            {isPaused ? 'Paused' : 'Playing'}
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-zinc-500 truncate tabular-nums">
                        {track.author || 'Track'} · {formatTotalDuration(track.duration || 0)}
                      </p>
                    </div>
                  </div>

                  {/* Per-track Volume + Reorder + Remove */}
                  <div
                    className="flex items-center gap-2 shrink-0"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {!compact && (
                      <div className="flex items-center gap-1.5 mr-1" title="Track volume">
                        <Volume2 size={11} className="text-zinc-500" />
                        <Slider
                          min={0}
                          max={200}
                          step={5}
                          value={trackVol}
                          fillColor="rgba(255,255,255,0.75)"
                          onChange={(val) => handleTrackVolume(track.id, val)}
                          className="w-16"
                        />
                        <button
                          type="button"
                          onClick={() => handleTrackVolume(track.id, 100)}
                          title="Reset track volume to 100%"
                          className="font-mono text-[10px] text-zinc-400 hover:text-white w-8 text-right tabular-nums cursor-pointer"
                        >
                          {trackVol}%
                        </button>
                      </div>
                    )}

                    {!trackSearchQuery.trim() && (
                      <>
                        <button
                          type="button"
                          disabled={realIdx === 0}
                          onClick={() => handleMove(realIdx, -1)}
                          title="Move up"
                          className="w-7 h-7 rounded-full text-zinc-400 hover:text-white hover:bg-white/[0.08] flex items-center justify-center disabled:opacity-25 cursor-pointer"
                        >
                          <ChevronUp size={14} />
                        </button>
                        <button
                          type="button"
                          disabled={realIdx === allTracks.length - 1}
                          onClick={() => handleMove(realIdx, 1)}
                          title="Move down"
                          className="w-7 h-7 rounded-full text-zinc-400 hover:text-white hover:bg-white/[0.08] flex items-center justify-center disabled:opacity-25 cursor-pointer"
                        >
                          <ChevronDown size={14} />
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => setPendingDelete({ kind: 'track', track })}
                      title="Remove from playlist"
                      className="w-7 h-7 rounded-full text-zinc-500 hover:text-rose-400 hover:bg-rose-500/15 flex items-center justify-center cursor-pointer"
                    >
                      <X size={13} />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* YouTube Picker Modal (adds directly to playlist only, NOT Sounds!) */}
        <YouTubeSearchModal
          isOpen={showYouTubePicker}
          onClose={() => setShowYouTubePicker(false)}
          accentColor={accentColor}
          onDownloadSound={handleDownloadYouTubeToPlaylist}
          isHUD={compact}
        />

        {/* Import YouTube Playlist URL Modal */}
        {renderYtPlaylistModal()}

        {/* Delete Playlist / Remove Track Confirmation Modal */}
        {pendingDelete && (
          <div
            data-hud-modal="true"
            onClick={() => setPendingDelete(null)}
            className="fixed inset-0 z-50 frosted-backdrop bg-black/55 flex items-center justify-center p-4"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-sm frosted-modal bg-[#0d0d10] border border-white/[0.1] rounded-3xl overflow-hidden shadow-2xl flex flex-col"
            >
              <div className="p-5 flex items-start gap-3">
                <div className="w-10 h-10 rounded-2xl bg-rose-500/15 border border-rose-500/35 text-rose-300 flex items-center justify-center shrink-0">
                  <Trash2 size={18} />
                </div>
                <div className="min-w-0">
                  <h3 className="text-[14px] font-bold text-white">
                    {pendingDelete.kind === 'playlist' ? 'Delete playlist?' : 'Remove song?'}
                  </h3>
                  <p className="text-[12px] text-zinc-400 mt-1 leading-relaxed">
                    {pendingDelete.kind === 'playlist' ? (
                      <>
                        Delete <strong className="text-zinc-100">{pendingDelete.playlist.name}</strong> and its{' '}
                        {pendingDelete.playlist.tracks?.length || 0}{' '}
                        {(pendingDelete.playlist.tracks?.length || 0) === 1 ? 'song' : 'songs'}?
                      </>
                    ) : (
                      <>
                        Remove <strong className="text-zinc-100">{pendingDelete.track.title}</strong> from{' '}
                        <strong className="text-zinc-100">{selectedPlaylist.name}</strong>?
                      </>
                    )}
                  </p>
                </div>
              </div>
              <div className="px-5 py-3.5 border-t border-white/[0.08] frosted-modal-chrome flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setPendingDelete(null)}
                  className="h-9 px-4 rounded-full bg-white/[0.06] hover:bg-white/[0.1] text-zinc-200 text-[12px] font-medium cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (pendingDelete.kind === 'playlist') {
                      onDeletePlaylist(pendingDelete.playlist.id);
                      setSelectedPlaylistId(null);
                    } else {
                      handleRemoveTrack(pendingDelete.track.id);
                    }
                    setPendingDelete(null);
                  }}
                  className="h-9 px-4 rounded-full bg-rose-500 hover:bg-rose-400 text-white text-[12px] font-semibold cursor-pointer"
                >
                  {pendingDelete.kind === 'playlist' ? 'Delete' : 'Remove'}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Copy From Library Picker Modal */}
        {showLibraryPicker && (
          <div
            data-hud-modal="true"
            onClick={() => setShowLibraryPicker(false)}
            className="fixed inset-0 z-50 frosted-backdrop bg-black/55 flex items-center justify-center p-4"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-lg max-h-[75vh] frosted-modal bg-[#0d0d10] border border-white/[0.1] rounded-3xl flex flex-col overflow-hidden shadow-2xl"
            >
              <div className="px-5 py-4 border-b border-white/[0.08] frosted-modal-chrome flex items-center justify-between">
                <div>
                  <h3 className="text-[14px] font-bold text-white">Copy into {selectedPlaylist.name}</h3>
                  <p className="text-[11px] text-zinc-400">Tracks are stored independently in this playlist</p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowLibraryPicker(false)}
                  className="w-8 h-8 rounded-full bg-white/[0.05] hover:bg-white/[0.1] text-zinc-300 flex items-center justify-center cursor-pointer"
                >
                  <X size={14} />
                </button>
              </div>

              <div className="px-5 py-3 border-b border-white/[0.06]">
                <div className="relative">
                  <Search size={13} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-500" />
                  <input
                    autoFocus
                    type="text"
                    value={pickerQuery}
                    onChange={(e) => setPickerQuery(e.target.value)}
                    placeholder="Search your sounds..."
                    className="w-full h-9 pl-9 pr-4 rounded-full bg-white/[0.04] border border-white/[0.08] text-[12px] text-white placeholder-zinc-500 focus:outline-none focus:border-accent/60"
                  />
                </div>
              </div>

              <div className="flex-1 overflow-y-auto px-3 py-2 space-y-1">
                {pickerSounds.map((sound) => {
                  const inList = allTracks.some(
                    (t) => t.audioPath && sound.audioPath && t.audioPath === sound.audioPath
                  );
                  return (
                    <button
                      key={sound.id}
                      type="button"
                      onClick={() => handleCopyFromLibrary(sound)}
                      className={`w-full px-3 py-2 rounded-xl flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                        inList
                          ? 'bg-accent/15 border border-accent/35'
                          : 'hover:bg-white/[0.05] border border-transparent'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0 text-left">
                        <div className="w-9 h-9 rounded-lg overflow-hidden bg-[#15151b] shrink-0 flex items-center justify-center">
                          {sound.thumbnail ? (
                            <img src={sound.thumbnail} alt="" className="w-full h-full object-cover" />
                          ) : (
                            <Music2 size={14} className="text-zinc-500" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <p className="text-[12px] font-medium text-white truncate">{sound.title}</p>
                          <p className="text-[10.5px] text-zinc-500 truncate tabular-nums">
                            {sound.author || 'Sound'} · {formatTotalDuration(sound.duration || 0)}
                          </p>
                        </div>
                      </div>
                      <span
                        className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 ${
                          inList ? 'bg-accent text-accent-contrast' : 'bg-white/[0.06] text-zinc-400'
                        }`}
                      >
                        {inList ? <Check size={12} strokeWidth={3} /> : <Plus size={12} />}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="px-5 py-3 border-t border-white/[0.08] frosted-modal-chrome flex justify-end">
                <button
                  type="button"
                  onClick={() => setShowLibraryPicker(false)}
                  className="h-8 px-5 rounded-full bg-accent text-accent-contrast text-[12px] font-semibold hover:opacity-90 cursor-pointer"
                >
                  Done
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // Playlists Grid View
  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-hidden px-5 pt-4 pb-3 gap-4">
      <div className="flex items-center justify-between gap-3 shrink-0 flex-wrap">
        <div>
          <h2 className="text-[16px] font-bold text-white tracking-tight">Playlists</h2>
          <p className="text-[11.5px] text-zinc-400">
            Standalone music queues separate from your Sounds board
          </p>
        </div>

        <div className="flex items-center gap-2">
          {onImportYouTubePlaylist && !isCreating && (
            <button
              type="button"
              onClick={() => {
                setYtImportError(null);
                setShowYtPlaylistModal(true);
              }}
              className="h-9 px-3.5 rounded-full bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.09] text-zinc-200 text-[12px] font-medium flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <Link2 size={13} className="text-accent" />
              <span>Import Playlist</span>
            </button>
          )}

          {isCreating ? (
            <form onSubmit={handleConfirmCreate} className="flex items-center gap-2">
              <input
                autoFocus
                type="text"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Playlist name..."
                className="h-9 px-3.5 rounded-full bg-white/[0.05] border border-accent/60 text-[12px] text-white placeholder-zinc-500 focus:outline-none w-48"
              />
              <button
                type="submit"
                className="h-9 px-4 rounded-full bg-accent text-accent-contrast text-[12px] font-semibold hover:opacity-90 cursor-pointer"
              >
                Create
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsCreating(false);
                  setNewName('');
                }}
                className="w-9 h-9 rounded-full bg-white/[0.05] hover:bg-white/[0.1] text-zinc-400 flex items-center justify-center cursor-pointer"
              >
                <X size={14} />
              </button>
            </form>
          ) : (
            <button
              type="button"
              onClick={() => setIsCreating(true)}
              className="h-9 px-4 rounded-full bg-accent text-accent-contrast text-[12px] font-semibold flex items-center gap-1.5 hover:opacity-90 active:scale-95 transition-all cursor-pointer"
            >
              <Plus size={14} strokeWidth={2.5} />
              <span>New playlist</span>
            </button>
          )}
        </div>
      </div>

      {visiblePlaylists.length === 0 && matchingTracks.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center text-center space-y-3 py-16">
          <div className="w-14 h-14 rounded-2xl bg-white/[0.04] border border-white/[0.08] flex items-center justify-center text-zinc-500">
            <ListMusic size={26} strokeWidth={1.6} />
          </div>
          <div>
            <p className="text-[14px] font-semibold text-zinc-200">
              {searchQuery.trim() ? 'No matching playlists or songs' : 'No playlists yet'}
            </p>
            <p className="text-[12px] text-zinc-500 mt-0.5 max-w-xs">
              {searchQuery.trim()
                ? 'Try a different playlist name, song title, or artist.'
                : 'Create a playlist or import a YouTube playlist URL to queue songs automatically.'}
            </p>
          </div>
          {!searchQuery.trim() && (
            <button
              type="button"
              onClick={() => setIsCreating(true)}
              className="h-9 px-5 rounded-full bg-accent text-accent-contrast text-[12px] font-semibold flex items-center gap-1.5 hover:opacity-90 cursor-pointer"
            >
              <Plus size={14} />
              <span>Create your first playlist</span>
            </button>
          )}
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto space-y-5 pb-4">
          {visiblePlaylists.length > 0 && (
            <div className="space-y-2.5">
              {matchingTracks.length > 0 && (
                <div className="flex items-center justify-between px-0.5">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                    Playlists · {visiblePlaylists.length}
                  </span>
                </div>
              )}
              <div
                className={
                  compact
                    ? 'grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-3 content-start auto-rows-max'
                    : 'grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4 content-start auto-rows-max'
                }
              >
                {visiblePlaylists.map((pl) => {
                  const tracks = Array.isArray(pl.tracks) ? pl.tracks : [];
                  const totalDur = tracks.reduce((sum, s) => sum + (s.duration || 0), 0);
                  const isActive = activeQueue?.playlistId === pl.id;

                  return (
                    <div
                      key={pl.id}
                      onClick={() => setSelectedPlaylistId(pl.id)}
                      className={`group p-3 rounded-2xl border transition-all cursor-pointer flex flex-col gap-2.5 ${
                        isActive
                          ? 'bg-accent/10 border-accent/40'
                          : 'bg-[#0e0e12] border-white/[0.07] hover:bg-[#14141a] hover:border-white/[0.14]'
                      }`}
                    >
                      <div className="relative">
                        <PlaylistCover tracks={tracks} coverImage={pl.coverImage} />
                        {tracks.length > 0 && (
                          <div
                            className="absolute bottom-2 right-2 flex items-center gap-1.5 opacity-0 group-hover:opacity-100 transition-opacity"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <button
                              type="button"
                              onClick={() => onPlayPlaylist(pl, 0, true)}
                              title="Shuffle playlist"
                              className="w-8 h-8 rounded-full bg-black/75 border border-white/15 text-white flex items-center justify-center hover:bg-black/90 cursor-pointer"
                            >
                              <Shuffle size={13} />
                            </button>
                            <button
                              type="button"
                              onClick={() => onPlayPlaylist(pl, 0, false)}
                              title="Play playlist"
                              className="w-9 h-9 rounded-full bg-accent text-accent-contrast flex items-center justify-center shadow-lg hover:scale-105 transition-transform cursor-pointer"
                            >
                              <Play size={14} className="fill-current ml-0.5" />
                            </button>
                          </div>
                        )}
                      </div>

                      <div className="min-w-0">
                        <h3 className={`text-[13px] font-semibold truncate ${isActive ? 'text-accent' : 'text-white'}`}>
                          {pl.name}
                        </h3>
                        <p className="text-[11px] text-zinc-400 tabular-nums mt-0.5">
                          {tracks.length} {tracks.length === 1 ? 'track' : 'tracks'} · {formatTotalDuration(totalDur)}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Matching Songs Across All Playlists */}
          {matchingTracks.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center justify-between px-0.5">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                  Songs · {matchingTracks.length} {matchingTracks.length === 1 ? 'match' : 'matches'}
                </span>
              </div>
              <div className="space-y-1.5">
                {matchingTracks.map(({ playlist, track, trackIndex }) => {
                  const isPlaying = activeSoundIds.includes(track.id);
                  return (
                    <div
                      key={`${playlist.id}_${track.id}_${trackIndex}`}
                      onClick={() => onPlayPlaylist(playlist, trackIndex, false)}
                      className={`group px-3 py-2 rounded-2xl border flex items-center justify-between gap-3 cursor-pointer transition-colors ${
                        isPlaying
                          ? 'bg-accent/12 border-accent/35'
                          : 'bg-[#0e0e12] hover:bg-[#14141b] border-white/[0.06] hover:border-white/[0.12]'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="relative w-10 h-10 rounded-xl overflow-hidden bg-[#15151b] shrink-0 flex items-center justify-center">
                          {track.thumbnail ? (
                            <img src={track.thumbnail} alt="" className="w-full h-full object-cover" />
                          ) : (
                            <Music2 size={15} className="text-zinc-500" />
                          )}
                          <div className="absolute inset-0 bg-black/45 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                            <Play size={14} className="text-white fill-current ml-0.5" />
                          </div>
                        </div>
                        <div className="min-w-0">
                          <p className={`text-[12.5px] font-semibold truncate ${isPlaying ? 'text-accent' : 'text-white'}`}>
                            {track.title}
                          </p>
                          <p className="text-[11px] text-zinc-400 truncate">
                            {track.author || 'Unknown artist'}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2.5 shrink-0">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedPlaylistId(playlist.id);
                          }}
                          title={`Open playlist "${playlist.name}"`}
                          className="h-7 px-2.5 rounded-full bg-white/[0.05] hover:bg-accent/20 border border-white/[0.08] hover:border-accent/40 text-[11px] font-medium text-zinc-200 hover:text-accent flex items-center gap-1.5 transition-colors cursor-pointer max-w-[180px]"
                        >
                          <ListMusic size={11} className="text-accent shrink-0" />
                          <span className="truncate">{playlist.name}</span>
                        </button>
                        <span className="text-[11px] font-mono text-zinc-500 tabular-nums w-10 text-right">
                          {formatTotalDuration(track.duration || 0)}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Import YouTube Playlist URL Modal (from grid view) */}
      {renderYtPlaylistModal()}
    </div>
  );
};
