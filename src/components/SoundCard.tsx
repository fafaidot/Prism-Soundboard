import React, { useEffect, useState } from 'react';
import { Play, Square, Scissors, Music } from 'lucide-react';
import { SoundItem, ActivePlaybackEntry } from '../types';
import {
  getCachedWaveformPeaks,
  getPlaceholderPeaks,
  loadWaveformPeaks,
} from '../services/waveformCache';
import {
  formatDuration,
  formatSoundDisplayTitle,
  isClipSound,
} from '../utils/soundDisplay';

interface SoundCardProps {
  sound: SoundItem;
  isSelected: boolean;
  isPlaying: boolean;
  playingActor?: ActivePlaybackEntry | null;
  playbackProgress?: number;
  accentColor: string;
  compact?: boolean;
  isListeningHotkey?: boolean;
  onSelect: () => void;
  onPlay: () => void;
  onToggleFavorite?: (e: React.MouseEvent) => void;
  onDelete?: (e: React.MouseEvent) => void;
  onStartListeningHotkey?: () => void;
  onClearHotkey?: () => void;
}

const WaveformThumbnail: React.FC<{
  sound: SoundItem;
  isPlaying: boolean;
  isSelected: boolean;
}> = ({ sound, isPlaying, isSelected }) => {
  const cacheKey = `${sound.id}:${sound.trimStart || 0}:${sound.trimEnd || 0}`;
  const [peaks, setPeaks] = useState<number[]>(
    () => getCachedWaveformPeaks(cacheKey) || getPlaceholderPeaks(sound.id)
  );

  useEffect(() => {
    let active = true;
    const cached = getCachedWaveformPeaks(cacheKey);
    if (cached) {
      setPeaks(cached);
      return;
    }
    loadWaveformPeaks(cacheKey, sound.audioPath, sound.audioData, sound.trimStart, sound.trimEnd).then(
      (computed) => {
        if (active) setPeaks(computed);
      }
    );
    return () => {
      active = false;
    };
  }, [cacheKey, sound.audioPath, sound.audioData, sound.trimStart, sound.trimEnd]);

  const width = 280;
  const height = 210;
  const padX = 28;
  const usableW = width - padX * 2;
  const step = usableW / peaks.length;
  const barW = Math.max(4, step * 0.44);
  const midY = height / 2;
  const maxHalfH = height * 0.28;

  return (
    <div className="w-full h-full relative bg-[#09090c]">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        preserveAspectRatio="none"
        className="w-full h-full block pointer-events-none"
        aria-hidden="true"
      >
        {peaks.map((amp, i) => {
          const halfH = Math.max(3, amp * maxHalfH);
          const x = padX + i * step + (step - barW) / 2;
          const opacity = isPlaying ? 0.9 : isSelected ? 0.42 + amp * 0.4 : 0.28 + amp * 0.36;
          return (
            <rect
              key={i}
              x={x}
              y={midY - halfH}
              width={barW}
              height={halfH * 2}
              rx={2}
              fill="#ffffff"
              fillOpacity={Number(opacity.toFixed(2))}
              style={
                isPlaying
                  ? {
                      animationDelay: `${(i % 6) * 85}ms`,
                      animationDuration: `${520 + (i % 4) * 90}ms`,
                    }
                  : undefined
              }
              className={`transition-[fill-opacity] duration-200 ease-out ${
                isPlaying ? 'prism-wave-bar-live' : ''
              }`}
            />
          );
        })}
      </svg>
    </div>
  );
};

