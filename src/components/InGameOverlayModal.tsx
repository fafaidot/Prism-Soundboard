import React, { useState, useEffect, useRef, useMemo } from 'react';
import { SoundItem, ReproductionMode, YouTubeSearchResult, DownloadedYouTubeAudio, VideoClipItem, PlaylistItem, PlaylistQueueState } from '../types';
import { PlaylistsView, PlaylistCover } from './PlaylistsView';
import {
  Volume2,
  VolumeX,
  Radio,
  RotateCcw,
  Tv,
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
  Layers,
  ListMusic,
  Shuffle,
  Repeat,
  Repeat1,
  SkipBack,
  SkipForward,
} from 'lucide-react';
import prismLogo from '../assets/Prism.png';
import { audioEngine } from '../services/audioEngine';
import { YouTubeSearchModal } from './YouTubeSearchModal';
import { AudioTrimmerModal } from './AudioTrimmerModal';
import { EditSoundModal } from './EditSoundModal';
import { SoundCard } from './SoundCard';
import { ClipCard, ClipOriginRect } from './ClipCard';
import { VideoPlayerModal } from './VideoPlayerModal';
import { AnimatedFilterTabs } from './AnimatedFilterTabs';
import { Slider } from './Slider';
import { formatSoundDisplayTitle } from '../utils/soundDisplay';
import { PsButtonIcon } from './PsButtonIcon';

interface InGameOverlayModalProps {
  isOpen: boolean;
  isStandaloneOverlay?: boolean;
  enableFrostedGlass?: boolean;
  sounds: SoundItem[];
  playlists?: PlaylistItem[];
  activeQueue?: PlaylistQueueState | null;
  onCreatePlaylist?: (name: string) => void;
  onDuplicatePlaylist?: (playlist: PlaylistItem) => void;
  onUpdatePlaylist?: (playlist: PlaylistItem) => void;
  onDeletePlaylist?: (playlistId: string) => void;
  onPlayPlaylist?: (playlist: PlaylistItem, startIndex?: number, shuffle?: boolean) => void;
  onImportYouTubePlaylist?: (
    entries: YouTubeSearchResult[],
    playlistName: string,
    targetPlaylistId?: string,
    coverImage?: string
  ) => void;
  onQueueAction?: (payload: { action: 'next' | 'prev' | 'shuffle' | 'repeat' | 'clear' }) => void;
  activeSoundIds: string[];
  pausedSoundIds?: string[];
  playbackProgressMap?: Record<string, number>;
  speakerVolume: number;
  partyMicVolume?: number;
  micProjectionVolume?: number;
  youtubeVolume?: number;
  voiceClipVolume?: number;
  localSoundVolume?: number;
  hearMyself?: boolean;
  recordDuration?: number;
  recordSource?: 'all' | 'screen' | 'mic';
  onPlaySound: (sound: SoundItem) => void;
  onStopAll: () => void;
  onClose: () => void;
  onSpeakerVolumeChange: (vol: number) => void;
  onPartyMicVolumeChange?: (vol: number) => void;
  onMicProjectionVolumeChange?: (vol: number) => void;
  onYoutubeVolumeChange?: (vol: number) => void;
  onVoiceClipVolumeChange?: (vol: number) => void;
  onLocalSoundVolumeChange?: (vol: number) => void;
  onToggleHearMyself?: () => void;
  onStartRecordClip?: () => void;
  onChangeRecordDuration?: (duration: number) => void;
  onChangeRecordSource?: (source: 'all' | 'screen' | 'mic') => void;
  onReorderSounds?: (sounds: SoundItem[]) => void;
  onUpdateSound?: (sound: SoundItem) => void;
  onDeleteSound?: (soundId: string) => void;
  onDuplicateSound?: (sound: SoundItem) => void;
  onAddSound?: () => void;
  onDownloadSound?: (result: YouTubeSearchResult, openTrimmer?: boolean, prefetched?: DownloadedYouTubeAudio) => Promise<void>;
  videoClips?: VideoClipItem[];
  onVideoClipsChange?: React.Dispatch<React.SetStateAction<VideoClipItem[]>>;
  onSoundAdded?: (sound: SoundItem) => void;
  cardSize?: 'normal' | 'compact';
  onToggleCardSize?: () => void;
  accentColor?: string;
}

