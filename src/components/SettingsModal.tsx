import React, { useState, useEffect, useRef } from 'react';
import {
  X,
  Mic,
  Sliders,
  Play,
  Headphones,
  Radio,
  Download,
  AlertTriangle,
  CheckCircle2,
  ShieldCheck,
  Check,
  FolderOpen,
  UploadCloud,
  DownloadCloud,
  Clapperboard,
  Volume2,
  VolumeX,
  RefreshCw,
  Power,
  RotateCcw,
  ExternalLink,
  Sparkles,
  Video,
  Trash2,
  Palette,
  Gamepad2,
  Plus,
  Tv,
  Scissors,
  Music,
} from 'lucide-react';
import { AudioSettings } from '../types';
import { audioEngine } from '../services/audioEngine';
import { videoClipper } from '../services/videoClipper';
import { getTheme, getContrastColor, THEMES, applyThemeToDom } from '../themes';
import prismLogo from '../assets/Prism.png';
import { Slider } from './Slider';

interface SettingsModalProps {
  isOpen: boolean;
  initialTab?: 'devices' | 'volume' | 'voice' | 'clipping' | 'games' | 'hotkeys' | 'theme' | 'general' | 'backup' | 'updates';
  settings: AudioSettings;
  onClose: () => void;
  onSaveSettings: (settings: AudioSettings, immediate?: boolean) => void;
  onReloadSounds?: () => void;
  deletedCount?: number;
  onOpenDeletedArchive?: () => void;
  sounds?: any[];
  videoClips?: any[];
  onOpenClearAllModal?: () => void;
}

