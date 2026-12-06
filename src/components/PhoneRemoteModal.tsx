import React, { useState, useEffect } from 'react';
import {
  X,
  Smartphone,
  Wifi,
  Globe,
  Users,
  Lock,
  Unlock,
  Copy,
  Check,
  RefreshCw,
  Share2,
  Sliders,
  Trash2,
  AlertTriangle,
  Activity,
  Square,
  Volume2,
} from 'lucide-react';
import {
  AudioSettings,
  RemoteServerStatus,
  RemoteGuestPermissions,
  RemoteConnectedDevice,
  ActivePlaybackEntry,
} from '../types';
import { getTheme, getContrastColor } from '../themes';

interface PhoneRemoteModalProps {
  isOpen: boolean;
  settings: AudioSettings;
  onClose: () => void;
  onSaveSettings: (settings: AudioSettings, immediate?: boolean) => void;
}

type RemoteTab = 'access' | 'permissions' | 'devices' | 'activity';

const DEFAULT_GUEST_PERMS: RemoteGuestPermissions = {
  canStopAll: false,
  canControlVolume: false,
  canEditSounds: false,
  canDeleteSounds: false,
  canAddSounds: false,
  canAudioClip: false,
  canVideoClip: false,
};

const DEFAULT_PERMISSION_ITEMS: Array<{ key: keyof RemoteGuestPermissions; label: string }> = [
  { key: 'canStopAll', label: 'Stop all / pause sounds' },
  { key: 'canControlVolume', label: 'Volume slider' },
  { key: 'canAddSounds', label: 'Add sounds (YouTube / upload)' },
  { key: 'canAudioClip', label: 'Capture audio clips' },
  { key: 'canVideoClip', label: 'Capture & watch video clips' },
  { key: 'canEditSounds', label: 'Edit volume, speed & title' },
  { key: 'canDeleteSounds', label: 'Delete sounds & clips' },
];

const DEVICE_PERMISSION_ITEMS: Array<{ key: keyof RemoteGuestPermissions; label: string }> = [
  { key: 'canStopAll', label: 'Stop all / pause' },
  { key: 'canControlVolume', label: 'Volume slider' },
  { key: 'canAddSounds', label: 'Add sounds' },
  { key: 'canAudioClip', label: 'Audio clips' },
  { key: 'canVideoClip', label: 'Video clips' },
  { key: 'canEditSounds', label: 'Edit sound props' },
  { key: 'canDeleteSounds', label: 'Delete sounds & clips' },
];

const TIMEOUT_DURATION_OPTIONS: Array<{ label: string; seconds: number }> = [
  { label: '30s', seconds: 30 },
  { label: '1m', seconds: 60 },
  { label: '5m', seconds: 300 },
  { label: '10m', seconds: 600 },
  { label: 'Manual', seconds: 0 },
];

const COOLDOWN_OPTIONS: Array<{ label: string; seconds: number }> = [
  { label: 'Off', seconds: 0 },
  { label: '1s', seconds: 1 },
  { label: '2s', seconds: 2 },
  { label: '3s', seconds: 3 },
  { label: '5s', seconds: 5 },
  { label: '10s', seconds: 10 },
  { label: '15s', seconds: 15 },
];

function formatDurationPill(seconds: number): string {
  if (seconds >= 60 && seconds % 60 === 0) return `${seconds / 60}m`;
  return `${seconds}s`;
}

function formatTimeoutRemaining(untilMs?: number | null, nowMs: number = Date.now()): string | null {
  if (!untilMs || untilMs <= nowMs) return null;
  const totalSec = Math.max(1, Math.ceil((untilMs - nowMs) / 1000));
  if (totalSec < 60) return `${totalSec}s`;
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function formatRelativeTime(ts: number): string {
  const diff = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diff < 5) return 'Just now';
  if (diff < 60) return `${diff}s ago`;
  const m = Math.floor(diff / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  return `${h}h ago`;
}

const ToggleSwitch: React.FC<{
  checked: boolean;
  onChange: (checked: boolean) => void;
  accent?: string;
  disabled?: boolean;
}> = ({ checked, onChange, accent = 'var(--accent-color)', disabled = false }) => {
  const thumbColor = checked
    ? accent.startsWith('#')
      ? getContrastColor(accent)
      : 'var(--accent-contrast, #060608)'
    : '#a1a1aa';

  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => !disabled && onChange(!checked)}
      style={checked ? { backgroundColor: accent } : undefined}
      className={`w-9 h-[18px] rounded-full border transition-colors duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] relative inline-flex items-center flex-shrink-0 disabled:opacity-40 select-none ${
        checked ? 'border-transparent' : 'bg-transparent border-white/30 hover:border-white/45'
      }`}
    >
      <span
        style={{ backgroundColor: thumbColor }}
        className={`block w-3 h-3 rounded-full transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          checked ? 'translate-x-[19px]' : 'translate-x-[2px]'
        }`}
      />
    </button>
  );
};

const ActorAvatar: React.FC<{
  initials?: string;
  color?: string;
  size?: 'sm' | 'md';
}> = ({ initials = 'PC', color = '#e4e4e7', size = 'md' }) => (
  <div
    style={{ backgroundColor: color }}
    className={`${
      size === 'sm' ? 'w-7 h-7 text-[10px]' : 'w-8 h-8 text-[11px]'
    } rounded-full flex items-center justify-center font-bold text-[#060608] tracking-tight shrink-0`}
  >
    {initials}
  </div>
);

interface DeviceRowProps {
  dev: RemoteConnectedDevice;
  selectable?: boolean;
  isSelected?: boolean;
  onToggleSelect?: () => void;
  isExpanded: boolean;
  onToggleExpand: () => void;
  currentPlayback?: ActivePlaybackEntry | null;
  accent: string;
  nowMs: number;
  timeoutDurationSec: number;
  onToggleTimeout: () => void;
  onRemove: () => void;
  onUpdatePermission: (key: keyof RemoteGuestPermissions, nextVal: boolean) => void;
}

