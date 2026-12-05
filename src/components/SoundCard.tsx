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
  isListeningHotkey?: boolean;
  onSelect: () => void;
  onPlay: () => void;
  onToggleFavorite?: (e: React.MouseEvent) => void;
  onDelete?: (e: React.MouseEvent) => void;
  onStartListeningHotkey?: () => void;
  onClearHotkey?: () => void;
}

function formatTimestamp(ts?: number): string {
  if (!ts) return 'Today';
  const d = new Date(ts);
  const now = new Date();
  const diffDays = Math.floor((now.getTime() - d.getTime()) / (1000 * 60 * 60 * 24));
  const timeStr = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  if (diffDays === 0) return timeStr;
  if (diffDays === 1) return 'Yesterday';
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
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
  const padX = 22;
  const usableW = width - padX * 2;
  const step = usableW / peaks.length;
  const barW = Math.max(2.5, step * 0.48);
  const midY = height / 2;
  const maxHalfH = height * 0.28;

  return (
    <div
      className="w-full h-full relative"
      style={{
        background:
          'radial-gradient(ellipse at 50% 45%, rgba(255,255,255,0.055) 0%, rgba(255,255,255,0.022) 60%, rgba(255,255,255,0.01) 100%)',
      }}
    >
      <svg
        viewBox={`0 0 ${width} ${height}`}
        preserveAspectRatio="none"
        className="w-full h-full block pointer-events-none"
        aria-hidden="true"
      >
        <line
          x1={padX}
          y1={midY}
          x2={width - padX}
          y2={midY}
          stroke="rgba(255,255,255,0.06)"
          strokeWidth="1"
        />
        {peaks.map((amp, i) => {
          const halfH = Math.max(2, amp * maxHalfH);
          const x = padX + i * step + (step - barW) / 2;
          const opacity = isPlaying ? 0.62 : isSelected ? 0.22 + amp * 0.34 : 0.14 + amp * 0.28;
          return (
            <rect
              key={i}
              x={x}
              y={midY - halfH}
              width={barW}
              height={halfH * 2}
              rx={barW / 2}
              fill="#e2e8f0"
              fillOpacity={Number(opacity.toFixed(2))}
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
  onSelect,
  onPlay,
}) => {
  const hasRealArt = !!sound.thumbnail;
  const isClip = isClipSound(sound);
  const displayTitle = formatSoundDisplayTitle(sound);
  const subtitle = hasRealArt
    ? sound.author || 'YouTube'
    : formatTimestamp(sound.dateAdded);
  const accent = accentColor || 'var(--accent-color)';

  return (
    <div
      data-sound-id={sound.id}
      draggable={false}
      onClick={() => {
        onSelect();
        onPlay();
      }}
      className="group relative flex flex-col cursor-pointer select-none"
    >
      <div
        style={
          isSelected
            ? {
                borderColor: accent,
                boxShadow: `0 0 0 1px ${accent}40`,
              }
            : undefined
        }
        className={`frosted-card relative flex flex-col p-2.5 rounded-2xl border transition-colors duration-150 overflow-hidden ${
          isSelected
            ? 'bg-white/[0.06]'
            : isPlaying
            ? 'bg-white/[0.06] border-white/[0.24]'
            : 'bg-white/[0.03] hover:bg-white/[0.055] border-white/[0.08] hover:border-white/[0.16]'
        }`}
      >
        {/* Uniform 4:3 Media Area — Real Thumbnail or Accent-Tinted Waveform on Elevated Surface */}
        <div className="relative z-10 w-full aspect-[4/3] rounded-xl bg-white/[0.035] border border-white/[0.08] overflow-hidden flex items-center justify-center">
          {hasRealArt ? (
            <img
              src={sound.thumbnail}
              alt={displayTitle}
              className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-200 pointer-events-none"
            />
          ) : (
            <WaveformThumbnail
              sound={sound}
              isPlaying={isPlaying}
              isSelected={isSelected}
            />
          )}

          <div className="absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-black/65 to-transparent pointer-events-none" />

          {/* Center Play / Stop Overlay */}
          <div
            className={`absolute inset-0 transition-opacity duration-150 flex items-center justify-center z-20 ${
              isPlaying ? 'bg-black/30 opacity-100' : 'bg-black/25 opacity-0 group-hover:opacity-100'
            }`}
          >
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onSelect();
                onPlay();
              }}
              className="group/playbtn w-9 h-9 rounded-full bg-black/75 hover:bg-black/90 border border-white/20 text-white flex items-center justify-center transition-colors active:scale-95 cursor-pointer shadow-md"
              title={isPlaying ? 'Stop sound' : 'Play sound'}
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
            <div className="absolute top-2 left-2 px-2 py-0.5 rounded-full bg-black/70 backdrop-blur-md text-[10px] font-mono text-slate-100 font-medium border border-white/[0.12] pointer-events-none z-20">
              {sound.hotkey}
            </div>
          )}

          {isPlaying && playingActor && (
            <div
              style={{ backgroundColor: playingActor.color }}
              title={`Playing: ${playingActor.actorName}`}
              className="absolute top-2 right-2 w-6 h-6 rounded-full border-2 border-[#090b10] shadow-lg flex items-center justify-center text-[9.5px] font-black text-slate-950 tracking-tight z-30 pointer-events-none"
            >
              {playingActor.initials}
            </div>
          )}

          {/* Tiny Corner Type Icon (Scissors = Clip, Note = Local Audio) */}
          {!hasRealArt && (
            <div
              title={isClip ? 'Audio clip' : 'Audio file'}
              className="absolute bottom-2 left-2 w-5.5 h-5.5 rounded-full bg-black/65 backdrop-blur-md border border-white/[0.1] flex items-center justify-center text-slate-300 z-20 pointer-events-none"
            >
              {isClip ? <Scissors size={10.5} /> : <Music size={10.5} />}
            </div>
          )}

          {/* Subtle Frosted Duration Pill */}
          <div className="absolute bottom-2 right-2 px-2 py-0.5 rounded-full bg-black/75 backdrop-blur-md border border-white/[0.12] text-[10px] font-mono text-slate-100 font-medium z-20 pointer-events-none tabular-nums">
            {formatDuration(sound.duration)}
          </div>
        </div>

        {/* Tiered Title + Muted Metadata */}
        <div className="relative z-10 mt-2.5 px-1 flex flex-col gap-0.5">
          <h4 className="text-[13px] font-medium text-slate-100 truncate group-hover:text-white transition-colors leading-snug">
            {displayTitle}
          </h4>
          <span className="text-[11px] font-normal text-slate-400 truncate tabular-nums">
            {subtitle}
          </span>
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
    prev.accentColor === next.accentColor
  );
});