export const InGameOverlayModal: React.FC<InGameOverlayModalProps> = ({
  isOpen,
  isStandaloneOverlay = false,
  sounds: initialSounds,
  playlists = [],
  activeQueue = null,
  onCreatePlaylist,
  onDuplicatePlaylist,
  onUpdatePlaylist,
  onDeletePlaylist,
  onPlayPlaylist,
  onImportYouTubePlaylist,
  onQueueAction,
  activeSoundIds,
  pausedSoundIds = [],
  playbackProgressMap = {},
  speakerVolume,
  partyMicVolume = 100,
  micProjectionVolume = 100,
  youtubeVolume = 100,
  voiceClipVolume = 100,
  localSoundVolume = 100,
  hearMyself = false,
  recordDuration = 30,
  onPlaySound,
  onStopAll,
  onClose,
  onSpeakerVolumeChange,
  onPartyMicVolumeChange,
  onMicProjectionVolumeChange,
  onYoutubeVolumeChange,
  onVoiceClipVolumeChange,
  onLocalSoundVolumeChange,
  onToggleHearMyself,
  onStartRecordClip,
  onUpdateSound,
  onDeleteSound,
  onDuplicateSound,
  onDownloadSound,
  videoClips = [],
  onVideoClipsChange,
  onSoundAdded,
  cardSize = 'normal',
  onToggleCardSize,
  accentColor,
}) => {
  const accent = accentColor || 'var(--accent-color)';
  const [sounds, setSounds] = useState<SoundItem[]>(initialSounds);
  const [activeHudView, setActiveHudView] = useState<'sounds' | 'video' | 'playlists'>('sounds');
  const [openHudPlaylistId, setOpenHudPlaylistId] = useState<string | null>(null);
  const [videoFilter, setVideoFilter] = useState<'all' | 'favorites'>('all');
  const [activePlayingVideo, setActivePlayingVideo] = useState<VideoClipItem | null>(null);
  const [videoOriginRect, setVideoOriginRect] = useState<ClipOriginRect | null>(null);
  const [openVideoInTrimMode, setOpenVideoInTrimMode] = useState(false);
  const [groupVideosByApp, setGroupVideosByApp] = useState(false);
  const [collapsedClipGroups, setCollapsedClipGroups] = useState<Record<string, boolean>>({});
  const [showVolumeMixer, setShowVolumeMixer] = useState(false);
  const [previousSpeakerVol, setPreviousSpeakerVol] = useState<number>(speakerVolume || 100);
  const [previousPartyVol, setPreviousPartyVol] = useState<number>(partyMicVolume || 100);
  const volumeMixerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!showVolumeMixer) return;
    const handleOutside = (e: MouseEvent) => {
      if (volumeMixerRef.current && !volumeMixerRef.current.contains(e.target as Node)) {
        setShowVolumeMixer(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setShowVolumeMixer(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [showVolumeMixer]);

  const isSpeakerMuted = speakerVolume === 0;
  const isPartyMuted = partyMicVolume === 0;
  const isCustomMix =
    partyMicVolume !== speakerVolume ||
    youtubeVolume !== 100 ||
    voiceClipVolume !== 100 ||
    localSoundVolume !== 100;

  const handleToggleSpeakerMute = () => {
    if (isSpeakerMuted) {
      const restored = previousSpeakerVol > 0 ? previousSpeakerVol : 100;
      onSpeakerVolumeChange(restored);
    } else {
      setPreviousSpeakerVol(speakerVolume);
      onSpeakerVolumeChange(0);
    }
  };

  const handleTogglePartyMute = () => {
    if (!onPartyMicVolumeChange) return;
    if (isPartyMuted) {
      const restored = previousPartyVol > 0 ? previousPartyVol : 100;
      onPartyMicVolumeChange(restored);
    } else {
      setPreviousPartyVol(partyMicVolume);
      onPartyMicVolumeChange(0);
    }
  };
  const [selectedSoundId, setSelectedSoundId] = useState<string | null>(() => {
    if (activeSoundIds && activeSoundIds.length > 0) {
      return activeSoundIds[activeSoundIds.length - 1];
    }
    return initialSounds.length > 0 ? initialSounds[0].id : null;
  });

  const [isHudYouTubeOpen, setIsHudYouTubeOpen] = useState(false);
  const [isHudTrimmerOpen, setIsHudTrimmerOpen] = useState(false);
  const [isHudEditOpen, setIsHudEditOpen] = useState(false);
  const [isGamepadActive, setIsGamepadActive] = useState(false);
  const [isStandaloneVisible, setIsStandaloneVisible] = useState(false);
  const hudRootRef = useRef<HTMLDivElement | null>(null);
  const focusedElRef = useRef<HTMLElement | null>(null);
  const gpZoneRef = useRef<'grid' | 'properties' | 'bar'>('grid');
  const soundsGridRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!isStandaloneOverlay || !window.soundboardAPI?.onIpcCommand) return;
    return window.soundboardAPI.onIpcCommand('overlay-visibility-changed', (visible: boolean) => {
      setIsStandaloneVisible(!!visible);
      if (!visible) {
        gpZoneRef.current = 'grid';
        if (focusedElRef.current) {
          focusedElRef.current.removeAttribute('data-gp-focus');
          focusedElRef.current = null;
        }
      }
    });
  }, [isStandaloneOverlay]);
  const gamepadStateRef = useRef<{
    prevButtons: boolean[];
    dirHeld: string | null;
    dirNextRepeatMs: number;
    lastVolStepMs: number;
  }>({
    prevButtons: [],
    dirHeld: null,
    dirNextRepeatMs: 0,
    lastVolStepMs: 0,
  });
  const [searchQuery, setSearchQuery] = useState('');
  const [activeFilter, setActiveFilter] = useState<'all' | 'favorites' | 'clips' | 'audio' | 'youtube'>('all');
  const [sortBy, setSortBy] = useState<'newest' | 'oldest' | 'alphabetical' | 'most_played' | 'duration'>('newest');
  const [showSortMenu, setShowSortMenu] = useState(false);

  useEffect(() => {
    if (!showSortMenu) return;
    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target || !target.closest('[data-dropdown="hud-sort-menu"]')) {
        setShowSortMenu(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    return () => document.removeEventListener('mousedown', handlePointerDown);
  }, [showSortMenu]);
  const volumeDebounceRef = useRef<any>(null);
  const speedDebounceRef = useRef<any>(null);
  const pitchDebounceRef = useRef<any>(null);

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

    const cleanupPitch = window.soundboardAPI?.onIpcCommand
      ? window.soundboardAPI.onIpcCommand('live-sound-pitch-updated', ({ soundId, pitch }: { soundId: string; pitch: number }) => {
          setSounds((prev) => prev.map((s) => (s.id === soundId ? { ...s, pitch } : s)));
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
      cleanupPitch();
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

  const groupedClips = useMemo(() => {
    const map = new Map<string, { appName: string; clips: VideoClipItem[]; latestDate: number }>();
    for (const clip of filteredClips) {
      const appName = (clip.game || '').trim() || 'Other';
      const existing = map.get(appName);
      if (existing) {
        existing.clips.push(clip);
        if ((clip.dateAdded || 0) > existing.latestDate) {
          existing.latestDate = clip.dateAdded || 0;
        }
      } else {
        map.set(appName, { appName, clips: [clip], latestDate: clip.dateAdded || 0 });
      }
    }
    const groups = Array.from(map.values());
    if (sortBy === 'alphabetical') {
      groups.sort((a, b) => {
        if (a.appName === 'Other') return 1;
        if (b.appName === 'Other') return -1;
        return a.appName.localeCompare(b.appName);
      });
    } else if (sortBy === 'oldest') {
      groups.sort((a, b) => a.latestDate - b.latestDate);
    } else {
      groups.sort((a, b) => b.latestDate - a.latestDate);
    }
    return groups;
  }, [filteredClips, sortBy]);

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

  // Controller navigation inside the overlay (D-Pad / Left Stick + PlayStation/Xbox buttons)
  const gamepadRefs = useRef<any>({});

  useEffect(() => {
    const isActuallyVisible = isStandaloneOverlay ? isStandaloneVisible : isOpen;
    if (!isActuallyVisible) return;
    let rafId = 0;
    gpZoneRef.current = 'grid';

    const FILTERS: Array<'all' | 'favorites' | 'clips' | 'audio' | 'youtube'> = [
      'all',
      'favorites',
      'clips',
      'audio',
      'youtube',
    ];

    const clearFocusAttr = () => {
      if (focusedElRef.current) {
        focusedElRef.current.removeAttribute('data-gp-focus');
        focusedElRef.current = null;
      }
    };

    const setFocusedEl = (el: HTMLElement | null) => {
      clearFocusAttr();
      if (!el || !el.isConnected) return;
      el.setAttribute('data-gp-focus', 'true');
      focusedElRef.current = el;
      el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });

      if (gpZoneRef.current === 'grid') {
        const cardWrapper = el.closest('[data-gamepad-sound-id]') as HTMLElement | null;
        const sndId = cardWrapper?.getAttribute('data-gamepad-sound-id');
        if (sndId) setSelectedSoundId(sndId);
      }
    };

    const getZoneRoot = (): HTMLElement | null => {
      const openModal = document.querySelector('[data-hud-modal="true"]') as HTMLElement | null;
      if (openModal) return openModal;
      const root = hudRootRef.current;
      if (!root) return null;
      if (gpZoneRef.current === 'properties') {
        return root.querySelector('[data-gp-zone="properties"]') as HTMLElement | null;
      }
      if (gpZoneRef.current === 'bar') {
        return root.querySelector('[data-gp-zone="bar"]') as HTMLElement | null;
      }
      return soundsGridRef.current;
    };

    const getFocusableElements = (): HTMLElement[] => {
      const zoneRoot = getZoneRoot();
      if (!zoneRoot) return [];

      if (!document.querySelector('[data-hud-modal="true"]') && gpZoneRef.current === 'grid') {
        return Array.from(zoneRoot.querySelectorAll('[data-gamepad-sound-id]')) as HTMLElement[];
      }

      // Bottom bar: ONLY select the actual transport buttons (<, Play/Pause, >) — never the scrub bar or sliders!
      if (!document.querySelector('[data-hud-modal="true"]') && gpZoneRef.current === 'bar') {
        const transportRoot = (zoneRoot.querySelector('[data-gp-transport="true"]') as HTMLElement | null) || zoneRoot;
        const nodes = Array.from(transportRoot.querySelectorAll('button:not(:disabled)')) as HTMLElement[];
        return nodes.filter((el) => {
          if (el.getAttribute('role') === 'slider') return false;
          const rect = el.getBoundingClientRect();
          if (rect.width < 6 || rect.height < 6) return false;
          const style = window.getComputedStyle(el);
          return style.visibility !== 'hidden' && style.display !== 'none' && style.opacity !== '0';
        });
      }

      const selector = [
        'button:not(:disabled)',
        '[role="slider"]:not([aria-disabled="true"])',
        'input:not(:disabled)',
      ].join(', ');
      const nodes = Array.from(zoneRoot.querySelectorAll(selector)) as HTMLElement[];
      return nodes.filter((el) => {
        if (el.tabIndex === -1) return false;
        const rect = el.getBoundingClientRect();
        if (rect.width < 6 || rect.height < 6) return false;
        const style = window.getComputedStyle(el);
        if (style.visibility === 'hidden' || style.display === 'none' || style.opacity === '0') {
          return false;
        }
        return true;
      });
    };

    const focusGridSelected = () => {
      gpZoneRef.current = 'grid';
      const r = gamepadRefs.current;
      if (r.selectedSoundId && soundsGridRef.current) {
        const sel = soundsGridRef.current.querySelector(
          `[data-gamepad-sound-id="${CSS.escape(r.selectedSoundId)}"]`
        ) as HTMLElement | null;
        if (sel) {
          setFocusedEl(sel);
          return sel;
        }
      }
      const items = getFocusableElements();
      const first = items[0] || null;
      if (first) setFocusedEl(first);
      return first;
    };

    const enterZone = (zone: 'grid' | 'properties' | 'bar') => {
      if (zone === 'grid') {
        focusGridSelected();
        return;
      }
      gpZoneRef.current = zone;
      const items = getFocusableElements();
      if (items.length === 0) {
        focusGridSelected();
        return;
      }
      // Pick the best default control inside the target zone
      let preferred: HTMLElement | null = null;
      if (zone === 'properties') {
        preferred = items.find((el) => el.getAttribute('role') === 'slider') || items[0];
      } else if (zone === 'bar') {
        preferred =
          items.find((el) => el.getAttribute('aria-label') === 'Pause' || el.getAttribute('aria-label') === 'Play') ||
          items.find((el) => el.getAttribute('role') === 'slider') ||
          items[0];
      }
      setFocusedEl(preferred || items[0]);
    };

    const ensureInitialFocus = (): HTMLElement | null => {
      const zoneRoot = getZoneRoot();
      const cur = focusedElRef.current;
      if (cur && cur.isConnected && zoneRoot && zoneRoot.contains(cur)) {
        const rect = cur.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) return cur;
      }
      const items = getFocusableElements();
      const first = items[0] || null;
      if (first) setFocusedEl(first);
      return first;
    };

    const moveSpatial = (dir: 'left' | 'right' | 'up' | 'down') => {
      const cur = ensureInitialFocus();
      if (!cur) return;

      // Left/Right on a focused slider adjusts its value directly (Volume, Speed, Pitch, Progress bar, etc.)
      if ((dir === 'left' || dir === 'right') && cur.getAttribute('role') === 'slider') {
        cur.dispatchEvent(new CustomEvent('gp-slider-step', { detail: { delta: dir === 'right' ? 1 : -1 } }));
        return;
      }

      const items = getFocusableElements();
      const curRect = cur.getBoundingClientRect();
      const cx = curRect.left + curRect.width / 2;
      const cy = curRect.top + curRect.height / 2;

      let bestEl: HTMLElement | null = null;
      let bestScore = Infinity;

      for (const el of items) {
        if (el === cur) continue;
        const rect = el.getBoundingClientRect();
        const ex = rect.left + rect.width / 2;
        const ey = rect.top + rect.height / 2;
        const dx = ex - cx;
        const dy = ey - cy;

        let primary = 0;
        let ortho = 0;
        if (dir === 'right') {
          if (dx <= 6) continue;
          primary = dx;
          ortho = Math.abs(dy);
        } else if (dir === 'left') {
          if (dx >= -6) continue;
          primary = -dx;
          ortho = Math.abs(dy);
        } else if (dir === 'down') {
          if (dy <= 6) continue;
          primary = dy;
          ortho = Math.abs(dx);
        } else if (dir === 'up') {
          if (dy >= -6) continue;
          primary = -dy;
          ortho = Math.abs(dx);
        }

        const overlapPenalty = ortho > Math.max(curRect.width, rect.width) ? ortho * 2.2 : ortho * 0.6;
        const score = primary + overlapPenalty;
        if (score < bestScore) {
          bestScore = score;
          bestEl = el;
        }
      }

      if (bestEl) {
        setFocusedEl(bestEl);
      }
    };

    const handleAction = (action: string) => {
      const r = gamepadRefs.current;
      setIsGamepadActive(true);

      if (action === 'OPEN_ADD') {
        if (!r.isHudYouTubeOpen && !r.isHudTrimmerOpen && !r.isHudEditOpen && !r.activePlayingVideo) {
          setIsHudYouTubeOpen(true);
        }
        return;
      }

      if (action === 'UP') moveSpatial('up');
      else if (action === 'DOWN') moveSpatial('down');
      else if (action === 'LEFT') moveSpatial('left');
      else if (action === 'RIGHT') moveSpatial('right');
      else if (action === 'CONFIRM') {
        const cur = ensureInitialFocus();
        if (!cur) return;
        const sndId = cur.getAttribute('data-gamepad-sound-id');
        if (sndId) {
          const target = r.filteredSounds.find((s: SoundItem) => s.id === sndId);
          if (target) r.onPlaySound(target);
        } else if (cur.tagName === 'INPUT') {
          cur.focus();
        } else if (cur.getAttribute('role') === 'slider') {
          cur.dispatchEvent(new CustomEvent('gp-slider-step', { detail: { delta: 1 } }));
        } else {
          cur.click();
        }
      } else if (action === 'BACK') {
        // Blur any focused text input so Circle always closes modals cleanly
        const activeEl = document.activeElement as HTMLElement | null;
        if (activeEl && (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA')) {
          activeEl.blur();
        }
        if (r.activePlayingVideo) {
          setActivePlayingVideo(null);
          setOpenVideoInTrimMode(false);
        } else if (r.isHudYouTubeOpen) {
          setIsHudYouTubeOpen(false);
        } else if (r.isHudTrimmerOpen) {
          setIsHudTrimmerOpen(false);
        } else if (r.isHudEditOpen) {
          setIsHudEditOpen(false);
        } else if (gpZoneRef.current !== 'grid') {
          focusGridSelected();
        } else {
          // Reset cleanly back to grid whenever closing overlay
          gpZoneRef.current = 'grid';
          clearFocusAttr();
          r.onClose();
        }
      } else if (action === 'STOP') {
        // Square toggles Properties zone
        if (r.activeHudView === 'sounds' && r.selectedSound) {
          enterZone(gpZoneRef.current === 'properties' ? 'grid' : 'properties');
        }
      } else if (action === 'FAV') {
        // Triangle toggles Bottom Playback / Progress Bar zone
        enterZone(gpZoneRef.current === 'bar' ? 'grid' : 'bar');
      } else if (action === 'TAB_PREV' || action === 'TAB_NEXT') {
        const curIdx = FILTERS.indexOf(r.activeFilter);
        const delta = action === 'TAB_NEXT' ? 1 : -1;
        const nextIdx = (curIdx + delta + FILTERS.length) % FILTERS.length;
        setActiveFilter(FILTERS[nextIdx]);
      } else if ((action === 'VOL_UP' || action === 'VOL_DOWN') && r.onPartyMicVolumeChange) {
        const delta = action === 'VOL_UP' ? 5 : -5;
        const nextVol = Math.max(0, Math.min(200, (r.partyMicVolume ?? 100) + delta));
        r.onPartyMicVolumeChange(nextVol);
      }
    };

    const poll = () => {
      const pads = navigator.getGamepads ? navigator.getGamepads() : [];
      const pad = Array.from(pads).find((p) => p && p.connected);
      const st = gamepadStateRef.current;

      if (pad) {
        const now = performance.now();
        const pressed = pad.buttons.map((b) => !!b?.pressed);
        const justPressed = (i: number) => !!pressed[i] && !st.prevButtons[i];

        // D-Pad Up opens the Add Sound menu; Left Stick handles navigation
        if (justPressed(12)) handleAction('OPEN_ADD');

        const lx = pad.axes[0] || 0;
        const ly = pad.axes[1] || 0;
        let dir: 'left' | 'right' | 'up' | 'down' | null = null;
        if (ly < -0.55) dir = 'up';
        else if (ly > 0.55) dir = 'down';
        else if (lx < -0.55) dir = 'left';
        else if (lx > 0.55) dir = 'right';

        if (dir) {
          if (dir !== st.dirHeld) {
            handleAction(dir.toUpperCase());
            st.dirHeld = dir;
            st.dirNextRepeatMs = now + 280;
          } else if (now >= st.dirNextRepeatMs) {
            handleAction(dir.toUpperCase());
            st.dirNextRepeatMs = now + 110;
          }
        } else {
          st.dirHeld = null;
        }

        if (justPressed(0)) handleAction('CONFIRM');
        if (justPressed(1)) handleAction('BACK');
        if (justPressed(2)) handleAction('STOP');
        if (justPressed(3)) handleAction('FAV');
        if (justPressed(4)) handleAction('TAB_PREV');
        if (justPressed(5)) handleAction('TAB_NEXT');

        const l2 = pad.buttons[6]?.value ?? 0;
        const r2 = pad.buttons[7]?.value ?? 0;
        if ((l2 > 0.5 || r2 > 0.5) && now - st.lastVolStepMs > 120) {
          st.lastVolStepMs = now;
          handleAction(r2 > 0.5 ? 'VOL_UP' : 'VOL_DOWN');
        }

        st.prevButtons = pressed;
      } else if (st.prevButtons.length > 0) {
        st.prevButtons = [];
        st.dirHeld = null;
      }

      rafId = requestAnimationFrame(poll);
    };

    const onDisconnect = () => setIsGamepadActive(false);
    window.addEventListener('gamepaddisconnected', onDisconnect);
    rafId = requestAnimationFrame(poll);

    const cleanupNative = window.soundboardAPI?.onIpcCommand
      ? window.soundboardAPI.onIpcCommand('controller-input', (action: string) => {
          handleAction(action);
        })
      : () => {};

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('gamepaddisconnected', onDisconnect);
      cleanupNative();
      gpZoneRef.current = 'grid';
      clearFocusAttr();
    };
  }, [isOpen, isStandaloneOverlay, isStandaloneVisible]);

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

  const handlePitchChange = (pitch: number) => {
    if (!selectedSound) return;
    const rounded = Math.round(pitch * 2) / 2;
    setSounds((prev) => prev.map((s) => (s.id === selectedSound.id ? { ...s, pitch: rounded } : s)));
    audioEngine.setSoundPitch(selectedSound.id, rounded);

    if (window.soundboardAPI?.sendIpcCommand) {
      window.soundboardAPI.sendIpcCommand('sync-sound-pitch-live', { soundId: selectedSound.id, pitch: rounded });
    }

    if (pitchDebounceRef.current) clearTimeout(pitchDebounceRef.current);
    pitchDebounceRef.current = setTimeout(() => {
      if (onUpdateSound) onUpdateSound({ ...selectedSound, pitch: rounded });
    }, 120);
  };

  const formatPitchLabel = (p: number) => {
    if (Math.abs(p) < 0.01) return '0 st';
    const num = Number.isInteger(p) ? String(p) : p.toFixed(1);
    return `${p > 0 ? '+' : ''}${num} st`;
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
        const id = activeSoundIds[i];
        const match = sounds.find((s) => s.id === id);
        if (match) return match;
        const fromQueue = activeQueue?.order?.find((t) => t.id === id);
        const fromPlaylists =
          fromQueue ||
          playlists.flatMap((p) => p.tracks || []).find((t) => t.id === id);
        if (fromPlaylists) {
          return {
            id: fromPlaylists.id,
            title: fromPlaylists.title,
            author: fromPlaylists.author,
            audioPath: fromPlaylists.audioPath,
            thumbnail: fromPlaylists.thumbnail,
            duration: fromPlaylists.duration,
            hotkey: '',
            volume: fromPlaylists.volume ?? 100,
            reproductionMode: 'restart',
            reproductionOptions: {
              stopOtherSounds: false,
              muteOtherSounds: false,
              muteVoice: false,
              loop: false,
            },
            playCount: 0,
            isFavorite: false,
            category: 'playlist',
            source: 'youtube',
            dateAdded: fromPlaylists.dateAdded || 0,
          } as SoundItem;
        }
      }
    }
    return selectedSound;
  }, [activeSoundIds, sounds, selectedSound, activeQueue, playlists]);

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

  gamepadRefs.current = {
    filteredSounds,
    selectedSoundId,
    selectedSound,
    activeFloatingSound,
    isFloatingSoundPlaying,
    activeFilter,
    activeHudView,
    partyMicVolume,
    selectedMode,
    playbackModes,
    onPlaySound,
    onStopAll,
    onClose,
    onUpdateSound,
    onPartyMicVolumeChange,
    handleVolumeChange,
    handleSpeedChange,
    handlePitchChange,
    handleModeChange,
    activePlayingVideo,
    isHudYouTubeOpen,
    isHudTrimmerOpen,
    isHudEditOpen,
  };

  return (
    <div
      ref={hudRootRef}
      onClick={(e) => {
        if (e.target === e.currentTarget && !isHudTrimmerOpen && !isHudYouTubeOpen && !isHudEditOpen && !activePlayingVideo) {
          onClose();
        }
      }}
      className={`fixed inset-0 z-[9999] flex flex-col select-none overflow-hidden bg-[#060608] frosted-hud ${
        isStandaloneOverlay
          ? 'w-full h-full rounded-[20px]'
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

              <span aria-hidden="true" className="w-4 h-[1px] bg-white/[0.14] mx-0.5 shrink-0" />

              <button
                type="button"
                role="tab"
                aria-selected={activeHudView === 'playlists'}
                onClick={() => setActiveHudView('playlists')}
                className="group relative h-full px-3 flex items-center gap-2 transition-colors duration-200"
              >
                <span
                  className={`w-7 h-7 rounded-full flex items-center justify-center border transition-all duration-220 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                    activeHudView === 'playlists'
                      ? 'bg-white border-white text-[#060608]'
                      : 'bg-[#16161b] border-white/[0.09] text-zinc-400 group-hover:bg-[#1e1e24] group-hover:text-zinc-200'
                  }`}
                >
                  <ListMusic size={14} strokeWidth={2} />
                </span>
                <span
                  className={`text-[13px] transition-colors duration-200 ${
                    activeHudView === 'playlists'
                      ? 'text-white font-semibold'
                      : 'text-zinc-400 group-hover:text-zinc-200 font-medium'
                  }`}
                >
                  Playlists
                </span>
                {playlists.length > 0 && (
                  <span
                    className={`text-[10.5px] font-mono tabular-nums transition-colors duration-200 ${
                      activeHudView === 'playlists' ? 'text-zinc-300' : 'text-zinc-500'
                    }`}
                  >
                    {playlists.length}
                  </span>
                )}
                <span
                  aria-hidden="true"
                  className={`absolute left-1.5 right-1.5 bottom-[-1px] h-[2px] bg-white rounded-full transition-all duration-250 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                    activeHudView === 'playlists' ? 'opacity-100 scale-x-100' : 'opacity-0 scale-x-50'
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
                placeholder={
                  activeHudView === 'playlists'
                    ? 'Search playlists & songs'
                    : activeHudView === 'video'
                    ? 'Search clips'
                    : 'Search sounds'
                }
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
                {isGamepadActive && <PsButtonIcon type="dpad-up" size={14} className="ml-0.5 opacity-90" />}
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
            {activeHudView !== 'playlists' && (
            <div className="flex flex-wrap items-center justify-between gap-3 px-5 pt-4 pb-3 shrink-0">
              {activeHudView === 'sounds' ? (
                <div className="flex items-center gap-2">
                  {isGamepadActive && <PsButtonIcon type="l1" />}
                  <AnimatedFilterTabs
                    ariaLabel="Overlay filters"
                    tabs={[
                      { id: 'all', label: 'All' },
                      { id: 'favorites', label: 'Favorites' },
                      { id: 'clips', label: 'Clips' },
                      { id: 'audio', label: 'Audio' },
                      { id: 'youtube', label: 'YouTube' },
                    ]}
                    activeId={activeFilter}
                    onChange={(id) => setActiveFilter(id)}
                  />
                  {isGamepadActive && <PsButtonIcon type="r1" />}
                </div>
              ) : (
                <AnimatedFilterTabs
                  ariaLabel="Video filters"
                  tabs={[
                    { id: 'all', label: 'All', count: videoClips.length },
                    { id: 'favorites', label: 'Favorites', count: videoClips.filter((c) => c.isFavorite).length },
                  ]}
                  activeId={videoFilter}
                  onChange={(id) => setVideoFilter(id)}
                />
              )}

              {/* Group By App (Video view) + Sort Dropdown */}
              <div className="flex items-center gap-2">
                {activeHudView === 'video' && (
                  <button
                    type="button"
                    onClick={() => setGroupVideosByApp((prev) => !prev)}
                    aria-pressed={groupVideosByApp}
                    title={groupVideosByApp ? 'Show flat grid' : 'Group clips by app'}
                    className={`h-8 px-3 rounded-[20px] border flex items-center gap-1.5 text-[11.5px] font-medium transition-all duration-150 active:scale-95 cursor-pointer ${
                      groupVideosByApp
                        ? 'bg-[#1c1c23] border-white/[0.18] text-white'
                        : 'bg-[#0e0e12] hover:bg-[#16161b] border-white/[0.075] hover:border-white/[0.14] text-zinc-300 hover:text-white'
                    }`}
                  >
                    <Layers size={12.5} />
                    <span>By app</span>
                  </button>
                )}

                <div data-dropdown="hud-sort-menu" className="relative">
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
            </div>
            )}

            {/* Content Grid: Sounds, Playlists, or Video Clips */}
            {activeHudView === 'playlists' ? (
              <PlaylistsView
                compact
                playlists={playlists}
                sounds={sounds}
                activeSoundIds={activeSoundIds}
                pausedSoundIds={localPausedIds}
                activeQueue={activeQueue}
                searchQuery={searchQuery}
                accentColor={accent}
                initialSelectedPlaylistId={openHudPlaylistId}
                onClearInitialSelectedPlaylist={() => setOpenHudPlaylistId(null)}
                onCreatePlaylist={(name) => onCreatePlaylist?.(name)}
                onDuplicatePlaylist={(pl) => onDuplicatePlaylist?.(pl)}
                onUpdatePlaylist={(pl) => onUpdatePlaylist?.(pl)}
                onDeletePlaylist={(id) => onDeletePlaylist?.(id)}
                onPlayPlaylist={(pl, startIndex, shuffle) => onPlayPlaylist?.(pl, startIndex, shuffle)}
                onStopPlaylist={() => onQueueAction?.({ action: 'clear' })}
                onImportYouTubePlaylist={onImportYouTubePlaylist}
              />
            ) : activeHudView === 'sounds' ? (
              <div
                ref={soundsGridRef}
                className={
                  cardSize === 'compact'
                    ? 'flex-1 overflow-y-auto px-5 pb-3 grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 xl:grid-cols-7 gap-2.5 content-start auto-rows-max items-start'
                    : 'flex-1 overflow-y-auto px-5 pb-3 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3.5 content-start auto-rows-max items-start'
                }
              >
                {filteredSounds.length === 0 ? (
                  <div className="col-span-full py-20 text-center text-zinc-500 text-[13px] font-medium">
                    No sounds found
                  </div>
                ) : (
                  <>
                    {(() => {
                      if (!activeQueue) return null;
                      const isPlaylistActivelyPlaying = activeQueue.order.some((t) =>
                        activeSoundIds.includes(t.id)
                      );
                      if (!isPlaylistActivelyPlaying) return null;
                      const activePl = playlists.find((p) => p.id === activeQueue.playlistId);
                      if (!activePl) return null;
                      const curTrack = activeQueue.order[activeQueue.currentIndex];
                      const isCompact = cardSize === 'compact';
                      return (
                        <div
                          key={`hud_active_pl_${activePl.id}`}
                          onClick={() => {
                            setOpenHudPlaylistId(activePl.id);
                            setActiveHudView('playlists');
                          }}
                          title={`Open playlist "${activePl.name}"`}
                          className="col-span-2 row-span-2 self-stretch h-full group relative flex flex-col select-none cursor-pointer"
                        >
                          <div
                            className={`frosted-card relative flex flex-col flex-1 h-full ${
                              isCompact ? 'p-2 rounded-[18px]' : 'p-2.5 rounded-[22px]'
                            } border border-accent/45 bg-[#16161b] hover:bg-[#1a1a22] shadow-[0_0_24px_rgba(56,189,248,0.18)] transition-all duration-150 hover:-translate-y-[1px] active:scale-[0.99] overflow-hidden`}
                          >
                            <div className="relative z-10 w-full flex-1 min-h-0 rounded-[14px] bg-[#09090c] border border-white/[0.06] overflow-hidden flex items-center justify-center">
                              <PlaylistCover
                                tracks={activePl.tracks || []}
                                coverImage={activePl.coverImage}
                                sizeClass="w-full h-full !rounded-none !border-0"
                              />
                              <span
                                className="absolute top-2 left-2 w-7 h-7 rounded-full bg-black/50 backdrop-blur-sm border border-white/15 text-white/90 flex items-center justify-center z-20"
                                title="Playlist"
                              >
                                <ListMusic size={14} />
                              </span>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onQueueAction?.({ action: 'clear' });
                                }}
                                title="Stop playlist"
                                className="absolute top-2 right-2 w-7 h-7 rounded-full bg-black/55 hover:bg-rose-500/85 backdrop-blur-sm border border-white/15 text-white flex items-center justify-center transition-colors cursor-pointer z-20"
                              >
                                <Square size={10} className="fill-current" />
                              </button>
                              <div className="absolute bottom-2 right-2 px-2.5 py-0.5 rounded-[20px] bg-black/80 border border-white/[0.12] text-[11px] font-mono text-zinc-100 font-medium z-20 pointer-events-none tabular-nums">
                                {activeQueue.currentIndex + 1}/{activeQueue.order.length}
                              </div>
                            </div>
                            <div className={`relative z-10 shrink-0 ${isCompact ? 'mt-2 px-0.5' : 'mt-2.5 px-1'}`}>
                              <h4 className={`${isCompact ? 'text-[12.5px]' : 'text-[14px]'} font-medium text-zinc-100 truncate leading-snug`}>
                                <span className="text-accent font-semibold">{activePl.name}</span>
                                {curTrack ? (
                                  <>
                                    <span className="text-zinc-500 mx-1.5">|</span>
                                    <span>{curTrack.title}</span>
                                  </>
                                ) : null}
                              </h4>
                            </div>
                          </div>
                        </div>
                      );
                    })()}
                    {filteredSounds.map((sound) => (
                      <div
                        key={sound.id}
                        data-gamepad-sound-id={sound.id}
                        className="rounded-2xl transition-all duration-150"
                      >
                        <SoundCard
                          sound={sound}
                          compact={cardSize === 'compact'}
                          isSelected={selectedSoundId === sound.id}
                          isPlaying={activeSoundIds.includes(sound.id)}
                          accentColor={accent}
                          onSelect={() => setSelectedSoundId(sound.id)}
                          onPlay={() => onPlaySound(sound)}
                        />
                      </div>
                    ))}
                  </>
                )}
              </div>
            ) : (() => {
              const hudClipGridClass =
                'grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-2.5 content-start auto-rows-max items-start';

              const renderHudClipCard = (clip: VideoClipItem) => (
                <ClipCard
                  key={clip.id}
                  clip={clip}
                  accentColor={accent}
                  onClick={(rect) => {
                    setOpenVideoInTrimMode(false);
                    setVideoOriginRect(rect ?? null);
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
                        setSounds((prev) => (prev.some((s) => s.id === newSound.id) ? prev : [newSound, ...prev]));
                        onSoundAdded?.(newSound);
                        setActiveHudView('sounds');
                        setSelectedSoundId(newSound.id);
                      }
                    }
                  }}
                  onTrim={(rect) => {
                    setOpenVideoInTrimMode(true);
                    setVideoOriginRect(rect ?? null);
                    setActivePlayingVideo(clip);
                  }}
                  onDelete={async () => {
                    if (window.soundboardAPI?.deleteVideoClip) {
                      await window.soundboardAPI.deleteVideoClip(clip.id);
                    }
                    onVideoClipsChange?.((prev) => prev.filter((c) => c.id !== clip.id));
                  }}
                />
              );

              if (filteredClips.length === 0) {
                return (
                  <div className="flex-1 overflow-y-auto px-5 pb-4 flex flex-col items-center justify-center text-center gap-2">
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
                );
              }

              if (groupVideosByApp) {
                return (
                  <div className="flex-1 overflow-y-auto px-5 pb-4 space-y-5">
                    {groupedClips.map((group) => {
                      const isCollapsed = !!collapsedClipGroups[group.appName];
                      return (
                        <section key={group.appName} className="space-y-2.5">
                          <button
                            type="button"
                            onClick={() =>
                              setCollapsedClipGroups((prev) => ({
                                ...prev,
                                [group.appName]: !prev[group.appName],
                              }))
                            }
                            className="w-full flex items-center gap-2 group/hdr cursor-pointer text-left"
                          >
                            <ChevronDown
                              size={13}
                              className={`text-zinc-500 group-hover/hdr:text-zinc-200 transition-transform duration-200 shrink-0 ${
                                isCollapsed ? '-rotate-90' : ''
                              }`}
                            />
                            <span className="text-[12.5px] font-semibold text-zinc-100 group-hover/hdr:text-white transition-colors">
                              {group.appName}
                            </span>
                            <span className="px-2 py-0.5 rounded-full bg-[#141418] border border-white/[0.07] text-[10.5px] font-mono text-zinc-400 tabular-nums">
                              {group.clips.length}
                            </span>
                            <span className="flex-1 h-px bg-white/[0.06] ml-1" />
                          </button>
                          {!isCollapsed && (
                            <div className={hudClipGridClass}>
                              {group.clips.map(renderHudClipCard)}
                            </div>
                          )}
                        </section>
                      );
                    })}
                  </div>
                );
              }

              return (
                <div className={`flex-1 overflow-y-auto px-5 pb-4 ${hudClipGridClass}`}>
                  {filteredClips.map(renderHudClipCard)}
                </div>
              );
            })()}

            {/* Floating Bottom Bar — Matches BottomToolbar.tsx */}
            <div data-gp-zone="bar" className="w-full px-3 pb-3 pt-1 select-none shrink-0 z-20">
              <div className="w-full h-12 bg-[#0e0e11] frosted-bottom-pill border border-white/[0.085] rounded-[20px] px-4 flex items-center justify-between gap-3">
                {/* Left: Virtual Mic (Party), Voice & Expandable Volume Mixer */}
                <div ref={volumeMixerRef} className="relative flex items-center gap-2.5 shrink-0">
                  <div className="flex items-center gap-1.5" title="Virtual Mic (Party) volume (what others hear)">
                    <button
                      type="button"
                      onClick={handleTogglePartyMute}
                      aria-label={isPartyMuted ? 'Unmute virtual mic' : 'Mute virtual mic'}
                      className="text-zinc-400 hover:text-white transition-colors shrink-0 cursor-pointer"
                    >
                      {isPartyMuted ? <VolumeX size={14} className="text-rose-400" /> : <Radio size={14} />}
                    </button>
                    <Slider
                      min={0}
                      max={200}
                      step={1}
                      value={partyMicVolume}
                      fillColor="rgba(255, 255, 255, 0.85)"
                      onChange={(val) => onPartyMicVolumeChange?.(val)}
                      className="w-20"
                    />
                    <button
                      type="button"
                      onClick={() => onPartyMicVolumeChange?.(100)}
                      title="Click to reset to 100%"
                      className={`font-mono text-[10.5px] font-medium min-w-[34px] text-right tabular-nums px-1 py-0.5 rounded-md transition-colors cursor-pointer ${
                        partyMicVolume !== 100
                          ? 'text-zinc-200 hover:text-white hover:bg-white/[0.1]'
                          : 'text-zinc-400 hover:text-white hover:bg-white/[0.07]'
                      }`}
                    >
                      {partyMicVolume}%
                    </button>
                  </div>

                  {onMicProjectionVolumeChange && (
                    <div className="flex items-center gap-1.5 pl-2.5 border-l border-white/[0.07]" title="Your voice gain">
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
                      <button
                        type="button"
                        onClick={() => onMicProjectionVolumeChange(100)}
                        title="Click to reset to 100%"
                        className={`font-mono text-[10.5px] font-medium min-w-[34px] text-right tabular-nums px-1 py-0.5 rounded-md transition-colors cursor-pointer ${
                          micProjectionVolume !== 100
                            ? 'text-zinc-200 hover:text-white hover:bg-white/[0.1]'
                            : 'text-zinc-400 hover:text-white hover:bg-white/[0.07]'
                        }`}
                      >
                        {micProjectionVolume}%
                      </button>
                    </div>
                  )}

                  {onPartyMicVolumeChange && (
                    <button
                      type="button"
                      onClick={() => setShowVolumeMixer((v) => !v)}
                      title="Volume Mixer — Separate Headphones, Virtual Mic & Categories"
                      aria-label="Open Volume Mixer"
                      className={`relative ml-0.5 w-7 h-7 rounded-[20px] border flex items-center justify-center transition-colors cursor-pointer ${
                        showVolumeMixer
                          ? 'bg-white/[0.12] border-white/[0.22] text-white'
                          : 'bg-[#15151a] hover:bg-[#1c1c22] border-white/[0.085] text-zinc-400 hover:text-white'
                      }`}
                    >
                      <SlidersHorizontal size={12} />
                      {isCustomMix && (
                        <span className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-accent border border-[#0e0e11]" />
                      )}
                    </button>
                  )}

                  {/* Expandable Volume Mixer Popover */}
                  {showVolumeMixer && onPartyMicVolumeChange && (
                    <div
                      onClick={(e) => e.stopPropagation()}
                      className="absolute left-0 bottom-12 w-72 rounded-2xl frosted-dropdown bg-[#0d0d11] border border-white/[0.12] p-3.5 shadow-2xl z-50 space-y-3.5"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-[12px] font-bold text-white tracking-tight">
                          Volume Mixer
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            onSpeakerVolumeChange(100);
                            onPartyMicVolumeChange(100);
                            onMicProjectionVolumeChange?.(100);
                            onYoutubeVolumeChange?.(100);
                            onVoiceClipVolumeChange?.(100);
                            onLocalSoundVolumeChange?.(100);
                          }}
                          className="text-[10.5px] font-medium text-zinc-400 hover:text-white flex items-center gap-1 cursor-pointer transition-colors"
                        >
                          <RotateCcw size={10} />
                          <span>Reset</span>
                        </button>
                      </div>

                      {/* 1. Headphones (You) */}
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-[11px]">
                          <button
                            type="button"
                            onClick={handleToggleSpeakerMute}
                            className="flex items-center gap-1.5 text-zinc-200 hover:text-white font-medium cursor-pointer"
                          >
                            {isSpeakerMuted ? (
                              <VolumeX size={13} className="text-rose-400" />
                            ) : (
                              <Headphones size={13} className="text-accent" />
                            )}
                            <span>Headphones (You)</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onSpeakerVolumeChange(100)}
                            title="Click to reset to 100%"
                            className={`font-mono text-[10.5px] tabular-nums px-1.5 py-0.5 -mr-1.5 rounded-md transition-colors cursor-pointer ${
                              speakerVolume !== 100
                                ? 'text-white hover:bg-white/[0.1]'
                                : 'text-zinc-400 hover:text-white hover:bg-white/[0.07]'
                            }`}
                          >
                            {speakerVolume}%
                          </button>
                        </div>
                        <Slider
                          min={0}
                          max={200}
                          step={1}
                          value={speakerVolume}
                          fillColor={speakerVolume > 100 ? '#f59e0b' : 'var(--accent-color)'}
                          onChange={(val) => onSpeakerVolumeChange(val)}
                          className="w-full"
                        />
                      </div>

                      {/* 2. Virtual Mic (Party) */}
                      <div className="space-y-1.5 pt-2.5 border-t border-white/[0.07]">
                        <div className="flex items-center justify-between text-[11px]">
                          <button
                            type="button"
                            onClick={handleTogglePartyMute}
                            className="flex items-center gap-1.5 text-zinc-200 hover:text-white font-medium cursor-pointer"
                          >
                            {isPartyMuted ? (
                              <VolumeX size={13} className="text-rose-400" />
                            ) : (
                              <Radio size={13} className="text-accent" />
                            )}
                            <span>Virtual Mic (Party)</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onPartyMicVolumeChange(100)}
                            title="Click to reset to 100%"
                            className={`font-mono text-[10.5px] tabular-nums px-1.5 py-0.5 -mr-1.5 rounded-md transition-colors cursor-pointer ${
                              partyMicVolume !== 100
                                ? 'text-white hover:bg-white/[0.1]'
                                : 'text-zinc-400 hover:text-white hover:bg-white/[0.07]'
                            }`}
                          >
                            {partyMicVolume}%
                          </button>
                        </div>
                        <Slider
                          min={0}
                          max={200}
                          step={1}
                          value={partyMicVolume}
                          fillColor={partyMicVolume > 100 ? '#f59e0b' : 'var(--accent-color)'}
                          onChange={(val) => onPartyMicVolumeChange(val)}
                          className="w-full"
                        />
                      </div>

                      {/* 3. Your Real Voice */}
                      {onMicProjectionVolumeChange && (
                        <div className="space-y-1.5 pt-2.5 border-t border-white/[0.07]">
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="flex items-center gap-1.5 text-zinc-200 font-medium">
                              <Mic size={13} className="text-zinc-400" />
                              <span>Your Voice (Mic)</span>
                            </span>
                            <button
                              type="button"
                              onClick={() => onMicProjectionVolumeChange(100)}
                              title="Click to reset to 100%"
                              className={`font-mono text-[10.5px] tabular-nums px-1.5 py-0.5 -mr-1.5 rounded-md transition-colors cursor-pointer ${
                                micProjectionVolume !== 100
                                  ? 'text-white hover:bg-white/[0.1]'
                                  : 'text-zinc-400 hover:text-white hover:bg-white/[0.07]'
                              }`}
                            >
                              {micProjectionVolume}%
                            </button>
                          </div>
                          <Slider
                            min={0}
                            max={200}
                            step={1}
                            value={micProjectionVolume}
                            fillColor={micProjectionVolume > 100 ? '#f59e0b' : 'rgba(255, 255, 255, 0.85)'}
                            onChange={(val) => onMicProjectionVolumeChange(val)}
                            className="w-full"
                          />
                        </div>
                      )}

                      {/* Category Volumes */}
                      {(onYoutubeVolumeChange || onVoiceClipVolumeChange || onLocalSoundVolumeChange) && (
                        <div className="pt-2.5 border-t border-white/[0.08] space-y-2.5">
                          <span className="block text-[10px] font-bold uppercase tracking-wider text-zinc-500">
                            Categories
                          </span>

                          {onYoutubeVolumeChange && (
                            <div className="space-y-1">
                              <div className="flex items-center justify-between text-[11px]">
                                <span className="flex items-center gap-1.5 text-zinc-200 font-medium">
                                  <Tv size={12} className="text-accent" />
                                  <span>YouTube Clips</span>
                                </span>
                                <button
                                  type="button"
                                  onClick={() => onYoutubeVolumeChange(100)}
                                  title="Click to reset to 100%"
                                  className={`font-mono text-[10.5px] tabular-nums px-1.5 py-0.5 -mr-1.5 rounded-md transition-colors cursor-pointer ${
                                    youtubeVolume !== 100
                                      ? 'text-white hover:bg-white/[0.1]'
                                      : 'text-zinc-400 hover:text-white hover:bg-white/[0.07]'
                                  }`}
                                >
                                  {youtubeVolume}%
                                </button>
                              </div>
                              <Slider
                                min={0}
                                max={200}
                                step={1}
                                value={youtubeVolume}
                                fillColor={youtubeVolume > 100 ? '#f59e0b' : 'var(--accent-color)'}
                                onChange={(val) => onYoutubeVolumeChange(val)}
                                className="w-full"
                              />
                            </div>
                          )}

                          {onVoiceClipVolumeChange && (
                            <div className="space-y-1">
                              <div className="flex items-center justify-between text-[11px]">
                                <span className="flex items-center gap-1.5 text-zinc-200 font-medium">
                                  <Scissors size={12} className="text-accent" />
                                  <span>Voice Clips</span>
                                </span>
                                <button
                                  type="button"
                                  onClick={() => onVoiceClipVolumeChange(100)}
                                  title="Click to reset to 100%"
                                  className={`font-mono text-[10.5px] tabular-nums px-1.5 py-0.5 -mr-1.5 rounded-md transition-colors cursor-pointer ${
                                    voiceClipVolume !== 100
                                      ? 'text-white hover:bg-white/[0.1]'
                                      : 'text-zinc-400 hover:text-white hover:bg-white/[0.07]'
                                  }`}
                                >
                                  {voiceClipVolume}%
                                </button>
                              </div>
                              <Slider
                                min={0}
                                max={200}
                                step={1}
                                value={voiceClipVolume}
                                fillColor={voiceClipVolume > 100 ? '#f59e0b' : 'var(--accent-color)'}
                                onChange={(val) => onVoiceClipVolumeChange(val)}
                                className="w-full"
                              />
                            </div>
                          )}

                          {onLocalSoundVolumeChange && (
                            <div className="space-y-1">
                              <div className="flex items-center justify-between text-[11px]">
                                <span className="flex items-center gap-1.5 text-zinc-200 font-medium">
                                  <Music size={12} className="text-accent" />
                                  <span>Sounds</span>
                                </span>
                                <button
                                  type="button"
                                  onClick={() => onLocalSoundVolumeChange(100)}
                                  title="Click to reset to 100%"
                                  className={`font-mono text-[10.5px] tabular-nums px-1.5 py-0.5 -mr-1.5 rounded-md transition-colors cursor-pointer ${
                                    localSoundVolume !== 100
                                      ? 'text-white hover:bg-white/[0.1]'
                                      : 'text-zinc-400 hover:text-white hover:bg-white/[0.07]'
                                  }`}
                                >
                                  {localSoundVolume}%
                                </button>
                              </div>
                              <Slider
                                min={0}
                                max={200}
                                step={1}
                                value={localSoundVolume}
                                fillColor={localSoundVolume > 100 ? '#f59e0b' : 'var(--accent-color)'}
                                onChange={(val) => onLocalSoundVolumeChange(val)}
                                className="w-full"
                              />
                            </div>
                          )}
                        </div>
                      )}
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

                  <div data-gp-transport="true" className="flex items-center gap-1 shrink-0">
                    {isGamepadActive && <PsButtonIcon type="triangle" size={14} className="mr-0.5" />}
                    {activeQueue && onQueueAction && (
                      <>
                        <button
                          type="button"
                          onClick={() => onQueueAction({ action: 'shuffle' })}
                          title={activeQueue.isShuffle ? 'Shuffle on' : 'Shuffle off'}
                          className={`p-1 rounded-[20px] transition-colors cursor-pointer ${
                            activeQueue.isShuffle ? 'text-accent bg-accent/15' : 'text-zinc-400 hover:text-white hover:bg-white/[0.06]'
                          }`}
                        >
                          <Shuffle size={12} />
                        </button>
                        <button
                          type="button"
                          onClick={() => onQueueAction({ action: 'prev' })}
                          title="Previous track"
                          className="p-1 rounded-[20px] text-zinc-400 hover:text-white hover:bg-white/[0.06] transition-colors cursor-pointer"
                        >
                          <SkipBack size={13} />
                        </button>
                      </>
                    )}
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
                    {activeQueue && onQueueAction && (
                      <>
                        <button
                          type="button"
                          onClick={() => onQueueAction({ action: 'next' })}
                          title="Next track"
                          className="p-1 rounded-[20px] text-zinc-400 hover:text-white hover:bg-white/[0.06] transition-colors cursor-pointer"
                        >
                          <SkipForward size={13} />
                        </button>
                        <button
                          type="button"
                          onClick={() => onQueueAction({ action: 'repeat' })}
                          title={`Repeat: ${activeQueue.repeatMode}`}
                          className={`p-1 rounded-[20px] transition-colors cursor-pointer ${
                            activeQueue.repeatMode !== 'off' ? 'text-accent bg-accent/15' : 'text-zinc-400 hover:text-white hover:bg-white/[0.06]'
                          }`}
                        >
                          {activeQueue.repeatMode === 'one' ? <Repeat1 size={12} /> : <Repeat size={12} />}
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Right Inspector Sidebar — Matches ControlPanel.tsx (Sounds view only) */}
          {activeHudView === 'sounds' && (selectedSound ? (
            <aside data-gp-zone="properties" className="w-[296px] min-w-[296px] h-full bg-[#09090b] border-l border-white/[0.065] flex flex-col overflow-y-auto p-3.5 select-none gap-3.5 shrink-0">
              {isGamepadActive && (
                <div className="flex items-center justify-between px-1 -mb-1 text-[10.5px] text-zinc-400 font-medium">
                  <span className="flex items-center gap-1.5">
                    <PsButtonIcon type="square" size={14} />
                    <span>Properties</span>
                  </span>
                  <span className="flex items-center gap-1 text-zinc-500">
                    <PsButtonIcon type="circle" size={13} />
                    <span>Back</span>
                  </span>
                </div>
              )}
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

              {/* Sliders: Volume, Speed & Pitch */}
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
                  {(() => {
                    const cat = audioEngine.getSoundCategory(selectedSound);
                    const catVol =
                      cat === 'youtube'
                        ? youtubeVolume
                        : cat === 'clip'
                        ? voiceClipVolume
                        : localSoundVolume;
                    const catDelta = catVol - 100;
                    const catName =
                      cat === 'youtube'
                        ? 'YouTube Clips'
                        : cat === 'clip'
                        ? 'Voice Clips'
                        : 'Sounds';
                    const sndVol = selectedSound.volume ?? 100;
                    const effVol = Math.round((sndVol * catVol) / 100);
                    return (
                      <div className="flex items-center gap-1 shrink-0 -mr-1">
                        {catDelta !== 0 && (
                          <span
                            title={`${catName} mixer: ${catVol}% (${catDelta > 0 ? '+' : ''}${catDelta}%) · Effective: ${effVol}%`}
                            className={`font-mono text-[10px] font-semibold tabular-nums px-1.5 py-0.5 rounded-full border leading-none ${
                              catDelta > 0
                                ? 'text-emerald-400 bg-emerald-500/10 border-emerald-500/25'
                                : catVol === 0
                                ? 'text-rose-400 bg-rose-500/10 border-rose-500/25'
                                : 'text-amber-400 bg-amber-500/10 border-amber-500/25'
                            }`}
                          >
                            {catDelta > 0 ? `+${catDelta}%` : `${catDelta}%`}
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() => handleVolumeChange(100)}
                          title={
                            catDelta !== 0
                              ? `Sound: ${sndVol}% · ${catName}: ${catVol}% (Effective: ${effVol}%) · Click to reset to 100%`
                              : 'Click to reset to 100%'
                          }
                          className={`font-mono text-[11px] font-medium min-w-[38px] text-right tabular-nums px-1 py-0.5 rounded-md transition-colors cursor-pointer ${
                            sndVol !== 100
                              ? 'text-white hover:bg-white/[0.1]'
                              : 'text-zinc-300 hover:text-white hover:bg-white/[0.07]'
                          }`}
                        >
                          {sndVol}%
                        </button>
                      </div>
                    );
                  })()}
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
                  <button
                    type="button"
                    onClick={() => handleSpeedChange(1.0)}
                    title="Click to reset to 1.00x"
                    className={`font-mono text-[11px] font-medium w-11 text-right tabular-nums px-1 py-0.5 -mr-1 rounded-md transition-colors cursor-pointer ${
                      Math.abs((selectedSound.speed ?? 1.0) - 1.0) > 0.001
                        ? 'text-white hover:bg-white/[0.1]'
                        : 'text-zinc-300 hover:text-white hover:bg-white/[0.07]'
                    }`}
                  >
                    {(selectedSound.speed ?? 1.0).toFixed(2)}x
                  </button>
                </div>

                <div className="p-2.5 bg-[#101014] rounded-[20px] border border-white/[0.07] flex items-center gap-2">
                  <AudioWaveform size={13} className="text-zinc-400 shrink-0" />
                  <span className="text-[11.5px] font-normal text-zinc-400 w-11">Pitch</span>
                  <Slider
                    min={-12}
                    max={12}
                    step={0.5}
                    value={selectedSound.pitch ?? 0}
                    fillColor="rgba(255, 255, 255, 0.88)"
                    onChange={(val) => handlePitchChange(val)}
                    className="flex-1"
                  />
                  <button
                    type="button"
                    onClick={() => handlePitchChange(0)}
                    title="Click to reset to 0 st"
                    className={`font-mono text-[11px] font-medium w-11 text-right tabular-nums px-1 py-0.5 -mr-1 rounded-md transition-colors cursor-pointer ${
                      Math.abs(selectedSound.pitch ?? 0) > 0.001
                        ? 'text-white hover:bg-white/[0.1]'
                        : 'text-zinc-300 hover:text-white hover:bg-white/[0.07]'
                    }`}
                  >
                    {formatPitchLabel(selectedSound.pitch ?? 0)}
                  </button>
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
          onDownloadSound={async (res, openTrimmer, prefetched) => {
            if (onDownloadSound) await onDownloadSound(res, openTrimmer, prefetched);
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
          originRect={videoOriginRect}
          onClose={() => {
            setActivePlayingVideo(null);
            setVideoOriginRect(null);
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
                setSounds((prev) => (prev.some((s) => s.id === newSound.id) ? prev : [newSound, ...prev]));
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
                  if (saveAsNew) return [trimmed, ...prev.filter((c) => c.id !== trimmed.id)];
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
