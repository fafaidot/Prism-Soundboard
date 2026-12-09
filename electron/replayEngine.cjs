'use strict';

const fs = require('fs');
const path = require('path');
const net = require('net');
const { spawn, execFile } = require('child_process');

/**
 * Native GPU Instant Replay Engine for PRISM
 *
 * Architecture:
 *  - Native WASAPI Dual-Stream Audio Helper (bin/WasapiCapture.exe):
 *      Captures BOTH Windows WASAPI desktop loopback + physical mic at 48 kHz stereo PCM.
 *  - Single Continuous Hardware-Accelerated FFmpeg Encode:
 *      Captures desktop via D3D11 DXGI Desktop Duplication (ddagrab, with gdigrab fallback),
 *      encodes ONCE on GPU (NVENC / AMF / QSV, with x264 fallback) + AAC 192k audio
 *      into a continuous 60 FPS MPEG-TS bitstream with 1-second keyframes.
 *  - In-Memory GOP-Aligned Bitstream Ring Buffer (GopRingBuffer):
 *      Parses 188-byte MPEG-TS packets on the fly, groups whole GOPs (keyframe-aligned),
 *      evicts whole GOPs from the front (zero disk writes while buffering, ~1.5 MB/s RAM).
 *  - Zero-Reencode Instant MP4 Save:
 *      Snapshots the last N seconds of whole GOPs without interrupting the live encoder,
 *      and remuxes (-c copy -movflags +faststart) straight to a standard .mp4 in ~150ms.
 */

const TS_PACKET_SIZE = 188;
const TS_SYNC_BYTE = 0x47;

class GopRingBuffer {
  constructor(targetSeconds = 30) {
    this.targetSeconds = Math.max(5, Math.min(300, targetSeconds));
    this.gops = []; // Array<{ startMs: number, endMs: number, buffers: Buffer[], byteLength: number }>
    this.currentGop = null;
    this.totalBytes = 0;

    // Latest PAT (PID 0x0000) and PMT packets so every saved clip has valid MPEG-TS tables
    this.lastPat = null;
    this.pmtPid = -1;
    this.lastPmt = null;
    this.videoPid = -1;

    // Leftover bytes between stdout chunks (aligning to 188-byte TS packets)
    this.remainder = Buffer.alloc(0);
  }

  setTargetSeconds(seconds) {
    this.targetSeconds = Math.max(5, Math.min(300, seconds));
    this.evictOldGops(Date.now());
  }

  reset() {
    this.gops = [];
    this.currentGop = null;
    this.totalBytes = 0;
    this.lastPat = null;
    this.pmtPid = -1;
    this.lastPmt = null;
    this.videoPid = -1;
    this.remainder = Buffer.alloc(0);
  }

