import React, { useState, useEffect, useRef } from 'react';
import {
  Search,
  X,
  Square,
  Headphones,
  Scissors,
  ChevronDown,
  Check,
  Plus,
  Video,
  Settings,
  AudioWaveform,
  ListMusic,
} from 'lucide-react';

export type SortOption = 'newest' | 'oldest' | 'alphabetical' | 'most_played' | 'duration';

interface CommandBarProps {
  totalSounds: number;
  searchQuery: string;
  onSearchChange: (query: string) => void;
  activeFilter: string;
  onFilterChange: (filter: string) => void;
  sortBy?: SortOption;
  onSortChange?: (sort: SortOption) => void;
  deletedCount?: number;
  onOpenDeletedModal?: () => void;
  speakerVolume?: number;
  onSpeakerVolumeChange?: (vol: number) => void;
  micVolume?: number;
  onMicVolumeChange?: (vol: number) => void;
  onStopAll: () => void;
  hasActiveSounds: boolean;
  activeSoundsCount?: number;
  isStopAllActive?: boolean;
  onOpenYouTubeSearch: () => void;
  onImportLocalFiles: () => void;
  accentColor: string;
  panicHotkey: string;
  onOpenSettings: () => void;
  isVirtualActive: boolean;
  micLevel: number;
  hearMyself: boolean;
  onToggleHearMyself: () => void;
  isMicPassThrough?: boolean;
  onToggleMicPassThrough?: () => void;
  isRecording?: boolean;
  recordingSecondsLeft?: number;
  recordDuration?: number;
  recordSource?: 'all' | 'screen' | 'mic';
  recordHotkey?: string;
  onStartRecord?: () => void;
  onChangeRecordDuration?: (duration: number) => void;
  onChangeRecordSource?: (source: 'all' | 'screen' | 'mic') => void;
  activeView?: 'sounds' | 'clips' | 'playlists';
  onChangeView?: (view: 'sounds' | 'clips' | 'playlists') => void;
  clipsCount?: number;
  playlistsCount?: number;
}

