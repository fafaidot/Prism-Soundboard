import React, { useState } from 'react';
import {
  Volume2,
  VolumeX,
  Mic,
  Play,
  Pause,
  ChevronLeft,
  ChevronRight,
  AudioWaveform,
  Smartphone,
} from 'lucide-react';
import { audioEngine } from '../services/audioEngine';
import { SoundItem } from '../types';
import { Slider } from './Slider';
import { formatSoundDisplayTitle } from '../utils/soundDisplay';

interface BottomToolbarProps {
  speakerVolume: number;
  onSpeakerVolumeChange: (vol: number) => void;
  micProjectionVolume?: number;
  onMicProjectionVolumeChange?: (vol: number) => void;
  accentColor?: string;
  activeSound?: SoundItem | null;
  isActiveSoundPlaying?: boolean;
  playbackProgress?: number;
  onPlaySelectedSound?: () => void;
  onStopSound?: () => void;
  onSeekSound?: (progress: number) => void;
  onSkipSound?: (deltaSeconds: number) => void;
  onTogglePause?: () => void;
  isPaused?: boolean;
  phoneConnectedCount?: number;
  phoneServerRunning?: boolean;
  onOpenPhoneRemote?: () => void;
}

export const BottomToolbar: React.FC<BottomToolbarProps> = ({
  speakerVolume,
  onSpeakerVolumeChange,
  micProjectionVolume = 100,
  onMicProjectionVolumeChange,
  activeSound,
  isActiveSoundPlaying = false,
  playbackProgress = 0,
  onPlaySelectedSound,
  onSeekSound,
  onSkipSound,
  onTogglePause,
  isPaused = false,
  phoneConnectedCount = 0,
  phoneServerRunning = false,
  onOpenPhoneRemote,
}) => {
  const [previousVolume, setPreviousVolume] = useState<number>(speakerVolume || 100);
  const isMuted = speakerVolume === 0;

  const handleToggleMute = () => {
    if (isMuted) {
      const restored = previousVolume > 0 ? previousVolume : 100;
      audioEngine.setMasterSpeakerVolume(restored);
      onSpeakerVolumeChange(restored);
    } else {
      setPreviousVolume(speakerVolume);
      audioEngine.setMasterSpeakerVolume(0);
      onSpeakerVolumeChange(0);
    }
  };

  const handlePrimaryPlayPause = () => {
    if (!activeSound) return;
    if (isActiveSoundPlaying) {
      onTogglePause && onTogglePause();
    } else {
      onPlaySelectedSound && onPlaySelectedSound();
    }
  };

  const showPauseIcon = isActiveSoundPlaying && !isPaused;

  return (
    <div className="w-full px-4 pb-3 pt-1 select-none">
      <div className="w-full bg-[#121215]/92 frosted-bottom-pill border border-white/[0.1] rounded-xl px-3.5 py-2 flex items-center justify-between gap-3 backdrop-blur-2xl shadow-[0_12px_36px_rgba(0,0,0,0.55)]">
        {/* Left: Speaker & Mic Volume Sliders (Neutral fill) */}
        <div className="flex items-center gap-2.5 shrink-0">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleToggleMute}
              className="text-slate-400 hover:text-white transition-colors cursor-pointer flex-shrink-0"
              title={isMuted ? 'Unmute sounds' : 'Mute sounds'}
            >
              {isMuted ? <VolumeX size={14} className="text-rose-400" /> : <Volume2 size={14} />}
            </button>
            <Slider
              min={0}
              max={200}
              step={1}
              value={speakerVolume}
              fillColor="rgba(255, 255, 255, 0.55)"
              onChange={(val) => {
                audioEngine.setMasterSpeakerVolume(val);
                onSpeakerVolumeChange(val);
              }}
              className="w-20"
            />
            <span className="font-mono text-[10.5px] font-medium text-slate-400 w-8 text-right shrink-0 tabular-nums">
              {speakerVolume}%
            </span>
          </div>

          {onMicProjectionVolumeChange && (
            <div className="flex items-center gap-1.5 pl-2.5 border-l border-white/[0.08]">
              <Mic size={14} className="text-slate-400 shrink-0" />
              <Slider
                min={0}
                max={200}
                step={1}
                value={micProjectionVolume}
                fillColor="rgba(255, 255, 255, 0.55)"
                onChange={(val) => {
                  audioEngine.setMicInputVolume(val);
                  onMicProjectionVolumeChange(val);
                }}
                className="w-20"
              />
              <span className="font-mono text-[10.5px] font-medium text-slate-400 w-8 text-right shrink-0 tabular-nums">
                {micProjectionVolume}%
              </span>
            </div>
          )}
        </div>

        {/* Center: Selected / Active Sound + Accent Progress Bar + Accent Play Button */}
        <div className="flex-1 flex items-center justify-between gap-3 min-w-0 pl-3 border-l border-white/[0.08]">
          {/* Selected Sound Identity */}
          <div className="flex items-center gap-2.5 min-w-[100px] max-w-[190px] shrink">
            <div className="w-8 h-8 rounded-md bg-black/50 border border-white/[0.08] overflow-hidden flex items-center justify-center text-slate-400 shrink-0">
              {activeSound?.thumbnail ? (
                <img
                  src={activeSound.thumbnail}
                  alt={activeSound.title}
                  className="w-full h-full object-cover"
                />
              ) : (
                <AudioWaveform size={14} className="text-slate-400" />
              )}
            </div>
            <div className="flex flex-col min-w-0">
              <span
                className="text-[12.5px] font-medium text-slate-100 truncate leading-tight"
                title={activeSound ? formatSoundDisplayTitle(activeSound) : 'Select a sound'}
              >
                {activeSound ? formatSoundDisplayTitle(activeSound) : 'No sound selected'}
              </span>
              <span className="text-[10.5px] text-slate-400 truncate">
                {activeSound
                  ? isActiveSoundPlaying
                    ? isPaused
                      ? 'Paused'
                      : 'Playing'
                    : activeSound.author || 'Selected'
                  : 'Ready'}
              </span>
            </div>
          </div>

          {/* Player Progress Scrubber (Accent #3) */}
          <div className="flex-1 flex items-center min-w-[110px] px-1">
            <Slider
              min={0}
              max={1}
              step={0.002}
              value={isActiveSoundPlaying ? playbackProgress : 0}
              fillColor="var(--accent-color)"
              onChange={(val) => {
                if (onSeekSound && activeSound && isActiveSoundPlaying) {
                  onSeekSound(val);
                }
              }}
              disabled={!activeSound || !isActiveSoundPlaying}
              className="w-full"
            />
          </div>

          {/* Transport Controls — Play Button uses Accent (#4) */}
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => onSkipSound && onSkipSound(-5)}
              disabled={!activeSound || !isActiveSoundPlaying}
              title="Rewind 5s"
              className="p-1 rounded-md text-slate-400 hover:text-white transition-colors cursor-pointer disabled:opacity-30"
            >
              <ChevronLeft size={16} />
            </button>

            <button
              type="button"
              onClick={handlePrimaryPlayPause}
              disabled={!activeSound}
              title={showPauseIcon ? 'Pause' : 'Play'}
              className="w-7.5 h-7.5 rounded-full bg-accent text-slate-950 flex items-center justify-center transition-all cursor-pointer disabled:opacity-30 hover:brightness-110 active:scale-95"
            >
              {showPauseIcon ? (
                <Pause size={12} className="fill-current" />
              ) : (
                <Play size={12} className="fill-current ml-0.5" />
              )}
            </button>

            <button
              type="button"
              onClick={() => onSkipSound && onSkipSound(5)}
              disabled={!activeSound || !isActiveSoundPlaying}
              title="Forward 5s"
              className="p-1 rounded-md text-slate-400 hover:text-white transition-colors cursor-pointer disabled:opacity-30"
            >
              <ChevronRight size={16} />
            </button>
          </div>
        </div>

        {/* Right: Phone Connected Status Chip */}
        {onOpenPhoneRemote && (
          <button
            type="button"
            onClick={onOpenPhoneRemote}
            title="Open Phone Remote Deck"
            className="flex items-center gap-2 pl-3 border-l border-white/[0.08] shrink-0 group cursor-pointer"
          >
            <span className="h-7 px-2.5 rounded-full bg-white/[0.04] group-hover:bg-white/[0.08] border border-white/[0.09] flex items-center gap-1.5 text-[11px] font-medium text-slate-300 group-hover:text-white transition-colors">
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  phoneConnectedCount > 0
                    ? 'bg-emerald-400'
                    : phoneServerRunning
                    ? 'bg-slate-400'
                    : 'bg-slate-600'
                }`}
              />
              <Smartphone size={12} className="text-slate-400" />
              <span>
                {phoneConnectedCount > 0
                  ? phoneConnectedCount === 1
                    ? 'Phone connected'
                    : `${phoneConnectedCount} phones`
                  : 'Phone remote'}
              </span>
            </span>
          </button>
        )}
      </div>
    </div>
  );
};