const SoundCardComponent: React.FC<SoundCardProps> = ({
  sound,
  isSelected,
  isPlaying,
  playingActor,
  accentColor,
  compact = false,
  onSelect,
  onPlay,
}) => {
  const hasRealArt = !!sound.thumbnail;
  const isClip = isClipSound(sound);
  const displayTitle = formatSoundDisplayTitle(sound);
  const accent = accentColor || 'var(--accent-color)';

  return (
    <div
      data-sound-id={sound.id}
      draggable={false}
      onClick={() => {
        onSelect();
        onPlay();
      }}
      className="group relative flex flex-col select-none"
    >
      <div
        style={
          isSelected
            ? {
                borderColor: accent,
              }
            : undefined
        }
        className={`frosted-card relative flex flex-col ${compact ? 'p-1.5 rounded-[14px]' : 'p-2 rounded-[20px]'} border transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] hover:-translate-y-[1px] active:scale-[0.98] overflow-hidden ${
          isPlaying
            ? 'bg-[#16161b] border-white/[0.32] prism-playing-card'
            : isSelected
            ? 'bg-[#1a1a20]'
            : 'bg-[#111114] hover:bg-[#16161b] border-white/[0.065] hover:border-white/[0.14]'
        }`}
      >
        {/* 4:3 Media Area */}
        <div className="relative z-10 w-full aspect-[4/3] rounded-[14px] bg-[#09090c] border border-white/[0.06] overflow-hidden flex items-center justify-center">
          {hasRealArt ? (
            <img
              src={sound.thumbnail}
              alt={displayTitle}
              className="w-full h-full object-cover pointer-events-none"
            />
          ) : (
            <WaveformThumbnail
              sound={sound}
              isPlaying={isPlaying}
              isSelected={isSelected}
            />
          )}

          {/* Center Play / Stop Overlay */}
          <div
            className={`absolute inset-0 transition-opacity duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] flex items-center justify-center z-20 ${
              isPlaying ? 'bg-black/35 opacity-100' : 'bg-black/25 opacity-0 group-hover:opacity-100'
            }`}
          >
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onSelect();
                onPlay();
              }}
              aria-label={isPlaying ? 'Stop' : 'Play'}
              className={`group/playbtn w-8.5 h-8.5 rounded-[20px] bg-black/80 hover:bg-black/95 border border-white/[0.18] text-white flex items-center justify-center transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-90 ${
                isPlaying ? 'scale-100' : 'scale-90 group-hover:scale-100'
              }`}
            >
              {isPlaying ? (
                <>
                  <Square size={12} className="hidden group-hover/playbtn:block fill-current pointer-events-none" />
                  <div className="flex group-hover/playbtn:hidden items-end gap-[2.5px] h-3 w-3 justify-center pointer-events-none">
                    <span className="w-[2px] bg-white rounded-full animate-[bounce_0.6s_infinite_alternate]" style={{ height: '55%' }} />
                    <span className="w-[2px] bg-white rounded-full animate-[bounce_0.8s_infinite_alternate]" style={{ height: '100%' }} />
                    <span className="w-[2px] bg-white rounded-full animate-[bounce_0.5s_infinite_alternate]" style={{ height: '75%' }} />
                  </div>
                </>
              ) : (
                <Play size={13} className="fill-current ml-0.5 pointer-events-none" />
              )}
            </button>
          </div>

          {sound.hotkey && (
            <div className="absolute top-1.5 left-1.5 px-2 py-0.5 rounded-[20px] bg-black/80 text-[10px] font-mono text-zinc-100 font-medium border border-white/[0.12] pointer-events-none z-20">
              {sound.hotkey}
            </div>
          )}

          {isPlaying && playingActor && (
            <div
              style={{ backgroundColor: playingActor.color }}
              className="absolute top-1.5 right-1.5 w-6 h-6 rounded-[20px] border border-[#060608] flex items-center justify-center text-[9.5px] font-black text-zinc-950 tracking-tight z-30 pointer-events-none"
            >
              {playingActor.initials}
            </div>
          )}

          {!hasRealArt && (
            <div className="absolute bottom-1.5 left-1.5 w-5.5 h-5.5 rounded-[20px] bg-black/75 border border-white/[0.1] flex items-center justify-center text-zinc-300 z-20 pointer-events-none">
              {isClip ? <Scissors size={10} /> : <Music size={10} />}
            </div>
          )}

          <div className="absolute bottom-1.5 right-1.5 px-2 py-0.5 rounded-[20px] bg-black/80 border border-white/[0.12] text-[10px] font-mono text-zinc-100 font-medium z-20 pointer-events-none tabular-nums">
            {formatDuration(sound.duration)}
          </div>
        </div>

        {/* Concise Title */}
        <div className={`relative z-10 ${compact ? 'mt-1.5 px-0.5' : 'mt-2 px-1'}`}>
          <h4 className={`${compact ? 'text-[11px]' : 'text-[12.5px]'} font-medium text-zinc-100 truncate leading-snug`}>
            {displayTitle}
          </h4>
        </div>
      </div>
    </div>
  );
};

export const SoundCard = React.memo(SoundCardComponent, (prev, next) => {
  return (
    prev.sound.id === next.sound.id &&
    prev.sound.title === next.sound.title &&
    prev.sound.author === next.sound.author &&
    prev.sound.source === next.sound.source &&
    prev.sound.hotkey === next.sound.hotkey &&
    prev.sound.duration === next.sound.duration &&
    prev.sound.trimStart === next.sound.trimStart &&
    prev.sound.trimEnd === next.sound.trimEnd &&
    prev.sound.thumbnail === next.sound.thumbnail &&
    prev.sound.isFavorite === next.sound.isFavorite &&
    prev.isSelected === next.isSelected &&
    prev.isPlaying === next.isPlaying &&
    prev.playingActor?.actorId === next.playingActor?.actorId &&
    prev.playingActor?.initials === next.playingActor?.initials &&
    prev.playingActor?.color === next.playingActor?.color &&
    prev.accentColor === next.accentColor &&
    prev.compact === next.compact
  );
});