  /**
   * Feed raw MPEG-TS bytes from FFmpeg stdout.
   * Splits cleanly on 188-byte packet boundaries and starts a new GOP on every
   * video Random Access Indicator (keyframe) or PAT when a GOP is already populated.
   */
  pushChunk(chunk) {
    if (!chunk || chunk.length === 0) return;

    const now = Date.now();
    let data = this.remainder.length > 0 ? Buffer.concat([this.remainder, chunk]) : chunk;

    let offset = 0;
    // Synchronize to 0x47 TS sync byte
    while (offset < data.length && data[offset] !== TS_SYNC_BYTE) {
      offset++;
    }

    // Batch contiguous packets belonging to the same GOP into single slices to minimize GC pressure
    let sliceStart = offset;

    const flushSlice = (endOffset) => {
      if (endOffset <= sliceStart) return;
      const slice = Buffer.from(data.subarray(sliceStart, endOffset));
      if (!this.currentGop) {
        this.currentGop = { startMs: now, endMs: now, buffers: [], byteLength: 0 };
      }
      this.currentGop.buffers.push(slice);
      this.currentGop.byteLength += slice.length;
      this.currentGop.endMs = now;
      this.totalBytes += slice.length;
    };

    while (offset + TS_PACKET_SIZE <= data.length) {
      if (data[offset] !== TS_SYNC_BYTE) {
        // Lost sync — flush up to here and resync
        flushSlice(offset);
        while (offset < data.length && data[offset] !== TS_SYNC_BYTE) {
          offset++;
        }
        sliceStart = offset;
        continue;
      }

      const b1 = data[offset + 1];
      const b2 = data[offset + 2];
      const b3 = data[offset + 3];
      const pid = ((b1 & 0x1f) << 8) | b2;
      const hasAdapt = (b3 & 0x20) !== 0;
      const pusi = (b1 & 0x40) !== 0;

      // Capture PAT (PID 0x0000) and discover PMT PID
      if (pid === 0x0000) {
        this.lastPat = Buffer.from(data.subarray(offset, offset + TS_PACKET_SIZE));
        if (this.pmtPid === -1 && pusi) {
          const payloadStart = offset + 4 + (hasAdapt ? 1 + data[offset + 4] : 0);
          if (payloadStart + 12 < offset + TS_PACKET_SIZE) {
            const pointer = data[payloadStart];
            const sec = payloadStart + 1 + pointer;
            // PAT header is 8 bytes; first program entry is 4 bytes (2B progNum, 2B PMT PID)
            if (sec + 12 <= offset + TS_PACKET_SIZE) {
              const progNum = (data[sec + 8] << 8) | data[sec + 9];
              const pmtPid = ((data[sec + 10] & 0x1f) << 8) | data[sec + 11];
              if (progNum !== 0 && pmtPid > 0) {
                this.pmtPid = pmtPid;
              } else if (sec + 16 <= offset + TS_PACKET_SIZE) {
                this.pmtPid = ((data[sec + 14] & 0x1f) << 8) | data[sec + 15];
              }
            }
          }
        }
      } else if (pid === this.pmtPid) {
        this.lastPmt = Buffer.from(data.subarray(offset, offset + TS_PACKET_SIZE));
      }

      // Check Random Access Indicator (RAI) in adaptation field -> marks a clean H.264/HEVC IDR keyframe!
      let isKeyframeStart = false;
      if (hasAdapt && pid !== 0x0000 && pid !== this.pmtPid && pid !== 0x1fff) {
        const adaptLen = data[offset + 4];
        if (adaptLen >= 1) {
          const rai = (data[offset + 5] & 0x40) !== 0;
          if (rai) {
            // Lock onto the video PID (first non-PAT/PMT PID with RAI or largest stream)
            if (this.videoPid === -1) {
              this.videoPid = pid;
            }
            if (pid === this.videoPid) {
              isKeyframeStart = true;
            }
          }
        }
      }

      if (isKeyframeStart && this.currentGop && this.currentGop.byteLength > 0) {
        // Close out the previous GOP before starting the new keyframe GOP
        flushSlice(offset);
        this.gops.push(this.currentGop);
        this.currentGop = { startMs: now, endMs: now, buffers: [], byteLength: 0 };
        sliceStart = offset;
      }

      offset += TS_PACKET_SIZE;
    }

    flushSlice(offset);

    // Save trailing partial packet for next chunk
    if (offset < data.length) {
      this.remainder = Buffer.from(data.subarray(offset));
    } else {
      this.remainder = Buffer.alloc(0);
    }

    this.evictOldGops(now);
  }

  evictOldGops(now) {
    // Keep targetSeconds + 3s headroom so a clip of targetSeconds always starts cleanly on a keyframe
    const maxAgeMs = (this.targetSeconds + 3) * 1000;
    while (this.gops.length > 1 && now - this.gops[0].endMs > maxAgeMs) {
      const removed = this.gops.shift();
      this.totalBytes -= removed.byteLength;
    }
    // Hard memory safety cap (600 MB max even at extreme bitrates)
    const hardMaxBytes = 600 * 1024 * 1024;
    while (this.gops.length > 1 && this.totalBytes > hardMaxBytes) {
      const removed = this.gops.shift();
      this.totalBytes -= removed.byteLength;
    }
  }

  getBufferedSeconds() {
    const oldest = this.gops.length > 0 ? this.gops[0] : this.currentGop;
    const newest = this.currentGop || (this.gops.length > 0 ? this.gops[this.gops.length - 1] : null);
    if (!oldest || !newest) return 0;
    return Math.max(0, (newest.endMs - oldest.startMs) / 1000);
  }

  /**
   * Snapshot the last `seconds` of whole GOPs without stopping or interrupting the live encoder.
   * Always starts on an exact keyframe boundary with PAT+PMT prepended.
   */
  snapshot(seconds) {
    const reqSec = Math.max(1, seconds || this.targetSeconds);
    const allGops = this.currentGop && this.currentGop.byteLength > 0
      ? [...this.gops, this.currentGop]
      : [...this.gops];

    if (allGops.length === 0) {
      return null;
    }

    const latestMs = allGops[allGops.length - 1].endMs;
    const cutoffMs = latestMs - reqSec * 1000;

    let startIdx = 0;
    for (let i = allGops.length - 1; i >= 0; i--) {
      if (allGops[i].startMs <= cutoffMs) {
        startIdx = i;
        break;
      }
    }

    const selected = allGops.slice(startIdx);
    const parts = [];
    if (this.lastPat) parts.push(this.lastPat);
    if (this.lastPmt) parts.push(this.lastPmt);

    for (const gop of selected) {
      for (const buf of gop.buffers) {
        parts.push(buf);
      }
    }

    const actualDurationSec = Math.max(
      1,
      Math.round(((selected[selected.length - 1].endMs - selected[0].startMs) / 1000) * 10) / 10
    );

    return {
      tsBuffer: Buffer.concat(parts),
      durationSeconds: actualDurationSec,
      gopCount: selected.length,
    };
  }
}

