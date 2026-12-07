import React, { useState, useEffect, useRef, useMemo } from 'react';
import { SoundItem, ReproductionMode, YouTubeSearchResult, VideoClipItem } from '../types';
import {
  Volume2,
  Mic,
  Music,
  X,
  ExternalLink,
  Square,
  Headphones,
  SlidersHorizontal,
  Check,
  Plus,
  Scissors,
  Trash2,
  Copy,
  ChevronDown,
  Search,
  Clapperboard,
  Star,
  ChevronRight,
  ChevronLeft,
  Play,
  Pause,
  Pencil,
  AudioWaveform,
  Disc,
  Film,
} from 'lucide-react';
import prismLogo from '../assets/Prism.png';
import { audioEngine } from '../services/audioEngine';
import { YouTubeSearchModal } from './YouTubeSearchModal';
import { AudioTrimmerModal } from './AudioTrimmerModal';
import { EditSoundModal } from './EditSoundModal';
import { SoundCard } from './SoundCard';
import { ClipCard } from './ClipCard';
import { VideoPlayerModal } from './VideoPlayerModal';
import { Slider } from './Slider';
import { formatSoundDisplayTitle } from '../utils/soundDisplay';

interface InGameOverlayModalProps {
  isOpen: boolean;
  isStandaloneOverlay?: boolean;
  enableFrostedGlass?: boolean;
  sounds: SoundItem[];
  activeSoundIds: string[];
  pausedSoundIds?: string[];
  playbackProgressMap?: Record<string, number>;
  speakerVolume: number;
  micProjectionVolume?: number;
  hearMyself?: boolean;
  recordDuration?: number;
  recordSource?: 'all' | 'screen' | 'mic';
  onPlaySound: (sound: SoundItem) => void;
  onStopAll: () => void;
  onClose: () => void;
  onSpeakerVolumeChange: (vol: number) => void;
  onMicProjectionVolumeChange?: (vol: number) => void;
  onToggleHearMyself?: () => void;
  onStartRecordClip?: () => void;
  onChangeRecordDuration?: (duration: number) => void;
  onChangeRecordSource?: (source: 'all' | 'screen' | 'mic') => void;
  onReorderSounds?: (sounds: SoundItem[]) => void;
  onUpdateSound?: (sound: SoundItem) => void;
  onDeleteSound?: (soundId: string) => void;
  onDuplicateSound?: (sound: SoundItem) => void;
  onAddSound?: () => void;
  onDownloadSound?: (result: YouTubeSearchResult) => Promise<void>;
  videoClips?: VideoClipItem[];
  onVideoClipsChange?: React.Dispatch<React.SetStateAction<VideoClipItem[]>>;
  onSoundAdded?: (sound: SoundItem) => void;
  accentColor?: string;
}