const DeviceRow: React.FC<DeviceRowProps> = ({
  dev,
  selectable = false,
  isSelected = false,
  onToggleSelect,
  isExpanded,
  onToggleExpand,
  currentPlayback,
  accent,
  nowMs,
  timeoutDurationSec,
  onToggleTimeout,
  onRemove,
  onUpdatePermission,
}) => {
  const devPerms: RemoteGuestPermissions = dev.permissions || DEFAULT_GUEST_PERMS;
  const displayInitials =
    dev.initials ||
    (dev.role === 'owner' ? 'HP' : (dev.name || dev.label || 'FR').slice(0, 2).toUpperCase());
  const displayColor = dev.color || (dev.role === 'owner' ? '#f4f4f5' : '#a1a1aa');

  return (
    <div className="flex flex-col">
      <div
        onClick={() => selectable && onToggleSelect?.()}
        className={`px-4 py-3 flex items-center justify-between gap-3 transition-colors ${
          isSelected ? 'bg-white/[0.06]' : 'hover:bg-white/[0.025]'
        }`}
      >
        <div className="flex items-center gap-3 min-w-0 flex-1">
          {selectable && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleSelect?.();
              }}
              style={isSelected ? { backgroundColor: accent, borderColor: accent } : undefined}
              className={`w-4 h-4 rounded-[6px] border flex items-center justify-center shrink-0 transition-all ${
                isSelected
                  ? 'text-[#060608]'
                  : 'bg-[#09090c] border-white/[0.18] hover:border-white/40'
              }`}
              aria-label={`Select ${dev.label}`}
            >
              {isSelected && <Check size={10} strokeWidth={3} />}
            </button>
          )}
          <ActorAvatar initials={displayInitials} color={displayColor} />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[13px] font-semibold text-white truncate">
                {dev.name ? dev.name : dev.label}
              </span>
              <span className="px-2 py-0.5 rounded-[20px] text-[10px] font-medium bg-[#1a1a22] border border-white/[0.08] text-zinc-300">
                {dev.role === 'guest' ? 'Friend' : 'Owner'}
              </span>
              {dev.hasCustomPermissions && (
                <span className="px-2 py-0.5 rounded-[20px] text-[10px] font-medium bg-white/[0.08] text-zinc-200">
                  Custom
                </span>
              )}
              {dev.tempLocked ? (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[20px] text-[10px] font-medium bg-orange-500/20 text-orange-300 font-mono">
                  <Lock size={9} />
                  <span>
                    {(() => {
                      const rem = formatTimeoutRemaining(dev.tempLockedUntil, nowMs);
                      return rem ? `Timed Out · ${rem}` : 'Timed Out';
                    })()}
                  </span>
                </span>
              ) : dev.online ? (
                <span className="inline-flex items-center gap-1.5 text-[10.5px] font-medium text-emerald-400">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 prism-live-dot" />
                  Live
                </span>
              ) : (
                <span className="text-[10.5px] font-medium text-zinc-500">Connecting</span>
              )}
            </div>
            <div className="flex items-center gap-1.5 text-[11px] text-zinc-400 mt-0.5 truncate">
              {dev.name && (
                <>
                  <span>{dev.label.replace(`${dev.name} (`, '').replace(/\)$/, '')}</span>
                  <span>·</span>
                </>
              )}
              <span className="font-mono">{dev.ip}</span>
              {currentPlayback && (
                <>
                  <span>·</span>
                  <span className="inline-flex items-center gap-1 font-medium text-emerald-300 truncate max-w-[200px]">
                    <Volume2 size={10} className="shrink-0" />
                    <span className="truncate">{currentPlayback.soundTitle}</span>
                  </span>
                </>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {dev.role === 'guest' && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleExpand();
              }}
              className={`h-8 px-3 rounded-[20px] border text-[11.5px] font-medium flex items-center gap-1.5 transition-all active:scale-95 ${
                isExpanded
                  ? 'bg-[#1c1c23] border-white/[0.2] text-white'
                  : 'bg-[#111114] hover:bg-[#18181e] border-white/[0.08] text-zinc-300 hover:text-white'
              }`}
            >
              <Sliders size={12} />
              <span>Permissions</span>
            </button>
          )}

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggleTimeout();
            }}
            className={`h-8 px-3 rounded-[20px] text-[11.5px] font-semibold flex items-center gap-1.5 transition-all active:scale-95 border ${
              dev.tempLocked
                ? 'bg-emerald-500/15 hover:bg-emerald-500/25 border-emerald-500/35 text-emerald-300'
                : 'bg-orange-500/15 hover:bg-orange-500/25 border-orange-500/35 text-orange-300'
            }`}
          >
            {dev.tempLocked ? <Unlock size={12} /> : <Lock size={12} />}
            <span>
              {dev.tempLocked
                ? 'End Timeout'
                : timeoutDurationSec > 0
                ? `Timeout (${formatDurationPill(timeoutDurationSec)})`
                : 'Timeout'}
            </span>
          </button>

          <button
            type="button"
            aria-label="Remove device"
            onClick={(e) => {
              e.stopPropagation();
              onRemove();
            }}
            className="h-8 px-3 rounded-[20px] bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/35 text-rose-300 text-[11.5px] font-semibold flex items-center gap-1.5 transition-all active:scale-95"
          >
            <Trash2 size={12} />
            <span>Remove</span>
          </button>
        </div>
      </div>

      {isExpanded && dev.role === 'guest' && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="px-4 pb-3 pt-2.5 bg-[#09090c] border-t border-white/[0.06] grid grid-cols-1 sm:grid-cols-2 gap-2"
        >
          {DEVICE_PERMISSION_ITEMS.map((perm) => (
            <div
              key={perm.key}
              className="px-3 py-2 rounded-[20px] bg-[#111114] border border-white/[0.07] flex items-center justify-between gap-2"
            >
              <span className="text-[11.5px] font-normal text-zinc-200">{perm.label}</span>
              <ToggleSwitch
                checked={!!devPerms[perm.key]}
                accent={accent}
                onChange={(nextVal) => onUpdatePermission(perm.key, nextVal)}
              />
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export const PhoneRemoteModal: React.FC<PhoneRemoteModalProps> = ({
  isOpen,
  settings,
  onClose,
  onSaveSettings,
}) => {
  const [localSettings, setLocalSettings] = useState<AudioSettings>(settings);
  const [remoteStatus, setRemoteStatus] = useState<RemoteServerStatus | null>(null);
  const [activeTab, setActiveTab] = useState<RemoteTab>('access');
  const [selectedDeviceIds, setSelectedDeviceIds] = useState<string[]>([]);
  const [expandedDevicePermsId, setExpandedDevicePermsId] = useState<string | null>(null);
  const [copiedRemoteUrl, setCopiedRemoteUrl] = useState(false);
  const [copiedPublicUrl, setCopiedPublicUrl] = useState(false);
  const [copiedFriendInvite, setCopiedFriendInvite] = useState(false);
  const [timeoutDurationSec, setTimeoutDurationSec] = useState<number>(60);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const hasTimedOutCountdown =
    isOpen && !!remoteStatus?.devices?.some((d) => d.tempLocked && !!d.tempLockedUntil);

  useEffect(() => {
    if (!hasTimedOutCountdown) return;
    setNowMs(Date.now());
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, [hasTimedOutCountdown]);

  useEffect(() => {
    setLocalSettings(settings);
  }, [settings, isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const syncRemoteStatus = (st: RemoteServerStatus) => {
      setRemoteStatus(st);
      const validIds = new Set((st.devices || []).map((d) => d.id));
      setSelectedDeviceIds((prev) => prev.filter((id) => validIds.has(id)));
    };
    if (window.soundboardAPI?.getRemoteServerStatus) {
      window.soundboardAPI.getRemoteServerStatus().then(syncRemoteStatus).catch(() => {});
    }
    const unsub = window.soundboardAPI?.onRemoteServerStatusUpdated?.((st) => {
      syncRemoteStatus(st);
    });
    return () => {
      if (unsub) unsub();
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const currentTheme = getTheme(localSettings.theme, localSettings.accentColor);
  const accent = currentTheme.accent || 'var(--accent-color)';
  const isRemoteEnabled = localSettings.remoteControlEnabled !== false;
  const guestEnabled = localSettings.remoteGuestEnabled !== false;
  const devices = remoteStatus?.devices || [];
  const deviceCount = devices.length;
  const activePlaybacks = remoteStatus?.activePlaybacks || [];
  const activityLog = remoteStatus?.activityLog || [];

  const getPlaybackForActor = (actorId: string) =>
    activePlaybacks.find((p) => p.actorId === actorId) || null;

  const handleToggleSingleTimeout = async (dev: RemoteConnectedDevice) => {
    if (!window.soundboardAPI?.setRemoteTempLock) return;
    const locking = !dev.tempLocked;
    const st = await window.soundboardAPI.setRemoteTempLock(
      [dev.id],
      locking,
      locking ? timeoutDurationSec : 0
    );
    setRemoteStatus(st);
  };

  const handleRemoveSingleDevice = async (devId: string) => {
    if (!window.soundboardAPI?.removeRemoteDevices) return;
    const st = await window.soundboardAPI.removeRemoteDevices([devId]);
    setRemoteStatus(st);
    setSelectedDeviceIds((prev) => prev.filter((id) => id !== devId));
    if (expandedDevicePermsId === devId) setExpandedDevicePermsId(null);
  };

  const handleUpdateSinglePermission = async (
    devId: string,
    key: keyof RemoteGuestPermissions,
    nextVal: boolean
  ) => {
    if (!window.soundboardAPI?.setRemoteDevicePermissions) return;
    const st = await window.soundboardAPI.setRemoteDevicePermissions(devId, {
      [key]: nextVal,
    });
    setRemoteStatus(st);
  };

  const currentCooldown =
    localSettings.remoteGuestCooldownSeconds ?? remoteStatus?.guestCooldownSeconds ?? 1;

  const navTabs: Array<{ id: RemoteTab; label: string; count?: number; icon: React.ReactNode }> = [
    { id: 'access', label: 'Access', icon: <Lock size={13} strokeWidth={2} /> },
    { id: 'permissions', label: 'Permissions', icon: <Sliders size={13} strokeWidth={2} /> },
    { id: 'devices', label: 'Devices', count: deviceCount, icon: <Users size={13} strokeWidth={2} /> },
    {
      id: 'activity',
      label: 'Activity',
      count: activePlaybacks.length > 0 ? activePlaybacks.length : undefined,
      icon: <Activity size={13} strokeWidth={2} />,
    },
  ];

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center frosted-backdrop bg-black/80 p-4 select-none"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[880px] frosted-modal bg-[#060608] border border-white/[0.1] rounded-[20px] flex flex-col overflow-hidden h-[600px] max-h-[88vh]"
      >
        {/* Top Header */}
        <header className="h-14 px-5 border-b border-white/[0.075] bg-[#060608] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-8 h-8 rounded-full bg-white text-[#060608] flex items-center justify-center shrink-0">
              <Smartphone size={15} strokeWidth={2.1} />
            </span>
            <h2 className="text-[14px] font-semibold text-white tracking-tight">Prism Deck</h2>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-[20px] bg-[#111114] border border-white/[0.08] text-[11px] font-mono text-zinc-300">
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  remoteStatus?.running
                    ? deviceCount > 0
                      ? 'bg-emerald-400 prism-live-dot'
                      : 'bg-zinc-300'
                    : 'bg-zinc-600'
                }`}
              />
              {remoteStatus?.running ? `${deviceCount} connected` : 'Offline'}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {isRemoteEnabled && (
              <div className="hidden sm:flex items-center gap-1.5 h-8 px-3 rounded-[20px] bg-[#0e0e12] border border-white/[0.075]">
                <span className="text-[11px] text-zinc-400">Port</span>
                <input
                  type="number"
                  min={1024}
                  max={65535}
                  value={localSettings.remoteControlPort || 3940}
                  onChange={(e) => {
                    const p = Math.max(1024, Math.min(65535, Number(e.target.value) || 3940));
                    setLocalSettings({ ...localSettings, remoteControlPort: p });
                  }}
                  onBlur={() => onSaveSettings(localSettings, true)}
                  className="w-12 bg-transparent font-mono text-[11.5px] font-medium text-white focus:outline-none text-right"
                />
              </div>
            )}

            <div className="flex items-center gap-2 h-8 px-3 rounded-[20px] bg-[#0e0e12] border border-white/[0.075]">
              <span className="text-[11.5px] font-medium text-zinc-300">Server</span>
              <ToggleSwitch
                checked={isRemoteEnabled}
                accent={accent}
                onChange={(checked) => {
                  const updated = { ...localSettings, remoteControlEnabled: checked };
                  setLocalSettings(updated);
                  onSaveSettings(updated, true);
                }}
              />
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="w-8 h-8 rounded-[20px] bg-[#0e0e12] hover:bg-[#c42b1c] border border-white/[0.075] hover:border-[#c42b1c] text-zinc-400 hover:text-white flex items-center justify-center transition-colors active:scale-90"
            >
              <X size={14} />
            </button>
          </div>
        </header>

        {/* Circular-Badge Underline Navigation Tabs (Matches Main App Top Bar) */}
        {isRemoteEnabled && (
          <nav
            role="tablist"
            aria-label="Prism Deck sections"
            className="h-13 px-5 border-b border-white/[0.08] bg-[#060608] flex items-center shrink-0 overflow-x-auto no-scrollbar"
          >
            {navTabs.map((tab, idx) => {
              const isActive = activeTab === tab.id;
              return (
                <React.Fragment key={tab.id}>
                  {idx > 0 && (
                    <span aria-hidden="true" className="w-3.5 h-[1px] bg-white/[0.14] mx-1 shrink-0" />
                  )}
                  <button
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    onClick={() => setActiveTab(tab.id)}
                    className="group relative h-full px-2.5 flex items-center gap-2 transition-colors shrink-0"
                  >
                    <span
                      className={`w-6.5 h-6.5 rounded-full flex items-center justify-center border transition-all duration-220 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                        isActive
                          ? 'bg-white border-white text-[#060608]'
                          : 'bg-[#16161b] border-white/[0.09] text-zinc-400 group-hover:bg-[#1e1e24] group-hover:text-zinc-200'
                      }`}
                    >
                      {tab.icon}
                    </span>
                    <span
                      className={`text-[12.5px] transition-colors ${
                        isActive ? 'text-white font-semibold' : 'text-zinc-400 group-hover:text-zinc-200 font-medium'
                      }`}
                    >
                      {tab.label}
                    </span>
                    {typeof tab.count === 'number' && tab.count > 0 && (
                      <span
                        className={`text-[10.5px] font-mono tabular-nums ${
                          isActive ? 'text-zinc-300' : 'text-zinc-500'
                        }`}
                      >
                        {tab.count}
                      </span>
                    )}
                    <span
                      aria-hidden="true"
                      className={`absolute left-1.5 right-1.5 bottom-[-1px] h-[2px] bg-white rounded-full transition-all duration-250 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                        isActive ? 'opacity-100 scale-x-100' : 'opacity-0 scale-x-50'
                      }`}
                    />
                  </button>
                </React.Fragment>
              );
            })}
          </nav>
        )}

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 bg-[#060608]">
          {remoteStatus?.error && (
            <div className="mb-4 p-3 rounded-[20px] bg-rose-500/10 border border-rose-500/30 text-rose-300 text-[12px] flex items-center gap-2">
              <AlertTriangle size={14} className="shrink-0" />
              <span>{remoteStatus.error}</span>
            </div>
          )}

          {!isRemoteEnabled ? (
            <div className="h-full flex items-center justify-center">
              <div className="w-full max-w-md p-6 rounded-[20px] bg-[#111114] border border-white/[0.075] flex flex-col items-center text-center gap-4">
                <div className="w-11 h-11 rounded-full bg-[#1a1a20] border border-white/[0.08] flex items-center justify-center text-zinc-400">
                  <Smartphone size={20} />
                </div>
                <div>
                  <h4 className="text-[14px] font-semibold text-white">Prism Deck is offline</h4>
                  <p className="text-[12px] text-zinc-400 mt-1">
                    Turn on the server to connect your phone or share a link with friends.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const updated = { ...localSettings, remoteControlEnabled: true };
                    setLocalSettings(updated);
                    onSaveSettings(updated, true);
                  }}
                  className="h-9 px-5 rounded-[20px] bg-accent text-accent-contrast text-[12.5px] font-semibold hover:opacity-90 active:scale-95 transition-all"
                >
                  Turn on Server
                </button>
              </div>
            </div>
          ) : activeTab === 'access' ? (
            <div key="tab-access" className="prism-view-enter space-y-4">
              {/* Row 1: Owner PIN + Friend PIN */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Owner PIN */}
                <div className="p-4 rounded-[20px] bg-[#111114] border border-white/[0.075] space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <span className="w-7 h-7 rounded-full bg-[#1a1a22] border border-white/[0.08] flex items-center justify-center text-zinc-200">
                        <Lock size={13} />
                      </span>
                      <h3 className="text-[13px] font-semibold text-white">Owner PIN</h3>
                    </div>
                    <span className="px-2.5 py-0.5 rounded-[20px] text-[10px] font-medium bg-[#1a1a22] text-zinc-300 border border-white/[0.08]">
                      Admin
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      value={localSettings.remoteControlPin ?? remoteStatus?.pin ?? ''}
                      onChange={(e) => {
                        const digits = e.target.value.replace(/\D/g, '').slice(0, 6);
                        setLocalSettings({ ...localSettings, remoteControlPin: digits });
                      }}
                      onBlur={() => {
                        const clean = String(localSettings.remoteControlPin || '').replace(/\D/g, '');
                        if (clean.length >= 4) {
                          onSaveSettings({ ...localSettings, remoteControlPin: clean }, true);
                        }
                      }}
                      placeholder="4-6 digits"
                      className="w-full h-10 px-4 rounded-[20px] bg-[#09090c] border border-white/[0.08] font-mono text-[16px] font-bold tracking-[0.3em] text-white focus:outline-none focus:border-white/[0.25] transition-colors"
                    />
                    <button
                      type="button"
                      onClick={async () => {
                        if (window.soundboardAPI?.regenerateRemotePin) {
                          const st = await window.soundboardAPI.regenerateRemotePin();
                          setRemoteStatus(st);
                          setLocalSettings((prev) => ({ ...prev, remoteControlPin: st.pin }));
                        }
                      }}
                      className="group h-10 px-3.5 rounded-[20px] bg-[#18181f] hover:bg-[#22222c] border border-white/[0.09] text-zinc-200 hover:text-white flex items-center gap-1.5 text-[12px] font-medium active:scale-95 transition-all shrink-0"
                    >
                      <RefreshCw size={13} className="transition-transform duration-300 group-hover:rotate-180" />
                      <span>New</span>
                    </button>
                  </div>
                </div>

                {/* Friend PIN */}
                <div className="p-4 rounded-[20px] bg-[#111114] border border-white/[0.075] space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <span className="w-7 h-7 rounded-full bg-[#1a1a22] border border-white/[0.08] flex items-center justify-center text-zinc-200">
                        <Users size={13} />
                      </span>
                      <h3 className="text-[13px] font-semibold text-white">Friend PIN</h3>
                    </div>
                    <ToggleSwitch
                      checked={guestEnabled}
                      accent={accent}
                      onChange={(checked) => {
                        const updated = { ...localSettings, remoteGuestEnabled: checked };
                        setLocalSettings(updated);
                        onSaveSettings(updated, true);
                      }}
                    />
                  </div>

                  {guestEnabled ? (
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={6}
                        value={localSettings.remoteGuestPin ?? remoteStatus?.guestPin ?? ''}
                        onChange={(e) => {
                          const digits = e.target.value.replace(/\D/g, '').slice(0, 6);
                          setLocalSettings({ ...localSettings, remoteGuestPin: digits });
                        }}
                        onBlur={() => {
                          const clean = String(localSettings.remoteGuestPin || '').replace(/\D/g, '');
                          const ownerPin = String(localSettings.remoteControlPin || remoteStatus?.pin || '');
                          if (clean.length >= 4 && clean !== ownerPin) {
                            onSaveSettings({ ...localSettings, remoteGuestPin: clean }, true);
                          }
                        }}
                        placeholder="4-6 digits"
                        className="w-full h-10 px-4 rounded-[20px] bg-[#09090c] border border-white/[0.08] font-mono text-[16px] font-bold tracking-[0.3em] text-white focus:outline-none focus:border-white/[0.25] transition-colors"
                      />
                      <button
                        type="button"
                        onClick={async () => {
                          if (window.soundboardAPI?.regenerateGuestPin) {
                            const st = await window.soundboardAPI.regenerateGuestPin();
                            setRemoteStatus(st);
                            if (st.guestPin) {
                              setLocalSettings((prev) => ({ ...prev, remoteGuestPin: st.guestPin }));
                            }
                          }
                        }}
                        className="group h-10 px-3.5 rounded-[20px] bg-[#18181f] hover:bg-[#22222c] border border-white/[0.09] text-zinc-200 hover:text-white flex items-center gap-1.5 text-[12px] font-medium active:scale-95 transition-all shrink-0"
                      >
                        <RefreshCw size={13} className="transition-transform duration-300 group-hover:rotate-180" />
                        <span>New</span>
                      </button>
                    </div>
                  ) : (
                    <div className="h-10 px-3.5 rounded-[20px] bg-[#09090c] border border-white/[0.06] flex items-center text-[12px] text-zinc-500">
                      Guest access disabled
                    </div>
                  )}
                </div>
              </div>

              {/* Row 2: Local Wi-Fi Link + Public Internet Link */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Local Wi-Fi */}
                <div className="p-4 rounded-[20px] bg-[#111114] border border-white/[0.075] flex gap-4 items-center">
                  {remoteStatus?.qrDataUrl ? (
                    <img
                      src={remoteStatus.qrDataUrl}
                      alt="Scan Wi-Fi QR"
                      className="w-26 h-26 rounded-[14px] bg-[#09090c] border border-white/[0.08] p-1.5 shrink-0"
                    />
                  ) : (
                    <div className="w-26 h-26 rounded-[14px] bg-[#09090c] border border-white/[0.07] flex items-center justify-center text-[11px] text-zinc-500 shrink-0">
                      Starting...
                    </div>
                  )}

                  <div className="flex-1 min-w-0 space-y-2.5">
                    <div className="flex items-center gap-2">
                      <Wifi size={14} className="text-zinc-200" />
                      <h4 className="text-[13px] font-semibold text-white">Local Wi-Fi</h4>
                    </div>
                    <div className="px-3 py-1.5 rounded-[20px] bg-[#09090c] border border-white/[0.07] font-mono text-[11.5px] text-zinc-200 select-text truncate">
                      {remoteStatus?.primaryUrl || `http://localhost:${localSettings.remoteControlPort || 3940}`}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          const url = remoteStatus?.primaryUrl;
                          if (url) {
                            navigator.clipboard?.writeText(url);
                            setCopiedRemoteUrl(true);
                            setTimeout(() => setCopiedRemoteUrl(false), 1800);
                          }
                        }}
                        className="h-8 px-3.5 rounded-[20px] bg-accent text-accent-contrast text-[11.5px] font-semibold flex items-center gap-1.5 hover:opacity-90 active:scale-95 transition-all"
                      >
                        {copiedRemoteUrl ? <Check size={12} /> : <Copy size={12} />}
                        <span>{copiedRemoteUrl ? 'Copied' : 'Copy URL'}</span>
                      </button>
                      {remoteStatus &&
                        remoteStatus.urls.slice(1, 2).map((u) => (
                          <button
                            key={u}
                            type="button"
                            onClick={() => {
                              navigator.clipboard?.writeText(u);
                              setCopiedRemoteUrl(true);
                              setTimeout(() => setCopiedRemoteUrl(false), 1800);
                            }}
                            className="h-8 px-2.5 rounded-[20px] bg-[#18181f] hover:bg-[#22222c] border border-white/[0.08] font-mono text-[10.5px] text-zinc-400 hover:text-white active:scale-95 transition-all truncate max-w-[130px]"
                          >
                            {u.replace(/^https?:\/\//, '')}
                          </button>
                        ))}
                    </div>
                  </div>
                </div>

                {/* Public Internet Link */}
                <div className="p-4 rounded-[20px] bg-[#111114] border border-white/[0.075] flex flex-col justify-between gap-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <Globe size={14} className="text-zinc-200 shrink-0" />
                      <h4 className="text-[13px] font-semibold text-white truncate">Public Link</h4>
                      {remoteStatus?.tunnel?.status === 'online' ? (
                        <span className="px-2 py-0.5 rounded-[20px] text-[10px] font-medium bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                          Online
                        </span>
                      ) : remoteStatus?.tunnel?.status === 'downloading' ? (
                        <span className="px-2 py-0.5 rounded-[20px] text-[10px] font-medium bg-white/[0.08] text-zinc-200">
                          Downloading {remoteStatus.tunnel.downloadProgress ?? 0}%
                        </span>
                      ) : remoteStatus?.tunnel?.status === 'starting' ? (
                        <span className="px-2 py-0.5 rounded-[20px] text-[10px] font-medium bg-amber-500/15 text-amber-300 border border-amber-500/30">
                          Starting...
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded-[20px] text-[10px] font-medium bg-[#1a1a22] text-zinc-400 border border-white/[0.07]">
                          Offline
                        </span>
                      )}
                    </div>

                    <ToggleSwitch
                      checked={!!remoteStatus?.tunnel?.active}
                      disabled={
                        remoteStatus?.tunnel?.status === 'downloading' ||
                        remoteStatus?.tunnel?.status === 'starting'
                      }
                      accent={accent}
                      onChange={async (checked) => {
                        if (checked) {
                          const st = await window.soundboardAPI?.startPublicTunnel?.();
                          if (st) setRemoteStatus(st);
                        } else {
                          const st = await window.soundboardAPI?.stopPublicTunnel?.();
                          if (st) setRemoteStatus(st);
                        }
                      }}
                    />
                  </div>

                  {remoteStatus?.tunnel?.error && (
                    <div className="p-2.5 rounded-[14px] bg-rose-500/10 border border-rose-500/30 text-rose-300 text-[11px] flex items-center gap-1.5">
                      <AlertTriangle size={13} className="shrink-0" />
                      <span className="truncate">{remoteStatus.tunnel.error}</span>
                    </div>
                  )}

                  {remoteStatus?.tunnel?.status === 'online' && remoteStatus.tunnel.url ? (
                    <div className="flex items-center gap-3">
                      {remoteStatus.tunnel.qrDataUrl && (
                        <img
                          src={remoteStatus.tunnel.qrDataUrl}
                          alt="Public Link QR"
                          className="w-20 h-20 rounded-[12px] bg-[#09090c] border border-white/[0.08] p-1 shrink-0"
                        />
                      )}
                      <div className="flex-1 min-w-0 space-y-2">
                        <div className="px-3 py-1.5 rounded-[20px] bg-[#09090c] border border-white/[0.07] font-mono text-[11px] text-zinc-200 select-text truncate">
                          {remoteStatus.tunnel.url}
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              navigator.clipboard?.writeText(remoteStatus.tunnel!.url);
                              setCopiedPublicUrl(true);
                              setTimeout(() => setCopiedPublicUrl(false), 1800);
                            }}
                            className="h-8 px-3 rounded-[20px] bg-[#18181f] hover:bg-[#22222c] border border-white/[0.09] text-[11.5px] font-medium text-zinc-200 hover:text-white flex items-center gap-1.5 active:scale-95 transition-all"
                          >
                            {copiedPublicUrl ? <Check size={12} className="text-emerald-400" /> : <Copy size={12} />}
                            <span>{copiedPublicUrl ? 'Copied' : 'Copy'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              const invitePin = guestEnabled
                                ? localSettings.remoteGuestPin || remoteStatus.guestPin || ''
                                : localSettings.remoteControlPin || remoteStatus.pin;
                              const label = guestEnabled ? 'Friend PIN' : 'PIN';
                              navigator.clipboard?.writeText(
                                `PRISM: ${remoteStatus.tunnel!.url} (${label}: ${invitePin})`
                              );
                              setCopiedFriendInvite(true);
                              setTimeout(() => setCopiedFriendInvite(false), 2000);
                            }}
                            className="h-8 px-3 rounded-[20px] bg-accent text-accent-contrast text-[11.5px] font-semibold flex items-center gap-1.5 hover:opacity-90 active:scale-95 transition-all"
                          >
                            {copiedFriendInvite ? <Check size={12} /> : <Share2 size={12} />}
                            <span>{copiedFriendInvite ? 'Copied!' : 'Copy Invite'}</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <p className="text-[12px] text-zinc-400 leading-relaxed">
                      Turn on to create a temporary HTTPS link friends outside your Wi-Fi can open.
                    </p>
                  )}
                </div>
              </div>
            </div>
          ) : activeTab === 'permissions' ? (
            <div key="tab-permissions" className="prism-view-enter space-y-4">
              {!guestEnabled ? (
                <div className="p-6 rounded-[20px] bg-[#111114] border border-white/[0.075] text-center text-[12.5px] text-zinc-400">
                  Enable <span className="text-white font-medium">Friend PIN</span> in the Access tab to configure guest permissions.
                </div>
              ) : (
                <>
                  {/* Cooldown Bar */}
                  <div className="p-4 rounded-[20px] bg-[#111114] border border-white/[0.075] flex flex-wrap items-center justify-between gap-3">
                    <span className="text-[13px] font-semibold text-white">Spam Cooldown</span>
                    <div className="flex items-center gap-0.5 bg-[#09090c] p-1 rounded-[20px] border border-white/[0.075]">
                      {COOLDOWN_OPTIONS.map((opt) => {
                        const isActive = currentCooldown === opt.seconds;
                        return (
                          <button
                            key={opt.seconds}
                            type="button"
                            onClick={() => {
                              const updated = {
                                ...localSettings,
                                remoteGuestCooldownSeconds: opt.seconds,
                              };
                              setLocalSettings(updated);
                              onSaveSettings(updated, true);
                            }}
                            className={`h-7 px-3 rounded-[20px] text-[11.5px] font-medium border transition-all duration-200 active:scale-95 ${
                              isActive
                                ? 'bg-[#1c1c23] border-white/[0.16] text-white'
                                : 'border-transparent text-zinc-400 hover:text-zinc-200'
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Permission Switches */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {DEFAULT_PERMISSION_ITEMS.map((perm) => {
                      const currentPerms = localSettings.remoteGuestPermissions || DEFAULT_GUEST_PERMS;
                      const checked = !!currentPerms[perm.key];
                      return (
                        <div
                          key={perm.key}
                          className="px-4 py-3 rounded-[20px] bg-[#111114] border border-white/[0.075] flex items-center justify-between gap-3"
                        >
                          <span className="text-[12.5px] font-normal text-zinc-200 truncate">
                            {perm.label}
                          </span>
                          <ToggleSwitch
                            checked={checked}
                            accent={accent}
                            onChange={async (nextVal) => {
                              const nextPerms = {
                                ...currentPerms,
                                [perm.key]: nextVal,
                              };
                              const updated = {
                                ...localSettings,
                                remoteGuestPermissions: nextPerms,
                              };
                              setLocalSettings(updated);
                              if (window.soundboardAPI?.setRemoteGuestPermissions) {
                                const st = await window.soundboardAPI.setRemoteGuestPermissions(nextPerms);
                                setRemoteStatus(st);
                              } else {
                                onSaveSettings(updated, true);
                              }
                            }}
                          />
                        </div>
                      );
                    })}
                  </div>
                </>
              )}
            </div>
          ) : activeTab === 'devices' ? (
            <div key="tab-devices" className="prism-view-enter space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-0.5 p-1 rounded-[20px] bg-[#0d0d10] border border-white/[0.075]">
                  <span className="text-[11px] font-medium text-zinc-400 px-2.5">Timer</span>
                  {TIMEOUT_DURATION_OPTIONS.map((opt) => (
                    <button
                      key={opt.seconds}
                      type="button"
                      onClick={() => setTimeoutDurationSec(opt.seconds)}
                      className={`h-7 px-2.5 rounded-[20px] text-[11px] font-medium transition-all active:scale-95 ${
                        timeoutDurationSec === opt.seconds
                          ? 'bg-[#1c1c23] border border-white/[0.15] text-white'
                          : 'text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                {devices.length > 0 && (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={async () => {
                        if (!window.soundboardAPI?.setRemoteTempLock) return;
                        const anyNotTimedOut = devices.some((d) => !d.tempLocked);
                        const st = await window.soundboardAPI.setRemoteTempLock(
                          'all',
                          anyNotTimedOut,
                          anyNotTimedOut ? timeoutDurationSec : 0
                        );
                        setRemoteStatus(st);
                      }}
                      className={`h-8 px-3 rounded-[20px] text-[11.5px] font-semibold border transition-all active:scale-95 ${
                        devices.some((d) => !d.tempLocked)
                          ? 'bg-orange-500/15 hover:bg-orange-500/25 border-orange-500/35 text-orange-300'
                          : 'bg-emerald-500/15 hover:bg-emerald-500/25 border-emerald-500/35 text-emerald-300'
                      }`}
                    >
                      {devices.some((d) => !d.tempLocked)
                        ? timeoutDurationSec > 0
                          ? `Timeout All (${formatDurationPill(timeoutDurationSec)})`
                          : 'Timeout All'
                        : 'End All Timeouts'}
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        if (window.soundboardAPI?.disconnectRemoteClients) {
                          const st = await window.soundboardAPI.disconnectRemoteClients();
                          setRemoteStatus(st);
                        }
                      }}
                      className="h-8 px-3 rounded-[20px] bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/35 text-rose-300 text-[11.5px] font-semibold transition-all active:scale-95"
                    >
                      Revoke All
                    </button>
                  </div>
                )}
              </div>

              {selectedDeviceIds.length > 0 && (
                <div className="flex flex-wrap items-center gap-2 px-3.5 py-2 rounded-[20px] bg-[#111114] border border-white/[0.08]">
                  <span className="text-[11.5px] font-medium text-zinc-300 mr-1">
                    {selectedDeviceIds.length} selected
                  </span>
                  <button
                    type="button"
                    onClick={async () => {
                      if (!window.soundboardAPI?.setRemoteTempLock) return;
                      const st = await window.soundboardAPI.setRemoteTempLock(
                        selectedDeviceIds,
                        true,
                        timeoutDurationSec
                      );
                      setRemoteStatus(st);
                    }}
                    className="h-7 px-2.5 rounded-[20px] bg-orange-500/15 border border-orange-500/35 text-orange-300 text-[11px] font-semibold flex items-center gap-1 active:scale-95 transition-all"
                  >
                    <Lock size={11} />
                    <span>Timeout</span>
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      if (!window.soundboardAPI?.setRemoteTempLock) return;
                      const st = await window.soundboardAPI.setRemoteTempLock(selectedDeviceIds, false, 0);
                      setRemoteStatus(st);
                    }}
                    className="h-7 px-2.5 rounded-[20px] bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 text-[11px] font-semibold flex items-center gap-1 active:scale-95 transition-all"
                  >
                    <Unlock size={11} />
                    <span>End Timeout</span>
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      if (!window.soundboardAPI?.removeRemoteDevices) return;
                      const st = await window.soundboardAPI.removeRemoteDevices(selectedDeviceIds);
                      setRemoteStatus(st);
                      setSelectedDeviceIds([]);
                    }}
                    className="h-7 px-2.5 rounded-[20px] bg-rose-500/15 border border-rose-500/35 text-rose-300 text-[11px] font-semibold flex items-center gap-1 active:scale-95 transition-all"
                  >
                    <Trash2 size={11} />
                    <span>Remove</span>
                  </button>
                </div>
              )}

              {devices.length > 0 ? (
                <div className="rounded-[20px] bg-[#111114] border border-white/[0.075] divide-y divide-white/[0.06] overflow-hidden">
                  {devices.map((dev) => {
                    const isSelected = selectedDeviceIds.includes(dev.id);
                    return (
                      <DeviceRow
                        key={dev.id}
                        dev={dev}
                        selectable
                        isSelected={isSelected}
                        onToggleSelect={() =>
                          setSelectedDeviceIds((prev) =>
                            prev.includes(dev.id) ? prev.filter((id) => id !== dev.id) : [...prev, dev.id]
                          )
                        }
                        isExpanded={expandedDevicePermsId === dev.id}
                        onToggleExpand={() =>
                          setExpandedDevicePermsId(expandedDevicePermsId === dev.id ? null : dev.id)
                        }
                        currentPlayback={getPlaybackForActor(dev.id)}
                        accent={accent}
                        nowMs={nowMs}
                        timeoutDurationSec={timeoutDurationSec}
                        onToggleTimeout={() => handleToggleSingleTimeout(dev)}
                        onRemove={() => handleRemoveSingleDevice(dev.id)}
                        onUpdatePermission={(key, val) => handleUpdateSinglePermission(dev.id, key, val)}
                      />
                    );
                  })}
                </div>
              ) : (
                <div className="p-10 rounded-[20px] bg-[#111114] border border-white/[0.075] text-[12.5px] text-zinc-400 text-center">
                  No devices connected
                </div>
              )}
            </div>
          ) : (
            <div key="tab-activity" className="prism-view-enter space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-[13px] font-semibold text-white">
                  <span
                    className={`w-2 h-2 rounded-full ${
                      activePlaybacks.length > 0 ? 'bg-emerald-400 prism-live-dot' : 'bg-zinc-600'
                    }`}
                  />
                  <span>Recent Events ({activityLog.length})</span>
                </div>
                {activityLog.length > 0 && (
                  <button
                    type="button"
                    onClick={async () => {
                      if (window.soundboardAPI?.clearRemoteActivity) {
                        const st = await window.soundboardAPI.clearRemoteActivity();
                        setRemoteStatus(st);
                      }
                    }}
                    className="h-8 px-3 rounded-[20px] bg-[#111114] hover:bg-[#18181f] border border-white/[0.08] text-[11.5px] font-medium text-zinc-300 hover:text-white active:scale-95 transition-all"
                  >
                    Clear log
                  </button>
                )}
              </div>

              {activePlaybacks.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {activePlaybacks.map((pb) => (
                    <div
                      key={`${pb.soundId}-${pb.startedAt}`}
                      className="p-3 rounded-[20px] bg-[#111114] border border-white/[0.1] flex items-center gap-3"
                    >
                      <ActorAvatar initials={pb.initials} color={pb.color} />
                      <div className="min-w-0 flex-1">
                        <p className="text-[12.5px] font-semibold text-white truncate">{pb.soundTitle}</p>
                        <p className="text-[11px] text-zinc-400 truncate">{pb.actorName}</p>
                      </div>
                      <span className="px-2 py-0.5 rounded-[20px] text-[10px] font-medium bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 shrink-0">
                        Playing
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {activityLog.length > 0 ? (
                <div className="rounded-[20px] bg-[#111114] border border-white/[0.075] divide-y divide-white/[0.06] overflow-hidden">
                  {activityLog.map((ev) => (
                    <div key={ev.id} className="px-4 py-2.5 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <ActorAvatar initials={ev.initials} color={ev.color} size="sm" />
                        <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                          <span className="text-[12px] font-semibold text-white">{ev.actorName}</span>
                          <span className="text-[12px] text-zinc-400">{ev.action}</span>
                          {ev.detail && (
                            <span className="text-[12px] font-medium text-zinc-200 truncate max-w-[260px]">
                              “{ev.detail}”
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {ev.type === 'stop' && <Square size={11} className="text-rose-400" />}
                        <span className="text-[10.5px] font-mono text-zinc-500">
                          {formatRelativeTime(ev.timestamp)}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="p-10 rounded-[20px] bg-[#111114] border border-white/[0.075] text-[12.5px] text-zinc-400 text-center">
                  No activity yet
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