class PcmAudioRingBuffer {
  constructor(maxSeconds = 65, sampleRate = 48000, channels = 2) {
    this.sampleRate = sampleRate;
    this.channels = channels;
    this.bytesPerSecond = sampleRate * channels * 2; // 16-bit signed PCM = 192,000 B/s
    this.capacity = this.bytesPerSecond * maxSeconds;
    this.buffer = Buffer.alloc(this.capacity);
    this.writePos = 0;
    this.totalWritten = 0;
  }

  reset() {
    this.writePos = 0;
    this.totalWritten = 0;
  }

  push(chunk) {
    if (!chunk || chunk.length === 0) return;
    let src = chunk;
    if (src.length >= this.capacity) {
      src = src.subarray(src.length - this.capacity);
      src.copy(this.buffer, 0);
      this.writePos = 0;
      this.totalWritten += chunk.length;
      return;
    }

    const first = Math.min(src.length, this.capacity - this.writePos);
    src.copy(this.buffer, this.writePos, 0, first);
    if (first < src.length) {
      src.copy(this.buffer, 0, first);
    }
    this.writePos = (this.writePos + src.length) % this.capacity;
    this.totalWritten += src.length;
  }

  /**
   * Extract the last `seconds` of 16-bit stereo PCM and encode a normalized WAV buffer.
   */
  extractWav(seconds = 5) {
    const reqBytes = Math.min(
      Math.floor(seconds * this.bytesPerSecond),
      this.totalWritten,
      this.capacity
    );
    // Align to 4-byte stereo 16-bit frame boundary
    const alignedBytes = reqBytes & ~3;
    if (alignedBytes < this.bytesPerSecond * 0.2) {
      return null;
    }

    const pcm = Buffer.allocUnsafe(alignedBytes);
    const start = (this.writePos - alignedBytes + this.capacity) % this.capacity;
    const first = Math.min(alignedBytes, this.capacity - start);
    this.buffer.copy(pcm, 0, start, start + first);
    if (first < alignedBytes) {
      this.buffer.copy(pcm, first, 0, alignedBytes - first);
    }

    // Peak normalize up to 3.0x targeting -0.5 dB (~30800) so clips sound loud and punchy
    const sampleCount = alignedBytes / 2;
    let maxPeak = 0;
    for (let i = 0; i < sampleCount; i++) {
      const v = Math.abs(pcm.readInt16LE(i * 2));
      if (v > maxPeak) maxPeak = v;
    }
    if (maxPeak > 200 && maxPeak < 30800) {
      const gain = Math.min(3.0, 30800 / maxPeak);
      if (gain > 1.05) {
        for (let i = 0; i < sampleCount; i++) {
          let s = Math.round(pcm.readInt16LE(i * 2) * gain);
          if (s > 32767) s = 32767;
          else if (s < -32768) s = -32768;
          pcm.writeInt16LE(s, i * 2);
        }
      }
    }

    // Build 44-byte standard 16-bit PCM Stereo WAV header
    const header = Buffer.alloc(44);
    header.write('RIFF', 0);
    header.writeUInt32LE(36 + alignedBytes, 4);
    header.write('WAVE', 8);
    header.write('fmt ', 12);
    header.writeUInt32LE(16, 16); // PCM chunk size
    header.writeUInt16LE(1, 20);  // PCM format
    header.writeUInt16LE(this.channels, 22);
    header.writeUInt32LE(this.sampleRate, 24);
    header.writeUInt32LE(this.bytesPerSecond, 28);
    header.writeUInt16LE(this.channels * 2, 32);
    header.writeUInt16LE(16, 34); // bits per sample
    header.write('data', 36);
    header.writeUInt32LE(alignedBytes, 40);

    return {
      wavBuffer: Buffer.concat([header, pcm]),
      duration: Math.round((alignedBytes / this.bytesPerSecond) * 10) / 10,
    };
  }
}

class ReplayEngine {
  constructor() {
    this.ring = new GopRingBuffer(30);
    this.audioRing = new PcmAudioRingBuffer(65, 48000, 2);
    this.ffmpegPath = 'ffmpeg';
    this.wasapiPath = null;
    this.wgcPath = null;

    this.ffmpegProc = null;
    this.wasapiProc = null;
    this.wgcProc = null;
    this.audioTcpServer = null;
    this.audioTcpSocket = null;

    this.isRunning = false;
    this.isStarting = false;
    this.isStopping = false;
    this.isSaving = false;

    this.selectedEncoder = null; // 'h264_nvenc' | 'h264_amf' | 'h264_qsv' | 'libx264'
    this.captureBackend = 'wgc'; // 'wgc' | 'ddagrab' | 'gdigrab'
    this.captureWidth = 1920;
    this.captureHeight = 1080;
    this.outputWidth = 1920;
    this.outputHeight = 1080;
    this.captureFps = 60;
    this.targetResolution = '1080p'; // '720p' | '1080p' | '1440p' | 'native'

    this.restartTimer = null;
    this.consecutiveFailures = 0;
    this.lastStartTime = 0;
    this.lastError = null;
  }