export const CommandBar: React.FC<CommandBarProps> = ({
  totalSounds,
  searchQuery,
  onSearchChange,
  onStopAll,
  hasActiveSounds,
  isStopAllActive = false,
  panicHotkey,
  hearMyself,
  onToggleHearMyself,
  recordDuration = 5,
  recordHotkey = 'F9',
  onStartRecord,
  onChangeRecordDuration,
  onOpenYouTubeSearch,
  onOpenSettings,
  activeView = 'sounds',
  onChangeView,
  clipsCount = 0,
  playlistsCount = 0,
}) => {
  const [showDurationMenu, setShowDurationMenu] = useState(false);
  const durationMenuRef = useRef<HTMLDivElement | null>(null);
  const isSoundsTab = activeView === 'sounds';
  const isVideoTab = activeView === 'clips';
  const isPlaylistsTab = activeView === 'playlists';

  useEffect(() => {
    if (!showDurationMenu) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (durationMenuRef.current && !durationMenuRef.current.contains(e.target as Node)) {
        setShowDurationMenu(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowDurationMenu(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKey);
    };
  }, [showDurationMenu]);

  return (
    <div className="h-14 px-4 bg-[#060608] border-b border-white/[0.08] flex items-center justify-between gap-4 select-none relative z-30">
      {/* Left: Circular-Badge Underline Tabs (Sounds — Video) + Search */}
      <div className="flex items-center gap-4 flex-1 min-w-0 h-full">
        <div
          role="tablist"
          aria-label="View"
          className="relative flex items-center h-full shrink-0"
        >
          <button
            type="button"
            role="tab"
            aria-selected={isSoundsTab}
            onClick={() => onChangeView && onChangeView('sounds')}
            className="group relative h-full px-3 flex items-center gap-2.5 transition-colors duration-200"
          >
            <span
              className={`w-7 h-7 rounded-full flex items-center justify-center border transition-all duration-220 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                isSoundsTab
                  ? 'bg-white border-white text-[#060608]'
                  : 'bg-[#16161b] border-white/[0.09] text-zinc-400 group-hover:bg-[#1e1e24] group-hover:text-zinc-200'
              }`}
            >
              <AudioWaveform size={14} strokeWidth={2} />
            </span>
            <span
              className={`text-[13px] transition-colors duration-200 ${
                isSoundsTab
                  ? 'text-white font-semibold'
                  : 'text-zinc-400 group-hover:text-zinc-200 font-medium'
              }`}
            >
              Sounds
            </span>
            {totalSounds > 0 && (
              <span
                className={`text-[10.5px] font-mono tabular-nums transition-colors duration-200 ${
                  isSoundsTab ? 'text-zinc-300' : 'text-zinc-500'
                }`}
              >
                {totalSounds}
              </span>
            )}
            <span
              aria-hidden="true"
              className={`absolute left-1.5 right-1.5 bottom-[-1px] h-[2px] bg-white rounded-full transition-all duration-250 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                isSoundsTab ? 'opacity-100 scale-x-100' : 'opacity-0 scale-x-50'
              }`}
            />
          </button>

          {/* Subtle horizontal connector dash */}
          <span
            aria-hidden="true"
            className="w-4 h-[1px] bg-white/[0.14] mx-0.5 shrink-0"
          />

          <button
            type="button"
            role="tab"
            aria-selected={isVideoTab}
            onClick={() => onChangeView && onChangeView('clips')}
            className="group relative h-full px-3 flex items-center gap-2.5 transition-colors duration-200"
          >
            <span
              className={`w-7 h-7 rounded-full flex items-center justify-center border transition-all duration-220 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                isVideoTab
                  ? 'bg-white border-white text-[#060608]'
                  : 'bg-[#16161b] border-white/[0.09] text-zinc-400 group-hover:bg-[#1e1e24] group-hover:text-zinc-200'
              }`}
            >
              <Video size={14} strokeWidth={2} />
            </span>
            <span
              className={`text-[13px] transition-colors duration-200 ${
                isVideoTab
                  ? 'text-white font-semibold'
                  : 'text-zinc-400 group-hover:text-zinc-200 font-medium'
              }`}
            >
              Video
            </span>
            {clipsCount > 0 && (
              <span
                className={`text-[10.5px] font-mono tabular-nums transition-colors duration-200 ${
                  isVideoTab ? 'text-zinc-300' : 'text-zinc-500'
                }`}
              >
                {clipsCount}
              </span>
            )}
            <span
              aria-hidden="true"
              className={`absolute left-1.5 right-1.5 bottom-[-1px] h-[2px] bg-white rounded-full transition-all duration-250 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                isVideoTab ? 'opacity-100 scale-x-100' : 'opacity-0 scale-x-50'
              }`}
            />
          </button>

          {/* Subtle horizontal connector dash */}
          <span
            aria-hidden="true"
            className="w-4 h-[1px] bg-white/[0.14] mx-0.5 shrink-0"
          />

          <button
            type="button"
            role="tab"
            aria-selected={isPlaylistsTab}
            onClick={() => onChangeView && onChangeView('playlists')}
            className="group relative h-full px-3 flex items-center gap-2.5 transition-colors duration-200"
          >
            <span
              className={`w-7 h-7 rounded-full flex items-center justify-center border transition-all duration-220 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                isPlaylistsTab
                  ? 'bg-white border-white text-[#060608]'
                  : 'bg-[#16161b] border-white/[0.09] text-zinc-400 group-hover:bg-[#1e1e24] group-hover:text-zinc-200'
              }`}
            >
              <ListMusic size={14} strokeWidth={2} />
            </span>
            <span
              className={`text-[13px] transition-colors duration-200 ${
                isPlaylistsTab
                  ? 'text-white font-semibold'
                  : 'text-zinc-400 group-hover:text-zinc-200 font-medium'
              }`}
            >
              Playlists
            </span>
            {playlistsCount > 0 && (
              <span
                className={`text-[10.5px] font-mono tabular-nums transition-colors duration-200 ${
                  isPlaylistsTab ? 'text-zinc-300' : 'text-zinc-500'
                }`}
              >
                {playlistsCount}
              </span>
            )}
            <span
              aria-hidden="true"
              className={`absolute left-1.5 right-1.5 bottom-[-1px] h-[2px] bg-white rounded-full transition-all duration-250 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                isPlaylistsTab ? 'opacity-100 scale-x-100' : 'opacity-0 scale-x-50'
              }`}
            />
          </button>
        </div>

        <div className="relative flex items-center flex-1 max-w-xs">
          <Search size={14} className="absolute left-3.5 text-zinc-500 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder={
              isPlaylistsTab ? 'Search playlists & songs' : isVideoTab ? 'Search videos' : 'Search sounds'
            }
            className="w-full h-9 pl-9 pr-8 text-[12.5px] rounded-[20px] bg-[#0e0e12] border border-white/[0.075] text-zinc-100 placeholder-zinc-500 focus:outline-none focus:bg-[#121218] focus:border-white/[0.22] transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              aria-label="Clear search"
              className="absolute right-2.5 text-zinc-400 hover:text-white transition-colors duration-150"
            >
              <X size={13} />
            </button>
          )}
        </div>
      </div>

      {/* Right: Stop, Monitor, Clip, Add sound, Settings */}
      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={onStopAll}
          aria-label={`Stop all (${panicHotkey})`}
          className={`w-9 h-9 rounded-[20px] flex items-center justify-center transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-90 border ${
            isStopAllActive
              ? 'bg-[#c42b1c] border-[#c42b1c] text-white scale-105'
              : hasActiveSounds
              ? 'bg-[#16161b] hover:bg-rose-500/15 border-white/[0.14] hover:border-rose-500/40 text-white hover:text-rose-300'
              : 'bg-[#0e0e12] hover:bg-[#16161b] border-white/[0.075] hover:border-white/[0.14] text-zinc-400 hover:text-white'
          }`}
        >
          <Square size={12} className="fill-current transition-transform duration-150" />
        </button>

        <button
          type="button"
          onClick={onToggleHearMyself}
          aria-label="Mic monitor"
          aria-pressed={hearMyself}
          className={`group w-9 h-9 rounded-[20px] flex items-center justify-center transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-90 border ${
            hearMyself
              ? 'bg-[#1c1c22] border-white/[0.22] text-white'
              : 'bg-[#0e0e12] hover:bg-[#16161b] border-white/[0.075] hover:border-white/[0.14] text-zinc-400 hover:text-white'
          }`}
        >
          <Headphones size={14} className="transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:scale-110" />
        </button>

        <div ref={durationMenuRef} className="relative flex items-center">
          <div className="flex items-center h-9 rounded-[20px] bg-[#0e0e12] border border-white/[0.075] hover:border-white/[0.14] overflow-hidden transition-colors duration-200">
            <button
              type="button"
              onClick={() => onStartRecord && onStartRecord()}
              aria-label={isVideoTab ? `Save ${recordDuration}s video (${recordHotkey})` : `Clip ${recordDuration}s (${recordHotkey})`}
              className="group flex items-center gap-1.5 px-3 h-full text-zinc-300 hover:text-white hover:bg-[#16161b] active:scale-[0.96] transition-all duration-150 text-[12px] font-medium"
            >
              {isVideoTab ? (
                <Video size={13} className="text-zinc-400 transition-transform duration-200 group-hover:scale-110" />
              ) : (
                <Scissors size={13} className="text-zinc-400 transition-transform duration-200 group-hover:-rotate-12" />
              )}
              <span className="tabular-nums">{isVideoTab ? `Video ${recordDuration}s` : `Clip ${recordDuration}s`}</span>
            </button>
            <button
              type="button"
              onClick={() => setShowDurationMenu(!showDurationMenu)}
              aria-label="Clip duration"
              className="px-2 h-full border-l border-white/[0.07] hover:bg-[#16161b] flex items-center justify-center text-zinc-400 hover:text-white transition-colors duration-150"
            >
              <ChevronDown
                size={11}
                className={`transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                  showDurationMenu ? 'rotate-180' : ''
                }`}
              />
            </button>
          </div>

          {showDurationMenu && (
            <div className="absolute right-0 top-10.5 w-32 rounded-[20px] frosted-dropdown bg-[#111115] border border-white/[0.1] p-1.5 z-50 flex flex-col gap-0.5">
              {(isVideoTab ? [15, 30, 60, 120] : [5, 15, 30, 60]).map((dur) => (
                <button
                  key={dur}
                  type="button"
                  onClick={() => {
                    onChangeRecordDuration && onChangeRecordDuration(dur);
                    setShowDurationMenu(false);
                  }}
                  className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-[20px] text-[12px] transition-colors duration-150 ${
                    recordDuration === dur
                      ? 'bg-[#1c1c22] text-white font-medium'
                      : 'text-zinc-300 hover:bg-white/[0.06] hover:text-white'
                  }`}
                >
                  <span className="font-mono tabular-nums">{dur}s</span>
                  {recordDuration === dur && <Check size={12} className="text-white" />}
                </button>
              ))}
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={onOpenYouTubeSearch}
          className="group h-9 px-3.5 rounded-[20px] bg-accent text-accent-contrast font-semibold text-[12px] hover:opacity-92 active:scale-[0.96] flex items-center gap-1.5 transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]"
        >
          <Plus size={14} strokeWidth={2.25} className="transition-transform duration-250 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:rotate-90" />
          <span>Add sound</span>
        </button>

        <button
          type="button"
          onClick={onOpenSettings}
          aria-label="Settings"
          className="group w-9 h-9 rounded-[20px] bg-[#0e0e12] hover:bg-[#16161b] border border-white/[0.075] hover:border-white/[0.14] text-zinc-400 hover:text-white flex items-center justify-center transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-90"
        >
          <Settings size={15} className="transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:rotate-45" />
        </button>
      </div>
    </div>
  );
};
