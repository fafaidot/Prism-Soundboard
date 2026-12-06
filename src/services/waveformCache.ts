// Lightweight, concurrency-limited real audio waveform peak extractor & cache.
// Decodes each sound's actual PCM once and caches normalized bar heights for crisp SVG thumbnails.

const BAR_COUNT = 18;
const MAX_CONCURRENT_DECODES = 2;

const peakCache = new Map<string, number[]>();
const pendingMap = new Map<string, Promise<number[]>>();
const queue: Array<() => void> = [];
let activeCount = 0;
let sharedDecodeCtx: AudioContext | null = null;

function getDecodeContext(): AudioContext {
  if (!sharedDecodeCtx || sharedDecodeCtx.state === 'closed') {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    sharedDecodeCtx = new AudioCtx();
  }
  return sharedDecodeCtx;
}

function runNext() {
  if (activeCount >= MAX_CONCURRENT_DECODES || queue.length === 0) return;
  const task = queue.shift();
  if (task) task();
}

export function getCachedWaveformPeaks(cacheKey: string): number[] | undefined {
  return peakCache.get(cacheKey);
}

/**
 * Deterministic fallback waveform while real PCM is decoding (or if file is unavailable).
 */
export function getPlaceholderPeaks(seed: string, count: number = BAR_COUNT): number[] {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const bars: number[] = [];
  for (let i = 0; i < count; i++) {
    h ^= h << 13;
    h ^= h >>> 17;
    h ^= h << 5;
    const norm = ((h >>> 0) % 1000) / 1000;
    // Gentle envelope so edges taper naturally
    const pos = i / (count - 1);
    const env = Math.sin(pos * Math.PI);
    bars.push(Math.max(0.1, Math.min(0.85, (0.15 + norm * 0.65) * (0.35 + 0.65 * env))));
  }
  return bars;
}

function resolveAudioUrl(audioPath?: string, audioData?: string): string | null {
  let src = audioPath || audioData;
  if (!src) return null;
  if (
    !src.startsWith('data:') &&
    !src.startsWith('http://') &&
    !src.startsWith('https://') &&
    !src.startsWith('file://')
  ) {
    src = 'file:///' + src.replace(/\\/g, '/');
  }
  return src;
}

export function loadWaveformPeaks(
  cacheKey: string,
  audioPath?: string,
  audioData?: string,
  trimStart?: number,
  trimEnd?: number
): Promise<number[]> {
  const existing = peakCache.get(cacheKey);
  if (existing) return Promise.resolve(existing);

  const inFlight = pendingMap.get(cacheKey);
  if (inFlight) return inFlight;

  const url = resolveAudioUrl(audioPath, audioData);
  if (!url) {
    const fallback = getPlaceholderPeaks(cacheKey);
    peakCache.set(cacheKey, fallback);
    return Promise.resolve(fallback);
  }

  const promise = new Promise<number[]>((resolve) => {
    const execute = async () => {
      activeCount++;
      try {
        const res = await fetch(url);
        const arrayBuf = await res.arrayBuffer();
        const ctx = getDecodeContext();
        const audioBuf = await ctx.decodeAudioData(arrayBuf.slice(0));

        const channelData = audioBuf.getChannelData(0);
        const sr = audioBuf.sampleRate;
        const startSample = trimStart && trimStart > 0 ? Math.min(channelData.length - 1, Math.floor(trimStart * sr)) : 0;
        const endSample =
          trimEnd && trimEnd > (trimStart || 0)
            ? Math.min(channelData.length, Math.floor(trimEnd * sr))
            : channelData.length;

        const span = Math.max(1, endSample - startSample);
        const blockSize = Math.max(1, Math.floor(span / BAR_COUNT));
        const rawPeaks = new Float32Array(BAR_COUNT);
        let maxPeak = 0;

        for (let b = 0; b < BAR_COUNT; b++) {
          const offset = startSample + b * blockSize;
          const limit = Math.min(endSample, offset + blockSize);
          // Stride sampling for fast extraction on long clips
          const stride = Math.max(1, Math.floor((limit - offset) / 256));
          let sumSq = 0;
          let samples = 0;
          for (let i = offset; i < limit; i += stride) {
            const v = channelData[i];
            sumSq += v * v;
            samples++;
          }
          const rms = samples > 0 ? Math.sqrt(sumSq / samples) : 0;
          rawPeaks[b] = rms;
          if (rms > maxPeak) maxPeak = rms;
        }

        const scale = maxPeak > 0.001 ? 1 / maxPeak : 1;
        const normalized: number[] = [];
        for (let b = 0; b < BAR_COUNT; b++) {
          // Slight perceptual curve so quieter speech stays clearly visible
          const val = Math.pow(rawPeaks[b] * scale, 0.72);
          normalized.push(Math.max(0.08, Math.min(1, val)));
        }

        peakCache.set(cacheKey, normalized);
        resolve(normalized);
      } catch {
        const fallback = getPlaceholderPeaks(cacheKey);
        peakCache.set(cacheKey, fallback);
        resolve(fallback);
      } finally {
        pendingMap.delete(cacheKey);
        activeCount--;
        runNext();
      }
    };

    queue.push(execute);
    runNext();
  });

  pendingMap.set(cacheKey, promise);
  return promise;
}