  configure({ ffmpegPath, wasapiPath, wgcPath, width, height, fps, resolution }) {
    if (ffmpegPath) this.ffmpegPath = ffmpegPath;
    if (wasapiPath) this.wasapiPath = wasapiPath;
    if (wgcPath) this.wgcPath = wgcPath;
    if (width) this.captureWidth = width;
    if (height) this.captureHeight = height;
    if (fps === 30 || fps === 60) this.captureFps = fps;
    if (resolution && ['720p', '1080p', '1440p', 'native'].includes(resolution)) {
      this.targetResolution = resolution;
    }
  }

  setCaptureQuality({ fps, resolution } = {}) {
    let changed = false;
    const parsedFps = Number(fps);
    const nextFps = parsedFps === 30 || parsedFps === 60 ? parsedFps : this.captureFps;
    const nextRes =
      resolution && ['720p', '1080p', '1440p', 'native'].includes(resolution)
        ? resolution
        : this.targetResolution;

    if (nextFps !== this.captureFps) {
      this.captureFps = nextFps;
      changed = true;
    }
    if (nextRes !== this.targetResolution) {
      this.targetResolution = nextRes;
      changed = true;
    }

    if (changed && (this.isRunning || this.isStarting)) {
      console.log(`[ReplayEngine] Applying new quality: ${this.targetResolution} @ ${this.captureFps}fps — restarting buffer...`);
      this.stop();
      setTimeout(() => {
        this.isStopping = false;
        this.start();
      }, 250);
    }
  }

  setDuration(seconds) {
    const dur = Math.max(5, Math.min(300, Number(seconds) || 30));
    this.ring.setTargetSeconds(dur);
  }

  getStatus() {
    return {
      active: this.isRunning,
      encoder: this.selectedEncoder || 'probing',
      captureBackend: this.captureBackend,
      durationSeconds: this.ring.targetSeconds,
      bufferedSeconds: Math.round(this.ring.getBufferedSeconds() * 10) / 10,
      bufferBytes: this.ring.totalBytes,
      gopCount: this.ring.gops.length,
      fps: this.captureFps,
      width: this.outputWidth || this.captureWidth,
      height: this.outputHeight || this.captureHeight,
      lastError: this.lastError,
    };
  }

  /**
   * Async non-blocking probe of available hardware encoders in priority order:
   *   NVIDIA NVENC -> AMD AMF -> Intel QSV -> CPU x264
   */
  async probeBestEncoder() {
    if (this.selectedEncoder) return this.selectedEncoder;

    const candidates = [
      {
        name: 'h264_nvenc',
        testArgs: ['-c:v', 'h264_nvenc', '-preset', 'p4', '-pix_fmt', 'nv12'],
      },
      {
        name: 'h264_amf',
        testArgs: ['-c:v', 'h264_amf', '-quality', 'speed', '-pix_fmt', 'nv12'],
      },
      {
        name: 'h264_qsv',
        testArgs: ['-c:v', 'h264_qsv', '-preset', 'veryfast', '-pix_fmt', 'nv12'],
      },
    ];

    for (const cand of candidates) {
      const ok = await new Promise((resolve) => {
        execFile(
          this.ffmpegPath,
          [
            '-hide_banner',
            '-loglevel', 'error',
            '-f', 'lavfi',
            '-i', 'color=c=black:s=256x256:r=30:d=0.1',
            ...cand.testArgs,
            '-f', 'null',
            '-',
          ],
          { windowsHide: true, timeout: 4000 },
          (err) => resolve(!err)
        );
      });
      if (ok) {
        this.selectedEncoder = cand.name;
        console.log(`[ReplayEngine] Selected GPU hardware encoder: ${cand.name}`);
        return cand.name;
      }
    }

    this.selectedEncoder = 'libx264';
    console.log('[ReplayEngine] No GPU encoder available, using CPU fallback: libx264');
    return this.selectedEncoder;
  }

  buildVideoInputArgs(backend) {
    if (backend === 'ddagrab') {
      // Windows Direct3D 11 DXGI Desktop Duplication (GPU capture)
      // For NVENC/AMF/QSV/x264 compatibility across multi-GPU & virtual adapters,
      // download to NV12 cleanly (still GPU-captured via DXGI, 60fps CFR, zero GDI flicker).
      return [
        '-init_hw_device', 'd3d11va=dx11',
        '-filter_hw_device', 'dx11',
        '-f', 'lavfi',
        '-i', `ddagrab=framerate=${this.captureFps}:draw_mouse=1,hwdownload,format=bgra,format=nv12`,
      ];
    }

    // Fallback: GDI desktop capture
    return [
      '-f', 'gdigrab',
      '-framerate', String(this.captureFps),
      '-draw_mouse', '1',
      '-i', 'desktop',
    ];
  }

