import React, { useState } from 'react';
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
} from 'lucide-react';
import { Tooltip } from './Tooltip';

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
  activeView?: 'sounds' | 'clips';
  onChangeView?: (view: 'sounds' | 'clips') => void;
  clipsCount?: number;
}

export const CommandBar: React.FC<CommandBarProps> = ({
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
}) => {
  const [showDurationMenu, setShowDurationMenu] = useState(false);
  const isVideoTab = activeView === 'clips';

  return (
    <div className="h-14 px-5 bg-black/25 border-b border-white/[0.08] flex items-center justify-between gap-4 select-none relative z-30">
      {/* Left: Sounds / Video Segmented Control + Search */}
      <div className="flex items-center gap-3 flex-1 min-w-0">
        <div
          role="tablist"
          aria-label="Primary view"
          className="flex items-center bg-white/[0.04] p-0.5 rounded-lg border border-white/[0.09] shrink-0"
        >
          <button
            type="button"
            role="tab"
            aria-selected={!isVideoTab}
            onClick={() => onChangeView && onChangeView('sounds')}
            className={`px-3 py-1.5 rounded-md text-[12px] transition-colors cursor-pointer ${
              !isVideoTab
                ? 'bg-white/[0.14] text-white font-medium'
                : 'text-slate-400 hover:text-slate-200 font-normal'
            }`}
          >
            Sounds
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={isVideoTab}
            onClick={() => onChangeView && onChangeView('clips')}
            className={`px-3 py-1.5 rounded-md text-[12px] transition-colors cursor-pointer ${
              isVideoTab
                ? 'bg-white/[0.14] text-white font-medium'
                : 'text-slate-400 hover:text-slate-200 font-normal'
            }`}
          >
            Video
          </button>
        </div>

        <div className="relative flex items-center flex-1 max-w-xs">
          <Search size={14} className="absolute left-3 text-slate-400 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder={isVideoTab ? 'Search videos...' : 'Search sounds...'}
            className="w-full h-8.5 pl-9 pr-7 text-[12.5px] rounded-lg bg-white/[0.04] border border-white/[0.09] text-slate-100 placeholder-slate-400 focus:outline-none focus:border-white/[0.25] transition-colors"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              aria-label="Clear search"
              className="absolute right-2.5 text-slate-400 hover:text-white cursor-pointer"
            >
              <X size={13} />
            </button>
          )}
        </div>
      </div>

      {/* Right: Stop, Monitor, Clip 5s, Add sound (Primary Accent), Settings */}
      <div className="flex items-center gap-1.5 shrink-0">
        {/* Stop */}
        <Tooltip content={`Stop all audio (${panicHotkey})`}>
          <button
            type="button"
            onClick={onStopAll}
            aria-label="Stop all audio"
            className={`w-8.5 h-8.5 rounded-lg flex items-center justify-center transition-colors cursor-pointer border ${
              isStopAllActive
                ? 'bg-rose-600/90 border-rose-500 text-white'
                : hasActiveSounds
                ? 'bg-white/[0.07] hover:bg-rose-500/15 border-white/[0.12] hover:border-rose-500/40 text-white hover:text-rose-300'
                : 'bg-white/[0.03] hover:bg-white/[0.07] border-white/[0.08] text-slate-400 hover:text-white'
            }`}
          >
            <Square size={12} className="fill-current" />
          </button>
        </Tooltip>

        {/* Monitor (Headphones) */}
        <Tooltip content={hearMyself ? 'Mic monitor: On' : 'Mic monitor: Off'}>
          <button
            type="button"
            onClick={onToggleHearMyself}
            aria-label="Toggle mic monitor"
            aria-pressed={hearMyself}
            className={`w-8.5 h-8.5 rounded-lg flex items-center justify-center transition-colors cursor-pointer border ${
              hearMyself
                ? 'bg-white/[0.14] border-white/[0.24] text-white'
                : 'bg-white/[0.03] hover:bg-white/[0.07] border-white/[0.08] text-slate-400 hover:text-white'
            }`}
          >
            <Headphones size={14} />
          </button>
        </Tooltip>

        {/* Clip 5s / Video 30s (Quiet neutral button with duration menu) */}
        <div className="relative flex items-center">
          <div className="flex items-center h-8.5 rounded-lg bg-white/[0.03] border border-white/[0.08] hover:border-white/[0.15] transition-colors overflow-hidden">
            <Tooltip
              content={
                isVideoTab
                  ? `Save ${recordDuration}s video clip (${recordHotkey})`
                  : `Capture ${recordDuration}s audio clip (${recordHotkey})`
              }
            >
              <button
                type="button"
                onClick={() => onStartRecord && onStartRecord()}
                className="flex items-center gap-1.5 px-2.5 h-full text-slate-300 hover:text-white hover:bg-white/[0.06] transition-colors cursor-pointer text-[12px] font-medium"
              >
                {isVideoTab ? <Video size={13} className="text-slate-400" /> : <Scissors size={13} className="text-slate-400" />}
                <span className="tabular-nums">{isVideoTab ? `Video ${recordDuration}s` : `Clip ${recordDuration}s`}</span>
              </button>
            </Tooltip>
            <button
              type="button"
              onClick={() => setShowDurationMenu(!showDurationMenu)}
              aria-label="Change clip duration"
              className="px-1.5 h-full border-l border-white/[0.08] hover:bg-white/[0.06] cursor-pointer flex items-center justify-center text-slate-400 hover:text-white transition-colors"
            >
              <ChevronDown size={11} />
            </button>
          </div>

          {showDurationMenu && (
            <div className="absolute right-0 top-10 w-36 rounded-xl frosted-dropdown bg-[#0e1219]/95 backdrop-blur-2xl border border-white/[0.14] p-1.5 shadow-2xl z-50 flex flex-col gap-0.5">
              {(isVideoTab ? [15, 30, 60, 120] : [5, 15, 30, 60]).map((dur) => (
                <button
                  key={dur}
                  type="button"
                  onClick={() => {
                    onChangeRecordDuration && onChangeRecordDuration(dur);
                    setShowDurationMenu(false);
                  }}
                  className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-md text-[12px] cursor-pointer transition-colors ${
                    recordDuration === dur
                      ? 'bg-white/[0.1] text-white font-medium'
                      : 'text-slate-300 hover:bg-white/[0.06] hover:text-white'
                  }`}
                >
                  <span className="font-mono tabular-nums">{dur}s</span>
                  {recordDuration === dur && <Check size={12} className="text-white" />}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Primary Action: Add sound (Accent #1) */}
        <button
          type="button"
          onClick={onOpenYouTubeSearch}
          className="h-8.5 px-3.5 rounded-lg bg-accent text-slate-950 font-semibold text-[12.5px] hover:brightness-110 active:scale-[0.98] flex items-center gap-1.5 transition-all cursor-pointer ml-1"
        >
          <Plus size={15} strokeWidth={2.5} />
          <span>Add sound</span>
        </button>

        {/* Settings (Last icon on the right) */}
        <Tooltip content="Settings">
          <button
            type="button"
            onClick={onOpenSettings}
            aria-label="Settings"
            className="w-8.5 h-8.5 rounded-lg bg-white/[0.03] hover:bg-white/[0.07] border border-white/[0.08] text-slate-400 hover:text-white flex items-center justify-center transition-colors cursor-pointer ml-0.5"
          >
            <Settings size={15} />
          </button>
        </Tooltip>
      </div>
    </div>
  );
};