// Sleek iOS/macOS-style pill switch toggle
const ToggleSwitch: React.FC<{
  checked: boolean;
  onChange: (checked: boolean) => void;
  accent?: string;
  disabled?: boolean;
}> = ({ checked, onChange, accent = 'var(--accent-color)', disabled = false }) => {
  const thumbColor = checked
    ? accent.startsWith('#')
      ? getContrastColor(accent)
      : 'var(--accent-contrast, #0b0b0d)'
    : '#d4d4d8';

  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => !disabled && onChange(!checked)}
      style={checked ? { backgroundColor: accent } : undefined}
      className={`w-11 h-6 rounded-full border transition-colors relative inline-flex items-center cursor-pointer flex-shrink-0 disabled:opacity-40 select-none ${
        checked
          ? 'border-transparent'
          : 'bg-white/[0.07] border-white/[0.14] hover:border-white/[0.22]'
      }`}
    >
      <span
        style={{ backgroundColor: thumbColor }}
        className={`block w-4 h-4 rounded-full shadow-sm transition-transform ${
          checked ? 'translate-x-[23px]' : 'translate-x-[3px]'
        }`}
      />
    </button>
  );
};

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  initialTab,
  settings,
  onClose,
  onSaveSettings,
  onReloadSounds,
  deletedCount = 0,
  onOpenDeletedArchive,
  sounds,
  videoClips,
  onOpenClearAllModal,
}) => {
  const [localSettings, setLocalSettings] = useState<AudioSettings>(settings);
  const localSettingsRef = useRef<AudioSettings>(localSettings);
  localSettingsRef.current = localSettings;
  const [backupMsg, setBackupMsg] = useState<{ text: string; error?: boolean } | null>(null);
  const [inputDevices, setInputDevices] = useState<MediaDeviceInfo[]>([]);
  const [outputDevices, setOutputDevices] = useState<MediaDeviceInfo[]>([]);
  const [recordingPanic, setRecordingPanic] = useState(false);
  const [recordingPlaylistPanic, setRecordingPlaylistPanic] = useState(false);
  const [recordingRepeatLast, setRecordingRepeatLast] = useState(false);
  const [recordingOverlay, setRecordingOverlay] = useState(false);
  const [recordingRecordClip, setRecordingRecordClip] = useState(false);
  const [recordingVideoClip, setRecordingVideoClip] = useState(false);
  const [activeTab, setActiveTab] = useState<'devices' | 'volume' | 'voice' | 'clipping' | 'games' | 'hotkeys' | 'theme' | 'general' | 'backup' | 'updates'>('devices');
  const [newAliasRaw, setNewAliasRaw] = useState('');
  const [newAliasDisplay, setNewAliasDisplay] = useState('');
  const [micLevel, setMicLevel] = useState<number>(0);
  const [rawDb, setRawDb] = useState<number>(-100);
  const [isGateOpen, setIsGateOpen] = useState<boolean>(true);
  const [installingDriver, setInstallingDriver] = useState(false);

  // Update Checker State
  const [isCheckingUpdate, setIsCheckingUpdate] = useState(false);
  const [updateResult, setUpdateResult] = useState<{
    hasUpdate: boolean;
    currentVersion: string;
    latestVersion?: string;
    releaseName?: string;
    releaseNotes?: string;
    releaseUrl?: string;
    downloadUrl?: string;
    error?: string;
    message?: string;
    owner?: string;
    repo?: string;
  } | null>(null);
  const [storagePaths, setStoragePaths] = useState<{ root: string; sounds: string; videos: string } | null>(null);
  const [isRelocatingStorage, setIsRelocatingStorage] = useState(false);
  const [storageRelocateMsg, setStorageRelocateMsg] = useState<{ text: string; error?: boolean } | null>(null);
  const [isResettingApp, setIsResettingApp] = useState(false);
  const [showResetConfirm, setShowResetConfirm] = useState(false);

  const handleFactoryReset = async () => {
    setIsResettingApp(true);
    try {
      if (window.soundboardAPI?.resetAllAppData) {
        await window.soundboardAPI.resetAllAppData();
      }
      window.location.reload();
    } catch (err) {
      console.error('Reset error:', err);
      setIsResettingApp(false);
    }
  };

  const [isDownloadingUpdate, setIsDownloadingUpdate] = useState(false);
  const [downloadProgressPercent, setDownloadProgressPercent] = useState<number>(0);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  useEffect(() => {
    if (window.soundboardAPI?.getStorageDirectories) {
      window.soundboardAPI.getStorageDirectories().then(setStoragePaths).catch(() => {});
    }
  }, [isOpen]);

  const handleChangeStorageFolder = async () => {
    if (!window.soundboardAPI?.selectStorageFolderDialog || !window.soundboardAPI?.changeStorageLocation) return;
    try {
      const selected = await window.soundboardAPI.selectStorageFolderDialog();
      if (!selected) return;

      setIsRelocatingStorage(true);
      setStorageRelocateMsg({ text: 'Moving existing sounds and video files to new folder...' });

      const res = await window.soundboardAPI.changeStorageLocation(selected);
      if (res.success) {
        setStoragePaths({ root: res.root, sounds: res.sounds, videos: res.videos });
        setLocalSettings((prev) => ({ ...prev, storageLocation: res.root }));
        setStorageRelocateMsg({ text: `Successfully migrated all files to: ${res.root}` });
        if (onReloadSounds) onReloadSounds();
      } else {
        setStorageRelocateMsg({ text: res.error || 'Failed to move storage folder.', error: true });
      }
    } catch (e: any) {
      setStorageRelocateMsg({ text: e.message || 'Error changing storage location.', error: true });
    } finally {
      setIsRelocatingStorage(false);
    }
  };

  useEffect(() => {
    if (window.soundboardAPI?.onUpdateDownloadProgress) {
      return window.soundboardAPI.onUpdateDownloadProgress((progress) => {
        setIsDownloadingUpdate(true);
        setDownloadProgressPercent(progress.percent);
      });
    }
  }, []);

  useEffect(() => {
    const unsubBackup = window.soundboardAPI?.onBackupProgress?.((progress) => {
      setBackupMsg({ text: `[${progress.percent}%] ${progress.detail}` });
    });
    const unsubRelocate = window.soundboardAPI?.onStorageRelocationProgress?.((progress) => {
      setStorageRelocateMsg({ text: `[${progress.percent}%] ${progress.detail}` });
    });
    return () => {
      if (unsubBackup) unsubBackup();
      if (unsubRelocate) unsubRelocate();
    };
  }, []);

  useEffect(() => {
    setLocalSettings(settings);
  }, [settings, isOpen]);

  useEffect(() => {
    if (isOpen && initialTab) {
      setActiveTab(initialTab);
    }
  }, [isOpen, initialTab]);

  const currentTheme = getTheme(localSettings.theme, localSettings.accentColor);
  const accent = currentTheme.accent || 'var(--accent-color)';

  const refreshDevices = async () => {
    try {
      const devs = await navigator.mediaDevices.enumerateDevices();
      const ins = devs.filter((d) => d.kind === 'audioinput');
      const outs = devs.filter((d) => d.kind === 'audiooutput');

      setInputDevices(ins);
      setOutputDevices(outs);

      // Auto-detect virtual output cable
      const virtualCable = outs.find((d) =>
        d.label.toLowerCase().includes('cable input') ||
        d.label.toLowerCase().includes('vb-audio') ||
        d.label.toLowerCase().includes('voicemod')
      );

      if (virtualCable && !localSettings.secondaryDeviceId) {
        setLocalSettings((prev) => ({
          ...prev,
          secondaryDeviceId: virtualCable.deviceId,
          isSecondaryEnabled: true,
        }));
      }
    } catch (err) {
      console.warn('Failed to enumerate devices:', err);
    }
  };

  useEffect(() => {
    if (isOpen) {
      refreshDevices();
    }
  }, [isOpen]);

  // Real-time microphone VU level polling (throttled to ~20fps to avoid excessive React re-renders)
  useEffect(() => {
    if (!isOpen || (activeTab !== 'voice' && activeTab !== 'devices')) return;

    let lastLvl = -1;
    let lastDb = -999;
    let lastGate: boolean | null = null;

    const intervalId = setInterval(() => {
      const lvl = audioEngine.getMicLevel() / 100;
      const db = Math.round(audioEngine.getRawMicDb());
      const gateOpen = audioEngine.getIsGateOpen();

      if (Math.abs(lvl - lastLvl) > 0.005) {
        lastLvl = lvl;
        setMicLevel(lvl);
      }
      if (db !== lastDb) {
        lastDb = db;
        setRawDb(db);
      }
      if (gateOpen !== lastGate) {
        lastGate = gateOpen;
        setIsGateOpen(gateOpen);
      }
    }, 50);

    return () => {
      clearInterval(intervalId);
    };
  }, [isOpen, activeTab]);

  // Hotkey recorder listener
  useEffect(() => {
    if (!recordingPanic && !recordingPlaylistPanic && !recordingRepeatLast && !recordingOverlay && !recordingRecordClip && !recordingVideoClip) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();

      const parts: string[] = [];
      if (e.ctrlKey) parts.push('Ctrl');
      if (e.altKey) parts.push('Alt');
      if (e.shiftKey) parts.push('Shift');
      if (e.metaKey) parts.push('Win');

      if (e.key === 'Escape' && !e.ctrlKey && !e.altKey && !e.shiftKey && !e.metaKey) {
        if (recordingPanic) {
          setLocalSettings((prev) => ({ ...prev, panicHotkey: 'Escape' }));
          setRecordingPanic(false);
          return;
        } else {
          setRecordingPlaylistPanic(false);
          setRecordingRepeatLast(false);
          setRecordingOverlay(false);
          setRecordingRecordClip(false);
          setRecordingVideoClip(false);
          return;
        }
      }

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

      if (!['Control', 'Alt', 'Shift', 'Meta'].includes(e.key)) {
        if (!parts.includes(key)) {
          parts.push(key);
        }
      }

      if (parts.length > 0) {
        const chord = parts.join('+');
        if (recordingPanic) {
          setLocalSettings((prev) => ({ ...prev, panicHotkey: chord }));
          setRecordingPanic(false);
        } else if (recordingPlaylistPanic) {
          setLocalSettings((prev) => ({ ...prev, playlistPanicHotkey: chord }));
          setRecordingPlaylistPanic(false);
        } else if (recordingRepeatLast) {
          setLocalSettings((prev) => ({ ...prev, repeatLastHotkey: chord }));
          setRecordingRepeatLast(false);
        } else if (recordingOverlay) {
          setLocalSettings((prev) => ({ ...prev, overlayHotkey: chord }));
          setRecordingOverlay(false);
        } else if (recordingRecordClip) {
          setLocalSettings((prev) => ({ ...prev, recordHotkey: chord }));
          setRecordingRecordClip(false);
        } else if (recordingVideoClip) {
          setLocalSettings((prev) => ({ ...prev, videoClipHotkey: chord }));
          setRecordingVideoClip(false);
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [recordingPanic, recordingPlaylistPanic, recordingRepeatLast, recordingOverlay, recordingRecordClip, recordingVideoClip]);

  if (!isOpen) return null;

  const handleTestAudio = async (deviceId: string) => {
    try {
      const AudioCtxClass = window.AudioContext || (window as any).webkitAudioContext;
      const ctx = new AudioCtxClass();
      if (deviceId && deviceId !== 'default' && deviceId !== 'communications' && 'setSinkId' in ctx) {
        try {
          await (ctx as any).setSinkId(deviceId);
        } catch (e) {}
      }
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(520, ctx.currentTime);
      gain.gain.setValueAtTime(0.2, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.onended = () => {
        ctx.close().catch(() => {});
      };
      osc.start();
      osc.stop(ctx.currentTime + 0.35);
    } catch (e) {
      console.warn('Test audio error:', e);
    }
  };

  const handleInstallDriver = async () => {
    setInstallingDriver(true);
    try {
      if (window.soundboardAPI?.installVirtualDriver) {
        const res = await window.soundboardAPI.installVirtualDriver();
        if (res) {
          await refreshDevices();
          alert('Driver installer launched! Follow the on-screen prompts, then click Refresh.');
        } else {
          alert('Could not start driver installation.');
        }
      } else {
        alert('Driver installer API not available in this environment.');
      }
    } catch (e: any) {
      alert('Driver installation failed: ' + e.message);
    } finally {
      setInstallingDriver(false);
    }
  };

  const handleBackupExport = async () => {
    if (window.soundboardAPI?.exportSoundboardBackup) {
      const res = await window.soundboardAPI.exportSoundboardBackup(sounds, videoClips);
      if (res) {
        setBackupMsg({ text: 'Backup exported successfully!' });
      } else {
        setBackupMsg({ text: 'Export cancelled or failed.', error: true });
      }
    }
  };

  const handleBackupImport = async () => {
    if (window.soundboardAPI?.importSoundboardBackup) {
      const res = await window.soundboardAPI.importSoundboardBackup();
      if (res) {
        if (res.settings) {
          setLocalSettings(res.settings);
          const restoredTheme = getTheme(res.settings.theme, res.settings.accentColor);
          applyThemeToDom(restoredTheme);
          const frostedEnabled = res.settings.enableFrostedGlass !== false;
          document.documentElement.classList.toggle('no-frosted-glass', !frostedEnabled);
          if (document.body) {
            document.body.style.backgroundColor = frostedEnabled ? 'transparent' : '#090b10';
          }
        }
        setBackupMsg({ text: 'Backup imported successfully! Manifest, media, and settings restored.' });
        if (onReloadSounds) await onReloadSounds();
      } else {
        setBackupMsg({ text: 'Import cancelled or failed.', error: true });
      }
    }
  };

  const handleCheckUpdates = async () => {
    if (!window.soundboardAPI?.checkAppUpdates) return;
    setIsCheckingUpdate(true);
    setUpdateResult(null);
    try {
      const res = await window.soundboardAPI.checkAppUpdates();
      setUpdateResult(res);
    } catch (e: any) {
      setUpdateResult({
        hasUpdate: false,
        currentVersion: '1.7.14',
        error: e?.message || 'Failed to check updates.',
      });
    } finally {
      setIsCheckingUpdate(false);
    }
  };

  const handleSave = () => {
    if (localSettings.videoClipDuration) {
      videoClipper.setDuration(localSettings.videoClipDuration);
    }
    const finalTheme = getTheme(localSettings.theme, localSettings.accentColor);
    applyThemeToDom(finalTheme);
    if (window.soundboardAPI?.sendIpcCommand) {
      window.soundboardAPI.sendIpcCommand('sync-settings-changed', localSettings);
    }
    onSaveSettings(localSettings, true);
    onClose();
  };

  const handleClose = () => {
    const originalTheme = getTheme(localSettings.theme, localSettings.accentColor);
    applyThemeToDom(originalTheme);
    onClose();
  };

  const virtualOutput = outputDevices.find(
    (d) =>
      d.label.toLowerCase().includes('cable input') ||
      d.label.toLowerCase().includes('vb-audio') ||
      d.label.toLowerCase().includes('voicemod')
  );

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center frosted-backdrop bg-black/35 p-4 animate-in fade-in duration-150 select-none"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-4xl frosted-modal bg-[#0e1219]/42 backdrop-blur-2xl border border-white/[0.14] rounded-3xl shadow-[0_25px_80px_rgba(0,0,0,0.65),inset_0_1px_0_0_rgba(255,255,255,0.12)] flex overflow-hidden h-[680px] max-h-[92vh] transition-all duration-150"
      >
        {/* Left Navigation Sidebar */}
        <aside className="w-64 min-w-[256px] frosted-modal-chrome bg-white/[0.03] border-r border-white/[0.08] flex flex-col justify-between p-5 select-none">
          <div className="space-y-6">
            {/* Header: Logo and App Title */}
            <div className="flex items-center gap-3 px-2 py-1">
              <div className="w-8 h-8 rounded-xl bg-white/[0.05] border border-white/[0.1] flex items-center justify-center shadow-sm">
                <img src={prismLogo} alt="Prism" className="w-5 h-5 object-contain" />
              </div>
              <div>
                <h2 className="text-[14px] font-black tracking-wide text-theme-primary flex items-center gap-1.5">
                  PRISM <span style={{ color: accent }}>SETTINGS</span>
                </h2>
                <span className="text-[10px] font-mono font-bold text-theme-muted">v1.7.14</span>
              </div>
            </div>

            {/* Navigation Category Groups */}
            <nav className="space-y-4">
              {/* Group 1: Audio */}
              <div className="space-y-1">
                <span className="px-3 text-[10px] font-bold uppercase tracking-wider text-theme-muted">
                  Audio
                </span>
                <button
                  type="button"
                  onClick={() => setActiveTab('devices')}
                  className={`w-full px-3 py-2 rounded-xl text-[12.5px] font-bold flex items-center gap-3 transition-all cursor-pointer ${
                    activeTab === 'devices'
                      ? 'bg-white/[0.08] text-white'
                      : 'text-theme-secondary hover:text-theme-primary hover:bg-white/[0.04]'
                  }`}
                >
                  <Radio
                    size={16}
                    style={activeTab === 'devices' ? { color: accent } : undefined}
                    className="flex-shrink-0"
                  />
                  <span>Audio Devices</span>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('volume')}
                  className={`w-full px-3 py-2 rounded-xl text-[12.5px] font-bold flex items-center gap-3 transition-all cursor-pointer ${
                    activeTab === 'volume'
                      ? 'bg-white/[0.08] text-white'
                      : 'text-theme-secondary hover:text-theme-primary hover:bg-white/[0.04]'
                  }`}
                >
                  <Volume2
                    size={16}
                    style={activeTab === 'volume' ? { color: accent } : undefined}
                    className="flex-shrink-0"
                  />
                  <span>Volume Controls</span>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('voice')}
                  className={`w-full px-3 py-2 rounded-xl text-[12.5px] font-bold flex items-center gap-3 transition-all cursor-pointer ${
                    activeTab === 'voice'
                      ? 'bg-white/[0.08] text-white'
                      : 'text-theme-secondary hover:text-theme-primary hover:bg-white/[0.04]'
                  }`}
                >
                  <Mic
                    size={16}
                    style={activeTab === 'voice' ? { color: accent } : undefined}
                    className="flex-shrink-0"
                  />
                  <span>Voice &amp; Noise Gate</span>
                </button>
              </div>

              {/* Group 2: Clipping & Controls */}
              <div className="space-y-1">
                <span className="px-3 text-[10px] font-bold uppercase tracking-wider text-theme-muted">
                  Clipping &amp; Controls
                </span>
                <button
                  type="button"
                  onClick={() => setActiveTab('clipping')}
                  className={`w-full px-3 py-2 rounded-xl text-[12.5px] font-bold flex items-center gap-3 transition-all cursor-pointer ${
                    activeTab === 'clipping'
                      ? 'bg-white/[0.08] text-white'
                      : 'text-theme-secondary hover:text-theme-primary hover:bg-white/[0.04]'
                  }`}
                >
                  <Clapperboard
                    size={16}
                    style={activeTab === 'clipping' ? { color: accent } : undefined}
                    className="flex-shrink-0"
                  />
                  <span>Clipping &amp; Replay</span>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('games')}
                  className={`w-full px-3 py-2 rounded-xl text-[12.5px] font-bold flex items-center gap-3 transition-all cursor-pointer ${
                    activeTab === 'games'
                      ? 'bg-white/[0.08] text-white'
                      : 'text-theme-secondary hover:text-theme-primary hover:bg-white/[0.04]'
                  }`}
                >
                  <Gamepad2
                    size={16}
                    style={activeTab === 'games' ? { color: accent } : undefined}
                    className="flex-shrink-0"
                  />
                  <span>Game Names</span>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('hotkeys')}
                  className={`w-full px-3 py-2 rounded-xl text-[12.5px] font-bold flex items-center gap-3 transition-all cursor-pointer ${
                    activeTab === 'hotkeys'
                      ? 'bg-white/[0.08] text-white'
                      : 'text-theme-secondary hover:text-theme-primary hover:bg-white/[0.04]'
                  }`}
                >
                  <Sliders
                    size={16}
                    style={activeTab === 'hotkeys' ? { color: accent } : undefined}
                    className="flex-shrink-0"
                  />
                  <span>Global Hotkeys</span>
                </button>
              </div>

              {/* Group 3: Appearance */}
              <div className="space-y-1">
                <span className="px-3 text-[10px] font-bold uppercase tracking-wider text-theme-muted">
                  Appearance
                </span>
                <button
                  type="button"
                  onClick={() => setActiveTab('theme')}
                  className={`w-full px-3 py-2 rounded-xl text-[12.5px] font-bold flex items-center gap-3 transition-all cursor-pointer ${
                    activeTab === 'theme'
                      ? 'bg-white/[0.08] text-white'
                      : 'text-theme-secondary hover:text-theme-primary hover:bg-white/[0.04]'
                  }`}
                >
                  <Palette
                    size={16}
                    style={activeTab === 'theme' ? { color: accent } : undefined}
                    className="flex-shrink-0"
                  />
                  <span>Appearance</span>
                </button>
              </div>

              {/* Group 4: System */}
              <div className="space-y-1">
                <span className="px-3 text-[10px] font-bold uppercase tracking-wider text-theme-muted">
                  System
                </span>
                <button
                  type="button"
                  onClick={() => setActiveTab('general')}
                  className={`w-full px-3 py-2 rounded-xl text-[12.5px] font-bold flex items-center gap-3 transition-all cursor-pointer ${
                    activeTab === 'general'
                      ? 'bg-white/[0.08] text-white'
                      : 'text-theme-secondary hover:text-theme-primary hover:bg-white/[0.04]'
                  }`}
                >
                  <Power
                    size={16}
                    style={activeTab === 'general' ? { color: accent } : undefined}
                    className="flex-shrink-0"
                  />
                  <span>General &amp; Startup</span>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('backup')}
                  className={`w-full px-3 py-2 rounded-xl text-[12.5px] font-bold flex items-center gap-3 transition-all cursor-pointer ${
                    activeTab === 'backup'
                      ? 'bg-white/[0.08] text-white'
                      : 'text-theme-secondary hover:text-theme-primary hover:bg-white/[0.04]'
                  }`}
                >
                  <FolderOpen
                    size={16}
                    style={activeTab === 'backup' ? { color: accent } : undefined}
                    className="flex-shrink-0"
                  />
                  <span>Storage &amp; Backup</span>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('updates')}
                  className={`w-full px-3 py-2 rounded-xl text-[12.5px] font-bold flex items-center justify-between transition-all cursor-pointer ${
                    activeTab === 'updates'
                      ? 'bg-white/[0.08] text-white'
                      : 'text-theme-secondary hover:text-theme-primary hover:bg-white/[0.04]'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <RefreshCw
                      size={16}
                      style={activeTab === 'updates' ? { color: accent } : undefined}
                      className={`flex-shrink-0 ${isCheckingUpdate ? 'animate-spin' : ''}`}
                    />
                    <span>Updates</span>
                  </div>
                  {updateResult?.hasUpdate && (
                    <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                  )}
                </button>
              </div>
            </nav>
          </div>

          {/* Sidebar Footer Info */}
          <div className="px-3 pt-4 border-t border-white/[0.08] flex flex-col gap-1">
            <span className="text-[11px] font-medium text-theme-muted">PRISM</span>
            <span className="text-[10px] text-theme-muted/70">Production Release</span>
          </div>
        </aside>

        {/* Right Content Area */}
        <main className="flex-1 flex flex-col bg-transparent overflow-hidden">
          {/* Main Top Header */}
          <header className="h-16 px-8 border-b border-white/[0.08] flex items-center justify-between frosted-modal-chrome bg-white/[0.025] shrink-0">
            <div>
              <h3 className="text-[15px] font-bold text-theme-primary tracking-wide">
                {activeTab === 'devices' && 'Audio Devices & Routing'}
                {activeTab === 'volume' && 'Volume Controls'}
                {activeTab === 'voice' && 'Microphone & Noise Gate'}
                {activeTab === 'clipping' && 'Clipping & Video Replay'}
                {activeTab === 'games' && 'Game Name Aliases'}
                {activeTab === 'hotkeys' && 'Global Shortcuts & Keybindings'}
                {activeTab === 'theme' && 'Appearance & Layout'}
                {activeTab === 'general' && 'General & Startup Behavior'}
                {activeTab === 'backup' && 'Storage, Backup & Maintenance'}
                {activeTab === 'updates' && 'Application Updates'}
              </h3>
              <p className="text-[11px] text-theme-muted">
                {activeTab === 'devices' && 'Configure physical microphones, headsets, and virtual cables'}
                {activeTab === 'volume' && 'Independently balance soundboard output for your headphones and virtual mic'}
                {activeTab === 'voice' && 'Real-time VU meter, sensitivity threshold, and voice projection'}
                {activeTab === 'clipping' && 'Configure video replay quality (FPS, resolution, length) and audio clip duration'}
                {activeTab === 'games' && 'Rename detected process names (e.g. FortniteClient → Fortnite) while still detecting them'}
                {activeTab === 'hotkeys' && 'Assign global shortcuts for clipping, overlay HUD, repeat, and stop all'}
                {activeTab === 'theme' && 'Choose card size density, dark theme, and accent color'}
                {activeTab === 'general' && 'Control Windows startup launch and system tray behavior'}
                {activeTab === 'backup' && 'Manage your media storage directory, backups, and recycle bin'}
                {activeTab === 'updates' && 'Check for updates and install the latest release'}
              </p>
            </div>

            <button
              type="button"
              onClick={handleClose}
              className="w-8 h-8 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] text-theme-secondary hover:text-theme-primary flex items-center justify-center transition-colors cursor-pointer"
              title="Close Settings (Esc)"
            >
              <X size={15} />
            </button>
          </header>

          {/* Scrollable Settings Panel */}
          <div className="flex-1 overflow-y-auto p-8 space-y-5 bg-transparent">
            {/* TAB 1: AUDIO DEVICES */}
            {activeTab === 'devices' && (
              <div className="divide-y divide-white/[0.07] animate-in fade-in duration-100">
                {/* Virtual Microphone Status Banner */}
                {virtualOutput ? (
                  <div className="pb-5 flex items-center justify-between">
                    <div className="flex items-center gap-3.5">
                      <CheckCircle2 size={18} className="text-emerald-400 shrink-0" />
                      <div>
                        <h4 className="text-[13px] font-bold text-theme-primary flex items-center gap-2">
                          <span>Virtual Microphone Ready</span>
                          <span className="text-[11px] text-emerald-400 font-medium">
                            · Connected
                          </span>
                        </h4>
                        <p className="text-[11.5px] text-theme-muted mt-0.5">
                          Routing through <span className="text-theme-secondary font-semibold">{virtualOutput.label}</span>. In Discord or games, choose <span className="text-theme-primary font-medium">CABLE Output</span> as your microphone.
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={refreshDevices}
                      title="Refresh audio devices"
                      className="p-2 rounded-lg bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.1] text-theme-secondary hover:text-theme-primary transition-colors cursor-pointer"
                    >
                      <RefreshCw size={14} />
                    </button>
                  </div>
                ) : (
                  <div className="pb-5 flex flex-col gap-3">
                    <div className="flex items-start gap-3.5">
                      <div className="w-10 h-10 rounded-xl bg-amber-500/20 flex items-center justify-center text-amber-500 flex-shrink-0 mt-0.5">
                        <AlertTriangle size={20} />
                      </div>
                      <div className="flex-1">
                        <h4 className="text-[13.5px] font-bold text-theme-primary">
                          Virtual Audio Cable Driver Required
                        </h4>
                        <p className="text-[11.5px] text-theme-secondary leading-relaxed mt-0.5">
                          Windows requires the virtual audio pipe so Discord, Steam, TeamSpeak, and games can hear your soundboard audio as a microphone.
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-3 pt-1">
                      <button
                        type="button"
                        onClick={handleInstallDriver}
                        disabled={installingDriver}
                        style={{ backgroundColor: accent }}
                        className="px-4 py-2 rounded-xl text-[12px] font-bold text-black hover:brightness-110 active:scale-95 flex items-center gap-2 transition-all shadow-md cursor-pointer disabled:opacity-50"
                      >
                        <Download size={14} />
                        <span>{installingDriver ? 'Installing Driver...' : '1-Click Install Virtual Microphone'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={refreshDevices}
                        className="px-3.5 py-2 rounded-xl text-[11.5px] font-semibold text-theme-secondary hover:text-theme-primary bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.1] transition-colors cursor-pointer"
                      >
                        Refresh
                      </button>
                    </div>
                  </div>
                )}

                {/* 1. PHYSICAL MICROPHONE */}
                <div className="py-5 first:pt-0 last:pb-0 space-y-3.5">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2.5 text-theme-primary">
                      <Mic size={17} style={{ color: accent }} />
                      <span className="text-[13.5px] font-bold">1. Physical Microphone (Voice Input)</span>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="flex items-center gap-1 text-[11px] text-emerald-400 font-medium">
                        <ShieldCheck size={12} /> Anti-Loop Active
                      </span>
                      <div className="flex items-center gap-2 select-none">
                        <span className="text-[11.5px] font-semibold text-theme-secondary">
                          Pass-Through
                        </span>
                        <ToggleSwitch
                          checked={localSettings.isMicPassThroughEnabled !== false}
                          onChange={(checked) =>
                            setLocalSettings((prev) => ({ ...prev, isMicPassThroughEnabled: checked }))
                          }
                          accent={accent}
                        />
                      </div>
                    </div>
                  </div>

                  <p className="text-[11.5px] text-theme-muted">
                    Your real headset or desktop microphone. Pass-through feeds your real voice directly into the virtual cable alongside soundboard sounds.
                  </p>

                  <select
                    value={localSettings.inputDeviceId}
                    onChange={(e) =>
                      setLocalSettings((prev) => ({ ...prev, inputDeviceId: e.target.value }))
                    }
                    className="w-full p-3 bg-white/[0.04] border border-white/[0.1] rounded-xl text-[12.5px] text-theme-primary focus:outline-none focus:border-accent/50 transition-colors cursor-pointer"
                  >
                    <option value="">Default Microphone (Windows System Default)</option>
                    {inputDevices.map((d) => (
                      <option key={d.deviceId} value={d.deviceId}>
                        {d.label || `Microphone (${d.deviceId.slice(0, 8)})`}
                      </option>
                    ))}
                  </select>
                </div>

                {/* 2. HEADPHONES / MONITOR */}
                <div className="py-5 first:pt-0 last:pb-0 space-y-3.5">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2.5 text-theme-primary">
                      <Headphones size={17} style={{ color: accent }} />
                      <span className="text-[13.5px] font-bold">2. Your Headphones (Personal Monitor)</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleTestAudio(localSettings.primaryDeviceId)}
                      className="px-3.5 py-1.5 rounded-xl text-[11.5px] font-bold bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.1] text-theme-primary flex items-center gap-1.5 cursor-pointer transition-colors"
                    >
                      <Play size={11} className="fill-current" style={{ color: accent }} /> Test Audio
                    </button>
                  </div>

                  <p className="text-[11.5px] text-theme-muted">
                    Where YOU hear the sounds playing. Usually your main headset or speakers.
                  </p>

                  <select
                    value={localSettings.primaryDeviceId}
                    onChange={(e) =>
                      setLocalSettings((prev) => ({ ...prev, primaryDeviceId: e.target.value }))
                    }
                    className="w-full p-3 bg-white/[0.04] border border-white/[0.1] rounded-xl text-[12.5px] text-theme-primary focus:outline-none focus:border-accent/50 transition-colors cursor-pointer"
                  >
                    <option value="">Default Speakers (Windows System Default)</option>
                    {outputDevices.map((d) => (
                      <option key={d.deviceId} value={d.deviceId}>
                        {d.label || `Speakers (${d.deviceId.slice(0, 8)})`}
                      </option>
                    ))}
                  </select>
                </div>

                {/* 3. VIRTUAL CABLE (MICROPHONE PROJECTION) */}
                <div className="py-5 first:pt-0 last:pb-0 space-y-3.5">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2.5 text-theme-primary">
                      <Radio size={17} style={{ color: accent }} />
                      <span className="text-[13.5px] font-bold">3. Virtual Cable (Microphone Projection)</span>
                    </div>
                    <div className="flex items-center gap-2 select-none">
                      <span className="text-[11.5px] font-semibold text-theme-secondary">
                        Enable Projection
                      </span>
                      <ToggleSwitch
                        checked={localSettings.isSecondaryEnabled}
                        onChange={(checked) =>
                          setLocalSettings((prev) => ({ ...prev, isSecondaryEnabled: checked }))
                        }
                        accent={accent}
                      />
                    </div>
                  </div>

                  <p className="text-[11.5px] text-theme-muted">
                    Where OTHERS hear the sounds. Directs audio into games, Discord, and streaming apps.
                  </p>

                  <select
                    value={localSettings.secondaryDeviceId}
                    onChange={(e) =>
                      setLocalSettings((prev) => ({ ...prev, secondaryDeviceId: e.target.value }))
                    }
                    className="w-full p-3 bg-white/[0.04] border border-white/[0.1] rounded-xl text-[12.5px] text-theme-primary focus:outline-none focus:border-accent/50 transition-colors cursor-pointer"
                  >
                    <option value="">Select Virtual Output Cable...</option>
                    {outputDevices.map((d) => (
                      <option key={d.deviceId} value={d.deviceId}>
                        {d.label || `Output Device (${d.deviceId.slice(0, 8)})`}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}

            {/* TAB: VOLUME CONTROLS (SEPARATE HEADPHONES & VIRTUAL MIC) */}
            {activeTab === 'volume' && (
              <div className="divide-y divide-white/[0.07] animate-in fade-in duration-100">
                {/* 1. Headphones Soundboard Output */}
                <div className="py-5 first:pt-0 last:pb-0 space-y-3.5">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2.5 text-theme-primary font-bold text-[13.5px]">
                      <Headphones
                        size={17}
                        style={{
                          color:
                            (localSettings.masterSpeakerVolume ?? 100) === 0
                              ? '#fb7185'
                              : (localSettings.masterSpeakerVolume ?? 100) > 100
                              ? '#f59e0b'
                              : accent,
                        }}
                      />
                      <span>Headphones Volume (What You Hear)</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          const next = (localSettings.masterSpeakerVolume ?? 100) === 0 ? 100 : 0;
                          setLocalSettings((prev) => ({ ...prev, masterSpeakerVolume: next }));
                          audioEngine.setMasterSpeakerVolume(next);
                        }}
                        className="p-1.5 rounded-lg bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] text-theme-secondary hover:text-white transition-colors cursor-pointer"
                        title={(localSettings.masterSpeakerVolume ?? 100) === 0 ? 'Unmute headphones' : 'Mute headphones'}
                      >
                        {(localSettings.masterSpeakerVolume ?? 100) === 0 ? (
                          <VolumeX size={13} className="text-rose-400" />
                        ) : (
                          <Volume2 size={13} />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setLocalSettings((prev) => ({ ...prev, masterSpeakerVolume: 100 }));
                          audioEngine.setMasterSpeakerVolume(100);
                        }}
                        title="Click to reset to 100%"
                        className={`font-mono text-[12px] font-semibold tabular-nums min-w-[44px] text-right px-1.5 py-0.5 rounded-md hover:bg-white/[0.08] transition-colors cursor-pointer ${
                          (localSettings.masterSpeakerVolume ?? 100) === 0
                            ? 'text-rose-400'
                            : (localSettings.masterSpeakerVolume ?? 100) > 100
                            ? 'text-amber-400'
                            : 'text-accent'
                        }`}
                      >
                        {localSettings.masterSpeakerVolume ?? 100}%
                      </button>
                    </div>
                  </div>

                  <Slider
                    min={0}
                    max={200}
                    step={1}
                    value={localSettings.masterSpeakerVolume ?? 100}
                    onChange={(vol) => {
                      setLocalSettings((prev) => ({ ...prev, masterSpeakerVolume: vol }));
                      audioEngine.setMasterSpeakerVolume(vol);
                    }}
                    fillColor={
                      (localSettings.masterSpeakerVolume ?? 100) > 100 ? '#f59e0b' : accent
                    }
                  />
                  <p className="text-[11.5px] text-theme-muted">
                    Controls soundboard playback volume in your personal headphones or speakers only. Does not change what your party hears.
                  </p>
                </div>

                {/* 2. Virtual Mic / Party Soundboard Output */}
                <div className="py-5 first:pt-0 last:pb-0 space-y-3.5">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2.5 text-theme-primary font-bold text-[13.5px]">
                      <Radio
                        size={17}
                        style={{
                          color:
                            (localSettings.masterMicVolume ?? 100) === 0
                              ? '#fb7185'
                              : (localSettings.masterMicVolume ?? 100) > 100
                              ? '#f59e0b'
                              : accent,
                        }}
                      />
                      <span>Virtual Mic Volume (What Party Hears)</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          const next = (localSettings.masterMicVolume ?? 100) === 0 ? 100 : 0;
                          setLocalSettings((prev) => ({ ...prev, masterMicVolume: next }));
                          audioEngine.setMasterMicVolume(next);
                        }}
                        className="p-1.5 rounded-lg bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] text-theme-secondary hover:text-white transition-colors cursor-pointer"
                        title={(localSettings.masterMicVolume ?? 100) === 0 ? 'Unmute virtual mic sounds' : 'Mute virtual mic sounds'}
                      >
                        {(localSettings.masterMicVolume ?? 100) === 0 ? (
                          <VolumeX size={13} className="text-rose-400" />
                        ) : (
                          <Volume2 size={13} />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setLocalSettings((prev) => ({ ...prev, masterMicVolume: 100 }));
                          audioEngine.setMasterMicVolume(100);
                        }}
                        title="Click to reset to 100%"
                        className={`font-mono text-[12px] font-semibold tabular-nums min-w-[44px] text-right px-1.5 py-0.5 rounded-md hover:bg-white/[0.08] transition-colors cursor-pointer ${
                          (localSettings.masterMicVolume ?? 100) === 0
                            ? 'text-rose-400'
                            : (localSettings.masterMicVolume ?? 100) > 100
                            ? 'text-amber-400'
                            : 'text-accent'
                        }`}
                      >
                        {localSettings.masterMicVolume ?? 100}%
                      </button>
                    </div>
                  </div>

                  <Slider
                    min={0}
                    max={200}
                    step={1}
                    value={localSettings.masterMicVolume ?? 100}
                    onChange={(vol) => {
                      setLocalSettings((prev) => ({ ...prev, masterMicVolume: vol }));
                      audioEngine.setMasterMicVolume(vol);
                    }}
                    fillColor={
                      (localSettings.masterMicVolume ?? 100) > 100 ? '#f59e0b' : accent
                    }
                  />
                  <p className="text-[11.5px] text-theme-muted">
                    Controls how loud soundboard clips are projected into Discord, Steam, and games through your virtual mic, independent of your headphones.
                  </p>

                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        const spk = localSettings.masterSpeakerVolume ?? 100;
                        setLocalSettings((prev) => ({ ...prev, masterMicVolume: spk }));
                        audioEngine.setMasterMicVolume(spk);
                      }}
                      className="px-3 py-1.5 rounded-xl text-[11.5px] font-semibold bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.1] text-theme-secondary hover:text-white transition-colors cursor-pointer"
                    >
                      Match Headphones ({localSettings.masterSpeakerVolume ?? 100}%)
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setLocalSettings((prev) => ({
                          ...prev,
                          masterSpeakerVolume: 100,
                          masterMicVolume: 100,
                          micInputVolume: 100,
                          youtubeVolume: 100,
                          voiceClipVolume: 100,
                          localSoundVolume: 100,
                        }));
                        audioEngine.setMasterSpeakerVolume(100);
                        audioEngine.setMasterMicVolume(100);
                        audioEngine.setMicInputVolume(100);
                        audioEngine.setCategoryVolume('youtube', 100);
                        audioEngine.setCategoryVolume('clip', 100);
                        audioEngine.setCategoryVolume('local', 100);
                      }}
                      className="px-3 py-1.5 rounded-xl text-[11.5px] font-semibold bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.1] text-theme-secondary hover:text-white flex items-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <RotateCcw size={12} />
                      <span>Reset All to 100%</span>
                    </button>
                  </div>
                </div>

                {/* 3. Real Microphone Voice Gain */}
                <div className="py-5 first:pt-0 last:pb-0 space-y-3.5">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2.5 text-theme-primary font-bold text-[13.5px]">
                      <Mic
                        size={17}
                        style={{
                          color:
                            (localSettings.micInputVolume ?? 100) > 100 ? '#f59e0b' : accent,
                        }}
                      />
                      <span>Your Voice (Physical Mic Gain)</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setLocalSettings((prev) => ({ ...prev, micInputVolume: 100 }));
                        audioEngine.setMicInputVolume(100);
                      }}
                      title="Click to reset to 100%"
                      className={`font-mono text-[12px] font-semibold tabular-nums min-w-[44px] text-right px-1.5 py-0.5 rounded-md hover:bg-white/[0.08] transition-colors cursor-pointer ${
                        (localSettings.micInputVolume ?? 100) > 100
                          ? 'text-amber-400'
                          : 'text-accent'
                      }`}
                    >
                      {localSettings.micInputVolume ?? 100}%
                    </button>
                  </div>

                  <Slider
                    min={0}
                    max={200}
                    step={1}
                    value={localSettings.micInputVolume ?? 100}
                    onChange={(vol) => {
                      setLocalSettings((prev) => ({ ...prev, micInputVolume: vol }));
                      audioEngine.setMicInputVolume(vol);
                    }}
                    fillColor={
                      (localSettings.micInputVolume ?? 100) > 100 ? '#f59e0b' : accent
                    }
                  />
                  <p className="text-[11.5px] text-theme-muted">
                    Controls how loud your real voice is passed through to the virtual mic so you can match clips against your speaking volume.
                  </p>
                </div>

                {/* 4. Category Volumes: YouTube Clip, Voice Clip, Sound */}
                <div className="py-5 first:pt-0 last:pb-0 space-y-5">
                  <div>
                    <h4 className="text-[13.5px] font-bold text-theme-primary">Category Volumes</h4>
                    <p className="text-[11.5px] text-theme-muted mt-0.5">
                      Fine-tune relative loudness for YouTube clips, recorded voice clips, and regular soundboard audio independently.
                    </p>
                  </div>

                  {/* YouTube Clip Volume */}
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2.5 text-theme-primary font-semibold text-[13px]">
                        <Tv
                          size={16}
                          style={{
                            color:
                              (localSettings.youtubeVolume ?? 100) === 0
                                ? '#fb7185'
                                : (localSettings.youtubeVolume ?? 100) > 100
                                ? '#f59e0b'
                                : accent,
                          }}
                        />
                        <span>YouTube Clip Volume</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            const next = (localSettings.youtubeVolume ?? 100) === 0 ? 100 : 0;
                            setLocalSettings((prev) => ({ ...prev, youtubeVolume: next }));
                            audioEngine.setCategoryVolume('youtube', next);
                          }}
                          className="p-1.5 rounded-lg bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] text-theme-secondary hover:text-white transition-colors cursor-pointer"
                          title={(localSettings.youtubeVolume ?? 100) === 0 ? 'Unmute YouTube clips' : 'Mute YouTube clips'}
                        >
                          {(localSettings.youtubeVolume ?? 100) === 0 ? (
                            <VolumeX size={13} className="text-rose-400" />
                          ) : (
                            <Volume2 size={13} />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setLocalSettings((prev) => ({ ...prev, youtubeVolume: 100 }));
                            audioEngine.setCategoryVolume('youtube', 100);
                          }}
                          title="Click to reset to 100%"
                          className={`font-mono text-[12px] font-semibold tabular-nums min-w-[44px] text-right px-1.5 py-0.5 rounded-md hover:bg-white/[0.08] transition-colors cursor-pointer ${
                            (localSettings.youtubeVolume ?? 100) === 0
                              ? 'text-rose-400'
                              : (localSettings.youtubeVolume ?? 100) > 100
                              ? 'text-amber-400'
                              : 'text-accent'
                          }`}
                        >
                          {localSettings.youtubeVolume ?? 100}%
                        </button>
                      </div>
                    </div>
                    <Slider
                      min={0}
                      max={200}
                      step={1}
                      value={localSettings.youtubeVolume ?? 100}
                      onChange={(vol) => {
                        setLocalSettings((prev) => ({ ...prev, youtubeVolume: vol }));
                        audioEngine.setCategoryVolume('youtube', vol);
                      }}
                      fillColor={(localSettings.youtubeVolume ?? 100) > 100 ? '#f59e0b' : accent}
                    />
                  </div>

                  {/* Voice Clip Volume */}
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2.5 text-theme-primary font-semibold text-[13px]">
                        <Scissors
                          size={16}
                          style={{
                            color:
                              (localSettings.voiceClipVolume ?? 100) === 0
                                ? '#fb7185'
                                : (localSettings.voiceClipVolume ?? 100) > 100
                                ? '#f59e0b'
                                : accent,
                          }}
                        />
                        <span>Voice Clip Volume</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            const next = (localSettings.voiceClipVolume ?? 100) === 0 ? 100 : 0;
                            setLocalSettings((prev) => ({ ...prev, voiceClipVolume: next }));
                            audioEngine.setCategoryVolume('clip', next);
                          }}
                          className="p-1.5 rounded-lg bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] text-theme-secondary hover:text-white transition-colors cursor-pointer"
                          title={(localSettings.voiceClipVolume ?? 100) === 0 ? 'Unmute voice clips' : 'Mute voice clips'}
                        >
                          {(localSettings.voiceClipVolume ?? 100) === 0 ? (
                            <VolumeX size={13} className="text-rose-400" />
                          ) : (
                            <Volume2 size={13} />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setLocalSettings((prev) => ({ ...prev, voiceClipVolume: 100 }));
                            audioEngine.setCategoryVolume('clip', 100);
                          }}
                          title="Click to reset to 100%"
                          className={`font-mono text-[12px] font-semibold tabular-nums min-w-[44px] text-right px-1.5 py-0.5 rounded-md hover:bg-white/[0.08] transition-colors cursor-pointer ${
                            (localSettings.voiceClipVolume ?? 100) === 0
                              ? 'text-rose-400'
                              : (localSettings.voiceClipVolume ?? 100) > 100
                              ? 'text-amber-400'
                              : 'text-accent'
                          }`}
                        >
                          {localSettings.voiceClipVolume ?? 100}%
                        </button>
                      </div>
                    </div>
                    <Slider
                      min={0}
                      max={200}
                      step={1}
                      value={localSettings.voiceClipVolume ?? 100}
                      onChange={(vol) => {
                        setLocalSettings((prev) => ({ ...prev, voiceClipVolume: vol }));
                        audioEngine.setCategoryVolume('clip', vol);
                      }}
                      fillColor={(localSettings.voiceClipVolume ?? 100) > 100 ? '#f59e0b' : accent}
                    />
                  </div>

                  {/* Sound / Local Audio Volume */}
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2.5 text-theme-primary font-semibold text-[13px]">
                        <Music
                          size={16}
                          style={{
                            color:
                              (localSettings.localSoundVolume ?? 100) === 0
                                ? '#fb7185'
                                : (localSettings.localSoundVolume ?? 100) > 100
                                ? '#f59e0b'
                                : accent,
                          }}
                        />
                        <span>Sound Volume</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            const next = (localSettings.localSoundVolume ?? 100) === 0 ? 100 : 0;
                            setLocalSettings((prev) => ({ ...prev, localSoundVolume: next }));
                            audioEngine.setCategoryVolume('local', next);
                          }}
                          className="p-1.5 rounded-lg bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] text-theme-secondary hover:text-white transition-colors cursor-pointer"
                          title={(localSettings.localSoundVolume ?? 100) === 0 ? 'Unmute sounds' : 'Mute sounds'}
                        >
                          {(localSettings.localSoundVolume ?? 100) === 0 ? (
                            <VolumeX size={13} className="text-rose-400" />
                          ) : (
                            <Volume2 size={13} />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setLocalSettings((prev) => ({ ...prev, localSoundVolume: 100 }));
                            audioEngine.setCategoryVolume('local', 100);
                          }}
                          title="Click to reset to 100%"
                          className={`font-mono text-[12px] font-semibold tabular-nums min-w-[44px] text-right px-1.5 py-0.5 rounded-md hover:bg-white/[0.08] transition-colors cursor-pointer ${
                            (localSettings.localSoundVolume ?? 100) === 0
                              ? 'text-rose-400'
                              : (localSettings.localSoundVolume ?? 100) > 100
                              ? 'text-amber-400'
                              : 'text-accent'
                          }`}
                        >
                          {localSettings.localSoundVolume ?? 100}%
                        </button>
                      </div>
                    </div>
                    <Slider
                      min={0}
                      max={200}
                      step={1}
                      value={localSettings.localSoundVolume ?? 100}
                      onChange={(vol) => {
                        setLocalSettings((prev) => ({ ...prev, localSoundVolume: vol }));
                        audioEngine.setCategoryVolume('local', vol);
                      }}
                      fillColor={(localSettings.localSoundVolume ?? 100) > 100 ? '#f59e0b' : accent}
                    />
                  </div>
                </div>
              </div>
            )}

            {/* TAB 2: VOICE & NOISE GATE */}
            {activeTab === 'voice' && (
              <div className="divide-y divide-white/[0.07] animate-in fade-in duration-100">
                {/* Real-Time Microphone VU Meter Card */}
                <div className="py-5 first:pt-0 last:pb-0 space-y-3.5">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2.5 text-theme-primary font-bold text-[13.5px]">
                      <Mic size={17} style={{ color: accent }} />
                      <span>Live Microphone Input Meter</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span
                        className={`text-[11px] font-mono font-semibold ${
                          isGateOpen ? 'text-emerald-400' : 'text-amber-400'
                        }`}
                      >
                        {isGateOpen ? '● Gate open' : '● Gate muted'}
                      </span>
                      <span className="font-mono text-[11px] font-bold text-theme-secondary">
                        {rawDb > -99 ? `${Math.round(rawDb)} dB` : '-∞ dB'}
                      </span>
                    </div>
                  </div>

                  {/* VU Level Bar */}
                  <div className="w-full h-3 bg-black/35 rounded-full overflow-hidden border border-white/[0.08] relative p-0.5">
                    <div
                      className="h-full rounded-full transition-all duration-75"
                      style={{
                        width: `${Math.min(100, Math.max(0, micLevel * 100))}%`,
                        backgroundColor: accent,
                      }}
                    />
                  </div>
                  <p className="text-[11px] text-theme-muted">
                    Speak into your microphone to verify level detection and noise threshold calibration.
                  </p>
                </div>

                {/* Voice Volume Boost */}
                <div className="py-5 first:pt-0 last:pb-0 space-y-3.5">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 text-theme-primary font-bold text-[13.5px]">
                      <Volume2 size={17} style={{ color: localSettings.micInputVolume > 100 ? '#f59e0b' : accent }} />
                      <span>Mic Gain & Projection</span>
                    </div>
                    <span
                      className={`font-mono text-[12px] font-semibold tabular-nums ${
                        localSettings.micInputVolume > 100 ? 'text-amber-400' : 'text-accent'
                      }`}
                    >
                      {localSettings.micInputVolume}%
                    </span>
                  </div>

                  <Slider
                    min={0}
                    max={200}
                    step={1}
                    value={localSettings.micInputVolume}
                    onChange={(vol) => {
                      setLocalSettings((prev) => ({ ...prev, micInputVolume: vol }));
                      audioEngine.setMicInputVolume(vol);
                    }}
                    fillColor={localSettings.micInputVolume > 100 ? '#f59e0b' : accent}
                  />
                  <p className="text-[11px] text-theme-muted">
                    Controls how loud your voice is projected to other players through the virtual microphone cable.
                  </p>
                </div>

                {/* Noise Gate */}
                <div className="py-5 first:pt-0 last:pb-0 space-y-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <h4 className="text-[13.5px] font-bold text-theme-primary">Microphone Noise Gate</h4>
                      <p className="text-[11.5px] text-theme-muted">
                        Silences background keyboard clicks and fan hum below the selected threshold
                      </p>
                    </div>
                    <ToggleSwitch
                      checked={localSettings.isNoiseGateEnabled || false}
                      onChange={(checked) => {
                        setLocalSettings((prev) => ({ ...prev, isNoiseGateEnabled: checked }));
                        audioEngine.setNoiseGateEnabled(checked);
                      }}
                      accent={accent}
                    />
                  </div>

                  {localSettings.isNoiseGateEnabled && (
                    <div className="pt-2 border-t border-theme space-y-2.5">
                      <div className="flex items-center justify-between text-[11.5px]">
                        <span className="text-theme-secondary font-semibold">Gate Threshold</span>
                        <span className="font-mono font-bold text-accent">{localSettings.noiseGateThreshold || -39} dB</span>
                      </div>
                      <Slider
                        min={-70}
                        max={-10}
                        step={1}
                        value={localSettings.noiseGateThreshold || -39}
                        onChange={(val) => {
                          setLocalSettings((prev) => ({ ...prev, noiseGateThreshold: val }));
                          audioEngine.setNoiseGateThreshold(val);
                        }}
                        fillColor={accent}
                      />
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* TAB 3: SHORTCUTS & HOTKEYS */}
            {activeTab === 'hotkeys' && (
              <div className="divide-y divide-white/[0.07] animate-in fade-in duration-100">
                {/* Quick Instant Replay Audio Clip Recording */}
                <div className="py-5 first:pt-0 last:pb-0 space-y-3.5">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2.5 text-theme-primary">
                      <Clapperboard size={17} style={{ color: accent }} />
                      <span className="text-[13.5px] font-bold">Audio Clip Shortcut</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        if (recordingRecordClip) {
                          setRecordingRecordClip(false);
                        } else {
                          setRecordingRecordClip(true);
                          setRecordingVideoClip(false);
                          setRecordingPanic(false);
                          setRecordingOverlay(false);
                          setRecordingRepeatLast(false);
                        }
                      }}
                      style={
                        recordingRecordClip
                          ? { backgroundColor: accent, borderColor: accent }
                          : undefined
                      }
                      className={`px-3.5 py-1.5 rounded-xl text-[12px] font-mono border transition-all cursor-pointer ${
                        recordingRecordClip
                          ? 'animate-pulse font-extrabold shadow-md text-black'
                          : 'bg-white/[0.04] text-theme-primary border-white/[0.1] hover:border-accent/50'
                      }`}
                    >
                      {recordingRecordClip ? 'Press any Key...' : localSettings.recordHotkey || 'F9'}
                    </button>
                  </div>
                  <p className="text-[11.5px] text-theme-muted">
                    Instantly snips the last {localSettings.recordDuration || 5} seconds of audio directly into your soundboard.
                  </p>
                </div>

                {/* Screen Video Clipping Shortcut */}
                <div className="py-5 first:pt-0 last:pb-0 space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2.5 text-theme-primary">
                      <Video size={17} style={{ color: accent }} />
                      <span className="text-[13.5px] font-bold">Screen Video Clip Shortcut</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        if (recordingVideoClip) {
                          setRecordingVideoClip(false);
                        } else {
                          setRecordingVideoClip(true);
                          setRecordingRecordClip(false);
                          setRecordingPanic(false);
                          setRecordingOverlay(false);
                          setRecordingRepeatLast(false);
                        }
                      }}
                      style={
                        recordingVideoClip
                          ? { backgroundColor: accent, borderColor: accent }
                          : undefined
                      }
                      className={`px-3.5 py-1.5 rounded-xl text-[12px] font-mono border transition-all cursor-pointer ${
                        recordingVideoClip
                          ? 'animate-pulse font-extrabold shadow-md text-black'
                          : 'bg-white/[0.04] text-theme-primary border-white/[0.1] hover:border-accent/50'
                      }`}
                    >
                      {recordingVideoClip ? 'Press any Key...' : localSettings.videoClipHotkey || 'F10'}
                    </button>
                  </div>
                  <p className="text-[11.5px] text-theme-muted">
                    Captures the last {localSettings.videoClipDuration || 30} seconds of screen and game video into your Videos library.
                  </p>
                </div>

                {/* Stop All Panic Hotkey */}
                <div className="py-5 first:pt-0 last:pb-0 space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2.5 text-theme-primary">
                      <Sliders size={17} style={{ color: accent }} />
                      <span className="text-[13.5px] font-bold">Stop All Sounds (Panic Key)</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        if (recordingPanic) {
                          setRecordingPanic(false);
                        } else {
                          setRecordingPanic(true);
                          setRecordingOverlay(false);
                          setRecordingRecordClip(false);
                          setRecordingVideoClip(false);
                          setRecordingRepeatLast(false);
                        }
                      }}
                      style={
                        recordingPanic
                          ? { backgroundColor: accent, borderColor: accent }
                          : undefined
                      }
                      className={`px-3.5 py-1.5 rounded-xl text-[12px] font-mono border transition-all cursor-pointer ${
                        recordingPanic
                          ? 'animate-pulse font-extrabold shadow-md text-black'
                          : 'bg-white/[0.04] text-theme-primary border-white/[0.1] hover:border-accent/50'
                      }`}
                    >
                      {recordingPanic ? 'Press any Key...' : localSettings.panicHotkey || 'Esc'}
                    </button>
                  </div>
                  <p className="text-[11.5px] text-theme-muted">
                    Instantly terminates all active sound playback and clears queue.
                  </p>

                  {/* Keep Playlist Playing on Panic Toggle */}
                  <div className="pt-2 flex items-center justify-between gap-4">
                    <div>
                      <p className="text-[12.5px] font-semibold text-theme-primary">
                        Keep playlist playing on Panic / Stop All
                      </p>
                      <p className="text-[11px] text-theme-muted mt-0.5">
                        Only stops soundboard effects — use the playlist Stop button to stop music.
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={!!localSettings.keepPlaylistOnPanic}
                      onClick={() =>
                        setLocalSettings((prev) => ({
                          ...prev,
                          keepPlaylistOnPanic: !prev.keepPlaylistOnPanic,
                        }))
                      }
                      style={
                        localSettings.keepPlaylistOnPanic
                          ? { backgroundColor: accent }
                          : undefined
                      }
                      className={`relative w-11 h-6 rounded-full transition-colors shrink-0 cursor-pointer ${
                        localSettings.keepPlaylistOnPanic
                          ? ''
                          : 'bg-white/[0.12] border border-white/[0.12]'
                      }`}
                    >
                      <span
                        className={`block w-4.5 h-4.5 rounded-full bg-white shadow transition-transform ${
                          localSettings.keepPlaylistOnPanic ? 'translate-x-5.5' : 'translate-x-0.5'
                        }`}
                      />
                    </button>
                  </div>
                  {/* Stop Playlist Only Hotkey */}
                  <div className="pt-3 mt-2 border-t border-white/[0.06] space-y-2">
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <p className="text-[12.5px] font-semibold text-theme-primary">
                          Stop Playlist Hotkey
                        </p>
                        <p className="text-[11px] text-theme-muted mt-0.5">
                          Global hotkey that stops only the active playlist without stopping soundboard effects.
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            if (recordingPlaylistPanic) {
                              setRecordingPlaylistPanic(false);
                            } else {
                              setRecordingPlaylistPanic(true);
                              setRecordingPanic(false);
                              setRecordingRepeatLast(false);
                              setRecordingOverlay(false);
                              setRecordingRecordClip(false);
                              setRecordingVideoClip(false);
                            }
                          }}
                          style={
                            recordingPlaylistPanic
                              ? { backgroundColor: accent, borderColor: accent }
                              : undefined
                          }
                          className={`px-3.5 py-1.5 rounded-xl text-[12px] font-mono border transition-all cursor-pointer ${
                            recordingPlaylistPanic
                              ? 'animate-pulse font-extrabold shadow-md text-black'
                              : 'bg-white/[0.04] text-theme-primary border-white/[0.1] hover:border-accent/50'
                          }`}
                        >
                          {recordingPlaylistPanic
                            ? 'Press any key...'
                            : localSettings.playlistPanicHotkey || 'Not set'}
                        </button>
                        {localSettings.playlistPanicHotkey && !recordingPlaylistPanic && (
                          <button
                            type="button"
                            onClick={() =>
                              setLocalSettings((prev) => ({ ...prev, playlistPanicHotkey: '' }))
                            }
                            className="px-2 py-1.5 rounded-xl text-[11px] text-theme-muted hover:text-rose-400 bg-white/[0.03] hover:bg-rose-500/10 border border-white/[0.08] cursor-pointer"
                            title="Clear hotkey"
                          >
                            Clear
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Repeat Last Sound Hotkey */}
                <div className="py-5 first:pt-0 last:pb-0 space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2.5 text-theme-primary">
                      <RotateCcw size={17} style={{ color: accent }} />
                      <span className="text-[13.5px] font-bold">Repeat Last Sound Hotkey</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        if (recordingRepeatLast) {
                          setRecordingRepeatLast(false);
                        } else {
                          setRecordingRepeatLast(true);
                          setRecordingPanic(false);
                          setRecordingOverlay(false);
                          setRecordingRecordClip(false);
                          setRecordingVideoClip(false);
                        }
                      }}
                      style={
                        recordingRepeatLast
                          ? { backgroundColor: accent, borderColor: accent }
                          : undefined
                      }
                      className={`px-3.5 py-1.5 rounded-xl text-[12px] font-mono border transition-all cursor-pointer ${
                        recordingRepeatLast
                          ? 'animate-pulse font-extrabold shadow-md text-black'
                          : 'bg-white/[0.04] text-theme-primary border-white/[0.1] hover:border-accent/50'
                      }`}
                    >
                      {recordingRepeatLast ? 'Press any Key...' : localSettings.repeatLastHotkey || 'F7'}
                    </button>
                  </div>
                  <p className="text-[11.5px] text-theme-muted">
                    Instantly replays the most recently triggered sound with a single keypress.
                  </p>
                </div>

                {/* In-Game Overlay HUD Hotkey */}
                <div className="py-5 first:pt-0 last:pb-0 space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2.5 text-theme-primary">
                      <Sliders size={17} style={{ color: accent }} />
                      <span className="text-[13.5px] font-bold">In-Game Overlay Hotkey</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        if (recordingOverlay) {
                          setRecordingOverlay(false);
                        } else {
                          setRecordingOverlay(true);
                          setRecordingPanic(false);
                          setRecordingRecordClip(false);
                          setRecordingVideoClip(false);
                          setRecordingRepeatLast(false);
                        }
                      }}
                      style={
                        recordingOverlay
                          ? { backgroundColor: accent, borderColor: accent }
                          : undefined
                      }
                      className={`px-3.5 py-1.5 rounded-xl text-[12px] font-mono border transition-all cursor-pointer ${
                        recordingOverlay
                          ? 'animate-pulse font-extrabold shadow-md text-black'
                          : 'bg-white/[0.04] text-theme-primary border-white/[0.1] hover:border-accent/50'
                      }`}
                    >
                      {recordingOverlay ? 'Press any Key...' : localSettings.overlayHotkey || 'F8'}
                    </button>
                  </div>
                  <p className="text-[11.5px] text-theme-muted">
                    Pops up the interactive soundboard HUD directly over full-screen games without alt-tabbing.
                  </p>
                </div>
              </div>
            )}

            {/* TAB: GENERAL & STARTUP */}
            {activeTab === 'general' && (
              <div className="divide-y divide-white/[0.07] animate-in fade-in duration-100">
                {/* Startup & System Tray Behavior */}
                <div className="pb-5 space-y-4">
                  <div className="flex items-center gap-2.5 text-theme-primary">
                    <Power size={17} style={{ color: accent }} />
                    <span className="text-[13.5px] font-bold">Startup &amp; Background Behavior</span>
                  </div>

                  {/* Option: Start on Boot */}
                  <div className="flex items-center justify-between select-none">
                    <div className="space-y-0.5">
                      <span className="text-[13px] font-semibold text-theme-primary">
                        Start on Windows Boot
                      </span>
                      <p className="text-[11.5px] text-theme-muted">
                        Automatically launch PRISM when Windows starts up.
                      </p>
                    </div>
                    <ToggleSwitch
                      checked={localSettings.startOnBoot || false}
                      onChange={(checked) => setLocalSettings({ ...localSettings, startOnBoot: checked })}
                      accent={accent}
                    />
                  </div>

                  {/* Option: Start in Tray */}
                  <div className="flex items-center justify-between select-none pt-3 border-t border-theme">
                    <div className="space-y-0.5">
                      <span className="text-[13px] font-semibold text-theme-primary">
                        Start Minimized to System Tray
                      </span>
                      <p className="text-[11.5px] text-theme-muted">
                        Keep the main window hidden on launch and run silently in the taskbar notification tray.
                      </p>
                    </div>
                    <ToggleSwitch
                      checked={localSettings.startInTray || false}
                      onChange={(checked) => setLocalSettings({ ...localSettings, startInTray: checked })}
                      accent={accent}
                    />
                  </div>

                  {/* Option: Minimize to Tray on Close */}
                  <div className="flex items-center justify-between select-none pt-3 border-t border-theme">
                    <div className="space-y-0.5">
                      <span className="text-[13px] font-semibold text-theme-primary">
                        Minimize to System Tray on Close (X)
                      </span>
                      <p className="text-[11.5px] text-theme-muted">
                        Closing the window keeps the soundboard running in the background for global hotkeys.
                      </p>
                    </div>
                    <ToggleSwitch
                      checked={localSettings.minimizeToTray !== false}
                      onChange={(checked) => setLocalSettings({ ...localSettings, minimizeToTray: checked })}
                      accent={accent}
                    />
                  </div>
                </div>
              </div>
            )}

            {/* TAB: CLIPPING & VIDEO REPLAY */}
            {activeTab === 'clipping' && (
              <div className="divide-y divide-white/[0.07] animate-in fade-in duration-100">
                {/* Video Replay Buffer Settings */}
                <div className="pb-5 space-y-4">
                  <div className="flex items-center gap-2.5 text-theme-primary">
                    <Video size={17} style={{ color: accent }} />
                    <div>
                      <h4 className="text-[13.5px] font-bold text-theme-primary">Video Replay Buffer</h4>
                      <p className="text-[11.5px] text-theme-muted mt-0.5">
                        Configure length, resolution, and frame rate for instant gameplay clips ({localSettings.videoClipHotkey || 'F10'}).
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                    <div>
                      <label className="block text-[11px] font-bold uppercase tracking-wider text-theme-muted mb-1.5">
                        Buffer Length
                      </label>
                      <select
                        value={localSettings.videoClipDuration || 30}
                        onChange={(e) => {
                          const val = parseInt(e.target.value, 10) || 30;
                          setLocalSettings((prev) => ({
                            ...prev,
                            videoClipDuration: val,
                          }));
                          videoClipper.setDuration(val);
                        }}
                        className="w-full p-2.5 bg-white/[0.04] border border-white/[0.1] rounded-xl text-[12px] text-theme-primary focus:outline-none focus:border-accent/50 cursor-pointer transition-colors"
                      >
                        <option value={15}>Last 15 Seconds</option>
                        <option value={30}>Last 30 Seconds</option>
                        <option value={45}>Last 45 Seconds</option>
                        <option value={60}>Last 60 Seconds</option>
                        <option value={120}>Last 2 Minutes</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold uppercase tracking-wider text-theme-muted mb-1.5">
                        Resolution
                      </label>
                      <select
                        value={localSettings.videoClipResolution || '1080p'}
                        onChange={(e) =>
                          setLocalSettings((prev) => ({
                            ...prev,
                            videoClipResolution: e.target.value as '720p' | '1080p' | '1440p' | 'native',
                          }))
                        }
                        className="w-full p-2.5 bg-white/[0.04] border border-white/[0.1] rounded-xl text-[12px] text-theme-primary focus:outline-none focus:border-accent/50 cursor-pointer transition-colors"
                      >
                        <option value="720p">720p (HD)</option>
                        <option value="1080p">1080p (Full HD)</option>
                        <option value="1440p">1440p (QHD)</option>
                        <option value="native">Native (Monitor)</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold uppercase tracking-wider text-theme-muted mb-1.5">
                        Frame Rate
                      </label>
                      <select
                        value={localSettings.videoClipFps || 60}
                        onChange={(e) =>
                          setLocalSettings((prev) => ({
                            ...prev,
                            videoClipFps: (parseInt(e.target.value, 10) === 30 ? 30 : 60) as 30 | 60,
                          }))
                        }
                        className="w-full p-2.5 bg-white/[0.04] border border-white/[0.1] rounded-xl text-[12px] text-theme-primary focus:outline-none focus:border-accent/50 cursor-pointer transition-colors"
                      >
                        <option value={30}>30 FPS (Lighter)</option>
                        <option value={60}>60 FPS (Smooth)</option>
                      </select>
                    </div>
                  </div>
                </div>

                {/* Audio Clipping Settings */}
                <div className="pt-5 space-y-4">
                  <div className="flex items-center gap-2.5 text-theme-primary">
                    <Clapperboard size={17} style={{ color: accent }} />
                    <div>
                      <h4 className="text-[13.5px] font-bold text-theme-primary">Audio Clipping</h4>
                      <p className="text-[11.5px] text-theme-muted mt-0.5">
                        Choose how many seconds of voice chat and desktop audio are snipped onto your board ({localSettings.recordHotkey || 'F9'}).
                      </p>
                    </div>
                  </div>

                  <div className="max-w-xs">
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-theme-muted mb-1.5">
                      Audio Clip Length
                    </label>
                    <select
                      value={localSettings.recordDuration || 5}
                      onChange={(e) =>
                        setLocalSettings((prev) => ({
                          ...prev,
                          recordDuration: parseInt(e.target.value, 10) || 5,
                        }))
                      }
                      className="w-full p-2.5 bg-white/[0.04] border border-white/[0.1] rounded-xl text-[12px] text-theme-primary focus:outline-none focus:border-accent/50 cursor-pointer transition-colors"
                    >
                      <option value={3}>Last 3 Seconds</option>
                      <option value={5}>Last 5 Seconds</option>
                      <option value={10}>Last 10 Seconds</option>
                      <option value={15}>Last 15 Seconds</option>
                      <option value={30}>Last 30 Seconds</option>
                    </select>
                  </div>
                </div>
              </div>
            )}

            {/* TAB: GAME NAME ALIASES */}
            {activeTab === 'games' && (() => {
              const aliases = localSettings.gameAliases || {};
              const detected = localSettings.detectedGames || [];
              const combinedKeys: string[] = [];
              const seenLower = new Set<string>();
              for (const k of [...Object.keys(aliases), ...detected]) {
                const clean = (k || '').trim();
                if (!clean) continue;
                const low = clean.toLowerCase();
                if (!seenLower.has(low)) {
                  seenLower.add(low);
                  combinedKeys.push(clean);
                }
              }

              const setAlias = (rawKey: string, displayVal: string) => {
                const next = { ...(localSettings.gameAliases || {}) };
                const existingKey = Object.keys(next).find((k) => k.toLowerCase() === rawKey.toLowerCase()) || rawKey;
                if (displayVal.trim()) {
                  next[existingKey] = displayVal;
                } else {
                  delete next[existingKey];
                }
                setLocalSettings((prev) => ({ ...prev, gameAliases: next }));
              };

              const removeAliasEntry = (rawKey: string) => {
                const next = { ...(localSettings.gameAliases || {}) };
                for (const k of Object.keys(next)) {
                  if (k.toLowerCase() === rawKey.toLowerCase()) delete next[k];
                }
                const nextDetected = (localSettings.detectedGames || []).filter(
                  (g) => g.toLowerCase() !== rawKey.toLowerCase()
                );
                setLocalSettings((prev) => ({
                  ...prev,
                  gameAliases: next,
                  detectedGames: nextDetected,
                }));
              };

              const handleAddAlias = () => {
                const raw = newAliasRaw.trim();
                const display = newAliasDisplay.trim();
                if (!raw || !display) return;
                setAlias(raw, display);
                setNewAliasRaw('');
                setNewAliasDisplay('');
              };

              return (
                <div className="divide-y divide-white/[0.07] animate-in fade-in duration-100">
                  {/* Add New Game Alias */}
                  <div className="pb-5 space-y-3">
                    <div>
                      <h4 className="text-[13.5px] font-bold text-theme-primary">Add Custom Game Alias</h4>
                      <p className="text-[11.5px] text-theme-muted mt-0.5">
                        PRISM continues detecting the raw process or window name, and automatically labels new clips with your custom display name.
                      </p>
                    </div>

                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                      <input
                        type="text"
                        value={newAliasRaw}
                        onChange={(e) => setNewAliasRaw(e.target.value)}
                        onKeyDown={(e) => e.key === 'Enter' && handleAddAlias()}
                        placeholder="Detected name (e.g. FortniteClient)"
                        className="flex-1 h-9 px-3 rounded-xl bg-white/[0.04] border border-white/[0.1] text-[12px] text-theme-primary placeholder-theme-muted focus:outline-none focus:border-white/[0.25]"
                      />
                      <span className="text-theme-muted text-[12px] text-center hidden sm:inline">→</span>
                      <input
                        type="text"
                        value={newAliasDisplay}
                        onChange={(e) => setNewAliasDisplay(e.target.value)}
                        onKeyDown={(e) => e.key === 'Enter' && handleAddAlias()}
                        placeholder="Display name (e.g. Fortnite)"
                        className="flex-1 h-9 px-3 rounded-xl bg-white/[0.04] border border-white/[0.1] text-[12px] text-theme-primary placeholder-theme-muted focus:outline-none focus:border-white/[0.25]"
                      />
                      <button
                        type="button"
                        onClick={handleAddAlias}
                        disabled={!newAliasRaw.trim() || !newAliasDisplay.trim()}
                        className="h-9 px-4 rounded-xl bg-accent text-accent-contrast font-semibold text-[12px] flex items-center justify-center gap-1.5 hover:brightness-110 active:scale-95 transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed shrink-0"
                      >
                        <Plus size={14} />
                        <span>Add</span>
                      </button>
                    </div>
                  </div>

                  {/* Detected & Mapped Games List */}
                  <div className="pt-5 space-y-3">
                    <div className="flex items-center justify-between">
                      <h4 className="text-[13.5px] font-bold text-theme-primary">Detected &amp; Mapped Games</h4>
                      <span className="text-[11px] font-mono text-theme-muted">
                        {combinedKeys.length} {combinedKeys.length === 1 ? 'entry' : 'entries'}
                      </span>
                    </div>

                    {combinedKeys.length === 0 ? (
                      <div className="p-6 rounded-2xl bg-white/[0.02] border border-white/[0.06] text-center space-y-1.5">
                        <Gamepad2 size={20} className="mx-auto text-theme-muted" />
                        <p className="text-[12.5px] font-medium text-theme-secondary">No games detected yet</p>
                        <p className="text-[11px] text-theme-muted">
                          Clip while in a game to auto-populate it here, or add a mapping above.
                        </p>
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {combinedKeys.map((rawKey) => {
                          const matchedAliasKey = Object.keys(aliases).find(
                            (k) => k.toLowerCase() === rawKey.toLowerCase()
                          );
                          const currentVal = matchedAliasKey ? aliases[matchedAliasKey] : '';
                          return (
                            <div
                              key={rawKey}
                              className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 px-3.5 py-2.5 rounded-xl bg-white/[0.025] border border-white/[0.07]"
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <span className="text-[12px] font-mono text-theme-primary truncate" title={rawKey}>
                                  {rawKey}
                                </span>
                                <span
                                  className={`px-2 py-0.5 rounded-full text-[10px] font-medium shrink-0 ${
                                    currentVal.trim()
                                      ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/25'
                                      : 'bg-white/[0.05] text-theme-muted border border-white/[0.08]'
                                  }`}
                                >
                                  {currentVal.trim() ? 'Aliased' : 'Auto'}
                                </span>
                              </div>

                              <div className="flex items-center gap-2 sm:w-64 shrink-0">
                                <input
                                  type="text"
                                  value={currentVal}
                                  onChange={(e) => setAlias(rawKey, e.target.value)}
                                  placeholder={rawKey}
                                  className="flex-1 h-8 px-2.5 rounded-lg bg-white/[0.04] border border-white/[0.1] text-[12px] text-theme-primary placeholder-theme-muted focus:outline-none focus:border-white/[0.25]"
                                />
                                <button
                                  type="button"
                                  onClick={() => removeAliasEntry(rawKey)}
                                  title="Remove"
                                  className="w-8 h-8 rounded-lg bg-white/[0.04] hover:bg-rose-500/15 border border-white/[0.07] hover:border-rose-500/30 text-theme-muted hover:text-rose-300 flex items-center justify-center transition-colors cursor-pointer shrink-0"
                                >
                                  <Trash2 size={13} />
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              );
            })()}

            {/* TAB: THEMES & COLOR PALETTES */}
            {activeTab === 'theme' && (
              <div className="divide-y divide-white/[0.07] animate-in fade-in duration-100">
                {/* Card Size / Density */}
                <div className="pb-5 space-y-3">
                  <div className="flex items-center justify-between gap-4">
                    <div>
                      <h4 className="text-[13.5px] font-bold text-theme-primary">Card Size</h4>
                      <p className="text-[11.5px] text-theme-muted mt-0.5">
                        Show more sound and video cards per row with a compact grid layout.
                      </p>
                    </div>
                    <div className="flex items-center gap-1 bg-white/[0.04] p-1 rounded-xl border border-white/[0.08] shrink-0">
                      {(['normal', 'compact'] as const).map((sz) => {
                        const active = (localSettings.cardSize || 'normal') === sz;
                        return (
                          <button
                            key={sz}
                            type="button"
                            onClick={() => setLocalSettings((prev) => ({ ...prev, cardSize: sz }))}
                            className={`px-3 py-1.5 rounded-lg text-[12px] font-semibold transition-all cursor-pointer ${
                              active
                                ? 'bg-accent text-accent-contrast'
                                : 'text-theme-secondary hover:text-theme-primary'
                            }`}
                          >
                            {sz === 'normal' ? 'Normal' : 'Small'}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* Themes Grid */}
                <div className="py-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <h4 className="text-[13.5px] font-bold text-theme-primary">
                      Active Theme
                    </h4>
                    <span className="text-[11px] text-theme-muted">
                      Slate Dark studio palette
                    </span>
                  </div>

                  <div className="space-y-2">
                    {THEMES.map((t) => {
                      const isSelected = (localSettings.theme || 'dark') === t.id;
                      return (
                        <div
                          key={t.id}
                          onClick={() => {
                            const newTheme = getTheme(t.id, t.accent);
                            const updated = {
                              ...localSettings,
                              theme: t.id,
                              accentColor: t.accent,
                            };
                            setLocalSettings(updated);
                            applyThemeToDom(newTheme);
                            if (window.soundboardAPI?.sendIpcCommand) {
                              window.soundboardAPI.sendIpcCommand('sync-settings-changed', updated);
                            }
                          }}
                          className="py-2.5 px-3 -mx-3 rounded-xl hover:bg-white/[0.04] transition-colors cursor-pointer flex items-center justify-between gap-4 select-none"
                        >
                          <div className="min-w-0">
                            <span className="text-[13px] font-semibold text-theme-primary">
                              {t.name}
                            </span>
                            <p className="text-[11.5px] text-theme-muted mt-0.5">
                              {t.description}
                            </p>
                          </div>

                          <div className="flex items-center gap-3 shrink-0">
                            <div className="flex items-center gap-1.5">
                              <span
                                className="w-4 h-4 rounded border border-white/15"
                                style={{ backgroundColor: t.bgApp }}
                                title="Background"
                              />
                              <span
                                className="w-4 h-4 rounded border border-white/15"
                                style={{ backgroundColor: t.bgSurface }}
                                title="Surface"
                              />
                              <span
                                className="w-4 h-4 rounded border border-white/15"
                                style={{ backgroundColor: t.bgCard }}
                                title="Cards"
                              />
                            </div>

                            <div
                              className={`w-5 h-5 rounded-full border flex items-center justify-center shrink-0 transition-all ${
                                isSelected
                                  ? 'border-accent bg-accent text-black'
                                  : 'border-white/20 hover:border-white/40'
                              }`}
                            >
                              {isSelected && <Check size={12} strokeWidth={3} />}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Accent Color Customization Card */}
                <div className="py-5 first:pt-0 last:pb-0 space-y-3.5">
                  <div className="flex items-center justify-between">
                    <div>
                      <h4 className="text-[13.5px] font-bold text-theme-primary">
                        Accent Color Override
                      </h4>
                      <p className="text-[11.5px] text-theme-muted mt-0.5">
                        Fine-tune the active theme's accent highlight or pick a custom color.
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        const baseTheme = THEMES.find((t) => t.id === localSettings.theme) || THEMES[0];
                        const defaultAccent = baseTheme.accent;
                        const restored = getTheme(localSettings.theme, defaultAccent);
                        const updated = {
                          ...localSettings,
                          accentColor: defaultAccent,
                        };
                        setLocalSettings(updated);
                        applyThemeToDom(restored);
                        if (window.soundboardAPI?.sendIpcCommand) {
                          window.soundboardAPI.sendIpcCommand('sync-settings-changed', updated);
                        }
                      }}
                      className="text-[11px] font-semibold text-theme-secondary hover:text-theme-primary px-2.5 py-1 rounded-lg border border-theme bg-white/[0.04] hover:bg-white/[0.08] transition-colors cursor-pointer"
                    >
                      Reset Default Accent
                    </button>
                  </div>

                  {/* Accent Swatches & Color Picker */}
                  <div className="flex flex-wrap items-center gap-3 pt-2">
                    {[
                      { name: 'Titanium Silver', color: '#e4e4e7' },
                      { name: 'Golden Amber', color: '#f59e0b' },
                      { name: 'Sage Emerald', color: '#10b981' },
                      { name: 'Amethyst Purple', color: '#a855f7' },
                      { name: 'Ruby Crimson', color: '#f43f5e' },
                      { name: 'Pure White', color: '#ffffff' },
                      { name: 'Prism Cyan', color: '#31C5F4' },
                    ].map((swatch) => {
                      const isActive = accent.toLowerCase() === swatch.color.toLowerCase();
                      return (
                        <button
                          key={swatch.color}
                          type="button"
                          onClick={() => {
                            const updatedTheme = getTheme(localSettings.theme, swatch.color);
                            const updated = {
                              ...localSettings,
                              accentColor: swatch.color,
                            };
                            setLocalSettings(updated);
                            applyThemeToDom(updatedTheme);
                            if (window.soundboardAPI?.sendIpcCommand) {
                              window.soundboardAPI.sendIpcCommand('sync-settings-changed', updated);
                            }
                          }}
                          title={swatch.name}
                          className={`w-9 h-9 rounded-xl flex items-center justify-center transition-all cursor-pointer relative shadow-sm ${
                            isActive
                              ? 'ring-2 ring-white scale-110'
                              : 'hover:scale-105 opacity-85 hover:opacity-100'
                          }`}
                          style={{ backgroundColor: swatch.color }}
                        >
                          {isActive && (
                            <Check
                              size={14}
                              className={swatch.color === '#ffffff' || swatch.color === '#e4e4e7' ? 'text-black stroke-[3]' : 'text-white stroke-[3]'}
                            />
                          )}
                        </button>
                      );
                    })}

                    {/* Custom HTML Color Picker */}
                    <label
                      title="Choose Custom Color"
                      className="h-9 px-3 rounded-xl border border-theme bg-white/[0.04] hover:bg-white/[0.08] flex items-center gap-2 cursor-pointer transition-all text-[11.5px] font-medium text-theme-secondary hover:text-theme-primary"
                    >
                      <input
                        type="color"
                        value={accent}
                        onChange={(e) => {
                          const customHex = e.target.value;
                          const updatedTheme = getTheme(localSettings.theme, customHex);
                          const updated = {
                            ...localSettings,
                            accentColor: customHex,
                          };
                          setLocalSettings(updated);
                          applyThemeToDom(updatedTheme);
                          if (window.soundboardAPI?.sendIpcCommand) {
                            window.soundboardAPI.sendIpcCommand('sync-settings-changed', updated);
                          }
                        }}
                        className="w-5 h-5 rounded cursor-pointer border-0 bg-transparent p-0"
                      />
                      <span>Custom Color</span>
                    </label>
                  </div>
                </div>
              </div>
            )}

            {/* TAB 4: BACKUP & STORAGE */}
            {activeTab === 'backup' && (
              <div className="divide-y divide-white/[0.07] animate-in fade-in duration-100">
                {/* Unified Media Storage Location */}
                <div className="py-5 first:pt-0 last:pb-0 space-y-3.5">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2.5 text-theme-primary">
                      <FolderOpen size={17} style={{ color: accent }} />
                      <span className="text-[13.5px] font-bold">Media & Clips Storage Location</span>
                    </div>
                    <button
                      type="button"
                      disabled={isRelocatingStorage}
                      onClick={handleChangeStorageFolder}
                      className="px-3.5 py-1.5 rounded-xl border border-accent/40 bg-accent-soft text-accent text-[11.5px] font-bold hover:brightness-110 active:scale-95 transition-all cursor-pointer disabled:opacity-50"
                    >
                      {isRelocatingStorage ? 'Relocating...' : 'Change Location'}
                    </button>
                  </div>

                  <p className="text-[11.5px] text-theme-muted leading-relaxed">
                    Choose a root folder on your PC. Prism automatically manages <span className="font-mono text-theme-primary">/Sounds</span> and <span className="font-mono text-theme-primary">/Videos</span> inside it. Changing this location automatically relocates all files!
                  </p>

                  {storagePaths && (
                    <div className="p-3 bg-white/[0.04] rounded-xl border border-white/[0.08] space-y-1 font-mono text-[11.5px]">
                      <div className="text-theme-primary truncate">
                        <span className="text-theme-muted">Root: </span>{storagePaths.root}
                      </div>
                      <div className="text-theme-secondary text-[10.5px] flex items-center gap-4">
                        <span>• {storagePaths.sounds}</span>
                        <span>• {storagePaths.videos}</span>
                      </div>
                    </div>
                  )}

                  {storageRelocateMsg && (
                    <div
                      className={`p-3 rounded-xl text-[12px] font-semibold border ${
                        storageRelocateMsg.error
                          ? 'bg-red-500/15 border-red-500/30 text-red-400'
                          : 'bg-emerald-500/15 border-emerald-500/30 text-emerald-400'
                      }`}
                    >
                      {storageRelocateMsg.text}
                    </div>
                  )}
                </div>

                {/* Soundboard Backup */}
                <div className="py-5 first:pt-0 last:pb-0 space-y-3.5">
                  <div className="flex items-center gap-2.5 text-theme-primary">
                    <DownloadCloud size={17} style={{ color: accent }} />
                    <span className="text-[13.5px] font-bold">Soundboard Full Library Backup (.prism)</span>
                  </div>
                  <p className="text-[11.5px] text-theme-muted leading-relaxed">
                    Export all your sounds, audio files, game video clips, and keybind settings into a single bundled <span className="font-mono font-bold" style={{ color: accent }}>.prism</span> archive or restore one on any PC.
                  </p>

                  {backupMsg && (
                    <div
                      className={`p-3 rounded-xl text-[12px] font-semibold border ${
                        backupMsg.error
                          ? 'bg-red-500/15 border-red-500/30 text-red-400'
                          : 'bg-emerald-500/15 border-emerald-500/30 text-emerald-400'
                      }`}
                    >
                      {backupMsg.text}
                    </div>
                  )}

                  <div className="flex items-center gap-3 pt-1">
                    <button
                      type="button"
                      onClick={handleBackupExport}
                      className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.1] hover:border-accent/40 text-theme-primary text-[12px] font-semibold transition-all cursor-pointer shadow-sm active:scale-95"
                    >
                      <DownloadCloud size={15} style={{ color: accent }} />
                      <span>Export Backup Archive</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleBackupImport}
                      className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.1] hover:border-accent/40 text-theme-primary text-[12px] font-semibold transition-all cursor-pointer shadow-sm active:scale-95"
                    >
                      <UploadCloud size={15} style={{ color: accent }} />
                      <span>Import Backup Archive</span>
                    </button>
                  </div>
                </div>

                {/* Deleted Sounds Archive */}
                <div className="py-5 first:pt-0 last:pb-0 space-y-3.5">
                  <div className="flex items-center gap-2.5 text-theme-primary">
                    <FolderOpen size={17} style={{ color: accent }} />
                    <span className="text-[13.5px] font-bold">Recycle Bin & Archive Folder</span>
                  </div>
                  <p className="text-[11.5px] text-theme-muted">
                    Deleted sounds are safely moved to the archive directory so you can restore them anytime without losing files.
                  </p>

                  <div className="flex items-center gap-3 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        if (window.soundboardAPI?.openSoundsDirectory) {
                          window.soundboardAPI.openSoundsDirectory();
                        }
                      }}
                      className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.1] hover:border-accent/40 text-theme-primary text-[12px] font-semibold transition-all cursor-pointer shadow-sm active:scale-95"
                    >
                      <FolderOpen size={14} style={{ color: accent }} />
                      <span>Open Sounds Folder in Explorer</span>
                    </button>

                    {deletedCount > 0 && onOpenDeletedArchive && (
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenDeletedArchive();
                        }}
                        className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-accent-soft border border-accent/40 text-accent text-[12px] font-bold transition-all cursor-pointer shadow-sm hover:brightness-110 active:scale-95"
                      >
                        <span>Restore Deleted ({deletedCount})</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Library Clear */}
                <div className="py-5 first:pt-0 last:pb-0 space-y-3.5">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2.5 text-theme-primary">
                      <Trash2 size={17} className="text-red-400" />
                      <span className="text-[13.5px] font-bold">Sound Library Management</span>
                    </div>
                    {sounds && sounds.length > 0 && (
                      <span className="text-[11.5px] font-mono text-slate-400 tabular-nums">
                        {sounds.length} {sounds.length === 1 ? 'sound' : 'sounds'}
                      </span>
                    )}
                  </div>
                  <p className="text-[11.5px] text-theme-muted leading-relaxed">
                    Clear all sounds from your active library. You will have the option to save a full backup before clearing.
                  </p>

                  <div className="pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        if (onOpenClearAllModal) {
                          onClose();
                          onOpenClearAllModal();
                        }
                      }}
                      disabled={!sounds || sounds.length === 0}
                      className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-red-500/10 hover:bg-red-500/20 border border-red-500/30 text-red-400 hover:text-red-300 text-[12px] font-semibold transition-all cursor-pointer shadow-sm disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      <Trash2 size={14} />
                      <span>Clear All Sounds ({sounds?.length || 0})</span>
                    </button>
                  </div>
                </div>

                {/* Danger Zone: Factory Reset */}
                <div className="py-5 last:pb-0 space-y-3.5">
                  <div className="flex items-center gap-2.5 text-red-400">
                    <AlertTriangle size={17} />
                    <span className="text-[13.5px] font-bold">Danger Zone: Full Factory Reset</span>
                  </div>
                  <p className="text-[11.5px] text-theme-muted leading-relaxed">
                    Permanently deletes all saved sounds, audio files, video clips, and configuration settings, restoring Prism to an absolute fresh state.
                  </p>

                  {showResetConfirm ? (
                    <div className="p-4 rounded-xl bg-red-500/10 border border-red-500/30 space-y-3">
                      <p className="text-[12px] font-bold text-red-400">
                        Are you completely sure? This will delete EVERYTHING and restart the app!
                      </p>
                      <div className="flex items-center gap-2.5">
                        <button
                          type="button"
                          onClick={handleFactoryReset}
                          disabled={isResettingApp}
                          className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white font-bold text-[12px] transition-all cursor-pointer shadow-lg disabled:opacity-50"
                        >
                          {isResettingApp ? 'Resetting Everything...' : 'Yes, Delete Everything'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setShowResetConfirm(false)}
                          disabled={isResettingApp}
                          className="px-3.5 py-2 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.1] text-theme-primary text-[12px] font-medium transition-all cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setShowResetConfirm(true)}
                      className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-red-500/10 hover:bg-red-500/20 border border-red-500/30 text-red-400 hover:text-red-300 text-[12px] font-semibold transition-all cursor-pointer shadow-sm active:scale-95"
                    >
                      <Trash2 size={14} />
                      <span>Reset All App Data & Files</span>
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* TAB 5: UPDATES */}
            {activeTab === 'updates' && (
              <div className="divide-y divide-white/[0.07] animate-in fade-in duration-100">
                {/* App Version & Checker Card */}
                <div className="py-5 first:pt-0 last:pb-0 space-y-4">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3.5">
                      <div className="w-10 h-10 rounded-xl bg-white/[0.04] border border-white/[0.1] flex items-center justify-center shadow-sm">
                        <img src={prismLogo} alt="Prism" className="w-6 h-6 object-contain drop-shadow" />
                      </div>
                      <div>
                        <h4 className="text-[14px] font-bold text-theme-primary flex items-center gap-2">
                          <span>PRISM</span>
                          <span className="text-[12px] text-accent font-mono font-medium">v1.7.14</span>
                        </h4>
                        <p className="text-[11.5px] text-theme-muted">
                          Direct GitHub releases update channel (fafaidot/Prism-Soundboard)
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={handleCheckUpdates}
                      disabled={isCheckingUpdate}
                      style={{ backgroundColor: accent }}
                      className="flex items-center gap-2 px-4 py-2.5 rounded-xl text-[12px] font-bold text-black hover:brightness-110 active:scale-95 transition-all cursor-pointer shadow-md disabled:opacity-50"
                    >
                      <RefreshCw size={14} className={isCheckingUpdate ? 'animate-spin' : ''} />
                      <span>{isCheckingUpdate ? 'Checking GitHub...' : 'Check for Updates'}</span>
                    </button>
                  </div>

                  {/* Results Section */}
                  {updateResult && (
                    <div className="pt-2">
                      {updateResult.hasUpdate ? (
                        <div className="p-4 bg-emerald-500/10 rounded-2xl border border-emerald-500/30 space-y-3">
                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-2.5">
                              <Sparkles size={18} className="text-emerald-400" />
                              <span className="text-[13px] font-bold text-theme-primary">
                                New Update Available: {updateResult.latestVersion}
                              </span>
                            </div>
                            {updateResult.downloadUrl && (
                              <button
                                type="button"
                                disabled={isDownloadingUpdate}
                                onClick={async () => {
                                  const downloadUrl = updateResult.downloadUrl;
                                  if (!downloadUrl) return;

                                  setIsDownloadingUpdate(true);
                                  setDownloadError(null);
                                  setDownloadProgressPercent(0);

                                  if (window.soundboardAPI?.downloadAndInstallUpdate) {
                                    const res = await window.soundboardAPI.downloadAndInstallUpdate(downloadUrl);
                                    if (!res.success) {
                                      setIsDownloadingUpdate(false);
                                      setDownloadError(res.error || 'Failed to download or install update.');
                                    }
                                  } else if (window.soundboardAPI?.openExternal) {
                                    window.soundboardAPI.openExternal(downloadUrl);
                                    setIsDownloadingUpdate(false);
                                  }
                                }}
                                className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-emerald-500 text-black text-[11.5px] font-bold hover:brightness-110 active:scale-95 transition-all cursor-pointer disabled:opacity-50 shadow-md"
                              >
                                <Download size={13} />
                                <span>{isDownloadingUpdate ? 'Downloading...' : 'Update & Restart'}</span>
                              </button>
                            )}
                          </div>

                          {/* In-app download progress bar */}
                          {isDownloadingUpdate && (
                            <div className="p-3 bg-black/40 rounded-xl border border-white/10 space-y-2">
                              <div className="flex items-center justify-between text-[11.5px]">
                                <span className="text-theme-primary font-medium flex items-center gap-1.5">
                                  <RefreshCw size={12} className="animate-spin text-emerald-400" />
                                  <span>Downloading update...</span>
                                </span>
                                <span className="text-emerald-400 font-mono font-bold">
                                  {downloadProgressPercent}%
                                </span>
                              </div>
                              <div className="w-full h-2 bg-black/60 rounded-full overflow-hidden border border-white/10">
                                <div
                                  className="h-full bg-emerald-500 rounded-full transition-all duration-150"
                                  style={{ width: `${downloadProgressPercent}%` }}
                                />
                              </div>
                              <p className="text-[11px] text-theme-muted">
                                {downloadProgressPercent >= 100
                                  ? 'Installing update silently and restarting PRISM...'
                                  : 'Downloading directly in background — the installer will launch automatically.'}
                              </p>
                            </div>
                          )}

                          {downloadError && (
                            <div className="p-2.5 bg-red-500/10 border border-red-500/30 text-red-400 rounded-xl text-[11.5px]">
                              {downloadError}
                            </div>
                          )}

                          {updateResult.releaseNotes && (
                            <div className="p-3 bg-black/30 rounded-xl text-[11.5px] text-theme-secondary max-h-36 overflow-y-auto whitespace-pre-wrap font-mono leading-relaxed border border-white/5">
                              {updateResult.releaseNotes}
                            </div>
                          )}

                          <div className="flex items-center gap-3 text-[11px] text-theme-muted">
                            <span>Current: v{updateResult.currentVersion}</span>
                            <span>•</span>
                            <button
                              type="button"
                              onClick={() => {
                                if (window.soundboardAPI?.openExternal && updateResult.releaseUrl) {
                                  window.soundboardAPI.openExternal(updateResult.releaseUrl);
                                }
                              }}
                              className="flex items-center gap-1 hover:text-theme-primary transition-colors cursor-pointer underline"
                            >
                              <span>View Release on GitHub</span>
                              <ExternalLink size={11} />
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="p-4 bg-white/[0.04] rounded-2xl border border-white/[0.08] flex items-center justify-between">
                          <div className="flex items-center gap-3">
                            <CheckCircle2 size={18} className="text-emerald-400" />
                            <div>
                              <span className="text-[12.5px] font-bold text-theme-primary">
                                {updateResult.error ? 'Could not reach GitHub' : "You're up to date!"}
                              </span>
                              <p className="text-[11px] text-theme-muted mt-0.5">
                                {updateResult.error
                                  ? updateResult.error
                                  : updateResult.message
                                  ? updateResult.message
                                  : `PRISM v${updateResult.currentVersion} is currently the latest release.`}
                              </p>
                            </div>
                          </div>

                          {updateResult.owner && updateResult.repo && (
                            <button
                              type="button"
                              onClick={() => {
                                if (window.soundboardAPI?.openExternal) {
                                  window.soundboardAPI.openExternal(`https://github.com/${updateResult.owner}/${updateResult.repo}/releases`);
                                }
                              }}
                              className="flex items-center gap-1.5 text-[11px] text-theme-secondary hover:text-theme-primary transition-colors cursor-pointer"
                            >
                              <span>Releases</span>
                              <ExternalLink size={12} />
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Links */}
                <div className="py-5 first:pt-0 last:pb-0 space-y-3">
                  <h4 className="text-[13px] font-bold text-theme-primary">Links</h4>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        const url = 'https://fafaidot.github.io/Prism-Soundboard/';
                        if (window.soundboardAPI?.openExternal) {
                          window.soundboardAPI.openExternal(url);
                        } else {
                          window.open(url, '_blank');
                        }
                      }}
                      className="h-9 px-3.5 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.1] hover:border-white/[0.18] text-[12px] font-semibold text-theme-primary flex items-center gap-2 transition-colors cursor-pointer"
                    >
                      <img src={prismLogo} alt="" className="w-4 h-4 object-contain pointer-events-none" />
                      <span>Website</span>
                      <ExternalLink size={12} className="text-theme-muted" />
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        const url = 'https://github.com/fafaidot/Prism-Soundboard';
                        if (window.soundboardAPI?.openExternal) {
                          window.soundboardAPI.openExternal(url);
                        } else {
                          window.open(url, '_blank');
                        }
                      }}
                      className="h-9 px-3.5 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.1] hover:border-white/[0.18] text-[12px] font-semibold text-theme-primary flex items-center gap-2 transition-colors cursor-pointer"
                    >
                      <svg
                        viewBox="0 0 24 24"
                        width="15"
                        height="15"
                        fill="currentColor"
                        aria-hidden="true"
                        className="text-theme-primary shrink-0"
                      >
                        <path d="M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12" />
                      </svg>
                      <span>GitHub</span>
                      <ExternalLink size={12} className="text-theme-muted" />
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Clean Footer Bar */}
          <footer className="h-16 px-8 border-t border-white/[0.08] flex items-center justify-between frosted-modal-chrome bg-white/[0.025] shrink-0">
            <div className="flex items-center gap-2 text-[11.5px] text-theme-muted">
              <span>PRISM v1.7.14</span>
              <span>•</span>
              <button
                type="button"
                onClick={() => {
                  setActiveTab('updates');
                  handleCheckUpdates();
                }}
                className="hover:text-accent transition-colors cursor-pointer flex items-center gap-1.5"
              >
                <RefreshCw size={11} className={isCheckingUpdate ? 'animate-spin text-accent' : ''} />
                <span>Check for Updates</span>
              </button>
            </div>

            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={handleClose}
                className="px-4 py-2 rounded-xl text-[12px] font-semibold text-slate-300 hover:text-white bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSave}
                style={{
                  backgroundColor: accent,
                }}
                className="px-6 py-2 rounded-xl text-[12px] font-bold text-black hover:brightness-110 active:scale-95 transition-all cursor-pointer shadow-md"
              >
                Save Settings
              </button>
            </div>
          </footer>
        </main>
      </div>
    </div>
  );
};