  buildEncoderArgs(encoder) {
    const gop = String(this.captureFps); // 1-second GOP = exact 1s keyframe alignment
    switch (encoder) {
      case 'h264_nvenc':
        return [
          '-c:v', 'h264_nvenc',
          '-preset', 'p4',
          '-tune', 'll',
          '-rc', 'vbr',
          '-cq', '23',
          '-b:v', '12M',
          '-maxrate', '16M',
          '-bufsize', '24M',
          '-g', gop,
          '-keyint_min', gop,
          '-forced-idr', '1',
          '-pix_fmt', 'nv12',
        ];
      case 'h264_amf':
        return [
          '-c:v', 'h264_amf',
          '-quality', 'balanced',
          '-rc', 'vbr_peak',
          '-b:v', '12M',
          '-maxrate', '16M',
          '-g', gop,
          '-pix_fmt', 'nv12',
        ];
      case 'h264_qsv':
        return [
          '-c:v', 'h264_qsv',
          '-preset', 'veryfast',
          '-b:v', '12M',
          '-maxrate', '16M',
          '-g', gop,
          '-pix_fmt', 'nv12',
        ];
      default:
        return [
          '-c:v', 'libx264',
          '-preset', 'ultrafast',
          '-tune', 'zerolatency',
          '-crf', '23',
          '-maxrate', '12M',
          '-bufsize', '24M',
          '-g', gop,
          '-keyint_min', gop,
          '-sc_threshold', '0',
          '-pix_fmt', 'yuv420p',
        ];
    }
  }

