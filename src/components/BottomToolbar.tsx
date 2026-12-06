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
    <div className="w-full px-3 pb-3 pt-1 select-none shrink-0">
      <div className="w-full h-12 bg-[#0e0e11] frosted-bottom-pill border border-white/[0.085] rounded-[20px] px-4 flex items-center justify-between gap-3">
        {/* Left: Speaker & Mic Volume Sliders */}
        <div className="flex items-center gap-2.5 shrink-0">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleToggleMute}
              aria-label={isMuted ? 'Unmute' : 'Mute'}
              className="text-zinc-400 hover:text-white transition-colors flex-shrink-0"
            >
              {isMuted ? <VolumeX size={14} className="text-rose-400" /> : <Volume2 size={14} />}
            </button>
            <Slider
              min={0}
              max={200}
              step={1}
              value={speakerVolume}
              fillColor="rgba(255, 255, 255, 0.85)"
              onChange={(val) => {
                audioEngine.setMasterSpeakerVolume(val);
                onSpeakerVolumeChange(val);
              }}
              className="w-20"
            />
            <span className="font-mono text-[10.5px] font-medium text-zinc-400 w-8 text-right shrink-0 tabular-nums">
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
                onChange={(val) => {
                  audioEngine.setMicInputVolume(val);
                  onMicProjectionVolumeChange(val);
                }}
                className="w-20"
              />
              <span className="font-mono text-[10.5px] font-medium text-zinc-400 w-8 text-right shrink-0 tabular-nums">
                {micProjectionVolume}%
              </span>
            </div>
          )}
        </div>

        {/* Center: Selected Sound + Progress + Transport */}
        <div className="flex-1 flex items-center justify-between gap-3 min-w-0 pl-3 border-l border-white/[0.07]">
          <div className="flex items-center gap-2.5 min-w-[100px] max-w-[190px] shrink">
            <div className="w-7 h-7 rounded-[20px] bg-[#060608] border border-white/[0.075] overflow-hidden flex items-center justify-center text-zinc-400 shrink-0">
              {activeSound?.thumbnail ? (
                <img
                  src={activeSound.thumbnail}
                  alt={activeSound.title}
                  className="w-full h-full object-cover"
                />
              ) : (
                <AudioWaveform size={14} className="text-zinc-400" />
              )}
            </div>
            <span className="text-[12px] font-medium text-zinc-100 truncate leading-tight">
              {activeSound ? formatSoundDisplayTitle(activeSound) : 'No selection'}
            </span>
          </div>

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

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => onSkipSound && onSkipSound(-5)}
              disabled={!activeSound || !isActiveSoundPlaying}
              aria-label="Rewind 5s"
              className="p-1 rounded-[20px] text-zinc-400 hover:text-white hover:bg-white/[0.06] hover:-translate-x-0.5 active:scale-90 transition-all duration-150 disabled:opacity-30 disabled:hover:translate-x-0"
            >
              <ChevronLeft size={16} />
            </button>

            <button
              type="button"
              onClick={handlePrimaryPlayPause}
              disabled={!activeSound}
              aria-label={showPauseIcon ? 'Pause' : 'Play'}
              className={`w-7 h-7 rounded-[20px] bg-accent text-accent-contrast flex items-center justify-center transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] disabled:opacity-30 hover:scale-105 active:scale-90 ${
                showPauseIcon ? 'prism-play-active' : ''
              }`}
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
              aria-label="Forward 5s"
              className="p-1 rounded-[20px] text-zinc-400 hover:text-white hover:bg-white/[0.06] hover:translate-x-0.5 active:scale-90 transition-all duration-150 disabled:opacity-30 disabled:hover:translate-x-0"
            >
              <ChevronRight size={16} />
            </button>
          </div>
        </div>

        {/* Right: Phone Remote */}
        {onOpenPhoneRemote && (
          <button
            type="button"
            onClick={onOpenPhoneRemote}
            className="flex items-center gap-2 pl-3 border-l border-white/[0.07] shrink-0 group active:scale-95 transition-transform duration-150"
          >
            <span className="h-7 px-2.5 rounded-[20px] bg-[#15151a] group-hover:bg-[#1c1c22] border border-white/[0.085] group-hover:border-white/[0.15] flex items-center gap-1.5 text-[11px] font-medium text-zinc-300 group-hover:text-white transition-all duration-200">
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  phoneConnectedCount > 0
                    ? 'bg-emerald-400 prism-live-dot'
                    : phoneServerRunning
                    ? 'bg-zinc-400'
                    : 'bg-zinc-600'
                }`}
              />
              <Smartphone size={12} className="text-zinc-400 transition-transform duration-200 group-hover:-rotate-6" />
              <span>
                {phoneConnectedCount > 0
                  ? phoneConnectedCount === 1
                    ? 'Phone'
                    : `${phoneConnectedCount} phones`
                  : 'Remote'}
              </span>
            </span>
          </button>
        )}
      </div>
    </div>
  );
};