export const InGameOverlayModal: React.FC<InGameOverlayModalProps> = ({
  isOpen,
  isStandaloneOverlay = false,
  sounds: initialSounds,
  activeSoundIds,
  pausedSoundIds = [],
  playbackProgressMap = {},
  speakerVolume,
  micProjectionVolume = 100,
  hearMyself = false,
  recordDuration = 30,
  onPlaySound,
  onStopAll,
  onClose,
  onSpeakerVolumeChange,
  onMicProjectionVolumeChange,
  onToggleHearMyself,
  onStartRecordClip,
  onUpdateSound,
  onDeleteSound,
  onDuplicateSound,
  onDownloadSound,
  videoClips = [],
  onVideoClipsChange,
  onSoundAdded,
  accentColor,
}) => {
  const accent = accentColor || 'var(--accent-color)';
  const [sounds, setSounds] = useState<SoundItem[]>(initialSounds);
  const [activeHudView, setActiveHudView] = useState<'sounds' | 'video'>('sounds');
  const [videoFilter, setVideoFilter] = useState<'all' | 'favorites'>('all');
  const [activePlayingVideo, setActivePlayingVideo] = useState<VideoClipItem | null>(null);
  const [openVideoInTrimMode, setOpenVideoInTrimMode] = useState(false);
  const [selectedSoundId, setSelectedSoundId] = useState<string | null>(() => {
    if (activeSoundIds && activeSoundIds.length > 0) {
      return activeSoundIds[activeSoundIds.length - 1];
    }
    return initialSounds.length > 0 ? initialSounds[0].id : null;
  });

  const [isHudYouTubeOpen, setIsHudYouTubeOpen] = useState(false);
  const [isHudTrimmerOpen, setIsHudTrimmerOpen] = useState(false);
  const [isHudEditOpen, setIsHudEditOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeFilter, setActiveFilter] = useState<'all' | 'favorites' | 'clips' | 'audio' | 'youtube'>('all');
  const [sortBy, setSortBy] = useState<'newest' | 'oldest' | 'alphabetical' | 'most_played' | 'duration'>('newest');
  const [showSortMenu, setShowSortMenu] = useState(false);
  const volumeDebounceRef = useRef<any>(null);
  const speedDebounceRef = useRef<any>(null);

  useEffect(() => {
    setSounds(initialSounds);
    if (activeSoundIds && activeSoundIds.length > 0) {
      const playingId = activeSoundIds[activeSoundIds.length - 1];
      if (playingId && initialSounds.some((s) => s.id === playingId)) {
        setSelectedSoundId(playingId);
      }
    } else if (!selectedSoundId && initialSounds.length > 0) {
      setSelectedSoundId(initialSounds[0].id);
    }
  }, [initialSounds]);

  useEffect(() => {
    if (activeSoundIds && activeSoundIds.length > 0) {
      const playingId = activeSoundIds[activeSoundIds.length - 1];
      if (playingId) {
        setSelectedSoundId(playingId);
      }
    }
  }, [isOpen, activeSoundIds]);

  const [localPausedIds, setLocalPausedIds] = useState<string[]>(pausedSoundIds);
  const pauseLockUntilRef = useRef<number>(0);

  useEffect(() => {
    if (Date.now() < pauseLockUntilRef.current) return;
    setLocalPausedIds(pausedSoundIds);
  }, [pausedSoundIds]);

  useEffect(() => {
    const cleanupVol = window.soundboardAPI?.onIpcCommand
      ? window.soundboardAPI.onIpcCommand('live-sound-volume-updated', ({ soundId, volume }: { soundId: string; volume: number }) => {
          setSounds((prev) => prev.map((s) => (s.id === soundId ? { ...s, volume } : s)));
        })
      : () => {};

    const cleanupSpeed = window.soundboardAPI?.onIpcCommand
      ? window.soundboardAPI.onIpcCommand('live-sound-speed-updated', ({ soundId, speed }: { soundId: string; speed: number }) => {
          setSounds((prev) => prev.map((s) => (s.id === soundId ? { ...s, speed } : s)));
        })
      : () => {};

    const cleanupPaused = window.soundboardAPI?.onIpcCommand
      ? window.soundboardAPI.onIpcCommand('paused-sounds-updated', (pIds: string[]) => {
          if (Date.now() < pauseLockUntilRef.current) return;
          setLocalPausedIds(pIds || []);
        })
      : () => {};

    return () => {
      cleanupVol();
      cleanupSpeed();
      cleanupPaused();
    };
  }, []);

  const isYouTubeSound = (s: SoundItem) => {
    if (s.source === 'youtube') return true;
    if (s.author && (s.author.toLowerCase().includes('youtube') || s.author.toLowerCase().includes('yt'))) return true;
    if (s.thumbnail && (s.thumbnail.includes('ytimg') || s.thumbnail.includes('youtube') || s.thumbnail.includes('ggpht'))) return true;
    return false;
  };

  const filteredSounds = useMemo(() => {
    const q = searchQuery.toLowerCase();
    const result = sounds.filter((s) => {
      const matchSearch =
        !q ||
        s.title.toLowerCase().includes(q) ||
        formatSoundDisplayTitle(s).toLowerCase().includes(q) ||
        (s.author && s.author.toLowerCase().includes(q));

      const isClip = s.source === 'clip' || s.title.toLowerCase().startsWith('clipped');
      const isYt = isYouTubeSound(s);

      let matchFilter = true;
      if (activeFilter === 'favorites') {
        matchFilter = !!s.isFavorite;
      } else if (activeFilter === 'clips') {
        matchFilter = isClip;
      } else if (activeFilter === 'youtube') {
        matchFilter = isYt;
      } else if (activeFilter === 'audio') {
        matchFilter = !isClip && !isYt;
      }

      return matchSearch && matchFilter;
    });

    return [...result].sort((a, b) => {
      switch (sortBy) {
        case 'newest':
          return (b.dateAdded || 0) - (a.dateAdded || 0);
        case 'oldest':
          return (a.dateAdded || 0) - (b.dateAdded || 0);
        case 'alphabetical':
          return a.title.localeCompare(b.title);
        case 'most_played':
          return (b.playCount || 0) - (a.playCount || 0);
        case 'duration':
          return (b.duration || 0) - (a.duration || 0);
        default:
          return 0;
      }
    });
  }, [sounds, searchQuery, activeFilter, sortBy]);

  const filteredClips = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const result = videoClips.filter((clip) => {
      const matchSearch =
        !q ||
        clip.title.toLowerCase().includes(q) ||
        (clip.game && clip.game.toLowerCase().includes(q));
      const matchFilter = videoFilter === 'favorites' ? !!clip.isFavorite : true;
      return matchSearch && matchFilter;
    });

    return [...result].sort((a, b) => {
      switch (sortBy) {
        case 'oldest':
          return (a.dateAdded || 0) - (b.dateAdded || 0);
        case 'alphabetical':
          return a.title.localeCompare(b.title);
        case 'duration':
          return (b.duration || 0) - (a.duration || 0);
        case 'newest':
        default:
          return (b.dateAdded || 0) - (a.dateAdded || 0);
      }
    });
  }, [videoClips, searchQuery, videoFilter, sortBy]);

  const selectedSound = useMemo(() => {
    if (!selectedSoundId) return null;
    return sounds.find((s) => s.id === selectedSoundId) || null;
  }, [sounds, selectedSoundId]);

  // Handle hotkeys (Esc closes overlay)
  useEffect(() => {
    if (!isOpen && !isStandaloneOverlay) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (activePlayingVideo) {
          setActivePlayingVideo(null);
          setOpenVideoInTrimMode(false);
          return;
        }
        if (isHudYouTubeOpen) {
          setIsHudYouTubeOpen(false);
          return;
        }
        if (isHudTrimmerOpen) {
          setIsHudTrimmerOpen(false);
          return;
        }
        if (isHudEditOpen) {
          setIsHudEditOpen(false);
          return;
        }
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isStandaloneOverlay, activePlayingVideo, isHudYouTubeOpen, isHudTrimmerOpen, isHudEditOpen, onClose]);

  if (!isOpen && !isStandaloneOverlay) return null;

  const hasActiveSounds = activeSoundIds.length > 0;

  const handleOpenMainApp = () => {
    if (window.soundboardAPI?.showMainWindow) {
      window.soundboardAPI.showMainWindow();
      onClose();
    }
  };

  const sortLabels: Record<string, string> = {
    newest: 'Recently added',
    oldest: 'Oldest added',
    alphabetical: 'Alphabetical',
    most_played: 'Most played',
    duration: 'Duration',
  };

  const handleModeChange = (mode: ReproductionMode) => {
    if (!selectedSound || !onUpdateSound) return;
    const updated = { ...selectedSound, reproductionMode: mode };
    onUpdateSound(updated);
    setSounds((prev) => prev.map((s) => (s.id === selectedSound.id ? updated : s)));
  };

  const handleOptionToggle = (key: 'stopOtherSounds' | 'muteOtherSounds' | 'muteVoice' | 'loop') => {
    if (!selectedSound || !onUpdateSound) return;
    const currentOptions = selectedSound.reproductionOptions || {
      stopOtherSounds: true,
      muteOtherSounds: false,
      muteVoice: false,
      loop: false,
    };
    const updatedOptions = { ...currentOptions, [key]: !currentOptions[key] };
    const updated = { ...selectedSound, reproductionOptions: updatedOptions };
    onUpdateSound(updated);
    setSounds((prev) => prev.map((s) => (s.id === selectedSound.id ? updated : s)));
  };

  const handleVolumeChange = (vol: number) => {
    if (!selectedSound) return;
    setSounds((prev) => prev.map((s) => (s.id === selectedSound.id ? { ...s, volume: vol } : s)));
    audioEngine.setSoundVolume(selectedSound.id, vol);

    if (window.soundboardAPI?.sendIpcCommand) {
      window.soundboardAPI.sendIpcCommand('sync-sound-volume-live', { soundId: selectedSound.id, volume: vol });
    }

    if (volumeDebounceRef.current) clearTimeout(volumeDebounceRef.current);
    volumeDebounceRef.current = setTimeout(() => {
      if (onUpdateSound) onUpdateSound({ ...selectedSound, volume: vol });
    }, 120);
  };

  const handleSpeedChange = (speed: number) => {
    if (!selectedSound) return;
    const clamped = Math.round(speed * 20) / 20;
    setSounds((prev) => prev.map((s) => (s.id === selectedSound.id ? { ...s, speed: clamped } : s)));
    audioEngine.setSoundSpeed(selectedSound.id, clamped);

    if (window.soundboardAPI?.sendIpcCommand) {
      window.soundboardAPI.sendIpcCommand('sync-sound-speed-live', { soundId: selectedSound.id, speed: clamped });
    }

    if (speedDebounceRef.current) clearTimeout(speedDebounceRef.current);
    speedDebounceRef.current = setTimeout(() => {
      if (onUpdateSound) onUpdateSound({ ...selectedSound, speed: clamped });
    }, 120);
  };

  const selectedOptions = selectedSound?.reproductionOptions || {
    stopOtherSounds: true,
    muteOtherSounds: false,
    muteVoice: false,
    loop: false,
  };
  const selectedMode: ReproductionMode = selectedSound?.reproductionMode || 'stop';

  const activeFloatingSound = useMemo(() => {
    if (activeSoundIds && activeSoundIds.length > 0) {
      for (let i = activeSoundIds.length - 1; i >= 0; i--) {
        const match = sounds.find((s) => s.id === activeSoundIds[i]);
        if (match) return match;
      }
    }
    return selectedSound;
  }, [activeSoundIds, sounds, selectedSound]);

  const isFloatingSoundPlaying = activeFloatingSound ? activeSoundIds.includes(activeFloatingSound.id) : false;
  const isFloatingPaused = activeFloatingSound ? localPausedIds.includes(activeFloatingSound.id) : false;
  const activeFloatingProgress = activeFloatingSound && isFloatingSoundPlaying ? playbackProgressMap[activeFloatingSound.id] || 0 : 0;

  const playbackModes: Array<{ id: ReproductionMode; label: string }> = [
    { id: 'overlap', label: 'Overlap' },
    { id: 'pause', label: 'Pause' },
    { id: 'stop', label: 'Stop' },
    { id: 'restart', label: 'Restart' },
    { id: 'push_loop', label: 'Loop' },
  ];
  const activeModeIdx = Math.max(0, playbackModes.findIndex((m) => m.id === selectedMode));

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget && !isHudTrimmerOpen && !isHudYouTubeOpen && !isHudEditOpen && !activePlayingVideo) {
          onClose();
        }
      }}
      className={`fixed inset-0 z-[9999] flex flex-col select-none overflow-hidden bg-[#060608] frosted-hud ${
        isStandaloneOverlay
          ? 'w-full h-full rounded-[20px] border border-white/[0.12]'
          : 'w-full h-full'
      }`}
    >
      {/* Main HUD Container */}
      <div
        data-hud-pod="true"
        onClick={(e) => e.stopPropagation()}
        className="w-full h-full flex flex-col overflow-hidden bg-[#060608]"
      >
        {/* Top Command Bar — Matches Main App */}
        <header className="h-14 px-4 bg-[#060608] border-b border-white/[0.08] flex items-center justify-between gap-4 shrink-0">
          {/* Left: Brand + Circular Sounds/Video Tabs + Search */}
          <div className="flex items-center gap-4 flex-1 min-w-0 h-full">
            <div className="flex items-center gap-2 shrink-0">
              <img src={prismLogo} alt="PRISM" className="w-4 h-4 object-contain pointer-events-none" />
              <span className="text-[12px] font-semibold text-white">PRISM</span>
            </div>

            <div role="tablist" aria-label="HUD View" className="relative flex items-center h-full shrink-0">
              <button
                type="button"
                role="tab"
                aria-selected={activeHudView === 'sounds'}
                onClick={() => setActiveHudView('sounds')}
                className="group relative h-full px-3 flex items-center gap-2.5 transition-colors duration-200 cursor-pointer"
              >
                <span
                  className={`w-7 h-7 rounded-full flex items-center justify-center border transition-all duration-220 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                    activeHudView === 'sounds'
                      ? 'bg-white border-white text-[#060608]'
                      : 'bg-[#16161b] border-white/[0.09] text-zinc-400 group-hover:bg-[#1e1e24] group-hover:text-zinc-200'
                  }`}
                >
                  <AudioWaveform size={14} strokeWidth={2} />
                </span>
                <span
                  className={`text-[13px] transition-colors duration-200 ${
                    activeHudView === 'sounds'
                      ? 'text-white font-semibold'
                      : 'text-zinc-400 group-hover:text-zinc-200 font-medium'
                  }`}
                >
                  Sounds
                </span>
                <span
                  className={`text-[10.5px] font-mono tabular-nums transition-colors duration-200 ${
                    activeHudView === 'sounds' ? 'text-zinc-300' : 'text-zinc-500'
                  }`}
                >
                  {sounds.length}
                </span>
                <span
                  aria-hidden="true"
                  className={`absolute left-1.5 right-1.5 bottom-[-1px] h-[2px] bg-white rounded-full transition-all duration-250 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                    activeHudView === 'sounds' ? 'opacity-100 scale-x-100' : 'opacity-0 scale-x-50'
                  }`}
                />
              </button>

              <span aria-hidden="true" className="w-4 h-[1px] bg-white/[0.14] mx-0.5 shrink-0" />

              <button
                type="button"
                role="tab"
                aria-selected={activeHudView === 'video'}
                onClick={() => setActiveHudView('video')}
                className="group relative h-full px-3 flex items-center gap-2.5 transition-colors duration-200 cursor-pointer"
              >
                <span
                  className={`w-7 h-7 rounded-full flex items-center justify-center border transition-all duration-220 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                    activeHudView === 'video'
                      ? 'bg-white border-white text-[#060608]'
                      : 'bg-[#16161b] border-white/[0.09] text-zinc-400 group-hover:bg-[#1e1e24] group-hover:text-zinc-200'
                  }`}
                >
                  <Film size={14} strokeWidth={2} />
                </span>
                <span
                  className={`text-[13px] transition-colors duration-200 ${
                    activeHudView === 'video'
                      ? 'text-white font-semibold'
                      : 'text-zinc-400 group-hover:text-zinc-200 font-medium'
                  }`}
                >
                  Video
                </span>
                <span
                  className={`text-[10.5px] font-mono tabular-nums transition-colors duration-200 ${
                    activeHudView === 'video' ? 'text-zinc-300' : 'text-zinc-500'
                  }`}
                >
                  {videoClips.length}
                </span>
                <span
                  aria-hidden="true"
                  className={`absolute left-1.5 right-1.5 bottom-[-1px] h-[2px] bg-white rounded-full transition-all duration-250 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                    activeHudView === 'video' ? 'opacity-100 scale-x-100' : 'opacity-0 scale-x-50'
                  }`}
                />
              </button>
            </div>

            <div className="relative flex items-center flex-1 max-w-xs">
              <Search size={14} className="absolute left-3.5 text-zinc-500 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={activeHudView === 'video' ? 'Search clips' : 'Search sounds'}
                className="w-full h-9 pl-9 pr-8 text-[12.5px] rounded-[20px] bg-[#0e0e12] border border-white/[0.075] text-zinc-100 placeholder-zinc-500 focus:outline-none focus:bg-[#121218] focus:border-white/[0.22] transition-all duration-200"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear search"
                  className="absolute right-2.5 text-zinc-400 hover:text-white transition-colors"
                >
                  <X size={13} />
                </button>
              )}
            </div>
          </div>

          {/* Right Controls — Matches Main App */}
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={handleOpenMainApp}
              className="h-9 px-3 rounded-[20px] bg-[#0e0e12] hover:bg-[#16161b] border border-white/[0.075] hover:border-white/[0.14] text-zinc-300 hover:text-white text-[12px] font-medium flex items-center gap-1.5 transition-all duration-200"
            >
              <ExternalLink size={12.5} className="text-zinc-400" />
              <span>Open app</span>
            </button>

            <button
              type="button"
              onClick={onStopAll}
              disabled={!hasActiveSounds}
              aria-label="Stop all"
              className={`w-9 h-9 rounded-[20px] flex items-center justify-center transition-all duration-200 border ${
                hasActiveSounds
                  ? 'bg-[#16161b] hover:bg-rose-500/15 border-white/[0.14] hover:border-rose-500/40 text-white hover:text-rose-300'
                  : 'bg-[#0e0e12] border-white/[0.075] text-zinc-500 opacity-50'
              }`}
            >
              <Square size={12} className="fill-current" />
            </button>

            {onToggleHearMyself && (
              <button
                type="button"
                onClick={onToggleHearMyself}
                aria-label="Mic monitor"
                aria-pressed={hearMyself}
                className={`w-9 h-9 rounded-[20px] flex items-center justify-center transition-all duration-200 border ${
                  hearMyself
                    ? 'bg-[#1c1c22] border-white/[0.22] text-white'
                    : 'bg-[#0e0e12] hover:bg-[#16161b] border-white/[0.075] hover:border-white/[0.14] text-zinc-400 hover:text-white'
                }`}
              >
                <Headphones size={14} />
              </button>
            )}

            {activeHudView === 'video' && onStartRecordClip ? (
              <button
                type="button"
                onClick={onStartRecordClip}
                className="h-9 px-3.5 rounded-[20px] bg-accent text-accent-contrast font-semibold text-[12px] hover:opacity-92 active:scale-[0.96] flex items-center gap-1.5 transition-all duration-200 cursor-pointer"
              >
                <Clapperboard size={14} strokeWidth={2.1} />
                <span>Clip {recordDuration}s</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setIsHudYouTubeOpen(true)}
                className="group h-9 px-3.5 rounded-[20px] bg-accent text-accent-contrast font-semibold text-[12px] hover:opacity-92 active:scale-[0.96] flex items-center gap-1.5 transition-all duration-200 cursor-pointer"
              >
                <Plus size={14} strokeWidth={2.25} className="transition-transform duration-250 group-hover:rotate-90" />
                <span>Add sound</span>
              </button>
            )}

            <button
              type="button"
              onClick={onClose}
              aria-label="Close overlay"
              className="w-9 h-9 rounded-[20px] bg-[#0e0e12] hover:bg-[#c42b1c] border border-white/[0.075] hover:border-[#c42b1c] text-zinc-400 hover:text-white flex items-center justify-center transition-colors duration-150"
            >
              <X size={14} />
            </button>
          </div>
        </header>

        {/* Main Content Area: Sound Grid + Floating Bottom Bar + Right Inspector */}
        <div className="flex-1 flex min-h-0 overflow-hidden">
          <div className="flex-1 flex flex-col min-w-0 min-h-0 bg-[#060608] overflow-hidden">
            {/* Filter + Sort Row — Matches Main App */}
            <div className="flex flex-wrap items-center justify-between gap-3 px-5 pt-4 pb-3 shrink-0">
              {activeHudView === 'sounds' ? (
                <div
                  className="flex items-center gap-0.5 bg-[#0d0d10] p-1 rounded-[20px] border border-white/[0.075]"
                  role="tablist"
                  aria-label="Overlay filters"
                >
                  {([
                    { id: 'all', label: 'All' },
                    { id: 'favorites', label: 'Favorites' },
                    { id: 'clips', label: 'Clips' },
                    { id: 'audio', label: 'Audio' },
                    { id: 'youtube', label: 'YouTube' },
                  ] as const).map((tab) => {
                    const isActive = activeFilter === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        role="tab"
                        aria-selected={isActive}
                        onClick={() => setActiveFilter(tab.id)}
                        className={`h-7 px-3 rounded-[20px] text-[12px] border transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                          isActive
                            ? 'bg-[#1c1c23] border-white/[0.15] text-white font-medium'
                            : 'border-transparent text-zinc-400 hover:text-zinc-200 hover:bg-white/[0.04]'
                        }`}
                      >
                        {tab.label}
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div
                  className="flex items-center gap-0.5 bg-[#0d0d10] p-1 rounded-[20px] border border-white/[0.075]"
                  role="tablist"
                  aria-label="Video filters"
                >
                  {([
                    { id: 'all', label: 'All', count: videoClips.length },
                    { id: 'favorites', label: 'Favorites', count: videoClips.filter((c) => c.isFavorite).length },
                  ] as const).map((tab) => {
                    const isActive = videoFilter === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        role="tab"
                        aria-selected={isActive}
                        onClick={() => setVideoFilter(tab.id)}
                        className={`h-7 px-3 rounded-[20px] text-[12px] border flex items-center gap-1.5 transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                          isActive
                            ? 'bg-[#1c1c23] border-white/[0.15] text-white font-medium'
                            : 'border-transparent text-zinc-400 hover:text-zinc-200 hover:bg-white/[0.04]'
                        }`}
                      >
                        <span>{tab.label}</span>
                        <span className="text-[10.5px] font-mono tabular-nums text-zinc-500">{tab.count}</span>
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Sort Dropdown */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setShowSortMenu(!showSortMenu)}
                  className="h-8 px-3 rounded-[20px] bg-[#0e0e12] hover:bg-[#16161b] border border-white/[0.075] hover:border-white/[0.14] active:scale-95 flex items-center gap-1.5 text-zinc-300 hover:text-white text-[11.5px] font-medium transition-all duration-150"
                >
                  <span>Sort: {sortLabels[sortBy] || 'Recently added'}</span>
                  <ChevronDown
                    size={11}
                    className={`text-zinc-400 transition-transform duration-200 ${showSortMenu ? 'rotate-180' : ''}`}
                  />
                </button>

                {showSortMenu && (
                  <div className="absolute right-0 top-9.5 w-40 rounded-[20px] frosted-dropdown bg-[#111115] border border-white/[0.1] p-1.5 z-[100] flex flex-col gap-0.5">
                    {(Object.keys(sortLabels) as (keyof typeof sortLabels)[]).map((key) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => {
                          setSortBy(key as any);
                          setShowSortMenu(false);
                        }}
                        className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-[20px] text-[11.5px] transition-colors ${
                          sortBy === key
                            ? 'bg-[#1c1c22] text-white font-medium'
                            : 'text-zinc-300 hover:bg-white/[0.06] hover:text-white'
                        }`}
                      >
                        <span>{sortLabels[key]}</span>
                        {sortBy === key && <Check size={12} className="text-white" />}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Content Grid: Sounds or Video Clips */}
            {activeHudView === 'sounds' ? (
              <div className="flex-1 overflow-y-auto px-5 pb-3 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3.5 content-start auto-rows-max items-start">
                {filteredSounds.length === 0 ? (
                  <div className="col-span-full py-20 text-center text-zinc-500 text-[13px] font-medium">
                    No sounds found
                  </div>
                ) : (
                  filteredSounds.map((sound) => (
                    <SoundCard
                      key={sound.id}
                      sound={sound}
                      isSelected={selectedSoundId === sound.id}
                      isPlaying={activeSoundIds.includes(sound.id)}
                      accentColor={accent}
                      onSelect={() => setSelectedSoundId(sound.id)}
                      onPlay={() => onPlaySound(sound)}
                    />
                  ))
                )}
              </div>
            ) : (
              <div className="flex-1 overflow-y-auto px-5 pb-4 grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4 content-start auto-rows-max items-start">
                {filteredClips.length === 0 ? (
                  <div className="col-span-full py-20 flex flex-col items-center justify-center text-center gap-2">
                    <div className="w-11 h-11 rounded-[20px] bg-[#111114] border border-white/[0.075] flex items-center justify-center text-zinc-500 mb-1">
                      <Film size={19} />
                    </div>
                    <p className="text-[13px] font-medium text-zinc-300">
                      {searchQuery.trim() ? 'No matching video clips' : 'No video clips yet'}
                    </p>
                    <p className="text-[11.5px] text-zinc-500">
                      {searchQuery.trim()
                        ? 'Try a different search term or clear filters.'
                        : 'Save a replay clip to watch, trim, or extract audio here.'}
                    </p>
                  </div>
                ) : (
                  filteredClips.map((clip) => (
                    <ClipCard
                      key={clip.id}
                      clip={clip}
                      accentColor={accent}
                      onClick={() => {
                        setOpenVideoInTrimMode(false);
                        setActivePlayingVideo(clip);
                      }}
                      onToggleFavorite={async () => {
                        if (window.soundboardAPI?.toggleFavoriteVideoClip) {
                          await window.soundboardAPI.toggleFavoriteVideoClip(clip.id);
                        }
                        onVideoClipsChange?.((prev) =>
                          prev.map((c) => (c.id === clip.id ? { ...c, isFavorite: !c.isFavorite } : c))
                        );
                      }}
                      onOpenFolder={() => {
                        window.soundboardAPI?.showItemInFolder?.(clip.filePath);
                      }}
                      onCopyFile={async () => {
                        if (window.soundboardAPI?.copyFileToClipboard) {
                          return await window.soundboardAPI.copyFileToClipboard(clip.filePath);
                        }
                        return false;
                      }}
                      onRename={async (newTitle) => {
                        if (window.soundboardAPI?.renameVideoClip) {
                          await window.soundboardAPI.renameVideoClip(clip.id, newTitle);
                        }
                        onVideoClipsChange?.((prev) =>
                          prev.map((c) => (c.id === clip.id ? { ...c, title: newTitle } : c))
                        );
                      }}
                      onExtractToSoundboard={async () => {
                        if (window.soundboardAPI?.extractAudioFromVideoClip) {
                          const newSound = await window.soundboardAPI.extractAudioFromVideoClip(clip);
                          if (newSound) {
                            setSounds((prev) => [newSound, ...prev]);
                            onSoundAdded?.(newSound);
                            setActiveHudView('sounds');
                            setSelectedSoundId(newSound.id);
                          }
                        }
                      }}
                      onTrim={() => {
                        setOpenVideoInTrimMode(true);
                        setActivePlayingVideo(clip);
                      }}
                      onDelete={async () => {
                        if (window.soundboardAPI?.deleteVideoClip) {
                          await window.soundboardAPI.deleteVideoClip(clip.id);
                        }
                        onVideoClipsChange?.((prev) => prev.filter((c) => c.id !== clip.id));
                      }}
                    />
                  ))
                )}
              </div>
            )}

            {/* Floating Bottom Bar — Matches BottomToolbar.tsx */}
            <div className="w-full px-3 pb-3 pt-1 select-none shrink-0 z-20">
              <div className="w-full h-12 bg-[#0e0e11] frosted-bottom-pill border border-white/[0.085] rounded-[20px] px-4 flex items-center justify-between gap-3">
                {/* Left: Speaker & Mic Sliders */}
                <div className="flex items-center gap-2.5 shrink-0">
                  <div className="flex items-center gap-1.5">
                    <Volume2 size={14} className="text-zinc-400 shrink-0" />
                    <Slider
                      min={0}
                      max={200}
                      step={1}
                      value={speakerVolume}
                      fillColor="rgba(255, 255, 255, 0.85)"
                      onChange={(val) => onSpeakerVolumeChange(val)}
                      className="w-20"
                    />
                    <span className="font-mono text-[10.5px] font-medium text-zinc-400 w-8 text-right tabular-nums">
                      {speakerVolume}%
                    </span>
                  </div>

                  {onMicProjectionVolumeChange && (
                    <div className="flex items-center gap-1.5 pl-2.5 border-l border-white/[0.07]">
                      <Mic size={14} className="text-zinc-400 shrink-0" />
                      <Slider
                        min={0}
                        max={200}
                        step={1}
                        value={micProjectionVolume}
                        fillColor="rgba(255, 255, 255, 0.85)"
                        onChange={(val) => onMicProjectionVolumeChange(val)}
                        className="w-20"
                      />
                      <span className="font-mono text-[10.5px] font-medium text-zinc-400 w-8 text-right tabular-nums">
                        {micProjectionVolume}%
                      </span>
                    </div>
                  )}
                </div>

                {/* Center: Selected/Active Sound + Scrubber + Transport */}
                <div className="flex-1 flex items-center justify-between gap-3 min-w-0 pl-3 border-l border-white/[0.07]">
                  <div className="flex items-center gap-2.5 min-w-[100px] max-w-[190px] shrink">
                    <div className="w-7 h-7 rounded-[20px] bg-[#060608] border border-white/[0.075] overflow-hidden flex items-center justify-center text-zinc-400 shrink-0">
                      {activeFloatingSound?.thumbnail ? (
                        <img
                          src={activeFloatingSound.thumbnail}
                          alt={activeFloatingSound.title}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <AudioWaveform size={14} className="text-zinc-400" />
                      )}
                    </div>
                    <span className="text-[12px] font-medium text-zinc-100 truncate leading-tight">
                      {activeFloatingSound ? formatSoundDisplayTitle(activeFloatingSound) : 'No selection'}
                    </span>
                  </div>

                  <div className="flex-1 flex items-center min-w-[110px] px-1">
                    <Slider
                      min={0}
                      max={1}
                      step={0.002}
                      value={activeFloatingProgress}
                      fillColor="var(--accent-color)"
                      onChange={(val) => {
                        if (activeFloatingSound && isFloatingSoundPlaying) {
                          if (window.soundboardAPI?.sendIpcCommand) {
                            window.soundboardAPI.sendIpcCommand('sync-seek-sound', {
                              soundId: activeFloatingSound.id,
                              progress: val,
                            });
                          } else {
                            audioEngine.seekSound(activeFloatingSound.id, val);
                          }
                        }
                      }}
                      disabled={!activeFloatingSound || !isFloatingSoundPlaying}
                      className="w-full"
                    />
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        if (!activeFloatingSound || !isFloatingSoundPlaying) return;
                        if (window.soundboardAPI?.sendIpcCommand) {
                          window.soundboardAPI.sendIpcCommand('sync-skip-sound', {
                            soundId: activeFloatingSound.id,
                            deltaSeconds: -5,
                          });
                        } else {
                          audioEngine.skipSound(activeFloatingSound.id, -5);
                        }
                      }}
                      disabled={!activeFloatingSound || !isFloatingSoundPlaying}
                      aria-label="Rewind 5s"
                      className="p-1 rounded-[20px] text-zinc-400 hover:text-white hover:bg-white/[0.06] transition-colors disabled:opacity-30"
                    >
                      <ChevronLeft size={16} />
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        if (!activeFloatingSound) return;
                        if (!isFloatingSoundPlaying) {
                          onPlaySound(activeFloatingSound);
                          return;
                        }
                        pauseLockUntilRef.current = Date.now() + 600;
                        setLocalPausedIds((prev) =>
                          prev.includes(activeFloatingSound.id)
                            ? prev.filter((id) => id !== activeFloatingSound.id)
                            : [...prev, activeFloatingSound.id]
                        );
                        if (window.soundboardAPI?.sendIpcCommand) {
                          window.soundboardAPI.sendIpcCommand('sync-toggle-pause-sound', activeFloatingSound.id);
                        } else {
                          audioEngine.togglePlayPauseSound(activeFloatingSound.id);
                        }
                      }}
                      disabled={!activeFloatingSound}
                      aria-label={isFloatingSoundPlaying && !isFloatingPaused ? 'Pause' : 'Play'}
                      className="w-7 h-7 rounded-[20px] bg-accent text-accent-contrast flex items-center justify-center transition-opacity disabled:opacity-30 hover:opacity-90 active:opacity-80"
                    >
                      {isFloatingSoundPlaying && !isFloatingPaused ? (
                        <Pause size={12} className="fill-current" />
                      ) : (
                        <Play size={12} className="fill-current ml-0.5" />
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        if (!activeFloatingSound || !isFloatingSoundPlaying) return;
                        if (window.soundboardAPI?.sendIpcCommand) {
                          window.soundboardAPI.sendIpcCommand('sync-skip-sound', {
                            soundId: activeFloatingSound.id,
                            deltaSeconds: 5,
                          });
                        } else {
                          audioEngine.skipSound(activeFloatingSound.id, 5);
                        }
                      }}
                      disabled={!activeFloatingSound || !isFloatingSoundPlaying}
                      aria-label="Forward 5s"
                      className="p-1 rounded-[20px] text-zinc-400 hover:text-white hover:bg-white/[0.06] transition-colors disabled:opacity-30"
                    >
                      <ChevronRight size={16} />
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Right Inspector Sidebar — Matches ControlPanel.tsx (Sounds view only) */}
          {activeHudView === 'sounds' && (selectedSound ? (
            <aside className="w-[296px] min-w-[296px] h-full bg-[#09090b] border-l border-white/[0.065] flex flex-col overflow-y-auto p-3.5 select-none gap-3.5 shrink-0">
              {/* Top Utility Row */}
              <div className="grid grid-cols-4 gap-1.5">
                <button
                  type="button"
                  onClick={() => setIsHudTrimmerOpen(true)}
                  aria-label="Trim"
                  className="group h-8 rounded-[20px] bg-[#111114] hover:bg-[#18181d] border border-white/[0.07] hover:border-white/[0.14] text-zinc-400 hover:text-white flex items-center justify-center transition-all duration-150 active:scale-90"
                >
                  <Scissors size={14} className="transition-transform duration-200 group-hover:-rotate-12" />
                </button>

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (onDuplicateSound) onDuplicateSound(selectedSound);
                  }}
                  aria-label="Duplicate"
                  className="group h-8 rounded-[20px] bg-[#111114] hover:bg-[#18181d] border border-white/[0.07] hover:border-white/[0.14] text-zinc-400 hover:text-white flex items-center justify-center transition-all duration-150 active:scale-90"
                >
                  <Copy size={14} className="transition-transform duration-200 group-hover:scale-110" />
                </button>

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (onUpdateSound) onUpdateSound({ ...selectedSound, isFavorite: !selectedSound.isFavorite });
                  }}
                  aria-label={selectedSound.isFavorite ? 'Unfavorite' : 'Favorite'}
                  className={`group h-8 rounded-[20px] border flex items-center justify-center transition-all duration-150 active:scale-90 ${
                    selectedSound.isFavorite
                      ? 'bg-amber-500/15 border-amber-500/35 text-amber-400'
                      : 'bg-[#111114] hover:bg-[#18181d] border-white/[0.07] hover:border-white/[0.14] text-zinc-400 hover:text-white'
                  }`}
                >
                  <Star
                    size={14}
                    className={`transition-transform duration-200 ${
                      selectedSound.isFavorite ? 'fill-amber-400 prism-star-active' : 'group-hover:scale-110'
                    }`}
                  />
                </button>

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (onDeleteSound) onDeleteSound(selectedSound.id);
                  }}
                  aria-label="Delete"
                  className="group h-8 rounded-[20px] bg-[#111114] hover:bg-rose-500/15 border border-white/[0.07] hover:border-rose-500/35 text-zinc-400 hover:text-rose-400 flex items-center justify-center transition-all duration-150 active:scale-90"
                >
                  <Trash2 size={14} className="transition-transform duration-200 group-hover:scale-110" />
                </button>
              </div>

              {/* Selected Sound Header */}
              <div
                key={selectedSound.id}
                className="prism-panel-enter flex items-center gap-2.5 p-2 rounded-[20px] bg-[#101014] border border-white/[0.07]"
              >
                <div className="w-10 h-10 rounded-[14px] bg-[#060608] border border-white/[0.07] overflow-hidden flex items-center justify-center text-zinc-400 shrink-0">
                  {selectedSound.thumbnail ? (
                    <img src={selectedSound.thumbnail} alt={selectedSound.title} className="w-full h-full object-cover" />
                  ) : selectedSound.source === 'clip' || selectedSound.title.toLowerCase().startsWith('clipped') ? (
                    <Clapperboard size={16} className="text-zinc-400" />
                  ) : (
                    <Music size={16} className="text-zinc-400" />
                  )}
                </div>
                <div className="flex-1 min-w-0 flex items-center justify-between gap-1">
                  <h3 className="text-[13.5px] font-medium text-zinc-100 truncate">
                    {formatSoundDisplayTitle(selectedSound)}
                  </h3>
                  <button
                    type="button"
                    onClick={() => setIsHudEditOpen(true)}
                    aria-label="Rename"
                    className="p-1 rounded-[20px] text-zinc-500 hover:text-white hover:bg-white/[0.06] transition-colors shrink-0"
                  >
                    <Pencil size={12} />
                  </button>
                </div>
              </div>

              {/* Hotkey Display */}
              {selectedSound.hotkey && (
                <div className="h-8 px-3 rounded-[20px] bg-[#15151a] border border-white/[0.14] text-zinc-100 text-[11.5px] font-mono font-medium flex items-center justify-center">
                  {selectedSound.hotkey}
                </div>
              )}

              {/* Sliders: Volume & Speed */}
              <div className="space-y-1.5">
                <div className="p-2.5 bg-[#101014] rounded-[20px] border border-white/[0.07] flex items-center gap-2">
                  <Volume2 size={13} className="text-zinc-400 shrink-0" />
                  <span className="text-[11.5px] font-normal text-zinc-400 w-11">Volume</span>
                  <Slider
                    min={0}
                    max={200}
                    step={1}
                    value={selectedSound.volume ?? 100}
                    fillColor="rgba(255, 255, 255, 0.88)"
                    onChange={(val) => handleVolumeChange(val)}
                    className="flex-1"
                  />
                  <span className="font-mono text-[11px] font-medium text-zinc-200 w-9 text-right tabular-nums">
                    {selectedSound.volume ?? 100}%
                  </span>
                </div>

                <div className="p-2.5 bg-[#101014] rounded-[20px] border border-white/[0.07] flex items-center gap-2">
                  <SlidersHorizontal size={13} className="text-zinc-400 shrink-0" />
                  <span className="text-[11.5px] font-normal text-zinc-400 w-11">Speed</span>
                  <Slider
                    min={0.25}
                    max={2.0}
                    step={0.05}
                    value={selectedSound.speed ?? 1.0}
                    fillColor="rgba(255, 255, 255, 0.88)"
                    onChange={(val) => handleSpeedChange(val)}
                    className="flex-1"
                  />
                  <span className="font-mono text-[11px] font-medium text-zinc-200 w-9 text-right tabular-nums">
                    {(selectedSound.speed ?? 1.0).toFixed(2)}x
                  </span>
                </div>
              </div>

              {/* Playback Mode — Gliding Indicator */}
              <div>
                <div className="text-[11.5px] font-medium text-zinc-400 mb-1.5">
                  Playback
                </div>
                <div className="relative grid grid-cols-5 p-1 rounded-[20px] bg-[#0d0d10] border border-white/[0.065]">
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute top-1 bottom-1 left-1 w-[calc(20%-1.6px)] rounded-[20px] bg-[#1d1d24] border border-white/[0.18] transition-transform duration-220 ease-[cubic-bezier(0.22,1,0.36,1)]"
                    style={{ transform: `translateX(${activeModeIdx * 100}%)` }}
                  />
                  {playbackModes.map((mode) => (
                    <button
                      key={mode.id}
                      type="button"
                      onClick={() => handleModeChange(mode.id)}
                      className={`relative z-10 h-7 rounded-[20px] text-[10.5px] font-medium transition-colors duration-200 flex items-center justify-center ${
                        selectedMode === mode.id
                          ? 'text-white'
                          : 'text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      {mode.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Playback Options — Pill Toggle Switches */}
              <div className="space-y-1.5">
                <div className="text-[11.5px] font-medium text-zinc-400 mb-1.5">
                  Options
                </div>

                {[
                  { key: 'stopOtherSounds' as const, label: 'Stop other sounds' },
                  { key: 'muteOtherSounds' as const, label: 'Mute other sounds' },
                  { key: 'muteVoice' as const, label: 'Mute mic' },
                  { key: 'loop' as const, label: 'Loop' },
                ].map(({ key, label }) => {
                  const isChecked = !!selectedOptions[key];
                  return (
                    <button
                      key={key}
                      type="button"
                      role="switch"
                      aria-checked={isChecked}
                      onClick={() => handleOptionToggle(key)}
                      className="w-full flex items-center justify-between px-3 py-2 rounded-[20px] bg-[#101014] hover:bg-[#16161b] border border-white/[0.065] hover:border-white/[0.12] transition-colors duration-200 text-left"
                    >
                      <span className="text-[12px] text-zinc-200 font-normal">{label}</span>
                      <span
                        className={`w-9 h-[18px] rounded-full border transition-colors duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] relative inline-flex items-center shrink-0 ${
                          isChecked
                            ? 'bg-accent border-transparent'
                            : 'bg-transparent border-white/30'
                        }`}
                      >
                        <span
                          className={`block w-3 h-3 rounded-full transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                            isChecked
                              ? 'translate-x-[19px] bg-[#060608]'
                              : 'translate-x-[2px] bg-zinc-400'
                          }`}
                        />
                      </span>
                    </button>
                  );
                })}
              </div>
            </aside>
          ) : (
            <aside className="w-[296px] min-w-[296px] h-full bg-[#09090b] border-l border-white/[0.065] flex flex-col items-center justify-center p-6 text-center select-none shrink-0">
              <div className="w-10 h-10 rounded-[20px] bg-[#111114] border border-white/[0.07] flex items-center justify-center mb-2.5 text-zinc-500">
                <Disc size={18} />
              </div>
              <h3 className="text-[13px] font-medium text-zinc-300">No selection</h3>
            </aside>
          ))}
        </div>
      </div>

      {/* Sub-modals inside HUD */}
      {isHudYouTubeOpen && (
        <YouTubeSearchModal
          isOpen={isHudYouTubeOpen}
          isHUD={true}
          onClose={() => setIsHudYouTubeOpen(false)}
          accentColor={accent}
          onDownloadSound={async (res) => {
            if (onDownloadSound) await onDownloadSound(res);
          }}
        />
      )}

      {isHudTrimmerOpen && selectedSound && (
        <AudioTrimmerModal
          sound={selectedSound}
          isOpen={isHudTrimmerOpen}
          onClose={() => setIsHudTrimmerOpen(false)}
          accentColor={accent}
          onSaveTrim={(_id, start, end) => {
            if (onUpdateSound) {
              onUpdateSound({
                ...selectedSound,
                trimStart: start,
                trimEnd: end,
                duration: Math.max(0.1, end - start),
              });
            }
            setIsHudTrimmerOpen(false);
          }}
          onSaveAsNewTrim={(_id, start, end) => {
            if (onDuplicateSound) {
              onDuplicateSound({
                ...selectedSound,
                title: `${selectedSound.title} (Trimmed)`,
                trimStart: start,
                trimEnd: end,
                duration: Math.max(0.1, end - start),
              });
            }
            setIsHudTrimmerOpen(false);
          }}
        />
      )}

      {isHudEditOpen && selectedSound && (
        <EditSoundModal
          isOpen={isHudEditOpen}
          sound={selectedSound}
          onClose={() => setIsHudEditOpen(false)}
          accentColor={accent}
          onSave={(updated) => {
            if (onUpdateSound) onUpdateSound(updated);
            setSounds((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
            setIsHudEditOpen(false);
          }}
        />
      )}

      {activePlayingVideo && (
        <VideoPlayerModal
          clip={activePlayingVideo}
          accentColor={accent}
          initialTrimMode={openVideoInTrimMode}
          onClose={() => {
            setActivePlayingVideo(null);
            setOpenVideoInTrimMode(false);
          }}
          onOpenFolder={() => {
            window.soundboardAPI?.showItemInFolder?.(activePlayingVideo.filePath);
          }}
          onCopyFile={async () => {
            if (window.soundboardAPI?.copyFileToClipboard) {
              return await window.soundboardAPI.copyFileToClipboard(activePlayingVideo.filePath);
            }
            return false;
          }}
          onRename={async (newTitle) => {
            if (window.soundboardAPI?.renameVideoClip) {
              await window.soundboardAPI.renameVideoClip(activePlayingVideo.id, newTitle);
            }
            onVideoClipsChange?.((prev) =>
              prev.map((c) => (c.id === activePlayingVideo.id ? { ...c, title: newTitle } : c))
            );
            setActivePlayingVideo((prev) => (prev ? { ...prev, title: newTitle } : null));
          }}
          onDelete={async () => {
            if (window.soundboardAPI?.deleteVideoClip) {
              await window.soundboardAPI.deleteVideoClip(activePlayingVideo.id);
            }
            onVideoClipsChange?.((prev) => prev.filter((c) => c.id !== activePlayingVideo.id));
            setActivePlayingVideo(null);
          }}
          onExtractToSoundboard={async () => {
            if (window.soundboardAPI?.extractAudioFromVideoClip) {
              const newSound = await window.soundboardAPI.extractAudioFromVideoClip(activePlayingVideo);
              if (newSound) {
                setSounds((prev) => [newSound, ...prev]);
                onSoundAdded?.(newSound);
                setActiveHudView('sounds');
                setSelectedSoundId(newSound.id);
                setActivePlayingVideo(null);
              }
            }
          }}
          onSaveTrimmedClip={async (startSec, endSec, saveAsNew) => {
            if (window.soundboardAPI?.trimVideoClip) {
              const trimmed = await window.soundboardAPI.trimVideoClip({
                clipId: activePlayingVideo.id,
                startSec,
                endSec,
                saveAsNew,
              });
              if (trimmed) {
                onVideoClipsChange?.((prev) => {
                  if (saveAsNew) return [trimmed, ...prev];
                  return prev.map((c) => (c.id === trimmed.id ? trimmed : c));
                });
                setActivePlayingVideo(trimmed);
              }
            }
          }}
        />
      )}
    </div>
  );
};