  async start(durationSeconds) {
    if (durationSeconds) {
      this.setDuration(durationSeconds);
    }
    if ((this.isRunning && this.ffmpegProc) || this.isStarting) {
      return true;
    }

    this.stop();
    this.isStopping = false;
    this.isStarting = true;
    this.lastError = null;

    try {
      const encoder = await this.probeBestEncoder();
      if (this.isStopping) return false;

      const hasWasapi = this.wasapiPath && fs.existsSync(this.wasapiPath);
      const hasWgc = this.wgcPath && fs.existsSync(this.wgcPath);

      if (this.captureBackend === 'wgc' && !hasWgc) {
        this.captureBackend = 'ddagrab';
      }

      const useWgc = this.captureBackend === 'wgc' && hasWgc;
      let wgcWidth = this.captureWidth;
      let wgcHeight = this.captureHeight;

      // 1. If using Windows Graphics Capture (WGC + D3D11), spawn WgcCapture.exe
      //    and wait for its READY:<W>x<H> line so FFmpeg receives exact monitor dimensions.
      if (useWgc) {
        this.wgcProc = spawn(this.wgcPath, [String(this.captureFps)], {
          stdio: ['ignore', 'pipe', 'pipe'],
          windowsHide: true,
        });

        const dims = await new Promise((resolve) => {
          let resolved = false;
          const finish = (val) => {
            if (!resolved) {
              resolved = true;
              clearTimeout(timer);
              resolve(val);
            }
          };
          const timer = setTimeout(() => finish(null), 5000);

          this.wgcProc.stderr.on('data', (d) => {
            const txt = d.toString();
            const m = txt.match(/READY:(\d+)x(\d+)/);
            if (m) {
              finish({ w: parseInt(m[1], 10), h: parseInt(m[2], 10) });
            } else if (txt.trim()) {
              console.warn('[WgcCapture]', txt.trim());
            }
          });

          this.wgcProc.on('exit', () => finish(null));
          this.wgcProc.on('error', () => finish(null));
        });

        if (!dims || this.isStopping) {
          console.warn('[ReplayEngine] WgcCapture did not become ready — falling back to ddagrab.');
          try { if (this.wgcProc) this.wgcProc.kill(); } catch (_) {}
          this.wgcProc = null;
          if (this.isStopping) return false;
          this.captureBackend = 'ddagrab';
        } else {
          wgcWidth = dims.w;
          wgcHeight = dims.h;
          this.captureWidth = wgcWidth;
          this.captureHeight = wgcHeight;
        }
      }

      const activeWgc = this.captureBackend === 'wgc' && this.wgcProc;

      // 2. If both WGC (video -> ffmpeg stdin) AND WASAPI (audio) are active,
      //    bridge WASAPI's lightweight 192 KB/s PCM stream via a local 127.0.0.1 TCP socket.
      let audioTcpPort = 0;
      if (activeWgc && hasWasapi) {
        this.audioTcpServer = net.createServer((socket) => {
          this.audioTcpSocket = socket;
          socket.setNoDelay(true);
          socket.on('error', () => {});
          if (this.wasapiProc && this.wasapiProc.stdout) {
            this.wasapiProc.stdout.pipe(socket);
          }
        });
        await new Promise((resolve, reject) => {
          this.audioTcpServer.once('error', reject);
          this.audioTcpServer.listen(0, '127.0.0.1', () => {
            audioTcpPort = this.audioTcpServer.address().port;
            resolve();
          });
        });
      }

      // 3. Build FFmpeg input/output arguments
      const videoIn = activeWgc
        ? [
            '-use_wallclock_as_timestamps', '1',
            '-thread_queue_size', '64',
            '-f', 'rawvideo',
            '-pix_fmt', 'bgra',
            '-video_size', `${wgcWidth}x${wgcHeight}`,
            '-i', 'pipe:0',
          ]
        : this.buildVideoInputArgs(this.captureBackend);

      const audioIn = hasWasapi
        ? [
            '-thread_queue_size', '512',
            '-f', 's16le',
            '-ar', '48000',
            '-ac', '2',
            '-i', activeWgc ? `tcp://127.0.0.1:${audioTcpPort}` : 'pipe:0',
          ]
        : [];

      const mapArgs = hasWasapi ? ['-map', '0:v:0', '-map', '1:a:0'] : ['-map', '0:v:0'];
      const audioOut = hasWasapi ? ['-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2'] : [];
      const encoderArgs = this.buildEncoderArgs(encoder);

      // Scale monitor capture according to configured targetResolution ('720p' | '1080p' | '1440p' | 'native')
      const resHeightMap = { '720p': 720, '1080p': 1080, '1440p': 1440 };
      const maxTargetH = resHeightMap[this.targetResolution] || wgcHeight;
      let vfArgs = [];
      if (wgcHeight > maxTargetH) {
        this.outputHeight = maxTargetH;
        this.outputWidth = Math.round((wgcWidth * (maxTargetH / wgcHeight)) / 2) * 2;
        vfArgs = ['-vf', `scale=-2:${maxTargetH}:flags=fast_bilinear`];
      } else {
        this.outputWidth = wgcWidth;
        this.outputHeight = wgcHeight;
      }

      const ffmpegArgs = [
        '-hide_banner',
        '-loglevel', 'warning',
        ...videoIn,
        ...audioIn,
        ...mapArgs,
        ...vfArgs,
        ...(activeWgc ? ['-fps_mode', 'cfr', '-r', String(this.captureFps)] : []),
        ...encoderArgs,
        ...audioOut,
        '-f', 'mpegts',
        '-mpegts_flags', '+resend_headers',
        '-flush_packets', '1',
        'pipe:1',
      ];

      this.ring.reset();
      this.lastStartTime = Date.now();

      if (hasWasapi) {
        this.wasapiProc = spawn(this.wasapiPath, [], {
          stdio: ['ignore', 'pipe', 'pipe'],
          windowsHide: true,
        });
        this.wasapiProc.stdout.on('data', (pcmChunk) => {
          this.audioRing.push(pcmChunk);
        });
        this.wasapiProc.stdout.on('error', () => {});
        this.wasapiProc.stderr.on('data', (d) => {
          const msg = d.toString().trim();
          if (msg) console.log(msg);
        });
        this.wasapiProc.on('exit', (code) => {
          if (!this.isStopping && code !== 0 && code !== null) {
            console.warn(`[ReplayEngine] WasapiCapture exited (code=${code})`);
          }
        });
      }

      const stdinMode = activeWgc
        ? this.wgcProc.stdout
        : hasWasapi
          ? 'pipe'
          : 'ignore';
      this.ffmpegProc = spawn(this.ffmpegPath, ffmpegArgs, {
        stdio: [stdinMode, 'pipe', 'pipe'],
        windowsHide: true,
      });

      if (!activeWgc && hasWasapi && this.ffmpegProc.stdin) {
        this.ffmpegProc.stdin.on('error', () => {});
      }

      if (activeWgc) {
        this.wgcProc.stdout.on('error', () => {});
      } else if (hasWasapi && this.wasapiProc) {
        this.wasapiProc.stdout.pipe(this.ffmpegProc.stdin);
      }

      this.ffmpegProc.stdout.on('data', (chunk) => {
        if (this.isRunning) {
          this.ring.pushChunk(chunk);
        }
      });

      let stderrTail = '';
      this.ffmpegProc.stderr.on('data', (d) => {
        const txt = d.toString().trim();
        if (txt) {
          stderrTail = txt;
          if (!txt.includes('Non-monotonous DTS') && !txt.includes('Guessed Channel Layout')) {
            console.warn('[ReplayEngine][ffmpeg]', txt);
          }
        }
      });

      this.ffmpegProc.on('exit', (code, signal) => {
        const uptimeMs = Date.now() - this.lastStartTime;
        this.isRunning = false;
        this.ffmpegProc = null;

        if (this.wgcProc) {
          try { this.wgcProc.kill(); } catch (_) {}
          this.wgcProc = null;
        }
        if (this.wasapiProc) {
          try { this.wasapiProc.kill(); } catch (_) {}
          this.wasapiProc = null;
        }
        if (this.audioTcpSocket) {
          try { this.audioTcpSocket.destroy(); } catch (_) {}
          this.audioTcpSocket = null;
        }
        if (this.audioTcpServer) {
          try { this.audioTcpServer.close(); } catch (_) {}
          this.audioTcpServer = null;
        }

        if (this.isStopping) return;

        this.lastError = stderrTail || `Encoder exited (code=${code}, signal=${signal})`;
        console.warn(`[ReplayEngine] FFmpeg exited after ${uptimeMs}ms: ${this.lastError}`);

        // Fallback chain: wgc -> ddagrab -> gdigrab
        if (uptimeMs < 4000) {
          if (this.captureBackend === 'wgc') {
            console.log('[ReplayEngine] wgc unavailable — switching to ddagrab + GPU encoder!');
            this.captureBackend = 'ddagrab';
            this.consecutiveFailures = 0;
            this.scheduleRestart(500);
            return;
          } else if (this.captureBackend === 'ddagrab') {
            console.log('[ReplayEngine] ddagrab unavailable — switching to gdigrab + GPU encoder!');
            this.captureBackend = 'gdigrab';
            this.consecutiveFailures = 0;
            this.scheduleRestart(500);
            return;
          }
        }

        this.consecutiveFailures++;
        if (this.consecutiveFailures <= 6) {
          const delay = Math.min(15000, 1500 * this.consecutiveFailures);
          this.scheduleRestart(delay);
        } else {
          console.error('[ReplayEngine] Too many consecutive failures, pausing auto-restart.');
        }
      });

      this.isRunning = true;
      console.log(
        `[ReplayEngine] Started replay buffer: ${this.captureBackend} (${wgcWidth}x${wgcHeight}) -> ${encoder} @ ${this.captureFps}fps, ` +
        `WASAPI dual-audio=${hasWasapi ? 'ON' : 'OFF'}, buffer=${this.ring.targetSeconds}s`
      );
      return true;
    } catch (err) {
      this.lastError = err.message;
      console.error('[ReplayEngine] Failed to start:', err);
      this.stop();
      return false;
    } finally {
      this.isStarting = false;
    }
  }

