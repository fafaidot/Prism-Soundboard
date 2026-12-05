// Ombra-Style Native GPU Instant Replay Client
// Delegates all screen capture (DXGI D3D11 ddagrab), WASAPI dual-stream audio (desktop + mic),
// hardware GPU encoding (NVENC / AMF / QSV / x264), GOP-aligned bitstream ring buffering,
// and zero-reencode MP4 remuxing to Electron's native background replayEngine.
// Zero MediaRecorder, zero WebM Base64 IPC bloat, zero Chromium encoding overhead.

import { audioEngine } from './audioEngine';
import { VideoClipItem } from '../types';

export interface VideoClipperConfig {
  durationSeconds: number;
}

class VideoClipper {
  private isBuffering: boolean = false;
  private isExporting: boolean = false;
  private bufferDurationSeconds: number = 30;

  public isRecordingActive(): boolean {
    return this.isBuffering;
  }

  public getDuration(): number {
    return this.bufferDurationSeconds;
  }

  public setDuration(seconds: number) {
    const newDur = Math.max(5, Math.min(300, seconds));
    if (this.bufferDurationSeconds !== newDur) {
      console.log(`[VideoClipper] Setting native replay buffer duration to ${newDur}s (was ${this.bufferDurationSeconds}s)`);
      this.bufferDurationSeconds = newDur;
      window.soundboardAPI?.replaySetDuration?.(newDur).catch(() => {});
    }
  }

  public async startBuffer(durationSeconds: number = 30): Promise<boolean> {
    this.bufferDurationSeconds = Math.max(5, Math.min(300, durationSeconds));
    if (!window.soundboardAPI?.replayStart) {
      console.warn('[VideoClipper] Native replayStart API not available.');
      return false;
    }

    try {
      const started = await window.soundboardAPI.replayStart(this.bufferDurationSeconds);
      this.isBuffering = !!started;
      if (started) {
        console.log(`[VideoClipper] Native Ombra-style GPU replay buffer active (${this.bufferDurationSeconds}s).`);
      }
      return this.isBuffering;
    } catch (err) {
      console.warn('[VideoClipper] Failed to start native replay buffer:', err);
      this.isBuffering = false;
      return false;
    }
  }

  public async clipLastSeconds(title?: string): Promise<{ success: boolean; clip?: VideoClipItem; error?: string }> {
    if (this.isExporting) {
      return { success: false, error: 'Clip export already in progress.' };
    }

    if (!window.soundboardAPI?.replaySaveClip) {
      return { success: false, error: 'Native replay engine is not available.' };
    }

    this.isExporting = true;
    try {
      const res = await window.soundboardAPI.replaySaveClip({
        title,
        durationSeconds: this.bufferDurationSeconds,
      });

      if (res?.success && res.clip) {
        this.playClipCueSound();
      }
      return res;
    } catch (err: any) {
      console.error('[VideoClipper] Native clip save failed:', err);
      return { success: false, error: err?.message || 'Failed to save clip.' };
    } finally {
      this.isExporting = false;
    }
  }

  public async getStatus() {
    if (!window.soundboardAPI?.replayGetStatus) return null;
    try {
      return await window.soundboardAPI.replayGetStatus();
    } catch {
      return null;
    }
  }

  public stopBuffer() {
    this.isBuffering = false;
    window.soundboardAPI?.replayStop?.().catch(() => {});
  }

  /**
   * Subtle audio cue when a clip is saved
   */
  private playClipCueSound() {
    try {
      const audioCtx = audioEngine.getAudioContext();
      if (!audioCtx) return;
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(587.33, audioCtx.currentTime); // D5
      osc.frequency.exponentialRampToValueAtTime(880, audioCtx.currentTime + 0.15); // A5
      gain.gain.setValueAtTime(0.18, audioCtx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.25);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start();
      osc.stop(audioCtx.currentTime + 0.25);
    } catch (_) {}
  }
}

export const videoClipper = new VideoClipper();
