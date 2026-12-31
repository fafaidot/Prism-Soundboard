import React, { useState, useRef, useEffect } from 'react';
import {
  VolumeX,
  Headphones,
  Radio,
  Mic,
  SlidersHorizontal,
  RotateCcw,
  Tv,
  Scissors,
  Music,
  Play,
  Pause,
  ChevronLeft,
  ChevronRight,
  AudioWaveform,
  Smartphone,
  Shuffle,
  Repeat,
  Repeat1,
  SkipBack,
  SkipForward,
  ListMusic,
  X,
} from 'lucide-react';
import { audioEngine } from '../services/audioEngine';
import { SoundItem, PlaylistQueueState } from '../types';
import { Slider } from './Slider';
import { formatSoundDisplayTitle } from '../utils/soundDisplay';

interface BottomToolbarProps {
  speakerVolume: number;
  onSpeakerVolumeChange: (vol: number) => void;
  partyMicVolume?: number;
  onPartyMicVolumeChange?: (vol: number) => void;
  micProjectionVolume?: number;
  onMicProjectionVolumeChange?: (vol: number) => void;
  youtubeVolume?: number;
  onYoutubeVolumeChange?: (vol: number) => void;
  voiceClipVolume?: number;
  onVoiceClipVolumeChange?: (vol: number) => void;
  localSoundVolume?: number;
  onLocalSoundVolumeChange?: (vol: number) => void;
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
  activeQueue?: PlaylistQueueState | null;
  onQueuePrev?: () => void;
  onQueueNext?: () => void;
  onToggleQueueShuffle?: () => void;
  onCycleQueueRepeat?: () => void;
  onQueueJump?: (index: number) => void;
  onQueueRemove?: (index: number) => void;
  onQueueClear?: () => void;
  phoneConnectedCount?: number;
  phoneServerRunning?: boolean;
  onOpenPhoneRemote?: () => void;
}