  scheduleRestart(delayMs) {
    if (this.restartTimer) clearTimeout(this.restartTimer);
    this.restartTimer = setTimeout(() => {
      this.restartTimer = null;
      if (!this.isStopping && !this.isRunning) {
        this.start();
      }
    }, delayMs);
  }

  stop() {
    this.isStopping = true;
    this.isRunning = false;
    if (this.restartTimer) {
      clearTimeout(this.restartTimer);
      this.restartTimer = null;
    }
    if (this.wgcProc) {
      try { this.wgcProc.kill(); } catch (_) {}
      this.wgcProc = null;
    }
    if (this.wasapiProc) {
      try { this.wasapiProc.kill(); } catch (_) {}
      this.wasapiProc = null;
    }
    if (this.audioTcpSocket) {
      try { this.audioTcpSocket.destroy(); } catch (_) {}
      this.audioTcpSocket = null;
    }
    if (this.audioTcpServer) {
      try { this.audioTcpServer.close(); } catch (_) {}
      this.audioTcpServer = null;
    }
    if (this.ffmpegProc) {
      try { this.ffmpegProc.kill('SIGKILL'); } catch (_) {}
      this.ffmpegProc = null;
    }
    this.ring.reset();
  }

  /**
   * Instant zero-reencode MP4 clip save from the live GOP ring buffer.
   */
  async saveClip({ videosDir, title, durationSeconds, game }) {
    if (this.isSaving) {
      return { success: false, error: 'Clip save already in progress.' };
    }

    if (!this.isRunning) {
      this.start(durationSeconds);
      return {
        success: false,
        error: 'Replay engine just started. Buffer is warming up — press again in a few seconds!',
      };
    }

    const reqDuration = durationSeconds || this.ring.targetSeconds;
    const snap = this.ring.snapshot(reqDuration);
    if (!snap || !snap.tsBuffer || snap.tsBuffer.length < 4096 || snap.durationSeconds < 1.5) {
      return {
        success: false,
        error: `Replay buffer is warming up (${this.ring.getBufferedSeconds().toFixed(1)}s buffered). Try again in a moment!`,
      };
    }

    this.isSaving = true;
    try {
      if (!fs.existsSync(videosDir)) {
        fs.mkdirSync(videosDir, { recursive: true });
      }

      const clipId = `clip_${Date.now()}`;
      const outputPath = path.join(videosDir, `${clipId}.mp4`);

      // Zero-reencode remux: MPEG-TS GOPs -> fast-start MP4 in ~150ms!
      await new Promise((resolve, reject) => {
        const muxProc = spawn(
          this.ffmpegPath,
          [
            '-hide_banner',
            '-loglevel', 'error',
            '-f', 'mpegts',
            '-i', 'pipe:0',
            '-c', 'copy',
            '-bsf:a', 'aac_adtstoasc',
            '-movflags', '+faststart',
            '-y',
            outputPath,
          ],
          { stdio: ['pipe', 'ignore', 'pipe'], windowsHide: true }
        );

        let muxErr = '';
        muxProc.stderr.on('data', (d) => {
          muxErr += d.toString();
        });
        muxProc.on('error', reject);
        muxProc.on('exit', (code) => {
          if (code === 0 && fs.existsSync(outputPath) && fs.statSync(outputPath).size > 0) {
            resolve();
          } else {
            reject(new Error(muxErr.trim() || `MP4 remux failed (code=${code})`));
          }
        });

        muxProc.stdin.on('error', () => {});
        muxProc.stdin.end(snap.tsBuffer);
      });

      const stats = fs.statSync(outputPath);
      const clipTitle =
        title ||
        `Clip ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}`;

      const clip = {
        id: clipId,
        title: clipTitle,
        filePath: outputPath,
        duration: snap.durationSeconds,
        fileSize: stats.size,
        dateAdded: Date.now(),
        isFavorite: false,
        game: game || 'Game',
        fps: this.captureFps,
        width: this.outputWidth || this.captureWidth,
        height: this.outputHeight || this.captureHeight,
      };

      console.log(
        `[ReplayEngine] Saved MP4 clip: ${outputPath} (${snap.durationSeconds}s, ${(stats.size / (1024 * 1024)).toFixed(2)} MB, ${snap.gopCount} GOPs, zero-reencode!)`
      );

      return { success: true, clip };
    } catch (err) {
      console.error('[ReplayEngine] saveClip error:', err);
      return { success: false, error: err.message || 'Failed to save clip.' };
    } finally {
      this.isSaving = false;
    }
  }

