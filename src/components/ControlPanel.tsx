import React, { useState, useEffect, useRef } from 'react';
import {
  Scissors,
  Copy,
  Star,
  Trash2,
  Music,
  Clapperboard,
  Plus,
  Disc,
  X,
  Pencil,
  Volume2,
  SlidersHorizontal,
  AudioWaveform,
} from 'lucide-react';
import { SoundItem, ReproductionMode } from '../types';
import { audioEngine } from '../services/audioEngine';
import { Slider } from './Slider';
import { formatSoundDisplayTitle } from '../utils/soundDisplay';

interface ControlPanelProps {
  sound: SoundItem | null;
  isPlaying: boolean;
  accentColor: string;
  isListeningHotkey?: boolean;
  youtubeVolume?: number;
  voiceClipVolume?: number;
  localSoundVolume?: number;
  onUpdateSound: (updated: SoundItem) => void;
  onPlaySound: () => void;
  onStartListeningHotkey: () => void;
  onClearHotkey: () => void;
  onOpenTrimmer: () => void;
  onDeleteSound: () => void;
  onEditDetails: () => void;
  onDuplicateSound?: () => void;
}

const ControlPanelComponent: React.FC<ControlPanelProps> = ({
  sound,
  isListeningHotkey = false,
  youtubeVolume = 100,
  voiceClipVolume = 100,
  localSoundVolume = 100,
  onUpdateSound,
  onStartListeningHotkey,
  onClearHotkey,
  onOpenTrimmer,
  onDeleteSound,
  onEditDetails,
  onDuplicateSound,
}) => {
  const [localVolume, setLocalVolume] = useState<number>(sound?.volume ?? 100);
  const [localSpeed, setLocalSpeed] = useState<number>(sound?.speed ?? 1.0);
  const [localPitch, setLocalPitch] = useState<number>(sound?.pitch ?? 0);
  const volumeDebounceRef = useRef<any>(null);
  const speedDebounceRef = useRef<any>(null);
  const pitchDebounceRef = useRef<any>(null);
  const soundRef = useRef(sound);
  soundRef.current = sound;
  const localVolumeRef = useRef(localVolume);
  localVolumeRef.current = localVolume;
  const localSpeedRef = useRef(localSpeed);
  localSpeedRef.current = localSpeed;
  const localPitchRef = useRef(localPitch);
  localPitchRef.current = localPitch;

  const [localMode, setLocalMode] = useState<ReproductionMode>(sound?.reproductionMode || 'stop');
  const [localOptions, setLocalOptions] = useState(
    sound?.reproductionOptions || {
      stopOtherSounds: true,
      muteOtherSounds: false,
      muteVoice: false,
      loop: false,
    }
  );

  useEffect(() => {
    if (sound) {
      setLocalVolume(sound.volume ?? 100);
      setLocalSpeed(sound.speed ?? 1.0);
      setLocalPitch(sound.pitch ?? 0);
      setLocalMode(sound.reproductionMode || 'stop');
      setLocalOptions(
        sound.reproductionOptions || {
          stopOtherSounds: true,
          muteOtherSounds: false,
          muteVoice: false,
          loop: false,
        }
      );
    }
  }, [sound?.id, sound?.volume, sound?.speed, sound?.pitch, sound?.reproductionMode, sound?.reproductionOptions]);

  if (!sound) {
    return (
      <aside className="w-[296px] min-w-[296px] h-full bg-[#09090b] border-l border-white/[0.065] flex flex-col items-center justify-center p-6 text-center select-none">
        <div className="w-10 h-10 rounded-[20px] bg-[#111114] border border-white/[0.07] flex items-center justify-center mb-2.5 text-zinc-500">
          <Disc size={18} />
        </div>
        <h3 className="text-[13px] font-medium text-zinc-300">No selection</h3>
      </aside>
    );
  }

  const currentMode = localMode;
  const options = localOptions;

  const soundCategory = audioEngine.getSoundCategory(sound);
  const categoryVolume =
    soundCategory === 'youtube'
      ? youtubeVolume
      : soundCategory === 'clip'
      ? voiceClipVolume
      : localSoundVolume;
  const categoryDelta = categoryVolume - 100;
  const categoryLabel =
    soundCategory === 'youtube'
      ? 'YouTube Clips'
      : soundCategory === 'clip'
      ? 'Voice Clips'
      : 'Sounds';
  const effectiveVolume = Math.round((localVolume * categoryVolume) / 100);

  const handleModeChange = (mode: ReproductionMode) => {
    setLocalMode(mode);
    onUpdateSound({
      ...sound,
      reproductionMode: mode,
    });
  };

  const handleOptionToggle = (key: keyof typeof options) => {
    const updatedOptions = {
      ...localOptions,
      [key]: !localOptions[key],
    };
    setLocalOptions(updatedOptions);
    onUpdateSound({
      ...sound,
      reproductionOptions: updatedOptions,
    });
  };

  const handleVolumeChange = (newVol: number) => {
    setLocalVolume(newVol);
    localVolumeRef.current = newVol;
    audioEngine.setSoundVolume(sound.id, newVol);
    if (window.soundboardAPI?.sendIpcCommand) {
      window.soundboardAPI.sendIpcCommand('sync-sound-volume-live', { soundId: sound.id, volume: newVol });
    }

    if (volumeDebounceRef.current) clearTimeout(volumeDebounceRef.current);
    volumeDebounceRef.current = setTimeout(() => {
      const latest = soundRef.current;
      if (!latest) return;
      onUpdateSound({
        ...latest,
        volume: localVolumeRef.current,
        speed: localSpeedRef.current,
        pitch: localPitchRef.current,
      });
    }, 150);
  };

  const handleSpeedChange = (newSpeed: number) => {
    setLocalSpeed(newSpeed);
    localSpeedRef.current = newSpeed;
    audioEngine.setSoundSpeed(sound.id, newSpeed);
    if (window.soundboardAPI?.sendIpcCommand) {
      window.soundboardAPI.sendIpcCommand('sync-sound-speed-live', { soundId: sound.id, speed: newSpeed });
    }

    if (speedDebounceRef.current) clearTimeout(speedDebounceRef.current);
    speedDebounceRef.current = setTimeout(() => {
      const latest = soundRef.current;
      if (!latest) return;
      onUpdateSound({
        ...latest,
        volume: localVolumeRef.current,
        speed: localSpeedRef.current,
        pitch: localPitchRef.current,
      });
    }, 150);
  };

  const handlePitchChange = (newPitch: number) => {
    const rounded = Math.round(newPitch * 2) / 2;
    setLocalPitch(rounded);
    localPitchRef.current = rounded;
    audioEngine.setSoundPitch(sound.id, rounded);
    if (window.soundboardAPI?.sendIpcCommand) {
      window.soundboardAPI.sendIpcCommand('sync-sound-pitch-live', { soundId: sound.id, pitch: rounded });
    }

    if (pitchDebounceRef.current) clearTimeout(pitchDebounceRef.current);
    pitchDebounceRef.current = setTimeout(() => {
      const latest = soundRef.current;
      if (!latest) return;
      onUpdateSound({
        ...latest,
        volume: localVolumeRef.current,
        speed: localSpeedRef.current,
        pitch: localPitchRef.current,
      });
    }, 150);
  };

  const formatPitchLabel = (p: number) => {
    if (Math.abs(p) < 0.01) return '0 st';
    const num = Number.isInteger(p) ? String(p) : p.toFixed(1);
    return `${p > 0 ? '+' : ''}${num} st`;
  };

  return (
    <aside className="w-[296px] min-w-[296px] h-full bg-[#09090b] border-l border-white/[0.065] flex flex-col overflow-y-auto p-3.5 select-none gap-3.5">
      {/* Top Utility Row */}
      <div className="grid grid-cols-4 gap-1.5">
        <button
          type="button"
          onClick={onOpenTrimmer}
          aria-label="Trim"
          className="group h-8 rounded-[20px] bg-[#111114] hover:bg-[#18181d] border border-white/[0.07] hover:border-white/[0.14] text-zinc-400 hover:text-white flex items-center justify-center transition-all duration-150 active:scale-90"
        >
          <Scissors size={14} className="transition-transform duration-200 group-hover:-rotate-12" />
        </button>

        <button
          type="button"
          onClick={onDuplicateSound}
          aria-label="Duplicate"
          className="group h-8 rounded-[20px] bg-[#111114] hover:bg-[#18181d] border border-white/[0.07] hover:border-white/[0.14] text-zinc-400 hover:text-white flex items-center justify-center transition-all duration-150 active:scale-90"
        >
          <Copy size={14} className="transition-transform duration-200 group-hover:scale-110" />
        </button>

        <button
          type="button"
          onClick={() => onUpdateSound({ ...sound, isFavorite: !sound.isFavorite })}
          aria-label={sound.isFavorite ? 'Unfavorite' : 'Favorite'}
          className={`group h-8 rounded-[20px] border flex items-center justify-center transition-all duration-150 active:scale-90 ${
            sound.isFavorite
              ? 'bg-amber-500/15 border-amber-500/35 text-amber-400'
              : 'bg-[#111114] hover:bg-[#18181d] border-white/[0.07] hover:border-white/[0.14] text-zinc-400 hover:text-white'
          }`}
        >
          <Star
            size={14}
            className={`transition-transform duration-200 ${
              sound.isFavorite ? 'fill-amber-400 prism-star-active' : 'group-hover:scale-110'
            }`}
          />
        </button>

        <button
          type="button"
          onClick={onDeleteSound}
          aria-label="Delete"
          className="group h-8 rounded-[20px] bg-[#111114] hover:bg-rose-500/15 border border-white/[0.07] hover:border-rose-500/35 text-zinc-400 hover:text-rose-400 flex items-center justify-center transition-all duration-150 active:scale-90"
        >
          <Trash2 size={14} className="transition-transform duration-200 group-hover:scale-110" />
        </button>
      </div>

      {/* Selected Sound Header */}
      <div
        key={sound.id}
        className="prism-panel-enter flex items-center gap-2.5 p-2 rounded-[20px] bg-[#101014] border border-white/[0.07]"
      >
        <div className="w-10 h-10 rounded-[14px] bg-[#060608] border border-white/[0.07] overflow-hidden flex items-center justify-center text-zinc-400 shrink-0">
          {sound.thumbnail ? (
            <img
              src={sound.thumbnail}
              alt={sound.title}
              className="w-full h-full object-cover"
            />
          ) : sound.source === 'clip' || sound.title.toLowerCase().startsWith('clipped') ? (
            <Clapperboard size={16} className="text-zinc-400" />
          ) : (
            <Music size={16} className="text-zinc-400" />
          )}
        </div>
        <div className="flex-1 min-w-0 flex items-center justify-between gap-1">
          <h3 className="text-[13.5px] font-medium text-zinc-100 truncate">
            {formatSoundDisplayTitle(sound)}
          </h3>
          <button
            type="button"
            onClick={onEditDetails}
            aria-label="Rename"
            className="p-1 rounded-[20px] text-zinc-500 hover:text-white hover:bg-white/[0.06] transition-colors shrink-0"
          >
            <Pencil size={12} />
          </button>
        </div>
      </div>

      {/* Shortcut Keybind */}
      {sound.hotkey ? (
        <div className="flex items-center gap-1.5 w-full">
          <button
            type="button"
            onClick={onStartListeningHotkey}
            className={`flex-1 h-8 px-3 rounded-[20px] text-[11.5px] font-mono font-medium flex items-center justify-center gap-1.5 transition-colors border ${
              isListeningHotkey
                ? 'bg-amber-400 border-amber-400 text-[#060608] font-semibold'
                : 'bg-[#15151a] border-white/[0.14] text-zinc-100 hover:bg-[#1c1c22]'
            }`}
          >
            {isListeningHotkey ? <span>Press key...</span> : <span>{sound.hotkey}</span>}
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onClearHotkey();
            }}
            aria-label="Clear shortcut"
            className="w-8 h-8 rounded-[20px] bg-[#111114] border border-white/[0.07] hover:border-rose-500/40 hover:bg-rose-500/10 text-zinc-400 hover:text-rose-400 flex items-center justify-center transition-colors shrink-0"
          >
            <X size={13} />
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={onStartListeningHotkey}
          className={`w-full h-8 px-3 rounded-[20px] text-[12px] font-medium flex items-center justify-center gap-1.5 transition-colors border ${
            isListeningHotkey
              ? 'bg-amber-400 border-amber-400 text-[#060608] font-semibold'
              : 'bg-[#111114] border-white/[0.075] hover:border-white/[0.15] hover:bg-[#16161b] text-zinc-300 hover:text-white'
          }`}
        >
          {isListeningHotkey ? (
            <span>Press key...</span>
          ) : (
            <>
              <Plus size={13} className="text-zinc-400" />
              <span>Add shortcut</span>
            </>
          )}
        </button>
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
            value={localVolume}
            fillColor="rgba(255, 255, 255, 0.88)"
            onChange={(val) => handleVolumeChange(val)}
            className="flex-1"
          />
          <div className="flex items-center gap-1 shrink-0 -mr-1">
            {categoryDelta !== 0 && (
              <span
                title={`${categoryLabel} mixer: ${categoryVolume}% (${categoryDelta > 0 ? '+' : ''}${categoryDelta}%) · Effective: ${effectiveVolume}%`}
                className={`font-mono text-[10px] font-semibold tabular-nums px-1.5 py-0.5 rounded-full border leading-none ${
                  categoryDelta > 0
                    ? 'text-emerald-400 bg-emerald-500/10 border-emerald-500/25'
                    : categoryVolume === 0
                    ? 'text-rose-400 bg-rose-500/10 border-rose-500/25'
                    : 'text-amber-400 bg-amber-500/10 border-amber-500/25'
                }`}
              >
                {categoryDelta > 0 ? `+${categoryDelta}%` : `${categoryDelta}%`}
              </span>
            )}
            <button
              type="button"
              onClick={() => handleVolumeChange(100)}
              title={
                categoryDelta !== 0
                  ? `Sound: ${localVolume}% · ${categoryLabel}: ${categoryVolume}% (Effective: ${effectiveVolume}%) · Click to reset to 100%`
                  : 'Click to reset to 100%'
              }
              className={`font-mono text-[11px] font-medium min-w-[38px] text-right tabular-nums px-1 py-0.5 rounded-md transition-colors cursor-pointer ${
                localVolume !== 100
                  ? 'text-white hover:bg-white/[0.1]'
                  : 'text-zinc-300 hover:text-white hover:bg-white/[0.07]'
              }`}
            >
              {localVolume}%
            </button>
          </div>
        </div>

        <div className="p-2.5 bg-[#101014] rounded-[20px] border border-white/[0.07] flex items-center gap-2">
          <SlidersHorizontal size={13} className="text-zinc-400 shrink-0" />
          <span className="text-[11.5px] font-normal text-zinc-400 w-11">Speed</span>
          <Slider
            min={0.25}
            max={2.0}
            step={0.05}
            value={localSpeed}
            fillColor="rgba(255, 255, 255, 0.88)"
            onChange={(val) => handleSpeedChange(val)}
            className="flex-1"
          />
          <button
            type="button"
            onClick={() => handleSpeedChange(1.0)}
            title="Click to reset to 1.00x"
            className={`font-mono text-[11px] font-medium w-11 text-right tabular-nums px-1 py-0.5 -mr-1 rounded-md transition-colors cursor-pointer ${
              Math.abs(localSpeed - 1.0) > 0.001
                ? 'text-white hover:bg-white/[0.1]'
                : 'text-zinc-300 hover:text-white hover:bg-white/[0.07]'
            }`}
          >
            {localSpeed.toFixed(2)}x
          </button>
        </div>

        <div className="p-2.5 bg-[#101014] rounded-[20px] border border-white/[0.07] flex items-center gap-2">
          <AudioWaveform size={13} className="text-zinc-400 shrink-0" />
          <span className="text-[11.5px] font-normal text-zinc-400 w-11">Pitch</span>
          <Slider
            min={-12}
            max={12}
            step={0.5}
            value={localPitch}
            fillColor="rgba(255, 255, 255, 0.88)"
            onChange={(val) => handlePitchChange(val)}
            className="flex-1"
          />
          <button
            type="button"
            onClick={() => handlePitchChange(0)}
            title="Click to reset to 0 st"
            className={`font-mono text-[11px] font-medium w-11 text-right tabular-nums px-1 py-0.5 -mr-1 rounded-md transition-colors cursor-pointer ${
              Math.abs(localPitch) > 0.001
                ? 'text-white hover:bg-white/[0.1]'
                : 'text-zinc-300 hover:text-white hover:bg-white/[0.07]'
            }`}
          >
            {formatPitchLabel(localPitch)}
          </button>
        </div>
      </div>

      {/* Playback Mode — Gliding Indicator */}
      <div>
        <div className="text-[11.5px] font-medium text-zinc-400 mb-1.5">
          Playback
        </div>

        {(() => {
          const modes: Array<{ id: ReproductionMode; label: string }> = [
            { id: 'overlap', label: 'Overlap' },
            { id: 'pause', label: 'Pause' },
            { id: 'stop', label: 'Stop' },
            { id: 'restart', label: 'Restart' },
            { id: 'push_loop', label: 'Loop' },
          ];
          const activeIdx = Math.max(0, modes.findIndex((m) => m.id === currentMode));
          return (
            <div className="relative grid grid-cols-5 p-1 rounded-[20px] bg-[#0d0d10] border border-white/[0.065]">
              <span
                aria-hidden="true"
                className="pointer-events-none absolute top-1 bottom-1 left-1 w-[calc(20%-1.6px)] rounded-[20px] bg-[#1d1d24] border border-white/[0.18] transition-transform duration-220 ease-[cubic-bezier(0.22,1,0.36,1)]"
                style={{ transform: `translateX(${activeIdx * 100}%)` }}
              />
              {modes.map((mode) => (
                <button
                  key={mode.id}
                  type="button"
                  onClick={() => handleModeChange(mode.id)}
                  className={`relative z-10 h-7 rounded-[20px] text-[10.5px] font-medium transition-colors duration-200 flex items-center justify-center ${
                    currentMode === mode.id
                      ? 'text-white'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {mode.label}
                </button>
              ))}
            </div>
          );
        })()}
      </div>

      {/* Playback Options */}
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
          const isChecked = !!(options as any)[key];
          return (
            <button
              key={key}
              type="button"
              role="switch"
              aria-checked={isChecked}
              onClick={() => handleOptionToggle(key)}
              className="w-full flex items-center justify-between px-3 py-2 rounded-[20px] bg-[#101014] hover:bg-[#16161b] border border-white/[0.065] hover:border-white/[0.12] active:scale-[0.985] transition-all duration-150 text-left"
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
  );
};

export const ControlPanel = React.memo(ControlPanelComponent, (prev, next) => {
  return (
    prev.sound?.id === next.sound?.id &&
    prev.sound?.title === next.sound?.title &&
    prev.sound?.thumbnail === next.sound?.thumbnail &&
    prev.sound?.volume === next.sound?.volume &&
    prev.sound?.speed === next.sound?.speed &&
    prev.sound?.pitch === next.sound?.pitch &&
    prev.sound?.reproductionMode === next.sound?.reproductionMode &&
    prev.sound?.isFavorite === next.sound?.isFavorite &&
    prev.sound?.hotkey === next.sound?.hotkey &&
    prev.isPlaying === next.isPlaying &&
    prev.isListeningHotkey === next.isListeningHotkey &&
    prev.accentColor === next.accentColor &&
    prev.youtubeVolume === next.youtubeVolume &&
    prev.voiceClipVolume === next.voiceClipVolume &&
    prev.localSoundVolume === next.localSoundVolume
  );
});