export const BottomToolbar: React.FC<BottomToolbarProps> = ({
  speakerVolume,
  onSpeakerVolumeChange,
  partyMicVolume = 100,
  onPartyMicVolumeChange,
  micProjectionVolume = 100,
  onMicProjectionVolumeChange,
  youtubeVolume = 100,
  onYoutubeVolumeChange,
  voiceClipVolume = 100,
  onVoiceClipVolumeChange,
  localSoundVolume = 100,
  onLocalSoundVolumeChange,
  activeSound,
  isActiveSoundPlaying = false,
  playbackProgress = 0,
  onPlaySelectedSound,
  onSeekSound,
  onSkipSound,
  onTogglePause,
  isPaused = false,
  activeQueue = null,
  onQueuePrev,
  onQueueNext,
  onToggleQueueShuffle,
  onCycleQueueRepeat,
  onQueueJump,
  onQueueRemove,
  onQueueClear,
  phoneConnectedCount = 0,
  phoneServerRunning = false,
  onOpenPhoneRemote,
}) => {
  const [previousVolume, setPreviousVolume] = useState<number>(speakerVolume || 100);
  const [previousPartyVolume, setPreviousPartyVolume] = useState<number>(partyMicVolume || 100);
  const [showVolumeMixer, setShowVolumeMixer] = useState(false);
  const [showQueuePopover, setShowQueuePopover] = useState(false);
  const mixerRef = useRef<HTMLDivElement | null>(null);
  const queueRef = useRef<HTMLDivElement | null>(null);
  const isMuted = speakerVolume === 0;
  const isPartyMuted = partyMicVolume === 0;
  const isSplitVolume =
    partyMicVolume !== speakerVolume ||
    youtubeVolume !== 100 ||
    voiceClipVolume !== 100 ||
    localSoundVolume !== 100;

  useEffect(() => {
    if (!showVolumeMixer) return;
    const handleOutside = (e: MouseEvent) => {
      if (mixerRef.current && !mixerRef.current.contains(e.target as Node)) {
        setShowVolumeMixer(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowVolumeMixer(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [showVolumeMixer]);

  useEffect(() => {
    if (!showQueuePopover) return;
    const handleOutside = (e: MouseEvent) => {
      if (queueRef.current && !queueRef.current.contains(e.target as Node)) {
        setShowQueuePopover(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowQueuePopover(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [showQueuePopover]);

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

  const handleTogglePartyMute = () => {
    if (!onPartyMicVolumeChange) return;
    if (isPartyMuted) {
      const restored = previousPartyVolume > 0 ? previousPartyVolume : 100;
      audioEngine.setMasterMicVolume(restored);
      onPartyMicVolumeChange(restored);
    } else {
      setPreviousPartyVolume(partyMicVolume);
      audioEngine.setMasterMicVolume(0);
      onPartyMicVolumeChange(0);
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
        {/* Left: Virtual Mic (Party), Voice & Expandable Volume Mixer */}
        <div ref={mixerRef} className="relative flex items-center gap-2.5 shrink-0">
          <div className="flex items-center gap-1.5" title="Virtual Mic (Party) volume (what others hear)">
            <button
              type="button"
              onClick={handleTogglePartyMute}
              aria-label={isPartyMuted ? 'Unmute virtual mic' : 'Mute virtual mic'}
              className="text-zinc-400 hover:text-white transition-colors flex-shrink-0"
            >
              {isPartyMuted ? <VolumeX size={14} className="text-rose-400" /> : <Radio size={14} />}
            </button>
            <Slider
              min={0}
              max={200}
              step={1}
              value={partyMicVolume}
              fillColor="rgba(255, 255, 255, 0.85)"
              onChange={(val) => {
                audioEngine.setMasterMicVolume(val);
                onPartyMicVolumeChange?.(val);
              }}
              className="w-20"
            />
            <button
              type="button"
              onClick={() => {
                audioEngine.setMasterMicVolume(100);
                onPartyMicVolumeChange?.(100);
              }}
              title="Click to reset to 100%"
              className={`font-mono text-[10.5px] font-medium min-w-[34px] text-right shrink-0 tabular-nums px-1 py-0.5 rounded-md transition-colors cursor-pointer ${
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
                onChange={(val) => {
                  audioEngine.setMicInputVolume(val);
                  onMicProjectionVolumeChange(val);
                }}
                className="w-20"
              />
              <button
                type="button"
                onClick={() => {
                  audioEngine.setMicInputVolume(100);
                  onMicProjectionVolumeChange(100);
                }}
                title="Click to reset to 100%"
                className={`font-mono text-[10.5px] font-medium min-w-[34px] text-right shrink-0 tabular-nums px-1 py-0.5 rounded-md transition-colors cursor-pointer ${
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
              title="Volume Mixer — Separate Headphones & Virtual Mic"
              aria-label="Open Volume Mixer"
              className={`relative ml-0.5 w-7 h-7 rounded-[20px] border flex items-center justify-center transition-colors cursor-pointer ${
                showVolumeMixer
                  ? 'bg-white/[0.12] border-white/[0.22] text-white'
                  : 'bg-[#15151a] hover:bg-[#1c1c22] border-white/[0.085] text-zinc-400 hover:text-white'
              }`}
            >
              <SlidersHorizontal size={12} />
              {isSplitVolume && (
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
                    audioEngine.setMasterSpeakerVolume(100);
                    onSpeakerVolumeChange(100);
                    audioEngine.setMasterMicVolume(100);
                    onPartyMicVolumeChange(100);
                    if (onMicProjectionVolumeChange) {
                      audioEngine.setMicInputVolume(100);
                      onMicProjectionVolumeChange(100);
                    }
                    if (onYoutubeVolumeChange) {
                      audioEngine.setCategoryVolume('youtube', 100);
                      onYoutubeVolumeChange(100);
                    }
                    if (onVoiceClipVolumeChange) {
                      audioEngine.setCategoryVolume('clip', 100);
                      onVoiceClipVolumeChange(100);
                    }
                    if (onLocalSoundVolumeChange) {
                      audioEngine.setCategoryVolume('local', 100);
                      onLocalSoundVolumeChange(100);
                    }
                  }}
                  className="text-[10.5px] font-medium text-zinc-400 hover:text-white flex items-center gap-1 cursor-pointer transition-colors"
                >
                  <RotateCcw size={10} />
                  <span>Reset</span>
                </button>
              </div>

              {/* 1. Headphones (What You Hear) */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px]">
                  <button
                    type="button"
                    onClick={handleToggleMute}
                    className="flex items-center gap-1.5 text-zinc-200 hover:text-white font-medium cursor-pointer"
                  >
                    {isMuted ? (
                      <VolumeX size={13} className="text-rose-400" />
                    ) : (
                      <Headphones size={13} className="text-accent" />
                    )}
                    <span>Headphones (You)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      audioEngine.setMasterSpeakerVolume(100);
                      onSpeakerVolumeChange(100);
                    }}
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
                  onChange={(val) => {
                    audioEngine.setMasterSpeakerVolume(val);
                    onSpeakerVolumeChange(val);
                  }}
                  className="w-full"
                />
              </div>

              {/* 2. Virtual Mic (What Party Hears) */}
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
                    onClick={() => {
                      audioEngine.setMasterMicVolume(100);
                      onPartyMicVolumeChange(100);
                    }}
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
                  onChange={(val) => {
                    audioEngine.setMasterMicVolume(val);
                    onPartyMicVolumeChange(val);
                  }}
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
                      onClick={() => {
                        audioEngine.setMicInputVolume(100);
                        onMicProjectionVolumeChange(100);
                      }}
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
                    onChange={(val) => {
                      audioEngine.setMicInputVolume(val);
                      onMicProjectionVolumeChange(val);
                    }}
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
                          onClick={() => {
                            audioEngine.setCategoryVolume('youtube', 100);
                            onYoutubeVolumeChange(100);
                          }}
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
                        onChange={(val) => {
                          audioEngine.setCategoryVolume('youtube', val);
                          onYoutubeVolumeChange(val);
                        }}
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
                          onClick={() => {
                            audioEngine.setCategoryVolume('clip', 100);
                            onVoiceClipVolumeChange(100);
                          }}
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
                        onChange={(val) => {
                          audioEngine.setCategoryVolume('clip', val);
                          onVoiceClipVolumeChange(val);
                        }}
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
                          onClick={() => {
                            audioEngine.setCategoryVolume('local', 100);
                            onLocalSoundVolumeChange(100);
                          }}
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
                        onChange={(val) => {
                          audioEngine.setCategoryVolume('local', val);
                          onLocalSoundVolumeChange(val);
                        }}
                        className="w-full"
                      />
                    </div>
                  )}
                </div>
              )}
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
            {activeQueue && onToggleQueueShuffle && (
              <button
                type="button"
                onClick={onToggleQueueShuffle}
                title={activeQueue.isShuffle ? 'Shuffle on' : 'Shuffle off'}
                className={`p-1 rounded-[20px] transition-colors cursor-pointer ${
                  activeQueue.isShuffle
                    ? 'text-accent bg-accent/15'
                    : 'text-zinc-400 hover:text-white hover:bg-white/[0.06]'
                }`}
              >
                <Shuffle size={13} />
              </button>
            )}

            {activeQueue && onQueuePrev && (
              <button
                type="button"
                onClick={onQueuePrev}
                aria-label="Previous track"
                title="Previous track"
                className="p-1 rounded-[20px] text-zinc-400 hover:text-white hover:bg-white/[0.06] active:scale-90 transition-all duration-150 cursor-pointer"
              >
                <SkipBack size={14} />
              </button>
            )}

            <button
              type="button"
              onClick={() => onSkipSound && onSkipSound(-5)}
              disabled={!activeSound || !isActiveSoundPlaying}
              aria-label="Rewind 5s"
              title="Rewind 5s"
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
              title="Forward 5s"
              className="p-1 rounded-[20px] text-zinc-400 hover:text-white hover:bg-white/[0.06] hover:translate-x-0.5 active:scale-90 transition-all duration-150 disabled:opacity-30 disabled:hover:translate-x-0"
            >
              <ChevronRight size={16} />
            </button>

            {activeQueue && onQueueNext && (
              <button
                type="button"
                onClick={onQueueNext}
                aria-label="Next track"
                title="Next track"
                className="p-1 rounded-[20px] text-zinc-400 hover:text-white hover:bg-white/[0.06] active:scale-90 transition-all duration-150 cursor-pointer"
              >
                <SkipForward size={14} />
              </button>
            )}

            {activeQueue && onCycleQueueRepeat && (
              <button
                type="button"
                onClick={onCycleQueueRepeat}
                title={`Repeat: ${activeQueue.repeatMode}`}
                className={`p-1 rounded-[20px] transition-colors cursor-pointer ${
                  activeQueue.repeatMode !== 'off'
                    ? 'text-accent bg-accent/15'
                    : 'text-zinc-400 hover:text-white hover:bg-white/[0.06]'
                }`}
              >
                {activeQueue.repeatMode === 'one' ? <Repeat1 size={13} /> : <Repeat size={13} />}
              </button>
            )}

            {activeQueue && (
              <div ref={queueRef} className="relative">
                <button
                  type="button"
                  onClick={() => setShowQueuePopover((v) => !v)}
                  title="Up Next queue"
                  className={`p-1 rounded-[20px] transition-colors cursor-pointer ${
                    showQueuePopover
                      ? 'text-accent bg-accent/15'
                      : 'text-zinc-400 hover:text-white hover:bg-white/[0.06]'
                  }`}
                >
                  <ListMusic size={14} />
                </button>

                {showQueuePopover && (
                  <div className="absolute bottom-[calc(100%+14px)] right-0 w-72 max-h-80 rounded-2xl frosted-dropdown bg-[#111115] border border-white/[0.1] shadow-[0_18px_50px_rgba(0,0,0,0.7)] flex flex-col overflow-hidden z-50">
                    <div className="px-3.5 py-2.5 border-b border-white/[0.08] frosted-modal-chrome flex items-center justify-between">
                      <div className="min-w-0">
                        <p className="text-[12px] font-bold text-white truncate">
                          Up Next · {activeQueue.playlistName}
                        </p>
                        <p className="text-[10px] text-zinc-400 tabular-nums">
                          Track {activeQueue.currentIndex + 1} of {activeQueue.order.length}
                        </p>
                      </div>
                      {onQueueClear && (
                        <button
                          type="button"
                          onClick={() => {
                            onQueueClear();
                            setShowQueuePopover(false);
                          }}
                          className="text-[10.5px] text-zinc-400 hover:text-rose-300 px-2 py-0.5 rounded-full hover:bg-rose-500/10 cursor-pointer"
                        >
                          Clear
                        </button>
                      )}
                    </div>

                    <div className="flex-1 overflow-y-auto p-1.5 space-y-0.5">
                      {activeQueue.order.map((track, idx) => {
                        const isCurrent = idx === activeQueue.currentIndex;
                        return (
                          <div
                            key={`${track.id}_${idx}`}
                            onClick={() => onQueueJump?.(idx)}
                            className={`group px-2.5 py-1.5 rounded-xl flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                              isCurrent
                                ? 'bg-accent/15 border border-accent/30'
                                : 'hover:bg-white/[0.06] border border-transparent'
                            }`}
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="w-4 text-center font-mono text-[10px] text-zinc-500 shrink-0">
                                {isCurrent ? <Play size={9} className="inline fill-current text-accent" /> : idx + 1}
                              </span>
                              <span className={`text-[11.5px] truncate ${isCurrent ? 'text-accent font-semibold' : 'text-zinc-200'}`}>
                                {track.title}
                              </span>
                            </div>
                            {onQueueRemove && !isCurrent && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onQueueRemove(idx);
                                }}
                                title="Remove from queue"
                                className="p-1 rounded-full text-zinc-500 hover:text-rose-400 opacity-0 group-hover:opacity-100 cursor-pointer shrink-0"
                              >
                                <X size={11} />
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Right: Phone Remote */}
        {onOpenPhoneRemote && (
          <div className="flex items-center gap-2 pl-3 border-l border-white/[0.07] shrink-0">
            <button
              type="button"
              onClick={onOpenPhoneRemote}
              className="group active:scale-95 transition-transform duration-150"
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
          </div>
        )}
      </div>
    </div>
  );
};