  /**
   * Instant 100% mic + screen audio clip save directly from the native WASAPI PCM ring buffer.
   * Zero getDisplayMedia, zero Base64 IPC, zero WebRTC cursor spam!
   */
  saveAudioClip({ audioDir, durationSeconds = 5, title }) {
    const extracted = this.audioRing.extractWav(durationSeconds);
    if (!extracted) {
      return {
        success: false,
        error: 'Native audio buffer is still warming up. Try again in a moment!',
      };
    }

    if (!fs.existsSync(audioDir)) {
      fs.mkdirSync(audioDir, { recursive: true });
    }

    const fileName = `clip_${Date.now()}.wav`;
    const destPath = path.join(audioDir, fileName);
    fs.writeFileSync(destPath, extracted.wavBuffer);

    const savedTitle =
      title ||
      `Clipped (${durationSeconds}s) ${new Date().toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      })}`;

    console.log(
      `[ReplayEngine] Saved native WASAPI audio clip (mic + screen): ${destPath} (${extracted.duration}s, ${(extracted.wavBuffer.length / 1024).toFixed(0)} KB)`
    );

    return {
      success: true,
      filePath: destPath,
      audioData: '',
      duration: extracted.duration,
      title: savedTitle,
    };
  }

  /**
   * Fast GPU frame-exact MP4 trimming
   */
  async trimClip({ inputPath, outputPath, startSec, endSec }) {
    const encoder = await this.probeBestEncoder();
    const duration = Math.max(0.2, endSec - startSec);
    const encoderArgs = this.buildEncoderArgs(encoder);

    await new Promise((resolve, reject) => {
      const args = [
        '-hide_banner',
        '-loglevel', 'error',
        '-ss', startSec.toFixed(3),
        '-i', inputPath,
        '-t', duration.toFixed(3),
        ...encoderArgs,
        '-c:a', 'aac',
        '-b:a', '192k',
        '-movflags', '+faststart',
        '-y',
        outputPath,
      ];

      const proc = spawn(this.ffmpegPath, args, { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
      let errText = '';
      proc.stderr.on('data', (d) => { errText += d.toString(); });
      proc.on('error', reject);
      proc.on('exit', (code) => {
        if (code === 0 && fs.existsSync(outputPath)) {
          resolve();
        } else {
          reject(new Error(errText.trim() || `Trim failed (code=${code})`));
        }
      });
    });
  }
}

const replayEngine = new ReplayEngine();

module.exports = { replayEngine, ReplayEngine, GopRingBuffer };
