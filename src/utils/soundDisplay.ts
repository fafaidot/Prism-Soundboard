import { SoundItem } from '../types';

export function formatDuration(sec?: number): string {
  if (!sec || sec <= 0) return '0:05';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

export function isClipSound(sound: SoundItem): boolean {
  return sound.source === 'clip' || (sound.title || '').toLowerCase().startsWith('clipped');
}

/**
 * Unified display title used consistently across SoundCard, ControlPanel, and BottomToolbar.
 */
export function formatSoundDisplayTitle(sound: SoundItem): string {
  const raw = (sound.title || 'Untitled').trim();
  const hasTrimRange =
    typeof sound.trimStart === 'number' &&
    typeof sound.trimEnd === 'number' &&
    sound.trimEnd > sound.trimStart;

  // Clean up legacy auto-generated titles like "Clipped (5s) 10:16:37 PM" -> "Clip · 10:16 PM"
  const legacyMatch = raw.match(/^Clipped\s*\((\d+)s\)\s*(\d{1,2}:\d{2})(?::\d{2})?\s*(AM|PM)?/i);
  if (legacyMatch) {
    const timePart = `${legacyMatch[2]}${legacyMatch[3] ? ` ${legacyMatch[3].toUpperCase()}` : ''}`;
    return `Clip · ${timePart}`;
  }

  if (hasTrimRange && !raw.includes('·')) {
    return `${raw} · ${formatDuration(sound.trimStart)}–${formatDuration(sound.trimEnd)}`;
  }

  return raw;
}
