import React, { useState, useEffect, useMemo, useRef } from 'react';
import { TitleBar } from './components/TitleBar';
import { CommandBar } from './components/CommandBar';
import { SoundCard } from './components/SoundCard';
import { ControlPanel } from './components/ControlPanel';
import { BottomToolbar } from './components/BottomToolbar';
import { YouTubeSearchModal } from './components/YouTubeSearchModal';
import { AudioTrimmerModal } from './components/AudioTrimmerModal';
import { SettingsModal } from './components/SettingsModal';
import { DeleteConfirmationModal } from './components/DeleteConfirmationModal';
import { ClearAllSoundsModal } from './components/ClearAllSoundsModal';
import { RestoreDeletedModal } from './components/RestoreDeletedModal';
import { EditSoundModal } from './components/EditSoundModal';
import { InGameOverlayModal } from './components/InGameOverlayModal';
import { VBCableSetupModal } from './components/VBCableSetupModal';
import { PhoneRemoteModal } from './components/PhoneRemoteModal';
import { audioEngine } from './services/audioEngine';
import { videoClipper } from './services/videoClipper';
import { SoundItem, AudioSettings, YouTubeSearchResult, DownloadedYouTubeAudio, VideoClipItem, RemoteServerStatus, PlaybackActor, ActivePlaybackEntry, PlaylistItem, PlaylistTrack, PlaylistQueueState } from './types';
import { PlaylistsView, PlaylistCover } from './components/PlaylistsView';
import { ClipCard, ClipOriginRect } from './components/ClipCard';
import { ReplayDeckBar } from './components/ReplayDeckBar';
import { AnimatedFilterTabs } from './components/AnimatedFilterTabs';
import { VideoPlayerModal } from './components/VideoPlayerModal';
import { SortOption } from './components/CommandBar';
import { getTheme, applyThemeToDom } from './themes';
import { Plus, Sparkles, Download, X, ExternalLink, RefreshCw, Music, Video, Settings, ChevronDown, Check, Trash2, Smartphone, PanelRightClose, PanelRightOpen, LayoutGrid, Grid3x3, Layers, ListMusic, Square } from 'lucide-react';
import prismLogo from './assets/Prism.png';

const DEFAULT_SETTINGS: AudioSettings = {
  inputDeviceId: '',
  primaryDeviceId: 'default',
  secondaryDeviceId: '',
  isSecondaryEnabled: true,
  isMicPassThroughEnabled: true,
  hearMyself: false,
  masterSpeakerVolume: 100,
  masterMicVolume: 100,
  micInputVolume: 100,
  youtubeVolume: 100,
  voiceClipVolume: 100,
  localSoundVolume: 100,
  isNoiseGateEnabled: false,
  noiseGateThreshold: -39,
  panicHotkey: 'Escape',
  overlayHotkey: 'F8',
  recordHotkey: 'F9',
  recordDuration: 5,
  recordSource: 'all',
  videoClipDuration: 30,
  theme: 'dark',
  accentColor: '#38bdf8',
  minimizeToTray: true,
  sortBy: 'newest',
  activeFilter: 'all',
  enableFrostedGlass: true,
  remoteGuestCooldownSeconds: 1,
};

export const App: React.FC = () => {
  const isStandaloneOverlay = useMemo(() => {
    return new URLSearchParams(window.location.search).get('overlay') === 'true';
  }, []);

  useEffect(() => {
    if (isStandaloneOverlay) {
      document.documentElement.classList.add('is-overlay');
      document.body.classList.add('is-overlay');
      document.documentElement.style.background = 'transparent';
      document.documentElement.style.backgroundColor = 'transparent';
      document.body.style.background = 'transparent';
      document.body.style.backgroundColor = 'transparent';
    }
  }, [isStandaloneOverlay]);
  const isDataLoadedRef = useRef(false);
  const [sounds, setSounds] = useState<SoundItem[]>([]);
  const [deletedSounds, setDeletedSounds] = useState<SoundItem[]>([]);
  const [settings, setSettings] = useState<AudioSettings>(DEFAULT_SETTINGS);

  useEffect(() => {
    document.documentElement.classList.add('no-frosted-glass');
    if (document.body) {
      document.body.style.backgroundColor = '#0b0b0d';
    }
    if (window.soundboardAPI?.sendIpcCommand) {
      window.soundboardAPI.sendIpcCommand('set-frosted-glass-enabled', false);
    }
  }, []);
  const [selectedSoundId, setSelectedSoundId] = useState<string | null>(null);
  const [activeSoundIds, setActiveSoundIds] = useState<string[]>([]);
  const [pausedSoundIds, setPausedSoundIds] = useState<string[]>([]);
  const [activePlaybacks, setActivePlaybacks] = useState<ActivePlaybackEntry[]>([]);
  const activeActorsRef = useRef<Record<string, ActivePlaybackEntry>>({});
  const pendingActorsRef = useRef<Record<string, ActivePlaybackEntry>>({});
  const [playbackProgressMap, setPlaybackProgressMap] = useState<Record<string, number>>({});
  const [searchQuery, setSearchQuery] = useState('');
  const [activeFilter, setActiveFilter] = useState<'all' | 'clips' | 'youtube' | 'favorites' | 'audio'>('all');
  const [sortBy, setSortBy] = useState<SortOption>('newest');
  const [isRestoreModalOpen, setIsRestoreModalOpen] = useState(false);
  const [listeningSoundId, setListeningSoundId] = useState<string | null>(null);
  const [stopAllFlash, setStopAllFlash] = useState(false);
  const flashTimerRef = useRef<any>(null);
  const [isRecordingClip, setIsRecordingClip] = useState(false);
  const isRecordingClipRef = useRef(false);
  const [recordSecondsLeft, setRecordSecondsLeft] = useState(0);
  const [showSortMenu, setShowSortMenu] = useState(false);

  useEffect(() => {
    if (!showSortMenu) return;
    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target || !target.closest('[data-dropdown="sort-menu"]')) {
        setShowSortMenu(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowSortMenu(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKey);
    };
  }, [showSortMenu]);
  const [isControlPanelCollapsed, setIsControlPanelCollapsed] = useState(false);

  const sortLabels: Record<SortOption, string> = {
    newest: 'Recently added',
    oldest: 'Oldest Added',
    alphabetical: 'A to Z',
    most_played: 'Most Played',
    duration: 'Duration',
  };

  // Modals state
  const [isYouTubeModalOpen, setIsYouTubeModalOpen] = useState(false);
  const [isSettingsModalOpen, setIsSettingsModalOpen] = useState(false);
  const [isRemoteModalOpen, setIsRemoteModalOpen] = useState(false);
  const [remoteStatus, setRemoteStatus] = useState<RemoteServerStatus | null>(null);
  const [isTrimmerModalOpen, setIsTrimmerModalOpen] = useState(false);
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [isClearAllModalOpen, setIsClearAllModalOpen] = useState(false);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [isOverlayOpen, setIsOverlayOpen] = useState(false);
  const [isVBCableModalOpen, setIsVBCableModalOpen] = useState(false);

  // Video Clips & Playlists State & Viewer
  const [activeView, setActiveView] = useState<'sounds' | 'clips' | 'playlists'>('sounds');
  const [videoClips, setVideoClips] = useState<VideoClipItem[]>([]);
  const [playlists, setPlaylists] = useState<PlaylistItem[]>([]);
  const [activeQueue, setActiveQueue] = useState<PlaylistQueueState | null>(null);
  const [openPlaylistId, setOpenPlaylistId] = useState<string | null>(null);
  const [bgDownloads, setBgDownloads] = useState<
    Record<string, { url: string; title: string; percent: number; stage: string }>
  >({});
  const [queuedImportCount, setQueuedImportCount] = useState(0);
  const [importSummary, setImportSummary] = useState<{
    playlistId: string;
    playlistName: string;
    total: number;
    downloaded: number;
    failed: Array<{ title: string; reason: string }>;
    cancelled: number;
  } | null>(null);
  const cancelledDownloadUrlsRef = useRef<Set<string>>(new Set());
  const bulkImportCancelGenRef = useRef<number>(0);
  const playlistsRef = useRef<PlaylistItem[]>([]);
  const activeQueueRef = useRef<PlaylistQueueState | null>(null);
  activeQueueRef.current = activeQueue;
  const [activePlayingVideo, setActivePlayingVideo] = useState<VideoClipItem | null>(null);
  const [videoOriginRect, setVideoOriginRect] = useState<ClipOriginRect | null>(null);
  const [openVideoInTrimMode, setOpenVideoInTrimMode] = useState(false);
  const [collapsedClipGroups, setCollapsedClipGroups] = useState<Record<string, boolean>>({});

  // Automatic Startup Update Modal State
  const [startupUpdate, setStartupUpdate] = useState<any | null>(null);
  const [isUpdatingApp, setIsUpdatingApp] = useState(false);
  const [updateProgressPercent, setUpdateProgressPercent] = useState<number>(0);
  const [updateError, setUpdateError] = useState<string | null>(null);

  // Synchronize audio engine with active state and real-time mic meter (MAIN WINDOW ONLY)
  useEffect(() => {
    if (isStandaloneOverlay) return;

    // Initialize audio engine only once
    audioEngine.init();

    const unsubscribeState = audioEngine.subscribe(() => {
      const activeIds = audioEngine.getActiveSoundIds();
      const pausedIds = audioEngine.getPausedSoundIds();
      setActiveSoundIds(activeIds);
      setPausedSoundIds(pausedIds);

      const nextActors: Record<string, ActivePlaybackEntry> = {};
      for (const id of activeIds) {
        if (pendingActorsRef.current[id]) {
          nextActors[id] = pendingActorsRef.current[id];
          delete pendingActorsRef.current[id];
        } else if (activeActorsRef.current[id]) {
          nextActors[id] = activeActorsRef.current[id];
        } else {
          const s = soundsRef.current.find((item) => item.id === id);
          nextActors[id] = {
            soundId: id,
            soundTitle: s?.title || id,
            actorId: 'host-pc',
            actorName: 'Host (PC)',
            initials: 'PC',
            color: settingsRef.current?.accentColor || '#38bdf8',
            role: 'owner',
            startedAt: Date.now(),
          };
        }
      }
      activeActorsRef.current = nextActors;
      const nextPlaybacks = Object.values(nextActors);
      setActivePlaybacks(nextPlaybacks);

      if (window.soundboardAPI?.sendIpcCommand) {
        window.soundboardAPI.sendIpcCommand('sync-active-sounds', activeIds);
        window.soundboardAPI.sendIpcCommand('sync-paused-sounds', pausedIds);
        window.soundboardAPI.sendIpcCommand('sync-active-playbacks', nextPlaybacks);
      }
    });

    const handleUnload = () => {
      audioEngine.cleanup();
    };
    window.addEventListener('beforeunload', handleUnload);

    return () => {
      unsubscribeState();
      window.removeEventListener('beforeunload', handleUnload);
    };
  }, []);

  // Live playback progress polling loop (throttled smoothly at ~15fps when sounds are playing to prevent overlay lag)
  useEffect(() => {
    if (isStandaloneOverlay) return;

    let intervalId: any;
    if (activeSoundIds.length > 0) {
      intervalId = setInterval(() => {
        const progress = audioEngine.getAllPlaybackProgress();
        setPlaybackProgressMap((prev) => {
          let changed = false;
          for (const key of Object.keys(progress)) {
            if (Math.abs((prev[key] || 0) - progress[key]) > 0.005) {
              changed = true;
              break;
            }
          }
          return changed ? progress : prev;
        });

        if (window.soundboardAPI?.sendIpcCommand) {
          window.soundboardAPI.sendIpcCommand('sync-progress-map', progress);
        }
      }, 66);
    } else {
      setPlaybackProgressMap({});
      if (window.soundboardAPI?.sendIpcCommand) {
        window.soundboardAPI.sendIpcCommand('sync-progress-map', {});
      }
    }

    return () => {
      if (intervalId) clearInterval(intervalId);
    };
  }, [activeSoundIds.length, isStandaloneOverlay]);

  // Listen for automatic startup update notification from main process
  useEffect(() => {
    if (isStandaloneOverlay) return;

    let cleanupProgress: (() => void) | undefined;
    if (window.soundboardAPI?.onUpdateDownloadProgress) {
      cleanupProgress = window.soundboardAPI.onUpdateDownloadProgress((progress) => {
        setIsUpdatingApp(true);
        setUpdateProgressPercent(progress.percent);
      });
    }

    let cleanupStartup: (() => void) | undefined;
    if (window.soundboardAPI?.onStartupUpdateAvailable) {
      cleanupStartup = window.soundboardAPI.onStartupUpdateAvailable((updateData) => {
        if (updateData && updateData.hasUpdate) {
          setStartupUpdate(updateData);
        }
      });
    }

    return () => {
      if (cleanupProgress) cleanupProgress();
      if (cleanupStartup) cleanupStartup();
    };
  }, [isStandaloneOverlay]);

  const currentTheme = useMemo(() => {
    return getTheme(settings.theme, settings.accentColor);
  }, [settings.theme, settings.accentColor]);

  // Update dynamic CSS theme variables and accent
  useEffect(() => {
    applyThemeToDom(currentTheme);
  }, [currentTheme]);

  // Load persistence, auto-lock physical microphone, and register hotkeys
  useEffect(() => {
    const initData = async () => {
      if (window.soundboardAPI) {
        // In standalone overlay, only load settings and sounds for UI display; audio runs in main window
        if (isStandaloneOverlay) {
          try {
            const [savedSettings, savedSounds, savedClips, savedPlaylists] = await Promise.all([
              window.soundboardAPI.loadSettings(),
              window.soundboardAPI.loadSounds(),
              window.soundboardAPI.loadVideoClips ? window.soundboardAPI.loadVideoClips() : Promise.resolve([]),
              window.soundboardAPI.loadPlaylists ? window.soundboardAPI.loadPlaylists() : Promise.resolve([]),
            ]);
            if (savedSettings) {
              const themeDef = getTheme(savedSettings.theme, savedSettings.accentColor);
              applyThemeToDom(themeDef);
              setSettings({
                ...DEFAULT_SETTINGS,
                ...savedSettings,
                theme: themeDef.id,
                accentColor: themeDef.accent,
              });
              if (savedSettings.sortBy) setSortBy(savedSettings.sortBy);
              if (savedSettings.activeFilter) setActiveFilter(savedSettings.activeFilter);
            }
            if (savedSounds && savedSounds.length > 0) {
              setSounds(savedSounds.filter((s) => s.audioData || s.audioPath));
            }
            if (Array.isArray(savedClips)) {
              setVideoClips(savedClips);
            }
            if (Array.isArray(savedPlaylists)) {
              playlistsRef.current = savedPlaylists;
              setPlaylists(savedPlaylists);
            }
            isDataLoadedRef.current = true;
            // Request latest live playback status and active sounds from main window
            window.soundboardAPI?.sendIpcCommand?.('request-sync-from-main');
          } catch (e) {}
          return;
        }

        // 1. First thing on app launch: Always read the 4 JSON files directly
        const [savedSettings, rawSounds, savedDeleted, savedClips, savedPlaylists] = await Promise.all([
          window.soundboardAPI.loadSettings(),
          window.soundboardAPI.loadSounds(),
          window.soundboardAPI.loadDeletedSounds ? window.soundboardAPI.loadDeletedSounds() : Promise.resolve([]),
          window.soundboardAPI.loadVideoClips ? window.soundboardAPI.loadVideoClips() : Promise.resolve([]),
          window.soundboardAPI.loadPlaylists ? window.soundboardAPI.loadPlaylists() : Promise.resolve([]),
        ]);
        if (Array.isArray(savedPlaylists)) {
          playlistsRef.current = savedPlaylists;
          setPlaylists(savedPlaylists);
        }

        let effectiveSettings = savedSettings ? { ...DEFAULT_SETTINGS, ...savedSettings, recordSource: 'all' as const } : DEFAULT_SETTINGS;
        const themeDef = getTheme(savedSettings?.theme, savedSettings?.accentColor);
        effectiveSettings = {
          ...effectiveSettings,
          theme: themeDef.id,
          accentColor: themeDef.accent,
        };

        // Clean up any invalid values
        if (effectiveSettings.primaryDeviceId === 'communications') {
          effectiveSettings.primaryDeviceId = 'default';
        }

        // 1. Output Virtual Cable pipe (guaranteed dedicated hardware GUID, never 'default' or 'communications')
        const cableId = await audioEngine.findCableInputDeviceId();
        if (cableId) {
          effectiveSettings = {
            ...effectiveSettings,
            secondaryDeviceId: cableId,
          };
        }

        // 2. Physical Microphone (Strictly real hardware HyperX SoloCast, never virtual CABLE Output)
        const realMic = await audioEngine.findRealPhysicalMicId();
        if (realMic) {
          effectiveSettings = {
            ...effectiveSettings,
            inputDeviceId: realMic,
          };
        }

        // 3. Physical Speakers / Headphones (Strictly real headset, never virtual cable)
        const realSpeaker = await audioEngine.findPhysicalSpeakerId();
        if ((!effectiveSettings.primaryDeviceId || effectiveSettings.primaryDeviceId === 'default') && realSpeaker) {
          effectiveSettings = {
            ...effectiveSettings,
            primaryDeviceId: realSpeaker,
          };
        }

        setSettings(effectiveSettings);
        (window as any).__prismSettings = effectiveSettings;
        if (effectiveSettings.sortBy) setSortBy(effectiveSettings.sortBy);
        if (effectiveSettings.activeFilter) setActiveFilter(effectiveSettings.activeFilter);
        await audioEngine.updateSettings(effectiveSettings);

        // Populate active Sounds
        if (rawSounds && rawSounds.length > 0) {
          const validSounds = rawSounds.filter((s) => s.audioData || s.audioPath);
          setSounds(validSounds);
          setSelectedSoundId(validSounds[0].id);

          // Register global hotkeys
          validSounds.forEach((s) => {
            if (s.hotkey) {
              window.soundboardAPI?.registerGlobalHotkey(s.hotkey, s.id);
            }
          });
        }

        // Populate Deleted Sounds
        if (savedDeleted && Array.isArray(savedDeleted)) {
          setDeletedSounds(savedDeleted);
        }

        // Populate Video Clips
        if (savedClips && Array.isArray(savedClips)) {
          setVideoClips(savedClips);
        }

        isDataLoadedRef.current = true;

        // Mandatory First-Time / Startup Check for VB-CABLE Driver
        if (window.soundboardAPI?.checkVirtualDriverInstalled) {
          const isInstalled = await window.soundboardAPI.checkVirtualDriverInstalled();
          const cableSink = await audioEngine.findCableInputDeviceId();
          if (!isInstalled && !cableSink) {
            setIsVBCableModalOpen(true);
          }
        }

        // Auto-start the rolling video clip buffer immediately on app launch
        // This ensures the buffer is always full when the user presses the clip hotkey
        setTimeout(async () => {
          try {
            const dur = effectiveSettings.videoClipDuration || (window as any).__prismSettings?.videoClipDuration || 30;
            videoClipper.setDuration(dur);
            const started = await videoClipper.startBuffer(dur);
            if (started) {
              console.log(`[App] Video clip buffer auto-started on launch with duration: ${dur}s`);
            }
          } catch (e) {
            console.warn('[App] Video buffer auto-start deferred (needs user interaction):', e);
          }
        }, 2000); // 2s delay to let Electron permissions settle
      }
    };

    initData();
  }, []);

  const soundsRef = useRef(sounds);
  useEffect(() => {
    soundsRef.current = sounds;
  }, [sounds]);

  const settingsRef = useRef(settings);
  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  // Global hotkey listeners (main window only) + cross-window state sync (both main window & standalone overlay HUD)
  useEffect(() => {
    if (!window.soundboardAPI) return;

    let lastTriggerTime = 0;
    let lastSoundId = '';

    const cleanupHotkeys = !isStandaloneOverlay
      ? window.soundboardAPI.onGlobalHotkeyTriggered((soundId) => {
          // If user is currently typing in an input or textarea inside the soundboard, do not trigger sound
          const activeEl = document.activeElement;
          if (
            activeEl &&
            (activeEl.tagName === 'INPUT' ||
              activeEl.tagName === 'TEXTAREA' ||
              (activeEl as HTMLElement).isContentEditable)
          ) {
            return;
          }

          const now = Date.now();
          if (now - lastTriggerTime < 250 && lastSoundId === soundId) {
            return; // Debounce rapid repeat key triggers
          }
          lastTriggerTime = now;
          lastSoundId = soundId;

          const currentList = soundsRef.current;
          const target = currentList.find((s) => s.id === soundId);
          if (target) {
            triggerSoundWithActor(target, undefined, true);
          }
        })
      : () => {};

    const cleanupPanic = !isStandaloneOverlay
      ? window.soundboardAPI.onPanicHotkeyTriggered((payload) => {
          handleStopAll(!!payload?.skipRemoteLog);
        })
      : () => {};

    const cleanupPlaylistPanic = !isStandaloneOverlay && window.soundboardAPI.onPlaylistPanicHotkeyTriggered
      ? window.soundboardAPI.onPlaylistPanicHotkeyTriggered(() => {
          handleStopPlaylistOnly();
        })
      : () => {};

    const cleanupRepeatLast = !isStandaloneOverlay && window.soundboardAPI.onRepeatLastHotkeyTriggered
      ? window.soundboardAPI.onRepeatLastHotkeyTriggered(() => {
          const lastId = lastPlayedSoundIdRef.current;
          if (lastId) {
            const soundToRepeat = soundsRef.current.find((s) => s.id === lastId);
            if (soundToRepeat) {
              triggerSoundWithActor(soundToRepeat, undefined, true);
            }
          }
        })
      : () => {};

    const cleanupOverlay = !isStandaloneOverlay && window.soundboardAPI.onOverlayHotkeyTriggered
      ? window.soundboardAPI.onOverlayHotkeyTriggered(() => {
          setIsOverlayOpen((prev) => !prev);
        })
      : () => {};

    const cleanupRecord = !isStandaloneOverlay && window.soundboardAPI.onRecordHotkeyTriggered
      ? window.soundboardAPI.onRecordHotkeyTriggered(() => {
          handleStartRecordClip();
        })
      : () => {};

    const cleanupVideoClip = !isStandaloneOverlay && window.soundboardAPI.onVideoClipHotkeyTriggered
      ? window.soundboardAPI.onVideoClipHotkeyTriggered(() => {
          handleTriggerVideoClip();
        })
      : () => {};

    // Listen for cross-window synchronized state (Overlay <-> Main)
    const cleanupActiveSync = window.soundboardAPI.onIpcCommand
      ? window.soundboardAPI.onIpcCommand('active-sounds-updated', (activeIds: string[]) => {
          setActiveSoundIds(activeIds);
          if (activeIds && activeIds.length > 0) {
            setSelectedSoundId(activeIds[activeIds.length - 1]);
          }
        })
      : () => {};

    const cleanupPausedSync = window.soundboardAPI.onIpcCommand
      ? window.soundboardAPI.onIpcCommand('paused-sounds-updated', (pausedIds: string[]) => {
          setPausedSoundIds(pausedIds);
        })
      : () => {};

    const cleanupSettingsSync = window.soundboardAPI.onIpcCommand
      ? window.soundboardAPI.onIpcCommand('settings-sync', (newSettings: AudioSettings) => {
          setSettings(newSettings);
          (window as any).__prismSettings = newSettings;
          const themeDef = getTheme(newSettings.theme, newSettings.accentColor);
          applyThemeToDom(themeDef);
          const frostedEnabled = newSettings.enableFrostedGlass !== false;
          document.documentElement.classList.toggle('no-frosted-glass', !frostedEnabled);
          if (document.body && !isStandaloneOverlay) {
            document.body.style.backgroundColor = frostedEnabled ? 'transparent' : '#090b10';
          }
          if (!isStandaloneOverlay) {
            audioEngine.updateSettings(newSettings);
            audioEngine.setMasterSpeakerVolume(newSettings.masterSpeakerVolume ?? 100);
            audioEngine.setMasterMicVolume(newSettings.masterMicVolume ?? 100);
            audioEngine.setMicInputVolume(newSettings.micInputVolume ?? 100);
            audioEngine.setCategoryVolume('youtube', newSettings.youtubeVolume ?? 100);
            audioEngine.setCategoryVolume('clip', newSettings.voiceClipVolume ?? 100);
            audioEngine.setCategoryVolume('local', newSettings.localSoundVolume ?? 100);
          }
          if (newSettings.sortBy) setSortBy(newSettings.sortBy as SortOption);
          if (newSettings.activeFilter) setActiveFilter(newSettings.activeFilter);
          if (newSettings.videoClipDuration) videoClipper.setDuration(newSettings.videoClipDuration);
        })
      : () => {};

    const cleanupProgressSync = window.soundboardAPI.onIpcCommand
      ? window.soundboardAPI.onIpcCommand('progress-map-updated', (progMap: Record<string, number>) => {
          setPlaybackProgressMap(progMap);
        })
      : () => {};

    const cleanupSoundsSync = window.soundboardAPI.onIpcCommand
      ? window.soundboardAPI.onIpcCommand('sounds-updated', (newSounds: SoundItem[]) => {
          if (soundsDebounceTimerRef.current) {
            clearTimeout(soundsDebounceTimerRef.current);
            soundsDebounceTimerRef.current = null;
          }
          const deduped = Array.isArray(newSounds)
            ? newSounds.filter((s, idx, arr) => s && arr.findIndex((x) => x.id === s.id) === idx)
            : [];
          pendingSoundsToPersistRef.current = deduped;
          soundsRef.current = deduped;
          setSounds(deduped);
          if (!isStandaloneOverlay) {
            deduped.forEach((s) => {
              if (s.hotkey) {
                window.soundboardAPI?.registerGlobalHotkey(s.hotkey, s.id);
              }
            });
          }
        })
      : () => {};

    const cleanupRemoteTrigger = window.soundboardAPI.onIpcCommand
      ? window.soundboardAPI.onIpcCommand('remote-trigger-sound', (payload: string | { soundId: string; actor?: PlaybackActor }) => {
          if (!isStandaloneOverlay) {
            const soundId = typeof payload === 'string' ? payload : payload?.soundId;
            const actor = typeof payload === 'object' ? payload?.actor : undefined;
            if (!soundId) return;
            const currentList = soundsRef.current;
            const target = currentList.find((s) => s.id === soundId);
            if (target) {
              triggerSoundWithActor(target, actor, false);
            }
          }
        })
      : () => {};

    const cleanupRemoteStatus = window.soundboardAPI.onRemoteServerStatusUpdated
      ? window.soundboardAPI.onRemoteServerStatusUpdated((status) => {
          setRemoteStatus(status);
        })
      : () => {};

    if (!isStandaloneOverlay && window.soundboardAPI.getRemoteServerStatus) {
      window.soundboardAPI.getRemoteServerStatus().then(setRemoteStatus).catch(() => {});
    }

    const cleanupLiveVolumeSync = window.soundboardAPI.onIpcCommand
      ? window.soundboardAPI.onIpcCommand('live-sound-volume-updated', ({ soundId, volume }: { soundId: string; volume: number }) => {
          if (!isStandaloneOverlay) audioEngine.setSoundVolume(soundId, volume);
          setSounds((prev) => prev.map((s) => (s.id === soundId ? { ...s, volume } : s)));
        })
      : () => {};

    const cleanupLiveSpeedSync = window.soundboardAPI.onIpcCommand
      ? window.soundboardAPI.onIpcCommand('live-sound-speed-updated', ({ soundId, speed }: { soundId: string; speed: number }) => {
          if (!isStandaloneOverlay) audioEngine.setSoundSpeed(soundId, speed);
          setSounds((prev) => prev.map((s) => (s.id === soundId ? { ...s, speed } : s)));
        })
      : () => {};

    const cleanupLivePitchSync = window.soundboardAPI.onIpcCommand
      ? window.soundboardAPI.onIpcCommand('live-sound-pitch-updated', ({ soundId, pitch }: { soundId: string; pitch: number }) => {
          if (!isStandaloneOverlay) audioEngine.setSoundPitch(soundId, pitch);
          setSounds((prev) => prev.map((s) => (s.id === soundId ? { ...s, pitch } : s)));
        })
      : () => {};

    const cleanupLiveSeek = !isStandaloneOverlay && window.soundboardAPI.onIpcCommand
      ? window.soundboardAPI.onIpcCommand('live-seek-sound', ({ soundId, progress }: { soundId: string; progress: number }) => {
          audioEngine.seekSound(soundId, progress);
        })
      : () => {};

    const cleanupLiveSkip = !isStandaloneOverlay && window.soundboardAPI.onIpcCommand
      ? window.soundboardAPI.onIpcCommand('live-skip-sound', ({ soundId, deltaSeconds }: { soundId: string; deltaSeconds: number }) => {
          audioEngine.skipSound(soundId, deltaSeconds);
        })
      : () => {};

    const cleanupLiveTogglePause = !isStandaloneOverlay && window.soundboardAPI.onIpcCommand
      ? window.soundboardAPI.onIpcCommand('live-toggle-pause-sound', (soundId: string) => {
          audioEngine.togglePlayPauseSound(soundId);
          const updatedPausedIds = audioEngine.getPausedSoundIds();
          setPausedSoundIds(updatedPausedIds);
          if (window.soundboardAPI?.sendIpcCommand) {
            window.soundboardAPI.sendIpcCommand('sync-paused-sounds', updatedPausedIds);
          }
        })
      : () => {};

    const cleanupPlaylistsSync = window.soundboardAPI.onIpcCommand
      ? window.soundboardAPI.onIpcCommand('playlists-updated', (nextLists: PlaylistItem[]) => {
          if (Array.isArray(nextLists)) {
            playlistsRef.current = nextLists;
            setPlaylists(nextLists);
          }
        })
      : () => {};

    const cleanupQueueStateSync = isStandaloneOverlay && window.soundboardAPI.onIpcCommand
      ? window.soundboardAPI.onIpcCommand('queue-state-updated', (nextQ: PlaylistQueueState | null) => {
          setActiveQueue(nextQ || null);
        })
      : () => {};

    const cleanupLiveQueueAction = !isStandaloneOverlay && window.soundboardAPI.onIpcCommand
      ? window.soundboardAPI.onIpcCommand('live-queue-action', (payload: { action: string; index?: number }) => {
          if (!payload?.action) return;
          if (payload.action === 'next') handleQueueNext();
          else if (payload.action === 'prev') handleQueuePrev();
          else if (payload.action === 'shuffle') handleToggleQueueShuffle();
          else if (payload.action === 'repeat') handleCycleQueueRepeat();
          else if (payload.action === 'jump' && typeof payload.index === 'number') handleQueueJump(payload.index);
          else if (payload.action === 'remove' && typeof payload.index === 'number') handleQueueRemove(payload.index);
          else if (payload.action === 'clear') handleQueueClear();
        })
      : () => {};

    const cleanupRemotePlayPlaylist = !isStandaloneOverlay && window.soundboardAPI.onIpcCommand
      ? window.soundboardAPI.onIpcCommand(
          'remote-play-playlist',
          ({ playlistId, shuffle, startIndex }: { playlistId: string; shuffle?: boolean; startIndex?: number }) => {
            const pl = playlistsRef.current.find((p) => p.id === playlistId);
            if (pl) {
              playPlaylistQueue(pl, startIndex ?? 0, !!shuffle);
            }
          }
        )
      : () => {};

    const cleanupNaturalEnd = !isStandaloneOverlay
      ? audioEngine.onNaturalTrackEnd((endedSoundId) => {
          const q = activeQueueRef.current;
          if (!q || q.order.length === 0) return;
          const curTrack = q.order[q.currentIndex];
          if (!curTrack || curTrack.id !== endedSoundId) return;

          if (q.repeatMode === 'one') {
            startQueuedTrack(q.playlistId, curTrack, false);
            return;
          }

          let nextIdx = q.currentIndex + 1;
          if (nextIdx >= q.order.length) {
            if (q.repeatMode === 'all') {
              nextIdx = 0;
            } else {
              updateActiveQueue(null);
              return;
            }
          }
          const nextTrack = q.order[nextIdx];
          if (nextTrack) {
            updateActiveQueue({ ...q, currentIndex: nextIdx });
            startQueuedTrack(q.playlistId, nextTrack, false);
          } else {
            updateActiveQueue(null);
          }
        })
      : () => {};

    const cleanupBgDlProgress = !isStandaloneOverlay && window.soundboardAPI?.onYouTubeDownloadProgress
      ? window.soundboardAPI.onYouTubeDownloadProgress((payload) => {
          if (!payload?.url) return;
          setBgDownloads((prev) => {
            if (payload.stage === 'done' || payload.stage === 'error') {
              const next = { ...prev };
              delete next[payload.url];
              return next;
            }
            const existing = prev[payload.url];
            return {
              ...prev,
              [payload.url]: {
                url: payload.url,
                title: payload.title || existing?.title || 'Downloading song...',
                percent: payload.percent,
                stage: payload.stage,
              },
            };
          });
        })
      : () => {};

    const cleanupOpenAddModal = window.soundboardAPI.onIpcCommand
      ? window.soundboardAPI.onIpcCommand('open-add-sound-modal', () => {
          setIsYouTubeModalOpen(true);
        })
      : () => {};

    const cleanupRequestOverlaySync = window.soundboardAPI.onIpcCommand
      ? window.soundboardAPI.onIpcCommand('request-overlay-sync', () => {
          if (!isStandaloneOverlay && isDataLoadedRef.current) {
            const activeIds = audioEngine.getActiveSoundIds();
            const pausedIds = audioEngine.getPausedSoundIds();
            const progress = audioEngine.getAllPlaybackProgress();
            window.soundboardAPI?.sendIpcCommand?.('sync-active-sounds', activeIds);
            window.soundboardAPI?.sendIpcCommand?.('sync-paused-sounds', pausedIds);
            window.soundboardAPI?.sendIpcCommand?.('sync-progress-map', progress);
            if (soundsRef.current.length > 0) {
              window.soundboardAPI?.sendIpcCommand?.('sync-sounds-updated', soundsRef.current);
            }
            if (playlistsRef.current.length > 0) {
              window.soundboardAPI?.sendIpcCommand?.('sync-playlists-updated', playlistsRef.current);
            }
            window.soundboardAPI?.sendIpcCommand?.('sync-queue-state', activeQueueRef.current);
            window.soundboardAPI?.sendIpcCommand?.('sync-settings-changed', settingsRef.current);
          }
        })
      : () => {};

    const cleanupTriggerClip = window.soundboardAPI.onIpcCommand
      ? window.soundboardAPI.onIpcCommand('trigger-record-clip', () => {
          if (!isStandaloneOverlay) {
            handleStartRecordClip();
          }
        })
      : () => {};

    const cleanupTriggerVideoClip = window.soundboardAPI.onIpcCommand
      ? window.soundboardAPI.onIpcCommand('trigger-video-clip', () => {
          if (!isStandaloneOverlay) {
            handleTriggerVideoClip();
          }
        })
      : () => {};

    const cleanupVideoClipsSync = window.soundboardAPI.onIpcCommand
      ? window.soundboardAPI.onIpcCommand('video-clips-updated', (clips: VideoClipItem[]) => {
          setVideoClips(clips);
        })
      : () => {};

    const cleanupDeletedSync = window.soundboardAPI.onIpcCommand
      ? window.soundboardAPI.onIpcCommand('deleted-sounds-updated', (deleted: SoundItem[]) => {
          if (Array.isArray(deleted)) setDeletedSounds(deleted);
        })
      : () => {};

    const cleanupClipSavedSfx = window.soundboardAPI.onIpcCommand
      ? window.soundboardAPI.onIpcCommand('clip-saved-sfx', (kind: 'video' | 'audio') => {
          if (!isStandaloneOverlay) {
            audioEngine.playClipSavedSfx(kind === 'audio' ? 'audio' : 'video');
          }
        })
      : () => {};

    const handleNativeDrop = async (ev: Event) => {
      if (isStandaloneOverlay) return;
      const paths = (ev as CustomEvent<{ paths?: string[] }>).detail?.paths;
      if (Array.isArray(paths) && paths.length > 0 && window.soundboardAPI?.importAudioFilePaths) {
        const imported = await window.soundboardAPI.importAudioFilePaths(paths);
        handleImportAudioItems(imported);
      }
    };
    window.addEventListener('prism-native-files-dropped', handleNativeDrop);

    return () => {
      window.removeEventListener('prism-native-files-dropped', handleNativeDrop);
      cleanupClipSavedSfx();
      cleanupVideoClipsSync();
      cleanupDeletedSync();
      cleanupTriggerClip();
      cleanupTriggerVideoClip();
      cleanupHotkeys();
      cleanupPanic();
      cleanupPlaylistPanic();
      cleanupRepeatLast();
      cleanupOverlay();
      cleanupRecord();
      cleanupVideoClip();
      cleanupActiveSync();
      cleanupPausedSync();
      cleanupSettingsSync();
      cleanupProgressSync();
      cleanupSoundsSync();
      cleanupRemoteTrigger();
      cleanupRemoteStatus();
      cleanupLiveVolumeSync();
      cleanupLiveSpeedSync();
      cleanupLivePitchSync();
      cleanupLiveSeek();
      cleanupLiveSkip();
      cleanupLiveTogglePause();
      cleanupPlaylistsSync();
      cleanupQueueStateSync();
      cleanupLiveQueueAction();
      cleanupRemotePlayPlaylist();
      cleanupNaturalEnd();
      cleanupBgDlProgress();
      cleanupOpenAddModal();
      cleanupRequestOverlaySync();
    };
  }, [isStandaloneOverlay]);

  // Inline Hotkey Recorder Listener (Changes 'Add shortcut' to 'Listening...')
  useEffect(() => {
    if (!listeningSoundId) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();

      // Cancel on Escape or Delete/Backspace to clear
      if (e.key === 'Escape') {
        setListeningSoundId(null);
        return;
      }

      if (e.key === 'Backspace' || e.key === 'Delete') {
        const target = soundsRef.current.find((s) => s.id === listeningSoundId);
        if (target) {
          handleUpdateSound({
            ...target,
            hotkey: '',
          });
        }
        setListeningSoundId(null);
        return;
      }

      // Ignore lone modifier keys
      if (['Control', 'Alt', 'Shift', 'Meta'].includes(e.key)) {
        return;
      }

      const parts: string[] = [];
      if (e.ctrlKey) parts.push('Ctrl');
      if (e.altKey) parts.push('Alt');
      if (e.shiftKey) parts.push('Shift');

      let key = e.key;
      if (e.code.startsWith('Numpad')) {
        const num = e.code.replace('Numpad', '');
        if (num === 'Multiply') key = 'NumMult';
        else if (num === 'Add') key = 'NumAdd';
        else if (num === 'Subtract') key = 'NumSub';
        else if (num === 'Decimal') key = 'NumDec';
        else if (num === 'Divide') key = 'NumDiv';
        else key = `Num ${num}`;
      } else if (key === 'Escape') {
        key = 'Escape';
      } else if (key === ' ') {
        key = 'Space';
      } else if (key.length === 1) {
        key = key.toUpperCase();
      }

      parts.push(key);
      const combo = parts.join('+');

      const target = soundsRef.current.find((s) => s.id === listeningSoundId);
      if (target) {
        handleUpdateSound({
          ...target,
          hotkey: combo,
        });
      }

      setListeningSoundId(null);
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [listeningSoundId]);

  // Window-level keydown listener for Stop All shortcut (web fallback only; in Electron, GlobalKeyHook handles it once per press)
  useEffect(() => {
    if (window.soundboardAPI || isStandaloneOverlay) return;
    const handleWindowKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) return;
      // Do not trigger if user is actively typing in text inputs or textareas
      const activeEl = document.activeElement;
      if (
        activeEl &&
        (activeEl.tagName === 'INPUT' ||
          activeEl.tagName === 'TEXTAREA' ||
          (activeEl as HTMLElement).isContentEditable)
      ) {
        return;
      }

      if (listeningSoundId) return;

      const panic = (settings.panicHotkey || 'Escape').trim().toLowerCase();
      const pressedKey = e.key.trim().toLowerCase();
      const pressedCode = e.code.trim().toLowerCase();

      const isMatch =
        pressedKey === panic ||
        pressedCode === panic ||
        (panic === 'esc' && pressedKey === 'escape') ||
        (panic === 'escape' && pressedKey === 'escape') ||
        (pressedKey === 'escape' && !settings.panicHotkey);

      if (isMatch) {
        e.preventDefault();
        e.stopPropagation();
        handleStopAll();
      }
    };

    window.addEventListener('keydown', handleWindowKeyDown, true);
    return () => window.removeEventListener('keydown', handleWindowKeyDown, true);
  }, [settings.panicHotkey, listeningSoundId]);

  // Sync sounds state with debounced persistence to eliminate UI stutter
  const soundsDebounceTimerRef = useRef<any>(null);
  const pendingSoundsToPersistRef = useRef<SoundItem[] | null>(null);

  const updateAndSaveSounds = (updated: SoundItem[], immediate = false) => {
    soundsRef.current = updated;
    setSounds(updated);
    pendingSoundsToPersistRef.current = updated;

    // Immediately broadcast to overlay and other windows with 0ms delay
    if (window.soundboardAPI?.sendIpcCommand) {
      window.soundboardAPI.sendIpcCommand('sync-sounds-updated', updated);
    }

    if (immediate) {
      if (soundsDebounceTimerRef.current) {
        clearTimeout(soundsDebounceTimerRef.current);
        soundsDebounceTimerRef.current = null;
      }
      if (window.soundboardAPI) {
        window.soundboardAPI.saveSounds(updated);
      }
      return;
    }

    if (soundsDebounceTimerRef.current) {
      clearTimeout(soundsDebounceTimerRef.current);
    }
    soundsDebounceTimerRef.current = setTimeout(() => {
      soundsDebounceTimerRef.current = null;
      const toSave = pendingSoundsToPersistRef.current;
      if (toSave && window.soundboardAPI) {
        window.soundboardAPI.saveSounds(toSave);
      }
    }, 250);
  };

  const selectedSound = useMemo(() => {
    return sounds.find((s) => s.id === selectedSoundId) || null;
  }, [sounds, selectedSoundId]);

  // Handle single sound update
  const handleUpdateSound = (updatedItem: SoundItem) => {
    const currentSounds = soundsRef.current;
    const newSounds = currentSounds.map((s) => (s.id === updatedItem.id ? updatedItem : s));
    updateAndSaveSounds(newSounds);

    // If hotkey was changed, update OS registry
    const old = currentSounds.find((s) => s.id === updatedItem.id);
    if (old && old.hotkey !== updatedItem.hotkey && window.soundboardAPI) {
      if (old.hotkey) window.soundboardAPI.unregisterGlobalHotkey(old.hotkey);
      if (updatedItem.hotkey) window.soundboardAPI.registerGlobalHotkey(updatedItem.hotkey, updatedItem.id);
    }
  };

  // Play a sound
  const lastPlayedSoundIdRef = useRef<string | null>(null);

  const triggerSoundWithActor = (sound: SoundItem, actor?: PlaybackActor, recordDesktop = true) => {
    setSelectedSoundId(sound.id);
    lastPlayedSoundIdRef.current = sound.id;
    const effectiveActor: ActivePlaybackEntry = {
      soundId: sound.id,
      soundTitle: sound.title,
      actorId: actor?.id || 'host-pc',
      actorName: actor?.name || 'Host (PC)',
      initials: actor?.initials || 'PC',
      color: actor?.color || settingsRef.current?.accentColor || '#38bdf8',
      role: actor?.role || 'owner',
      startedAt: Date.now(),
    };
    pendingActorsRef.current = {
      ...pendingActorsRef.current,
      [sound.id]: effectiveActor,
    };
    activeActorsRef.current = {
      ...activeActorsRef.current,
      [sound.id]: effectiveActor,
    };
    if (recordDesktop && window.soundboardAPI?.sendIpcCommand) {
      window.soundboardAPI.sendIpcCommand('record-desktop-activity', {
        type: 'play',
        action: 'Played sound',
        detail: sound.title,
        soundId: sound.id,
      });
    }
    audioEngine.triggerSound(sound, soundsRef.current);
  };

  const handlePlaySound = (sound: SoundItem) => {
    triggerSoundWithActor(sound, undefined, true);
  };

  const triggerStopAllFeedback = () => {
    setStopAllFlash(true);
    if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
    flashTimerRef.current = setTimeout(() => {
      setStopAllFlash(false);
    }, 450);
  };

  const handleStopPlaylistOnly = () => {
    const q = activeQueueRef.current;
    const curTrackId = q?.order?.[q.currentIndex]?.id;
    if (curTrackId) {
      audioEngine.stopSound(curTrackId);
    }
    updateActiveQueue(null);
  };

  // Stop all sounds (optionally keeping active playlist music playing if enabled in Settings)
  const handleStopAll = (skipRemoteLog: unknown = false) => {
    triggerStopAllFeedback();
    const keepPlaylist = !!settingsRef.current?.keepPlaylistOnPanic;
    const curQueue = activeQueueRef.current;
    const curTrackId = curQueue?.order?.[curQueue.currentIndex]?.id;
    const preservePlaylistTrack = !!(
      keepPlaylist &&
      curTrackId &&
      audioEngine.getActiveSoundIds().includes(curTrackId)
    );

    if (preservePlaylistTrack && curTrackId) {
      audioEngine.stopAll(new Set([curTrackId]));
      setActiveSoundIds([curTrackId]);
      const keptActor = activeActorsRef.current[curTrackId];
      const nextPlaybacks = keptActor ? [keptActor] : [];
      setActivePlaybacks(nextPlaybacks);
      activeActorsRef.current = keptActor ? { [curTrackId]: keptActor } : {};
      pendingActorsRef.current = {};
      if (window.soundboardAPI?.sendIpcCommand) {
        window.soundboardAPI.sendIpcCommand('sync-active-playbacks', nextPlaybacks);
        if (skipRemoteLog !== true) {
          window.soundboardAPI.sendIpcCommand('record-desktop-activity', {
            type: 'stop',
            action: 'Stopped soundboard sounds (kept playlist)',
          });
        }
      }
      return;
    }

    audioEngine.stopAll();
    updateActiveQueue(null);
    setActiveSoundIds([]);
    setActivePlaybacks([]);
    activeActorsRef.current = {};
    pendingActorsRef.current = {};
    if (window.soundboardAPI?.sendIpcCommand) {
      window.soundboardAPI.sendIpcCommand('sync-active-playbacks', []);
      if (skipRemoteLog !== true) {
        window.soundboardAPI.sendIpcCommand('record-desktop-activity', {
          type: 'stop',
          action: 'Stopped all sounds',
        });
      }
    }
  };

  // Playlist persistence & music queue helpers
  const persistPlaylists = (nextLists: PlaylistItem[]) => {
    setPlaylists(nextLists);
    playlistsRef.current = nextLists;
    window.soundboardAPI?.savePlaylists?.(nextLists).catch(() => {});
  };

  const updateActiveQueue = (next: PlaylistQueueState | null) => {
    setActiveQueue(next);
    activeQueueRef.current = next;
    if (!isStandaloneOverlay) {
      window.soundboardAPI?.sendIpcCommand?.('sync-queue-state', next);
    }
  };

  const playlistTrackToSoundItem = (track: PlaylistTrack, playlistId?: string): SoundItem => {
    const pl = playlistId ? playlistsRef.current.find((p) => p.id === playlistId) : null;
    const plVol = pl?.volume ?? 100;
    const trVol = track.volume ?? 100;
    const effectiveVol = Math.max(0, Math.min(200, Math.round((trVol * plVol) / 100)));
    return {
      id: track.id,
      title: track.title,
      author: track.author || 'Playlist',
      source: 'youtube',
      audioPath: track.audioPath,
      audioData: track.audioData || '',
      thumbnail: track.thumbnail || '',
      duration: track.duration || 0,
      hotkey: '',
      volume: effectiveVol,
      reproductionMode: 'stop',
      reproductionOptions: {
        stopOtherSounds: true,
        muteOtherSounds: false,
        muteVoice: false,
        loop: false,
      },
      playCount: 0,
      isFavorite: false,
      dateAdded: track.dateAdded || Date.now(),
    };
  };

  const startQueuedTrack = (playlistId: string, track: PlaylistTrack, useCrossfade = true) => {
    const pl = playlistsRef.current.find((p) => p.id === playlistId);
    const activeIds = audioEngine.getActiveSoundIds();
    const isSameTrack = activeIds.includes(track.id);
    const fadeSec = useCrossfade && !isSameTrack ? pl?.crossfadeSeconds ?? 1.5 : 0;
    if (fadeSec > 0 && activeIds.length > 0) {
      audioEngine.fadeOutAll(Math.round(fadeSec * 1000));
    } else {
      audioEngine.stopAll();
    }
    audioEngine.triggerSound(playlistTrackToSoundItem(track, playlistId), soundsRef.current);
  };

  const handleCreatePlaylist = (name: string, coverImage?: string) => {
    const now = Date.now();
    const created: PlaylistItem = {
      id: `pl_${now}_${Math.random().toString(36).slice(2, 7)}`,
      name: name.trim().slice(0, 64),
      tracks: [],
      volume: 100,
      crossfadeSeconds: 1.5,
      ...(coverImage ? { coverImage } : {}),
      createdAt: now,
      updatedAt: now,
    };
    persistPlaylists([created, ...playlistsRef.current]);
    return created;
  };

  const handleDuplicatePlaylist = (pl: PlaylistItem) => {
    const now = Date.now();
    const copy: PlaylistItem = {
      ...pl,
      id: `pl_${now}_${Math.random().toString(36).slice(2, 7)}`,
      name: `${pl.name} (Copy)`,
      tracks: (pl.tracks || []).map((t, i) => ({
        ...t,
        id: `plt_${now}_${i}_${Math.random().toString(36).slice(2, 5)}`,
      })),
      createdAt: now,
      updatedAt: now,
    };
    persistPlaylists([copy, ...playlistsRef.current]);
  };

  const handleCancelDownload = (url: string) => {
    cancelledDownloadUrlsRef.current.add(url);
    window.soundboardAPI?.cancelYouTubeDownload?.(url).catch(() => {});
    setBgDownloads((prev) => {
      const next = { ...prev };
      delete next[url];
      return next;
    });
  };

  const handleCancelAllDownloads = () => {
    bulkImportCancelGenRef.current += 1;
    setQueuedImportCount(0);
    Object.keys(bgDownloads).forEach((u) => cancelledDownloadUrlsRef.current.add(u));
    window.soundboardAPI?.cancelYouTubeDownload?.().catch(() => {});
    setBgDownloads({});
  };

  const handleImportYouTubePlaylist = (
    entries: YouTubeSearchResult[],
    playlistName: string,
    targetPlaylistId?: string,
    coverImage?: string
  ) => {
    if (!entries || entries.length === 0) return;
    let plId = targetPlaylistId;
    let resolvedPlName = playlistName || 'Playlist';
    if (!plId) {
      const created = handleCreatePlaylist(resolvedPlName, coverImage);
      plId = created.id;
      resolvedPlName = created.name;
    } else {
      const existingPl = playlistsRef.current.find((p) => p.id === plId);
      if (existingPl) resolvedPlName = existingPl.name;
    }

    const gen = bulkImportCancelGenRef.current;
    entries.forEach((e) => cancelledDownloadUrlsRef.current.delete(e.url));
    setQueuedImportCount((prev) => prev + entries.length);
    setImportSummary(null);

    // Download selected tracks with a 2-worker concurrent pool (avoids YouTube rate-limit empty data blocks)
    const CONCURRENCY = 2;
    let cursor = 0;
    let downloadedCount = 0;
    let cancelledCount = 0;
    const failedTracks: Array<{ title: string; reason: string }> = [];

    const runWorker = async () => {
      while (true) {
        if (bulkImportCancelGenRef.current !== gen) {
          break;
        }
        const idx = cursor;
        if (idx >= entries.length) break;
        cursor += 1;
        const entry = entries[idx];

        if (cancelledDownloadUrlsRef.current.has(entry.url)) {
          cancelledCount += 1;
          setQueuedImportCount((prev) => Math.max(0, prev - 1));
          continue;
        }
        try {
          const dl = await window.soundboardAPI!.downloadYouTubeAudio(
            entry.url,
            entry.title,
            true,
            resolvedPlName
          );
          if (bulkImportCancelGenRef.current !== gen || cancelledDownloadUrlsRef.current.has(entry.url)) {
            cancelledCount += 1;
            continue;
          }
          const newTrack: PlaylistTrack = {
            id: `plt_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
            title: dl.title,
            author: dl.author,
            audioPath: dl.filePath,
            audioData: '',
            thumbnail: dl.thumbnail || entry.thumbnail,
            duration: dl.duration || entry.durationSec || 0,
            volume: 100,
            dateAdded: Date.now(),
          };
          const latest = playlistsRef.current.find((p) => p.id === plId);
          if (!latest) break;
          setPlaylists((prev) => {
            const next = prev.map((p) =>
              p.id === plId
                ? { ...p, tracks: [...(p.tracks || []), newTrack], updatedAt: Date.now() }
                : p
            );
            playlistsRef.current = next;
            window.soundboardAPI?.savePlaylists?.(next).catch(() => {});
            return next;
          });
          downloadedCount += 1;
        } catch (err: any) {
          const rawMsg = String(err?.message || err || 'Download failed')
            .replace(/^Error invoking remote method '[^']+':\s*(Error:\s*)?/i, '')
            .trim();
          if (/cancel/i.test(rawMsg)) {
            cancelledCount += 1;
          } else {
            failedTracks.push({ title: entry.title || entry.url, reason: rawMsg || 'Unavailable' });
          }
          console.warn('Skipped track during playlist import:', entry.title, err);
        } finally {
          setQueuedImportCount((prev) => Math.max(0, prev - 1));
        }
      }
    };

    const workerCount = Math.min(CONCURRENCY, entries.length);
    Promise.all(Array.from({ length: workerCount }, () => runWorker())).then(() => {
      let unstarted = 0;
      if (bulkImportCancelGenRef.current !== gen) {
        unstarted = Math.max(0, entries.length - cursor);
        if (unstarted > 0) {
          setQueuedImportCount((prev) => Math.max(0, prev - unstarted));
        }
      }
      setImportSummary({
        playlistId: plId!,
        playlistName: resolvedPlName,
        total: entries.length,
        downloaded: downloadedCount,
        failed: failedTracks,
        cancelled: cancelledCount + unstarted,
      });
    });
  };

  const handleUpdatePlaylist = (updated: PlaylistItem) => {
    persistPlaylists(playlistsRef.current.map((p) => (p.id === updated.id ? updated : p)));
    // Live-update volume of currently playing track if it belongs to this playlist
    const q = activeQueueRef.current;
    if (q && q.playlistId === updated.id) {
      const cur = q.order[q.currentIndex];
      const freshTrack = (updated.tracks || []).find((t) => t.id === cur?.id);
      if (freshTrack) {
        const eff = Math.max(0, Math.min(200, Math.round(((freshTrack.volume ?? 100) * (updated.volume ?? 100)) / 100)));
        audioEngine.setSoundVolume(freshTrack.id, eff);
      }
    }
  };

  const handleDeletePlaylist = (playlistId: string) => {
    persistPlaylists(playlistsRef.current.filter((p) => p.id !== playlistId));
    if (activeQueueRef.current?.playlistId === playlistId) {
      updateActiveQueue(null);
    }
  };

  const shuffleArray = <T,>(arr: T[]): T[] => {
    const copy = [...arr];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  };

  const resolvePlaylistTracks = (pl: PlaylistItem): PlaylistTrack[] => {
    if (Array.isArray(pl.tracks) && pl.tracks.length > 0) return pl.tracks;
    // Legacy soundIds fallback
    if (Array.isArray(pl.soundIds) && pl.soundIds.length > 0) {
      return pl.soundIds
        .map((id) => soundsRef.current.find((s) => s.id === id))
        .filter((s): s is SoundItem => !!s)
        .map((s) => ({
          id: s.id,
          title: s.title,
          author: s.author,
          audioPath: s.audioPath,
          audioData: s.audioData,
          thumbnail: s.thumbnail,
          duration: s.duration || 0,
          dateAdded: s.dateAdded || Date.now(),
        }));
    }
    return [];
  };

  const playPlaylistQueue = (pl: PlaylistItem, startIndex = 0, shuffle = false) => {
    const tracks = resolvePlaylistTracks(pl);
    if (tracks.length === 0) return;

    let order = [...tracks];
    let idx = Math.max(0, Math.min(order.length - 1, startIndex));
    if (shuffle) {
      order = shuffleArray(order);
      idx = 0;
    }

    const nextQueue: PlaylistQueueState = {
      playlistId: pl.id,
      playlistName: pl.name,
      order,
      currentIndex: idx,
      isShuffle: shuffle,
      repeatMode: activeQueueRef.current?.repeatMode || 'all',
    };
    updateActiveQueue(nextQueue);

    const track = order[idx];
    if (track) {
      startQueuedTrack(pl.id, track, false);
    }
  };

  const handleQueueNext = () => {
    const q = activeQueueRef.current;
    if (!q || q.order.length === 0) return;
    let nextIdx = q.currentIndex + 1;
    if (nextIdx >= q.order.length) nextIdx = q.repeatMode === 'off' ? q.order.length - 1 : 0;
    const track = q.order[nextIdx];
    if (!track) return;
    updateActiveQueue({ ...q, currentIndex: nextIdx });
    startQueuedTrack(q.playlistId, track, true);
  };

  const handleQueuePrev = () => {
    const q = activeQueueRef.current;
    if (!q || q.order.length === 0) return;
    let prevIdx = q.currentIndex - 1;
    if (prevIdx < 0) prevIdx = q.repeatMode === 'off' ? 0 : q.order.length - 1;
    const track = q.order[prevIdx];
    if (!track) return;
    updateActiveQueue({ ...q, currentIndex: prevIdx });
    startQueuedTrack(q.playlistId, track, true);
  };

  const handleQueueJump = (index: number) => {
    const q = activeQueueRef.current;
    if (!q || index < 0 || index >= q.order.length) return;
    const track = q.order[index];
    if (!track) return;
    updateActiveQueue({ ...q, currentIndex: index });
    startQueuedTrack(q.playlistId, track, true);
  };

  const handleQueueRemove = (index: number) => {
    const q = activeQueueRef.current;
    if (!q || index < 0 || index >= q.order.length || index === q.currentIndex) return;
    const nextOrder = q.order.filter((_, i) => i !== index);
    const nextIdx = index < q.currentIndex ? q.currentIndex - 1 : q.currentIndex;
    updateActiveQueue({ ...q, order: nextOrder, currentIndex: nextIdx });
  };

  const handleQueueClear = () => {
    audioEngine.stopAll();
    updateActiveQueue(null);
  };

  const handleToggleQueueShuffle = () => {
    const q = activeQueueRef.current;
    if (!q) return;
    const currentTrack = q.order[q.currentIndex];
    if (!currentTrack) return;
    const nextShuffle = !q.isShuffle;
    if (nextShuffle) {
      const rest = shuffleArray(q.order.filter((t) => t.id !== currentTrack.id));
      updateActiveQueue({ ...q, isShuffle: true, order: [currentTrack, ...rest], currentIndex: 0 });
    } else {
      const pl = playlistsRef.current.find((p) => p.id === q.playlistId);
      const base = pl ? resolvePlaylistTracks(pl) : q.order;
      const newIdx = Math.max(0, base.findIndex((t) => t.id === currentTrack.id));
      updateActiveQueue({ ...q, isShuffle: false, order: base, currentIndex: newIdx });
    }
  };

  const handleCycleQueueRepeat = () => {
    const q = activeQueueRef.current;
    if (!q) return;
    const nextMode = q.repeatMode === 'off' ? 'all' : q.repeatMode === 'all' ? 'one' : 'off';
    updateActiveQueue({ ...q, repeatMode: nextMode });
  };

  // Handle YouTube Download (reuses prefetched preview audio if already downloaded)
  const handleYouTubeDownload = async (
    item: YouTubeSearchResult,
    openTrimmer = false,
    prefetched?: DownloadedYouTubeAudio
  ) => {
    if (!window.soundboardAPI) return;

    try {
      const downloaded =
        prefetched || (await window.soundboardAPI.downloadYouTubeAudio(item.url, item.title));
      const newSound: SoundItem = {
        id: `sound_${Date.now()}_${Math.random().toString(36).substring(7)}`,
        title: downloaded.title,
        author: downloaded.author,
        source: 'youtube',
        audioPath: downloaded.filePath,
        audioData: '',
        thumbnail: downloaded.thumbnail || item.thumbnail,
        duration: downloaded.duration || item.durationSec || 0,
        hotkey: '',
        volume: 100,
        reproductionMode: 'stop',
        reproductionOptions: {
          stopOtherSounds: true,
          muteOtherSounds: false,
          muteVoice: false,
          loop: false,
        },
        playCount: 0,
        isFavorite: false,
        dateAdded: Date.now(),
      };

      // Always read latest sounds from ref to prevent concurrent downloads overwriting each other
      const currentSounds = soundsRef.current;
      const updatedList = [newSound, ...currentSounds];
      updateAndSaveSounds(updatedList);
      setSelectedSoundId(newSound.id);

      if (openTrimmer) {
        setIsYouTubeModalOpen(false);
        setIsTrimmerModalOpen(true);
      }
    } catch (err) {
      console.error('Download failed:', err);
      throw err;
    }
  };

  // Instant Replay Clip of the Last N Seconds (uses refs so global hotkeys never read stale duration/state)
  const handleStartRecordClip = async () => {
    if (isRecordingClipRef.current) return;
    const duration = settingsRef.current?.recordDuration || 5;
    isRecordingClipRef.current = true;
    setIsRecordingClip(true);
    window.soundboardAPI?.sendIpcCommand?.('sync-recording-clip', true);

    try {
      const now = new Date();
      const title = `Clip · ${now.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })} · ${now.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`;
      let saved: { filePath: string; audioData: string; duration: number; title: string } | null = null;

      // Primary: Native WASAPI dual-stream ring buffer (100% mic + screen, zero WebRTC overhead)
      if (window.soundboardAPI?.replaySaveAudioClip) {
        const nativeRes = await window.soundboardAPI.replaySaveAudioClip({
          durationSeconds: duration,
          title,
        });
        if (nativeRes?.success && nativeRes.filePath) {
          saved = {
            filePath: nativeRes.filePath,
            audioData: nativeRes.audioData || '',
            duration: nativeRes.duration || duration,
            title: nativeRes.title || title,
          };
        }
      }

      // Fallback: Renderer Web Audio rolling buffer
      if (!saved && window.soundboardAPI?.saveRecordedAudio) {
        const clip = await audioEngine.clipLastSeconds(duration);
        saved = await window.soundboardAPI.saveRecordedAudio({
          base64: clip.base64,
          duration: clip.duration,
          title,
        });
      }

      isRecordingClipRef.current = false;
      setIsRecordingClip(false);
      window.soundboardAPI?.sendIpcCommand?.('sync-recording-clip', false);

      if (saved) {
        const newSound: SoundItem = {
          id: `sound_${Date.now()}_${Math.random().toString(36).substring(7)}`,
          title: saved.title,
          author: 'Clipped Moment',
          source: 'clip',
          audioPath: saved.filePath,
          audioData: saved.audioData,
          thumbnail: '',
          duration: saved.duration,
          hotkey: '',
          volume: 100,
          reproductionMode: 'stop',
          reproductionOptions: {
            stopOtherSounds: false,
            muteOtherSounds: false,
            muteVoice: false,
            loop: false,
          },
          playCount: 0,
          isFavorite: false,
          dateAdded: Date.now(),
        };

        const currentSounds = soundsRef.current;
        const updatedList = [newSound, ...currentSounds];
        updateAndSaveSounds(updatedList);
        setSelectedSoundId(newSound.id);
      }
    } catch (err) {
      isRecordingClipRef.current = false;
      setIsRecordingClip(false);
      window.soundboardAPI?.sendIpcCommand?.('sync-recording-clip', false);
      console.error('Clip last seconds failed:', err);
    }
  };

  // Instant Screen/Game Video Clip Trigger (uses ref so global hotkeys always get latest duration)
  const handleTriggerVideoClip = async (): Promise<boolean> => {
    try {
      const dur = settingsRef.current?.videoClipDuration || 30;
      videoClipper.setDuration(dur);
      const res = await videoClipper.clipLastSeconds();
      if (res.success && res.clip) {
        const savedClip = res.clip;
        setVideoClips((prev) => [savedClip, ...prev.filter((c) => c.id !== savedClip.id)]);
        setActiveView('clips');
        return true;
      }
      return false;
    } catch (err) {
      console.error('Trigger video clip failed:', err);
      return false;
    }
  };

  // Duplicate sound
  const handleDuplicateSound = (soundToDuplicate: SoundItem) => {
    const duplicated: SoundItem = {
      ...soundToDuplicate,
      id: `sound_${Date.now()}_${Math.random().toString(36).substring(7)}`,
      title: `${soundToDuplicate.title} (Copy)`,
      hotkey: '', // Clear hotkey to avoid duplicate key conflicts
      playCount: 0,
      dateAdded: Date.now(),
    };
    const updated = [duplicated, ...soundsRef.current];
    updateAndSaveSounds(updated);
    setSelectedSoundId(duplicated.id);
  };

  // Import local audio files or process dropped file paths
  const handleImportAudioItems = (imported: Array<{ name: string; filePath: string; audioData: string; duration: number }>) => {
    if (!imported || imported.length === 0) return;
    const newItems: SoundItem[] = imported.map((imp) => ({
      id: `sound_${Date.now()}_${Math.random().toString(36).substring(7)}`,
      title: imp.name,
      author: 'Local File',
      source: 'local',
      audioPath: imp.filePath,
      audioData: imp.audioData,
      thumbnail: '',
      duration: imp.duration || 0,
      hotkey: '',
      volume: 100,
      reproductionMode: 'stop',
      reproductionOptions: {
        stopOtherSounds: true,
        muteOtherSounds: false,
        muteVoice: false,
        loop: false,
      },
      playCount: 0,
      isFavorite: false,
      dateAdded: Date.now(),
    }));

    const merged = [...newItems, ...soundsRef.current];
    updateAndSaveSounds(merged);
    if (newItems.length > 0) {
      setSelectedSoundId(newItems[0].id);
    }
  };

  const handleImportLocalFiles = async () => {
    if (!window.soundboardAPI) return;
    const imported = await window.soundboardAPI.selectAudioFiles();
    handleImportAudioItems(imported);
  };

  // Delete sound: Moves to deleted folder where it can be restored
  const handleConfirmDelete = async () => {
    if (!selectedSound) return;
    const targetSound = selectedSound;

    // Unregister hotkey
    if (targetSound.hotkey && window.soundboardAPI) {
      window.soundboardAPI.unregisterGlobalHotkey(targetSound.hotkey);
    }

    // Call API to move physical file to deleted folder and record in deleted_sounds.json
    if (window.soundboardAPI?.moveToDeleted) {
      const archived = await window.soundboardAPI.moveToDeleted(targetSound);
      if (archived && typeof archived === 'object') {
        setDeletedSounds((prev) => [archived, ...prev.filter((s) => s.id !== targetSound.id)]);
      }
    } else {
      setDeletedSounds((prev) => [{ ...targetSound, deletedAt: Date.now() }, ...prev]);
    }

    const filtered = sounds.filter((s) => s.id !== targetSound.id);
    updateAndSaveSounds(filtered);
    setSelectedSoundId(filtered.length > 0 ? filtered[0].id : null);
    setIsDeleteModalOpen(false);
  };

  // Clear all sounds with archiving
  const handleClearAllSounds = async () => {
    // Unregister all hotkeys
    if (window.soundboardAPI?.unregisterAllHotkeys) {
      window.soundboardAPI.unregisterAllHotkeys();
    }

    // Move sounds to deleted archive
    for (const s of sounds) {
      if (window.soundboardAPI?.moveToDeleted) {
        await window.soundboardAPI.moveToDeleted(s).catch(() => {});
      }
    }

    // Refresh deleted archive count
    if (window.soundboardAPI?.loadDeletedSounds) {
      const updatedDeleted = await window.soundboardAPI.loadDeletedSounds().catch(() => []);
      if (updatedDeleted) setDeletedSounds(updatedDeleted);
    }

    // Clear active sounds
    updateAndSaveSounds([], true);
    setSelectedSoundId(null);
  };

  // Restore sound from deleted folder
  const handleRestoreSound = async (soundId: string) => {
    if (window.soundboardAPI?.restoreDeletedSound) {
      const restored = await window.soundboardAPI.restoreDeletedSound(soundId);
      if (restored) {
        setDeletedSounds((prev) => prev.filter((s) => s.id !== soundId));
        setSounds((prev) => [restored, ...prev.filter((s) => s.id !== soundId)]);
        if (restored.hotkey) {
          window.soundboardAPI.registerGlobalHotkey(restored.hotkey, restored.id);
        }
        setSelectedSoundId(restored.id);
      }
    } else {
      const target = deletedSounds.find((s) => s.id === soundId);
      if (target) {
        const restored = { ...target };
        delete restored.deletedAt;
        setDeletedSounds((prev) => prev.filter((s) => s.id !== soundId));
        const updated = [restored, ...sounds.filter((s) => s.id !== soundId)];
        updateAndSaveSounds(updated);
        setSelectedSoundId(restored.id);
      }
    }
  };

  // Permanently delete sound from deleted tab
  const handlePermanentlyDelete = async (soundId: string) => {
    if (window.soundboardAPI?.permanentlyDeleteSound) {
      await window.soundboardAPI.permanentlyDeleteSound(soundId);
    }
    setDeletedSounds((prev) => prev.filter((s) => s.id !== soundId));
  };

  // Trimmer Save (Non-destructive)
  const handleSaveTrim = (soundId: string, trimStart: number, trimEnd: number) => {
    const target = sounds.find((s) => s.id === soundId);
    if (target) {
      handleUpdateSound({
        ...target,
        trimStart,
        trimEnd,
        duration: Math.max(0.1, trimEnd - trimStart),
      });
    }
  };

  // Trimmer Save as New Sound
  const handleSaveAsNewTrim = (soundId: string, trimStart: number, trimEnd: number) => {
    const target = sounds.find((s) => s.id === soundId);
    if (!target) return;
    const newSound: SoundItem = {
      ...target,
      id: `sound_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`,
      title: `${target.title} (Trimmed)`,
      trimStart,
      trimEnd,
      duration: Math.max(0.1, trimEnd - trimStart),
      hotkey: '', // Avoid hotkey collision with original
      dateAdded: Date.now(),
      playCount: 0,
    };
    updateAndSaveSounds([newSound, ...soundsRef.current]);
    setSelectedSoundId(newSound.id);
  };

  // Settings Save with debounced persistence to avoid slider lag
  const settingsDebounceTimerRef = useRef<any>(null);
  const pendingSettingsToPersistRef = useRef<AudioSettings | null>(null);

  const handleSaveSettings = (newSettings: AudioSettings, immediate = false) => {
    setSettings(newSettings);
    (window as any).__prismSettings = newSettings;
    audioEngine.updateSettings(newSettings);
    if (newSettings.videoClipDuration) {
      videoClipper.setDuration(newSettings.videoClipDuration);
    }
    pendingSettingsToPersistRef.current = newSettings;

    if (immediate) {
      if (settingsDebounceTimerRef.current) {
        clearTimeout(settingsDebounceTimerRef.current);
        settingsDebounceTimerRef.current = null;
      }
      if (window.soundboardAPI) {
        window.soundboardAPI.saveSettings(newSettings);
        if (window.soundboardAPI.sendIpcCommand) {
          window.soundboardAPI.sendIpcCommand('sync-settings-changed', newSettings);
        }
      }
      return;
    }

    if (settingsDebounceTimerRef.current) {
      clearTimeout(settingsDebounceTimerRef.current);
    }
    settingsDebounceTimerRef.current = setTimeout(() => {
      settingsDebounceTimerRef.current = null;
      const toSave = pendingSettingsToPersistRef.current;
      if (toSave && window.soundboardAPI) {
        window.soundboardAPI.saveSettings(toSave);
        if (window.soundboardAPI.sendIpcCommand) {
          window.soundboardAPI.sendIpcCommand('sync-settings-changed', toSave);
        }
      }
    }, 200);
  };

  // Toggle Hear Myself
  const handleToggleHearMyself = () => {
    const updated = { ...settings, hearMyself: !settings.hearMyself };
    handleSaveSettings(updated);
  };

  // Toggle Mic Pass-Through
  const handleToggleMicPassThrough = () => {
    const updated = { ...settings, isMicPassThroughEnabled: !settings.isMicPassThroughEnabled };
    handleSaveSettings(updated);
  };

  // Helper to check if a sound came from YouTube
  const isYouTubeSound = (s: SoundItem) => {
    if (s.source === 'youtube') return true;
    if (s.author && (s.author.toLowerCase().includes('youtube') || s.author.toLowerCase().includes('yt'))) return true;
    if (s.thumbnail && (s.thumbnail.includes('ytimg') || s.thumbnail.includes('youtube') || s.thumbnail.includes('ggpht'))) return true;
    return false;
  };

  // Filtered and Sorted sounds
  const filteredSounds = useMemo(() => {
    let result = sounds.filter((s) => {
      const matchSearch =
        s.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
        s.author.toLowerCase().includes(searchQuery.toLowerCase());
      
      let matchFilter = true;
      if (activeFilter === 'favorites') {
        matchFilter = !!s.isFavorite;
      } else if (activeFilter === 'clips') {
        matchFilter = s.source === 'clip' || s.title.toLowerCase().startsWith('clipped');
      } else if (activeFilter === 'youtube') {
        matchFilter = isYouTubeSound(s);
      } else if (activeFilter === 'audio') {
        const isClip = s.source === 'clip' || s.title.toLowerCase().startsWith('clipped');
        matchFilter = s.source === 'local' || (!isClip && !isYouTubeSound(s));
      }

      return matchSearch && matchFilter;
    });

    // Apply Sorting
    return [...result].sort((a, b) => {
      switch (sortBy) {
        case 'newest':
          return (b.dateAdded || 0) - (a.dateAdded || 0);
        case 'oldest':
          return (a.dateAdded || 0) - (b.dateAdded || 0);
        case 'alphabetical':
          return a.title.localeCompare(b.title, undefined, { numeric: true, sensitivity: 'base' });
        case 'most_played':
          return (b.playCount || 0) - (a.playCount || 0);
        case 'duration':
          return (b.duration || 0) - (a.duration || 0);
        default:
          return 0;
      }
    });
  }, [sounds, searchQuery, activeFilter, sortBy]);

  // Filtered and Sorted game video clips
  const filteredClips = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const result = videoClips.filter((c) => {
      const matchSearch =
        !q ||
        c.title.toLowerCase().includes(q) ||
        (c.game && c.game.toLowerCase().includes(q));
      const matchFilter = activeFilter === 'favorites' ? !!c.isFavorite : true;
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
        case 'duration':
          return (b.duration || 0) - (a.duration || 0);
        default:
          return (b.dateAdded || 0) - (a.dateAdded || 0);
      }
    });
  }, [videoClips, searchQuery, activeFilter, sortBy]);

  const availableClipGames = useMemo(() => {
    const seen = new Map<string, string>();
    const add = (name?: string) => {
      const clean = (name || '').trim();
      if (!clean) return;
      const key = clean.toLowerCase();
      if (!seen.has(key)) seen.set(key, clean);
    };
    videoClips.forEach((c) => add(c.game));
    (settings.detectedGames || []).forEach((g) => add(g));
    Object.values(settings.gameAliases || {}).forEach((g) => add(g));
    return Array.from(seen.values()).sort((a, b) => a.localeCompare(b));
  }, [videoClips, settings.detectedGames, settings.gameAliases]);

  const handleUpdateVideoClipGame = async (clipId: string, newGame: string) => {
    const cleanGame = newGame.trim();
    if (window.soundboardAPI?.updateVideoClipGame) {
      await window.soundboardAPI.updateVideoClipGame(clipId, cleanGame);
    } else if (window.soundboardAPI?.saveVideoClips) {
      const next = videoClips.map((c) =>
        c.id === clipId ? { ...c, game: cleanGame || undefined } : c
      );
      await window.soundboardAPI.saveVideoClips(next);
    }
    setVideoClips((prev) =>
      prev.map((c) => (c.id === clipId ? { ...c, game: cleanGame || undefined } : c))
    );
    setActivePlayingVideo((prev) =>
      prev && prev.id === clipId ? { ...prev, game: cleanGame || undefined } : prev
    );
  };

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

  if (isStandaloneOverlay) {
    return (
      <div className="w-screen h-screen overflow-hidden bg-transparent flex items-center justify-center p-0 m-0">
        <InGameOverlayModal
          isOpen={true}
          isStandaloneOverlay={true}
          enableFrostedGlass={settings.enableFrostedGlass !== false}
          accentColor={currentTheme.accent}
          sounds={sounds}
          videoClips={videoClips}
          playlists={playlists}
          activeQueue={activeQueue}
          onCreatePlaylist={handleCreatePlaylist}
          onDuplicatePlaylist={handleDuplicatePlaylist}
          onUpdatePlaylist={handleUpdatePlaylist}
          onDeletePlaylist={handleDeletePlaylist}
          onImportYouTubePlaylist={handleImportYouTubePlaylist}
          onQueueAction={(payload) => {
            if (window.soundboardAPI?.sendIpcCommand) {
              window.soundboardAPI.sendIpcCommand('sync-queue-action', payload);
            } else {
              if (payload.action === 'next') handleQueueNext();
              else if (payload.action === 'prev') handleQueuePrev();
              else if (payload.action === 'shuffle') handleToggleQueueShuffle();
              else if (payload.action === 'repeat') handleCycleQueueRepeat();
              else if (payload.action === 'clear') handleQueueClear();
            }
          }}
          onPlayPlaylist={(pl, startIndex, shuffle) => {
            if (window.soundboardAPI?.sendIpcCommand) {
              window.soundboardAPI.sendIpcCommand('sync-play-playlist', {
                playlistId: pl.id,
                startIndex: startIndex ?? 0,
                shuffle: !!shuffle,
              });
            } else {
              playPlaylistQueue(pl, startIndex ?? 0, !!shuffle);
            }
          }}
          cardSize={settings.cardSize}
          onToggleCardSize={() =>
            handleSaveSettings({
              ...settings,
              cardSize: settings.cardSize === 'compact' ? 'normal' : 'compact',
            })
          }
          onVideoClipsChange={setVideoClips}
          onSoundAdded={(newSound) => {
            setSounds((prev) => (prev.some((s) => s.id === newSound.id) ? prev : [newSound, ...prev]));
            setSelectedSoundId(newSound.id);
          }}
          activeSoundIds={activeSoundIds}
          pausedSoundIds={pausedSoundIds}
          playbackProgressMap={playbackProgressMap}
          speakerVolume={settings.masterSpeakerVolume}
          partyMicVolume={settings.masterMicVolume ?? 100}
          micProjectionVolume={settings.micInputVolume}
          youtubeVolume={settings.youtubeVolume ?? 100}
          voiceClipVolume={settings.voiceClipVolume ?? 100}
          localSoundVolume={settings.localSoundVolume ?? 100}
          hearMyself={settings.hearMyself}
          recordDuration={settings.videoClipDuration || settings.recordDuration || 30}
          recordSource="all"
          onToggleHearMyself={handleToggleHearMyself}
          onStartRecordClip={() => {
            if (window.soundboardAPI?.sendIpcCommand) {
              window.soundboardAPI.sendIpcCommand('sync-trigger-video-clip');
            } else {
              handleTriggerVideoClip();
            }
          }}
          onChangeRecordDuration={(dur) => {
            videoClipper.setDuration(dur);
            handleSaveSettings({ ...settings, recordDuration: dur, videoClipDuration: dur });
          }}
          onChangeRecordSource={(src) => {
            handleSaveSettings({ ...settings, recordSource: src });
          }}
          onPlaySound={(s) => {
            // Send trigger to main window so audio plays through the primary engine and state stays synced
            if (window.soundboardAPI?.sendIpcCommand) {
              window.soundboardAPI.sendIpcCommand('sync-trigger-sound', s.id);
            } else {
              handlePlaySound(s);
            }
          }}
          onStopAll={() => {
            if (window.soundboardAPI?.sendIpcCommand) {
              window.soundboardAPI.sendIpcCommand('sync-stop-all');
            } else {
              handleStopAll();
            }
          }}
          onClose={() => {
            if (window.soundboardAPI?.closeOverlay) {
              window.soundboardAPI.closeOverlay();
            }
          }}
          onSpeakerVolumeChange={(vol) => {
            handleSaveSettings({ ...settings, masterSpeakerVolume: vol });
          }}
          onPartyMicVolumeChange={(vol) => {
            handleSaveSettings({ ...settings, masterMicVolume: vol });
          }}
          onMicProjectionVolumeChange={(vol) => {
            handleSaveSettings({ ...settings, micInputVolume: vol });
          }}
          onYoutubeVolumeChange={(vol) => {
            handleSaveSettings({ ...settings, youtubeVolume: vol });
          }}
          onVoiceClipVolumeChange={(vol) => {
            handleSaveSettings({ ...settings, voiceClipVolume: vol });
          }}
          onLocalSoundVolumeChange={(vol) => {
            handleSaveSettings({ ...settings, localSoundVolume: vol });
          }}
          onReorderSounds={(newSounds) => {
            updateAndSaveSounds(newSounds);
          }}
          onUpdateSound={handleUpdateSound}
          onDuplicateSound={(sound) => handleDuplicateSound(sound)}
          onDeleteSound={(soundId) => {
            const target = sounds.find((s) => s.id === soundId);
            if (target && target.hotkey && window.soundboardAPI) {
              window.soundboardAPI.unregisterGlobalHotkey(target.hotkey);
            }
            const filtered = sounds.filter((s) => s.id !== soundId);
            updateAndSaveSounds(filtered);
            if (selectedSoundId === soundId) {
              setSelectedSoundId(filtered.length > 0 ? filtered[0].id : null);
            }
          }}
          onDownloadSound={async (res) => {
            await handleYouTubeDownload(res);
          }}
          onAddSound={() => {
            if (window.soundboardAPI?.sendIpcCommand) {
              window.soundboardAPI.sendIpcCommand('sync-open-add-sound');
            } else if (window.soundboardAPI?.showMainWindow) {
              window.soundboardAPI.showMainWindow();
              setIsYouTubeModalOpen(true);
            }
          }}
        />
      </div>
    );
  }

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        e.stopPropagation();
        e.dataTransfer.dropEffect = 'copy';
      }}
      onDragEnter={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
      onDrop={async (e) => {
        e.preventDefault();
        e.stopPropagation();
        const files = e.dataTransfer.files;
        if (files && files.length > 0) {
          const paths: string[] = [];
          for (let i = 0; i < files.length; i++) {
            const f = files[i];
            let p = '';
            if (window.soundboardAPI?.getFilePathFromDroppedFile) {
              p = window.soundboardAPI.getFilePathFromDroppedFile(f);
            }
            if (!p && (f as any).path) {
              p = (f as any).path;
            }
            if (p) {
              paths.push(p);
            }
          }
          if (paths.length > 0 && window.soundboardAPI?.importAudioFilePaths) {
            const imported = await window.soundboardAPI.importAudioFilePaths(paths);
            handleImportAudioItems(imported);
          }
        }
      }}
      style={{ backgroundColor: '#060608' }}
      className="app-shell-root flex flex-col h-screen w-screen overflow-hidden text-white transition-colors duration-200"
    >
      {/* 36px TitleBar */}
      <TitleBar
        accentColor={settings.accentColor}
        onOpenSettings={() => setIsSettingsModalOpen(true)}
        isMicActive={settings.isMicPassThroughEnabled}
        deletedCount={deletedSounds.length}
        onOpenDeletedArchive={() => setIsRestoreModalOpen(true)}
      />

      {/* Main Container below TitleBar: Flush Edge-to-Edge Workspace */}
      <div className="flex-1 flex overflow-hidden">
        {/* Main Content Area */}
        <div className="frosted-workspace flex-1 flex flex-col overflow-hidden bg-transparent">
          {/* Top Command Shelf */}
          <CommandBar
            activeView={activeView}
            onChangeView={(v) => {
              setActiveView(v);
              if (v === 'clips' && activeFilter !== 'all' && activeFilter !== 'favorites') {
                setActiveFilter('all');
              }
            }}
            clipsCount={videoClips.length}
            playlistsCount={playlists.length}
            totalSounds={sounds.length}
            searchQuery={searchQuery}
            onSearchChange={setSearchQuery}
            activeFilter={activeFilter}
            onFilterChange={(f) => {
              setActiveFilter(f as any);
              handleSaveSettings({ ...settings, activeFilter: f as any });
            }}
            sortBy={sortBy}
            onSortChange={(s) => {
              setSortBy(s);
              handleSaveSettings({ ...settings, sortBy: s });
            }}
            deletedCount={deletedSounds.length}
            onOpenDeletedModal={() => setIsRestoreModalOpen(true)}
            onStopAll={handleStopAll}
            hasActiveSounds={activeSoundIds.length > 0}
            activeSoundsCount={activeSoundIds.length}
            isStopAllActive={stopAllFlash}
            onOpenYouTubeSearch={() => setIsYouTubeModalOpen(true)}
            onImportLocalFiles={handleImportLocalFiles}
            accentColor={settings.accentColor}
            panicHotkey={settings.panicHotkey}
            onOpenSettings={() => setIsSettingsModalOpen(true)}
            isVirtualActive={!!(settings.secondaryDeviceId && settings.isSecondaryEnabled)}
            micLevel={0}
            micVolume={settings.micInputVolume}
            onMicVolumeChange={(vol) => {
              audioEngine.setMicInputVolume(vol);
              handleSaveSettings({ ...settings, micInputVolume: vol });
            }}
            hearMyself={settings.hearMyself}
            onToggleHearMyself={handleToggleHearMyself}
            isRecording={isRecordingClip}
            recordingSecondsLeft={recordSecondsLeft}
            recordDuration={
              activeView === 'clips'
                ? settings.videoClipDuration || 30
                : settings.recordDuration || 5
            }
            recordSource="all"
            recordHotkey={
              activeView === 'clips'
                ? settings.videoClipHotkey || 'F10'
                : settings.recordHotkey || 'F9'
            }
            onStartRecord={
              activeView === 'clips' ? handleTriggerVideoClip : handleStartRecordClip
            }
            onChangeRecordDuration={(dur) => {
              if (activeView === 'clips') {
                videoClipper.setDuration(dur);
                handleSaveSettings({ ...settings, videoClipDuration: dur });
              } else {
                handleSaveSettings({ ...settings, recordDuration: dur });
              }
            }}
            onChangeRecordSource={(src) => {
              handleSaveSettings({ ...settings, recordSource: src });
            }}
          />

          {/* Main Workspace: Library Grid + Bottom Toolbar Dock, Right Control Panel */}
          <div className="flex-1 flex overflow-hidden">
            {/* Grid Column */}
            <div
              onDragOver={(e) => {
                e.preventDefault();
                e.stopPropagation();
                e.dataTransfer.dropEffect = 'copy';
              }}
              onDragEnter={(e) => {
                e.preventDefault();
                e.stopPropagation();
              }}
              onDrop={async (e) => {
                if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
                  e.preventDefault();
                  e.stopPropagation();
                  const paths: string[] = [];
                  for (let i = 0; i < e.dataTransfer.files.length; i++) {
                    const f = e.dataTransfer.files[i];
                    let p = '';
                    if (window.soundboardAPI?.getFilePathFromDroppedFile) {
                      p = window.soundboardAPI.getFilePathFromDroppedFile(f);
                    }
                    if (!p && (f as any).path) {
                      p = (f as any).path;
                    }
                    if (p) {
                      paths.push(p);
                    }
                  }
                  if (paths.length > 0 && window.soundboardAPI?.importAudioFilePaths) {
                    const imported = await window.soundboardAPI.importAudioFilePaths(paths);
                    handleImportAudioItems(imported);
                  }
                }
              }}
              className="relative flex-1 flex flex-col overflow-hidden"
            >
              <main className="flex-1 overflow-y-auto px-6 pt-5 pb-36 select-none">
                {activeView === 'clips' ? (
                  /* Video Library & Instant Replay Deck (scales cleanly across 1080p / 1440p / ultrawide) */
                  <div key="clips-view" className="w-full prism-view-enter">
                    {/* Filter, Replay Status & Sort Row */}
                    <div className="flex items-center justify-between gap-3 mb-5">
                      <AnimatedFilterTabs
                        ariaLabel="Video filters"
                        tabs={[
                          { id: 'all', label: 'All' },
                          { id: 'favorites', label: 'Favorites' },
                        ]}
                        activeId={activeFilter === 'favorites' ? 'favorites' : 'all'}
                        onChange={(id) => {
                          setActiveFilter(id);
                          handleSaveSettings({ ...settings, activeFilter: id });
                        }}
                      />
                      <div className="flex items-center gap-2.5">
                        <ReplayDeckBar
                          durationSeconds={settings.videoClipDuration || 30}
                          hotkey={settings.videoClipHotkey || 'F10'}
                          onChangeDuration={(dur) => {
                            videoClipper.setDuration(dur);
                            handleSaveSettings({ ...settings, videoClipDuration: dur });
                          }}
                          onSaveClip={handleTriggerVideoClip}
                        />
                        <button
                          type="button"
                          onClick={() =>
                            handleSaveSettings({
                              ...settings,
                              videoGroupByApp: !settings.videoGroupByApp,
                            })
                          }
                          title={settings.videoGroupByApp ? 'Show flat grid' : 'Group clips by app'}
                          aria-pressed={!!settings.videoGroupByApp}
                          className={`h-7.5 px-2.5 rounded-[20px] border flex items-center gap-1.5 text-[11.5px] font-medium transition-all duration-150 active:scale-95 cursor-pointer ${
                            settings.videoGroupByApp
                              ? 'bg-[#1c1c23] border-white/[0.18] text-white'
                              : 'bg-[#0e0e12] hover:bg-[#16161b] border-white/[0.075] hover:border-white/[0.14] text-zinc-300 hover:text-white'
                          }`}
                        >
                          <Layers size={12.5} />
                          <span>By app</span>
                        </button>
                        <div data-dropdown="sort-menu" className="relative">
                          <button
                            onClick={() => setShowSortMenu(!showSortMenu)}
                            className="h-7.5 px-2.5 rounded-[20px] bg-[#0e0e12] hover:bg-[#16161b] border border-white/[0.075] hover:border-white/[0.14] active:scale-95 flex items-center gap-1.5 text-zinc-300 hover:text-white text-[11.5px] font-medium transition-all duration-150"
                          >
                            <span>Sort: {sortLabels[sortBy] || 'Recently added'}</span>
                            <ChevronDown
                              size={11}
                              className={`text-zinc-400 transition-transform duration-200 ${showSortMenu ? 'rotate-180' : ''}`}
                            />
                          </button>
                          {showSortMenu && (
                            <div className="absolute right-0 top-9 w-40 rounded-[20px] frosted-dropdown bg-[#111115] border border-white/[0.1] p-1.5 z-50 flex flex-col gap-0.5">
                              {(Object.keys(sortLabels) as SortOption[]).map((opt) => (
                                <button
                                  key={opt}
                                  onClick={() => {
                                    setSortBy(opt);
                                    handleSaveSettings({ ...settings, sortBy: opt });
                                    setShowSortMenu(false);
                                  }}
                                  className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-[20px] text-[11.5px] transition-colors ${
                                    sortBy === opt
                                      ? 'bg-[#1c1c22] text-white font-medium'
                                      : 'text-zinc-300 hover:bg-white/[0.06] hover:text-white'
                                  }`}
                                >
                                  <span>{sortLabels[opt]}</span>
                                  {sortBy === opt && <Check size={12} className="text-white" />}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>

                    {filteredClips.length === 0 ? (
                      <div className="flex flex-col items-center justify-center py-20 text-center space-y-3 rounded-2xl border border-dashed border-white/[0.08] bg-[#10141D]/35">
                        <div className="w-12 h-12 rounded-xl bg-white/[0.04] border border-white/[0.1] text-accent flex items-center justify-center">
                          <Video size={22} />
                        </div>
                        <div className="space-y-1">
                          <h3 className="text-slate-100 font-semibold text-[15px]">No saved clips yet</h3>
                          <p className="text-[12.5px] text-slate-400 max-w-sm leading-relaxed">
                            Press <kbd className="px-1.5 py-0.5 rounded bg-white/[0.08] font-mono text-[11px] text-white">{settings.videoClipHotkey || 'F10'}</kbd> anytime or click Save clip above to capture the last {settings.videoClipDuration || 30} seconds.
                          </p>
                        </div>
                      </div>
                    ) : (() => {
                      const clipGridClass =
                        'grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 2xl:grid-cols-7 gap-3';

                      const renderClipCard = (clip: VideoClipItem) => (
                        <ClipCard
                          key={clip.id}
                          clip={clip}
                          accentColor={settings.accentColor}
                          onClick={(rect) => {
                            setOpenVideoInTrimMode(false);
                            setVideoOriginRect(rect ?? null);
                            setActivePlayingVideo(clip);
                          }}
                          onToggleFavorite={async () => {
                            if (window.soundboardAPI?.toggleFavoriteVideoClip) {
                              await window.soundboardAPI.toggleFavoriteVideoClip(clip.id);
                            }
                            setVideoClips((prev) =>
                              prev.map((c) => (c.id === clip.id ? { ...c, isFavorite: !c.isFavorite } : c))
                            );
                          }}
                          onOpenFolder={() => {
                            if (window.soundboardAPI?.showItemInFolder) {
                              window.soundboardAPI.showItemInFolder(clip.filePath);
                            }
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
                            setVideoClips((prev) =>
                              prev.map((c) => (c.id === clip.id ? { ...c, title: newTitle } : c))
                            );
                          }}
                          availableGames={availableClipGames}
                          onChangeGame={(newGame) => handleUpdateVideoClipGame(clip.id, newGame)}
                          onExtractToSoundboard={async () => {
                            if (window.soundboardAPI?.extractAudioFromVideoClip) {
                              const newSound = await window.soundboardAPI.extractAudioFromVideoClip(clip);
                              if (newSound) {
                                setSounds((prev) => (prev.some((s) => s.id === newSound.id) ? prev : [newSound, ...prev]));
                                setActiveView('sounds');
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
                            setVideoClips((prev) => prev.filter((c) => c.id !== clip.id));
                          }}
                        />
                      );

                      if (settings.videoGroupByApp) {
                        return (
                          <div className="space-y-6">
                            {groupedClips.map((group) => {
                              const isCollapsed = !!collapsedClipGroups[group.appName];
                              return (
                                <section key={group.appName} className="space-y-3">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setCollapsedClipGroups((prev) => ({
                                        ...prev,
                                        [group.appName]: !prev[group.appName],
                                      }))
                                    }
                                    className="w-full flex items-center gap-2.5 group/hdr cursor-pointer text-left"
                                  >
                                    <ChevronDown
                                      size={14}
                                      className={`text-zinc-500 group-hover/hdr:text-zinc-200 transition-transform duration-200 shrink-0 ${
                                        isCollapsed ? '-rotate-90' : ''
                                      }`}
                                    />
                                    <span className="text-[13px] font-semibold text-zinc-100 group-hover/hdr:text-white transition-colors">
                                      {group.appName}
                                    </span>
                                    <span className="px-2 py-0.5 rounded-full bg-[#141418] border border-white/[0.07] text-[10.5px] font-mono text-zinc-400 tabular-nums">
                                      {group.clips.length}
                                    </span>
                                    <span className="flex-1 h-px bg-white/[0.06] ml-1" />
                                  </button>
                                  {!isCollapsed && (
                                    <div className={clipGridClass}>
                                      {group.clips.map(renderClipCard)}
                                    </div>
                                  )}
                                </section>
                              );
                            })}
                          </div>
                        );
                      }

                      return (
                        /* Responsive Media Grid (scales cleanly from 1080p to 1440p/4K) */
                        <div className={clipGridClass}>
                          {filteredClips.map(renderClipCard)}
                        </div>
                      );
                    })()}
                  </div>
                ) : activeView === 'playlists' ? (
                  <PlaylistsView
                    playlists={playlists}
                    sounds={sounds}
                    activeSoundIds={activeSoundIds}
                    pausedSoundIds={pausedSoundIds}
                    activeQueue={activeQueue}
                    searchQuery={searchQuery}
                    accentColor={settings.accentColor}
                    initialSelectedPlaylistId={openPlaylistId}
                    onClearInitialSelectedPlaylist={() => setOpenPlaylistId(null)}
                    onCreatePlaylist={handleCreatePlaylist}
                    onDuplicatePlaylist={handleDuplicatePlaylist}
                    onUpdatePlaylist={handleUpdatePlaylist}
                    onDeletePlaylist={handleDeletePlaylist}
                    onPlayPlaylist={playPlaylistQueue}
                    onStopPlaylist={handleQueueClear}
                    onImportYouTubePlaylist={handleImportYouTubePlaylist}
                  />
                ) : (
                  /* Sounds Library: Unified Filter + Sort Row & Single Recently-Added Grid */
                  <div key="sounds-view" className="space-y-5 prism-view-enter">
                    {/* Unified Filter Row (All / Favorites / Clips / Audio / YouTube / Trash) + Sort on the same row */}
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-2 flex-wrap">
                        <AnimatedFilterTabs
                          ariaLabel="Sound filters"
                          tabs={[
                            { id: 'all', label: 'All' },
                            { id: 'favorites', label: 'Favorites' },
                            { id: 'clips', label: 'Clips' },
                            { id: 'audio', label: 'Audio' },
                            { id: 'youtube', label: 'YouTube' },
                          ]}
                          activeId={activeFilter}
                          onChange={(id) => {
                            setActiveFilter(id);
                            handleSaveSettings({ ...settings, activeFilter: id });
                          }}
                        />

                        <button
                          type="button"
                          onClick={() => setIsRestoreModalOpen(true)}
                          className="group h-9 px-3 rounded-[20px] bg-[#0e0e12] hover:bg-[#16161b] border border-white/[0.075] hover:border-white/[0.14] active:scale-95 text-[12px] text-zinc-400 hover:text-white flex items-center gap-2 transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] cursor-pointer"
                        >
                          <span>Trash</span>
                          {deletedSounds.length > 0 && (
                            <span className="px-1.5 py-0.5 rounded-[20px] bg-[#1a1a22] group-hover:bg-[#24242f] border border-white/[0.08] text-zinc-200 font-mono text-[10px] leading-none tabular-nums transition-all duration-200 group-hover:scale-105">
                              {deletedSounds.length}
                            </span>
                          )}
                        </button>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            handleSaveSettings({
                              ...settings,
                              cardSize: settings.cardSize === 'compact' ? 'normal' : 'compact',
                            })
                          }
                          title={settings.cardSize === 'compact' ? 'Switch to standard cards' : 'Switch to smaller cards'}
                          aria-label={settings.cardSize === 'compact' ? 'Switch to standard cards' : 'Switch to smaller cards'}
                          className={`h-7.5 px-2.5 rounded-[20px] border flex items-center gap-1.5 text-[11.5px] font-medium transition-all duration-150 active:scale-95 cursor-pointer ${
                            settings.cardSize === 'compact'
                              ? 'bg-[#1c1c23] border-white/[0.18] text-white'
                              : 'bg-[#0e0e12] hover:bg-[#16161b] border-white/[0.075] hover:border-white/[0.14] text-zinc-300 hover:text-white'
                          }`}
                        >
                          {settings.cardSize === 'compact' ? <Grid3x3 size={12.5} /> : <LayoutGrid size={12.5} />}
                          <span>{settings.cardSize === 'compact' ? 'Small' : 'Normal'}</span>
                        </button>
                        <div data-dropdown="sort-menu" className="relative">
                          <button
                            onClick={() => setShowSortMenu(!showSortMenu)}
                            className="h-7.5 px-2.5 rounded-[20px] bg-[#0e0e12] hover:bg-[#16161b] border border-white/[0.075] hover:border-white/[0.14] active:scale-95 flex items-center gap-1.5 text-zinc-300 hover:text-white text-[11.5px] font-medium transition-all duration-150"
                          >
                            <span>Sort: {sortLabels[sortBy] || 'Recently added'}</span>
                            <ChevronDown
                              size={11}
                              className={`text-zinc-400 transition-transform duration-200 ${showSortMenu ? 'rotate-180' : ''}`}
                            />
                          </button>
                          {showSortMenu && (
                            <div className="absolute right-0 top-9 w-40 rounded-[20px] frosted-dropdown bg-[#111115] border border-white/[0.1] p-1.5 z-50 flex flex-col gap-0.5">
                              {(Object.keys(sortLabels) as SortOption[]).map((opt) => (
                                <button
                                  key={opt}
                                  onClick={() => {
                                    setSortBy(opt);
                                    handleSaveSettings({ ...settings, sortBy: opt });
                                    setShowSortMenu(false);
                                  }}
                                  className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-[20px] text-[11.5px] transition-colors ${
                                    sortBy === opt
                                      ? 'bg-[#1c1c22] text-white font-medium'
                                      : 'text-zinc-300 hover:bg-white/[0.06] hover:text-white'
                                  }`}
                                >
                                  <span>{sortLabels[opt]}</span>
                                  {sortBy === opt && <Check size={12} className="text-white" />}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>

                        <button
                          type="button"
                          onClick={() => setIsControlPanelCollapsed((prev) => !prev)}
                          aria-label={isControlPanelCollapsed ? 'Show panel' : 'Hide panel'}
                          className={`h-7.5 px-2 rounded-[20px] border flex items-center gap-1.5 text-[11px] font-medium transition-colors ${
                            isControlPanelCollapsed
                              ? 'bg-[#1a1a20] border-white/[0.18] text-white'
                              : 'bg-[#0e0e12] hover:bg-[#16161b] border-white/[0.075] hover:border-white/[0.14] text-zinc-300 hover:text-white'
                          }`}
                        >
                          {isControlPanelCollapsed ? <PanelRightOpen size={13} /> : <PanelRightClose size={13} />}
                        </button>
                      </div>
                    </div>

                    {/* Unified Grid — All Sound & Waveform Clip Cards in Exact Sort Order */}
                    {filteredSounds.length > 0 ? (
                      <div
                        className={
                          settings.cardSize === 'compact'
                            ? 'grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 xl:grid-cols-8 2xl:grid-cols-9 gap-2.5 content-start auto-rows-max items-start'
                            : 'grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3.5 content-start auto-rows-max items-start'
                        }
                      >
                        {/* Active Playing Playlist Card — Only visible while a playlist song is playing */}
                        {(() => {
                          if (!activeQueue) return null;
                          const isPlaylistActivelyPlaying = activeQueue.order.some((t) =>
                            activeSoundIds.includes(t.id)
                          );
                          if (!isPlaylistActivelyPlaying) return null;
                          const activePl = playlists.find((p) => p.id === activeQueue.playlistId);
                          if (!activePl) return null;
                          const curTrack = activeQueue.order[activeQueue.currentIndex];
                          const isCompact = settings.cardSize === 'compact';
                          return (
                            <div
                              key={`active_pl_${activePl.id}`}
                              onClick={() => {
                                setOpenPlaylistId(activePl.id);
                                setActiveView('playlists');
                              }}
                              title={`Open playlist "${activePl.name}"`}
                              className="col-span-2 row-span-2 self-stretch h-full group relative flex flex-col select-none cursor-pointer"
                            >
                              <div
                                className={`frosted-card relative flex flex-col flex-1 h-full ${
                                  isCompact ? 'p-2 rounded-[18px]' : 'p-2.5 rounded-[22px]'
                                } border border-accent/45 bg-[#16161b] hover:bg-[#1a1a22] shadow-[0_0_28px_rgba(56,189,248,0.18)] transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] hover:-translate-y-[1px] active:scale-[0.99] overflow-hidden`}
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
                                      handleQueueClear();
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
                          <SoundCard
                            key={sound.id}
                            sound={sound}
                            compact={settings.cardSize === 'compact'}
                            isSelected={selectedSoundId === sound.id}
                            isPlaying={activeSoundIds.includes(sound.id)}
                            playingActor={activePlaybacks.find((p) => p.soundId === sound.id) || null}
                            accentColor={settings.accentColor}
                            isListeningHotkey={listeningSoundId === sound.id}
                            onSelect={() => setSelectedSoundId(sound.id)}
                            onPlay={() => handlePlaySound(sound)}
                            onToggleFavorite={(e) => {
                              e.stopPropagation();
                              handleUpdateSound({ ...sound, isFavorite: !sound.isFavorite });
                            }}
                            onDelete={(e) => {
                              e.stopPropagation();
                              setSelectedSoundId(sound.id);
                              setIsDeleteModalOpen(true);
                            }}
                            onStartListeningHotkey={() => {
                              setSelectedSoundId(sound.id);
                              setListeningSoundId(sound.id);
                            }}
                            onClearHotkey={() => handleUpdateSound({ ...sound, hotkey: '' })}
                          />
                        ))}
                      </div>
                    ) : (
                      <div className="flex flex-col items-center justify-center py-20 text-center space-y-2.5 rounded-2xl border border-dashed border-white/[0.08] bg-white/[0.015]">
                        <h3 className="text-[14px] font-medium text-slate-200">No sounds in this filter</h3>
                        <p className="text-[12px] text-slate-400">
                          Click Add sound above or drop audio files anywhere in the window.
                        </p>
                      </div>
                    )}
                  </div>
                )}
              </main>

              {/* Background YouTube Downloads Floating Widget (visible when modal is closed) */}
              {!isYouTubeModalOpen && (Object.keys(bgDownloads).length > 0 || queuedImportCount > 0) && (
                <div className="absolute bottom-[74px] right-4 z-40 w-80 space-y-1.5 pointer-events-auto">
                  {(queuedImportCount > 1 || Object.keys(bgDownloads).length > 1) && (
                    <div className="flex items-center justify-between px-3 py-1.5 rounded-xl frosted-dropdown bg-[#111115] border border-white/[0.1] shadow-lg">
                      <span className="text-[11px] font-medium text-zinc-300 tabular-nums">
                        Downloading {Math.max(queuedImportCount, Object.keys(bgDownloads).length)} songs
                      </span>
                      <button
                        type="button"
                        onClick={handleCancelAllDownloads}
                        className="px-2 py-0.5 rounded-full bg-rose-500/20 hover:bg-rose-500/35 border border-rose-500/35 text-rose-200 text-[10.5px] font-semibold transition-colors cursor-pointer"
                      >
                        Stop all
                      </button>
                    </div>
                  )}
                  {Object.values(bgDownloads).map((dl) => {
                    const pct = Math.round(dl.percent || 0);
                    const isProcessing = dl.stage === 'processing';
                    return (
                      <div
                        key={dl.url}
                        className="relative overflow-hidden px-3.5 py-2.5 rounded-2xl frosted-dropdown bg-[#111115] border border-white/[0.1] shadow-[0_12px_32px_rgba(0,0,0,0.55)]"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <Download size={13} className="text-accent animate-pulse shrink-0" />
                            <span className="text-[12px] font-medium text-white truncate">
                              {dl.title || 'Downloading song...'}
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <span className="font-mono text-[10.5px] font-semibold text-accent tabular-nums">
                              {isProcessing ? 'Saving...' : `${pct}%`}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleCancelDownload(dl.url)}
                              title="Stop download"
                              className="w-5 h-5 rounded-full bg-white/[0.06] hover:bg-rose-500/30 text-zinc-400 hover:text-rose-200 flex items-center justify-center transition-colors cursor-pointer"
                            >
                              <X size={11} />
                            </button>
                          </div>
                        </div>
                        <div className="mt-2 h-1 w-full rounded-full bg-white/[0.08] overflow-hidden">
                          <div
                            className="h-full bg-accent rounded-full transition-all duration-200"
                            style={{ width: `${Math.max(4, pct)}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Playlist Import Finished Summary Card */}
              {importSummary && Object.keys(bgDownloads).length === 0 && queuedImportCount === 0 && (
                <div className="absolute bottom-[74px] right-4 z-40 w-84 rounded-2xl frosted-modal bg-[#0d0d10] border border-white/[0.1] shadow-[0_16px_40px_rgba(0,0,0,0.6)] p-4 space-y-3 pointer-events-auto">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-[13px] font-bold text-white truncate">
                        {importSummary.playlistName}
                      </p>
                      <p className="text-[11.5px] text-zinc-400 mt-0.5 tabular-nums">
                        <span className="text-emerald-400 font-semibold">
                          {importSummary.downloaded} downloaded
                        </span>
                        {importSummary.failed.length > 0 && (
                          <>
                            {' · '}
                            <span className="text-rose-400 font-semibold">
                              {importSummary.failed.length} failed
                            </span>
                          </>
                        )}
                        {importSummary.cancelled > 0 && (
                          <>
                            {' · '}
                            <span className="text-amber-300 font-medium">
                              {importSummary.cancelled} stopped
                            </span>
                          </>
                        )}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setImportSummary(null)}
                      className="w-6 h-6 rounded-full bg-white/[0.06] hover:bg-white/[0.12] text-zinc-400 hover:text-white flex items-center justify-center shrink-0 cursor-pointer"
                    >
                      <X size={12} />
                    </button>
                  </div>

                  {importSummary.failed.length > 0 && (
                    <div className="rounded-xl bg-rose-500/10 border border-rose-500/25 p-2.5 space-y-1.5">
                      <p className="text-[10.5px] font-semibold uppercase tracking-wider text-rose-300">
                        Failed Songs ({importSummary.failed.length})
                      </p>
                      <div className="max-h-36 overflow-y-auto space-y-1 pr-1">
                        {importSummary.failed.map((f, idx) => (
                          <div key={idx} className="text-[11px] leading-snug">
                            <p className="text-zinc-100 font-medium truncate" title={f.title}>
                              {f.title}
                            </p>
                            {f.reason && (
                              <p className="text-[10px] text-rose-300/80 truncate" title={f.reason}>
                                {f.reason}
                              </p>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setImportSummary(null)}
                      className="h-7.5 px-3 rounded-full bg-white/[0.06] hover:bg-white/[0.1] text-zinc-300 text-[11px] font-medium cursor-pointer"
                    >
                      Dismiss
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setOpenPlaylistId(importSummary.playlistId);
                        setActiveView('playlists');
                        setImportSummary(null);
                      }}
                      className="h-7.5 px-3.5 rounded-full bg-accent text-accent-contrast text-[11px] font-semibold cursor-pointer"
                    >
                      Open Playlist
                    </button>
                  </div>
                </div>
              )}

              {/* Bottom Dock Player Bar (Shows playing or selected sound + Phone connected status chip) */}
              <div className="absolute bottom-0 left-0 right-0 pointer-events-none z-50 [isolation:isolate]">
                {(() => {
                  const activeQueuedTrack =
                    activeQueue && activeQueue.order[activeQueue.currentIndex]
                      ? playlistTrackToSoundItem(activeQueue.order[activeQueue.currentIndex])
                      : null;
                  const playingSound =
                    activeSoundIds.length > 0
                      ? sounds.find((s) => s.id === activeSoundIds[activeSoundIds.length - 1]) ||
                        (activeQueuedTrack && activeSoundIds.includes(activeQueuedTrack.id)
                          ? activeQueuedTrack
                          : null)
                      : null;
                  const playerSound = playingSound || activeQueuedTrack || selectedSound;
                  const isPlayerSoundPlaying = !!(playerSound && activeSoundIds.includes(playerSound.id));
                  const progress =
                    playerSound && isPlayerSoundPlaying ? playbackProgressMap[playerSound.id] || 0 : 0;

                  return (
                    <div className="pointer-events-auto relative z-10 [isolation:isolate]">
                      <BottomToolbar
                        speakerVolume={settings.masterSpeakerVolume}
                        onSpeakerVolumeChange={(vol) => {
                          audioEngine.setMasterSpeakerVolume(vol);
                          handleSaveSettings({ ...settings, masterSpeakerVolume: vol });
                        }}
                        partyMicVolume={settings.masterMicVolume ?? 100}
                        onPartyMicVolumeChange={(vol) => {
                          audioEngine.setMasterMicVolume(vol);
                          handleSaveSettings({ ...settings, masterMicVolume: vol });
                        }}
                        micProjectionVolume={settings.micInputVolume}
                        onMicProjectionVolumeChange={(vol) => {
                          audioEngine.setMicInputVolume(vol);
                          handleSaveSettings({ ...settings, micInputVolume: vol });
                        }}
                        youtubeVolume={settings.youtubeVolume ?? 100}
                        onYoutubeVolumeChange={(vol) => {
                          audioEngine.setCategoryVolume('youtube', vol);
                          handleSaveSettings({ ...settings, youtubeVolume: vol });
                        }}
                        voiceClipVolume={settings.voiceClipVolume ?? 100}
                        onVoiceClipVolumeChange={(vol) => {
                          audioEngine.setCategoryVolume('clip', vol);
                          handleSaveSettings({ ...settings, voiceClipVolume: vol });
                        }}
                        localSoundVolume={settings.localSoundVolume ?? 100}
                        onLocalSoundVolumeChange={(vol) => {
                          audioEngine.setCategoryVolume('local', vol);
                          handleSaveSettings({ ...settings, localSoundVolume: vol });
                        }}
                        accentColor={settings.accentColor}
                        activeSound={playerSound}
                        isActiveSoundPlaying={isPlayerSoundPlaying}
                        playbackProgress={progress}
                        isPaused={
                          playerSound && isPlayerSoundPlaying
                            ? pausedSoundIds.includes(playerSound.id) || audioEngine.isPaused(playerSound.id)
                            : false
                        }
                        onPlaySelectedSound={() => {
                          if (playerSound) {
                            handlePlaySound(playerSound);
                          }
                        }}
                        onStopSound={() => {
                          if (playerSound) {
                            audioEngine.stopSound(playerSound.id);
                          }
                        }}
                        onSeekSound={(prog) => {
                          if (playerSound) {
                            audioEngine.seekSound(playerSound.id, prog);
                          }
                        }}
                        onSkipSound={(delta) => {
                          if (playerSound) {
                            audioEngine.skipSound(playerSound.id, delta);
                          }
                        }}
                        onTogglePause={() => {
                          if (playerSound) {
                            audioEngine.togglePlayPauseSound(playerSound.id);
                          }
                        }}
                        activeQueue={activeQueue}
                        onQueuePrev={handleQueuePrev}
                        onQueueNext={handleQueueNext}
                        onToggleQueueShuffle={handleToggleQueueShuffle}
                        onCycleQueueRepeat={handleCycleQueueRepeat}
                        onQueueJump={handleQueueJump}
                        onQueueRemove={handleQueueRemove}
                        onQueueClear={handleQueueClear}
                        phoneConnectedCount={remoteStatus?.connectedClients || 0}
                        phoneServerRunning={!!remoteStatus?.running}
                        onOpenPhoneRemote={() => setIsRemoteModalOpen(true)}
                      />
                    </div>
                  );
                })()}
              </div>
            </div>

            {/* Right: Collapsible Sound Control Panel (Only in sounds view) */}
            {activeView === 'sounds' && (
              <div
                className={`h-full overflow-hidden transition-[width,opacity] duration-200 shrink-0 ${
                  isControlPanelCollapsed ? 'w-0 opacity-0 pointer-events-none' : 'w-[300px] opacity-100'
                }`}
              >
                <ControlPanel
                  sound={selectedSound}
                  isPlaying={selectedSound ? activeSoundIds.includes(selectedSound.id) : false}
                  accentColor={settings.accentColor}
                  isListeningHotkey={selectedSound ? listeningSoundId === selectedSound.id : false}
                  youtubeVolume={settings.youtubeVolume ?? 100}
                  voiceClipVolume={settings.voiceClipVolume ?? 100}
                  localSoundVolume={settings.localSoundVolume ?? 100}
                  onUpdateSound={handleUpdateSound}
                  onPlaySound={() => selectedSound && handlePlaySound(selectedSound)}
                  onStartListeningHotkey={() => selectedSound && setListeningSoundId(selectedSound.id)}
                  onClearHotkey={() => selectedSound && handleUpdateSound({ ...selectedSound, hotkey: '' })}
                  onOpenTrimmer={() => setIsTrimmerModalOpen(true)}
                  onDeleteSound={() => setIsDeleteModalOpen(true)}
                  onEditDetails={() => setIsEditModalOpen(true)}
                  onDuplicateSound={() => selectedSound && handleDuplicateSound(selectedSound)}
                />
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Modals */}
      <YouTubeSearchModal
        isOpen={isYouTubeModalOpen}
        onClose={() => setIsYouTubeModalOpen(false)}
        accentColor={settings.accentColor}
        onDownloadSound={handleYouTubeDownload}
      />

      <AudioTrimmerModal
        sound={selectedSound}
        isOpen={isTrimmerModalOpen}
        onClose={() => setIsTrimmerModalOpen(false)}
        accentColor={settings.accentColor}
        onSaveTrim={handleSaveTrim}
        onSaveAsNewTrim={handleSaveAsNewTrim}
      />

      <PhoneRemoteModal
        isOpen={isRemoteModalOpen}
        settings={settings}
        onClose={() => setIsRemoteModalOpen(false)}
        onSaveSettings={handleSaveSettings}
      />

      <SettingsModal
        isOpen={isSettingsModalOpen}
        settings={settings}
        onClose={() => setIsSettingsModalOpen(false)}
        onSaveSettings={handleSaveSettings}
        deletedCount={deletedSounds.length}
        onOpenDeletedArchive={() => setIsRestoreModalOpen(true)}
        sounds={sounds}
        videoClips={videoClips}
        onOpenClearAllModal={() => setIsClearAllModalOpen(true)}
        onReloadSounds={async () => {
          if (soundsDebounceTimerRef.current) {
            clearTimeout(soundsDebounceTimerRef.current);
            soundsDebounceTimerRef.current = null;
          }
          if (settingsDebounceTimerRef.current) {
            clearTimeout(settingsDebounceTimerRef.current);
            settingsDebounceTimerRef.current = null;
          }

          if (window.soundboardAPI?.loadSounds) {
            const reloaded = await window.soundboardAPI.loadSounds();
            if (reloaded) {
              setSounds(reloaded);
              setSelectedSoundId(reloaded.length > 0 ? reloaded[0].id : null);
              if (window.soundboardAPI.unregisterAllHotkeys) {
                await window.soundboardAPI.unregisterAllHotkeys();
              }
              reloaded.forEach((s) => {
                if (s.hotkey) {
                  window.soundboardAPI?.registerGlobalHotkey(s.hotkey, s.id);
                }
              });
            }
          }
          if (window.soundboardAPI?.loadVideoClips) {
            const reloadedClips = await window.soundboardAPI.loadVideoClips();
            if (reloadedClips) {
              setVideoClips(reloadedClips);
            }
          }
          if (window.soundboardAPI?.loadDeletedSounds) {
            const reloadedDeleted = await window.soundboardAPI.loadDeletedSounds();
            if (reloadedDeleted) {
              setDeletedSounds(reloadedDeleted);
            }
          }
          if (window.soundboardAPI?.loadSettings) {
            const reloadedSettings = await window.soundboardAPI.loadSettings();
            if (reloadedSettings) {
              setSettings(reloadedSettings);
              (window as any).__prismSettings = reloadedSettings;
              const themeDef = getTheme(reloadedSettings.theme, reloadedSettings.accentColor);
              applyThemeToDom(themeDef);
              const frostedEnabled = reloadedSettings.enableFrostedGlass !== false;
              document.documentElement.classList.toggle('no-frosted-glass', !frostedEnabled);
              if (document.body) {
                document.body.style.backgroundColor = frostedEnabled ? 'transparent' : '#090b10';
              }
              audioEngine.updateSettings(reloadedSettings);
              audioEngine.setMasterSpeakerVolume(reloadedSettings.masterSpeakerVolume ?? 100);
              audioEngine.setMasterMicVolume(reloadedSettings.masterMicVolume ?? 100);
              audioEngine.setMicInputVolume(reloadedSettings.micInputVolume ?? 100);
              audioEngine.setCategoryVolume('youtube', reloadedSettings.youtubeVolume ?? 100);
              audioEngine.setCategoryVolume('clip', reloadedSettings.voiceClipVolume ?? 100);
              audioEngine.setCategoryVolume('local', reloadedSettings.localSoundVolume ?? 100);
              if (reloadedSettings.sortBy) setSortBy(reloadedSettings.sortBy as SortOption);
              if (reloadedSettings.activeFilter) setActiveFilter(reloadedSettings.activeFilter);
              if (reloadedSettings.videoClipDuration) {
                videoClipper.setDuration(reloadedSettings.videoClipDuration);
              }
            }
          }
        }}
      />

      <RestoreDeletedModal
        isOpen={isRestoreModalOpen}
        deletedSounds={deletedSounds}
        accentColor={settings.accentColor}
        onClose={() => setIsRestoreModalOpen(false)}
        onRestore={handleRestoreSound}
        onPermanentlyDelete={handlePermanentlyDelete}
        onOpenDeletedFolder={() => {
          if (window.soundboardAPI?.openDeletedDirectory) {
            window.soundboardAPI.openDeletedDirectory();
          }
        }}
      />

      <DeleteConfirmationModal
        sound={selectedSound}
        isOpen={isDeleteModalOpen}
        onClose={() => setIsDeleteModalOpen(false)}
        onConfirm={handleConfirmDelete}
      />

      <ClearAllSoundsModal
        isOpen={isClearAllModalOpen}
        soundCount={sounds.length}
        onClose={() => setIsClearAllModalOpen(false)}
        onConfirmClear={handleClearAllSounds}
        onExportBackup={async () => {
          if (window.soundboardAPI?.exportSoundboardBackup) {
            return await window.soundboardAPI.exportSoundboardBackup(sounds, videoClips);
          }
        }}
      />

      <EditSoundModal
        sound={selectedSound}
        isOpen={isEditModalOpen}
        onClose={() => setIsEditModalOpen(false)}
        accentColor={settings.accentColor}
        onSave={handleUpdateSound}
      />

      {/* In-Game Always-On-Top Overlay Window */}
      {isOverlayOpen && (
        <InGameOverlayModal
          isOpen={isOverlayOpen}
          enableFrostedGlass={settings.enableFrostedGlass !== false}
          sounds={sounds}
          videoClips={videoClips}
          playlists={playlists}
          activeQueue={activeQueue}
          onCreatePlaylist={handleCreatePlaylist}
          onDuplicatePlaylist={handleDuplicatePlaylist}
          onUpdatePlaylist={handleUpdatePlaylist}
          onDeletePlaylist={handleDeletePlaylist}
          onImportYouTubePlaylist={handleImportYouTubePlaylist}
          onQueueAction={(payload) => {
            if (window.soundboardAPI?.sendIpcCommand) {
              window.soundboardAPI.sendIpcCommand('sync-queue-action', payload);
            } else {
              if (payload.action === 'next') handleQueueNext();
              else if (payload.action === 'prev') handleQueuePrev();
              else if (payload.action === 'shuffle') handleToggleQueueShuffle();
              else if (payload.action === 'repeat') handleCycleQueueRepeat();
              else if (payload.action === 'clear') handleQueueClear();
            }
          }}
          onPlayPlaylist={(pl, startIndex, shuffle) => {
            if (window.soundboardAPI?.sendIpcCommand) {
              window.soundboardAPI.sendIpcCommand('sync-play-playlist', {
                playlistId: pl.id,
                startIndex: startIndex ?? 0,
                shuffle: !!shuffle,
              });
            } else {
              playPlaylistQueue(pl, startIndex ?? 0, !!shuffle);
            }
          }}
          cardSize={settings.cardSize}
          onToggleCardSize={() =>
            handleSaveSettings({
              ...settings,
              cardSize: settings.cardSize === 'compact' ? 'normal' : 'compact',
            })
          }
          onVideoClipsChange={setVideoClips}
          onSoundAdded={(newSound) => {
            setSounds((prev) => (prev.some((s) => s.id === newSound.id) ? prev : [newSound, ...prev]));
            setSelectedSoundId(newSound.id);
          }}
          activeSoundIds={activeSoundIds}
          pausedSoundIds={pausedSoundIds}
          playbackProgressMap={playbackProgressMap}
          speakerVolume={settings.masterSpeakerVolume}
          partyMicVolume={settings.masterMicVolume ?? 100}
          micProjectionVolume={settings.micInputVolume}
          youtubeVolume={settings.youtubeVolume ?? 100}
          voiceClipVolume={settings.voiceClipVolume ?? 100}
          localSoundVolume={settings.localSoundVolume ?? 100}
          hearMyself={settings.hearMyself}
          recordDuration={settings.videoClipDuration || settings.recordDuration || 30}
          recordSource="all"
          onToggleHearMyself={handleToggleHearMyself}
          onStartRecordClip={handleTriggerVideoClip}
          onChangeRecordDuration={(dur) => {
            videoClipper.setDuration(dur);
            handleSaveSettings({ ...settings, recordDuration: dur, videoClipDuration: dur });
          }}
          onChangeRecordSource={(src) => {
            handleSaveSettings({ ...settings, recordSource: src });
          }}
          onPlaySound={handlePlaySound}
          onStopAll={handleStopAll}
          onClose={() => setIsOverlayOpen(false)}
          onSpeakerVolumeChange={(vol) => {
            audioEngine.setMasterSpeakerVolume(vol);
            handleSaveSettings({ ...settings, masterSpeakerVolume: vol });
          }}
          onPartyMicVolumeChange={(vol) => {
            audioEngine.setMasterMicVolume(vol);
            handleSaveSettings({ ...settings, masterMicVolume: vol });
          }}
          onMicProjectionVolumeChange={(vol) => {
            audioEngine.setMicInputVolume(vol);
            handleSaveSettings({ ...settings, micInputVolume: vol });
          }}
          onYoutubeVolumeChange={(vol) => {
            audioEngine.setCategoryVolume('youtube', vol);
            handleSaveSettings({ ...settings, youtubeVolume: vol });
          }}
          onVoiceClipVolumeChange={(vol) => {
            audioEngine.setCategoryVolume('clip', vol);
            handleSaveSettings({ ...settings, voiceClipVolume: vol });
          }}
          onLocalSoundVolumeChange={(vol) => {
            audioEngine.setCategoryVolume('local', vol);
            handleSaveSettings({ ...settings, localSoundVolume: vol });
          }}
          onReorderSounds={(newSounds) => {
            updateAndSaveSounds(newSounds);
          }}
          onUpdateSound={handleUpdateSound}
          onDuplicateSound={(sound) => handleDuplicateSound(sound)}
          onDeleteSound={(soundId) => {
            const target = sounds.find((s) => s.id === soundId);
            if (target && target.hotkey && window.soundboardAPI) {
              window.soundboardAPI.unregisterGlobalHotkey(target.hotkey);
            }
            const filtered = sounds.filter((s) => s.id !== soundId);
            updateAndSaveSounds(filtered);
            if (selectedSoundId === soundId) {
              setSelectedSoundId(filtered.length > 0 ? filtered[0].id : null);
            }
          }}
          onAddSound={() => {
            if (window.soundboardAPI?.showMainWindow) {
              window.soundboardAPI.showMainWindow();
            }
            setIsYouTubeModalOpen(true);
          }}
          accentColor={currentTheme.accent}
        />
      )}

      {/* Startup Update Alert Modal */}
      {startupUpdate && (
        <div className="fixed inset-0 z-[100000] flex items-center justify-center frosted-backdrop bg-black/35 p-4 animate-in fade-in duration-200">
          <div className="w-full max-w-md frosted-modal bg-[#0e1219]/42 backdrop-blur-2xl border border-white/[0.14] rounded-3xl shadow-[0_25px_80px_rgba(0,0,0,0.65),inset_0_1px_0_0_rgba(255,255,255,0.12)] overflow-hidden text-theme-primary flex flex-col">
            <header className="h-16 px-6 border-b border-white/[0.08] flex items-center justify-between frosted-modal-chrome shrink-0">
              <div>
                <h3 className="text-[15px] font-bold text-theme-primary flex items-center gap-2">
                  <span>New Version Available</span>
                  <span className="text-[12px] font-mono font-semibold text-accent">
                    {startupUpdate.latestVersion || startupUpdate.releaseName}
                  </span>
                </h3>
                <p className="text-[11px] text-theme-muted">
                  An update for PRISM is ready to download
                </p>
              </div>
              <button
                onClick={() => setStartupUpdate(null)}
                className="w-8 h-8 rounded-xl flex items-center justify-center text-theme-muted hover:text-theme-primary bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] transition-colors cursor-pointer"
              >
                <X size={15} />
              </button>
            </header>

            <div className="p-6 space-y-4">

            {startupUpdate.releaseNotes && (
              <div className="pt-3 border-t border-white/[0.08] text-[11.5px] text-theme-secondary max-h-40 overflow-y-auto whitespace-pre-wrap font-mono leading-relaxed">
                {startupUpdate.releaseNotes}
              </div>
            )}

            {updateError && (
              <div className="p-3 bg-red-500/10 border border-red-500/30 text-red-400 rounded-[10px] text-[11.5px]">
                {updateError}
              </div>
            )}

            {isUpdatingApp && (
              <div className="space-y-2 pt-2">
                <div className="flex items-center justify-between text-[12px]">
                  <span className="text-theme-primary font-semibold flex items-center gap-2">
                    <RefreshCw size={13} className="animate-spin text-accent" />
                    <span>Downloading update installer...</span>
                  </span>
                  <span className="text-accent font-mono font-bold">
                    {updateProgressPercent}%
                  </span>
                </div>
                <div className="w-full h-2.5 bg-black/50 rounded-full overflow-hidden border border-white/10">
                  <div
                    className="h-full bg-accent rounded-full transition-all duration-150"
                    style={{ width: `${updateProgressPercent}%` }}
                  />
                </div>
                <p className="text-[11px] text-theme-muted">
                  {updateProgressPercent >= 100
                    ? 'Installing update silently and restarting PRISM...'
                    : 'The app will close and update automatically when finished.'}
                </p>
              </div>
            )}
            </div>

            {!isUpdatingApp && (
              <footer className="h-16 px-6 border-t border-white/[0.08] flex items-center justify-between frosted-modal-chrome shrink-0">
                <button
                  onClick={() => {
                    if (window.soundboardAPI?.openExternal && startupUpdate.releaseUrl) {
                      window.soundboardAPI.openExternal(startupUpdate.releaseUrl);
                    }
                  }}
                  className="text-[11.5px] text-theme-muted hover:text-theme-primary transition-colors cursor-pointer flex items-center gap-1.5"
                >
                  <span>View Release Notes</span>
                  <ExternalLink size={12} />
                </button>

                <div className="flex items-center gap-3">
                  <button
                    onClick={() => setStartupUpdate(null)}
                    className="px-4 py-2 rounded-xl text-[12px] font-semibold text-slate-300 hover:text-white bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] transition-colors cursor-pointer"
                  >
                    Later
                  </button>
                  <button
                    onClick={async () => {
                      const downloadUrl = startupUpdate.downloadUrl;
                      if (!downloadUrl) {
                        if (window.soundboardAPI?.openExternal && startupUpdate.releaseUrl) {
                          window.soundboardAPI.openExternal(startupUpdate.releaseUrl);
                        }
                        setStartupUpdate(null);
                        return;
                      }

                      setIsUpdatingApp(true);
                      setUpdateError(null);
                      setUpdateProgressPercent(0);

                      if (window.soundboardAPI?.downloadAndInstallUpdate) {
                        const res = await window.soundboardAPI.downloadAndInstallUpdate(downloadUrl);
                        if (!res.success) {
                          setIsUpdatingApp(false);
                          setUpdateError(res.error || 'Failed to download or install update.');
                        }
                      } else if (window.soundboardAPI?.openExternal) {
                        window.soundboardAPI.openExternal(downloadUrl);
                        setStartupUpdate(null);
                      }
                    }}
                    style={{
                      backgroundColor: 'var(--accent-color)',
                    }}
                    className="flex items-center gap-2 px-5 py-2 rounded-xl text-[12px] font-bold text-black hover:brightness-110 active:scale-95 transition-all cursor-pointer shadow-md"
                  >
                    <Download size={14} />
                    <span>Update Now</span>
                  </button>
                </div>
              </footer>
            )}
          </div>
        </div>
      )}

      {/* Fullscreen Interactive Video Player Modal */}
      {activePlayingVideo && (
        <VideoPlayerModal
          clip={activePlayingVideo}
          accentColor={settings.accentColor}
          initialTrimMode={openVideoInTrimMode}
          originRect={videoOriginRect}
          onClose={() => {
            setActivePlayingVideo(null);
            setVideoOriginRect(null);
            setOpenVideoInTrimMode(false);
          }}
          onOpenFolder={() => {
            if (window.soundboardAPI?.showItemInFolder) {
              window.soundboardAPI.showItemInFolder(activePlayingVideo.filePath);
            }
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
            setVideoClips((prev) =>
              prev.map((c) => (c.id === activePlayingVideo.id ? { ...c, title: newTitle } : c))
            );
            setActivePlayingVideo((prev) => (prev ? { ...prev, title: newTitle } : null));
          }}
          availableGames={availableClipGames}
          onChangeGame={(newGame) => handleUpdateVideoClipGame(activePlayingVideo.id, newGame)}
          onDelete={async () => {
            if (window.soundboardAPI?.deleteVideoClip) {
              await window.soundboardAPI.deleteVideoClip(activePlayingVideo.id);
            }
            setVideoClips((prev) => prev.filter((c) => c.id !== activePlayingVideo.id));
          }}
          onExtractToSoundboard={async () => {
            if (window.soundboardAPI?.extractAudioFromVideoClip) {
              const newSound = await window.soundboardAPI.extractAudioFromVideoClip(activePlayingVideo);
              if (newSound) {
                setSounds((prev) => (prev.some((s) => s.id === newSound.id) ? prev : [newSound, ...prev]));
                setActiveView('sounds');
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
                if (saveAsNew) {
                  setVideoClips((prev) => [trimmed, ...prev.filter((c) => c.id !== trimmed.id)]);
                  setActivePlayingVideo(trimmed);
                } else {
                  setVideoClips((prev) => prev.map((c) => (c.id === trimmed.id ? trimmed : c)));
                  setActivePlayingVideo(trimmed);
                }
              }
            }
          }}
        />
      )}

      {/* Mandatory VB-CABLE Driver Setup Modal */}
      <VBCableSetupModal
        isOpen={isVBCableModalOpen}
        onComplete={() => {
          setIsVBCableModalOpen(false);
          audioEngine.setupAudioGraph();
        }}
        accentColor={settings.accentColor}
      />
    </div>
  );
};

export default App;
