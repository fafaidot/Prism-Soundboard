import { SoundItem, AudioSettings } from '../types';

interface ActivePlayback {
  soundId: string;
  audioEl: HTMLAudioElement;
  sourceNode: MediaElementAudioSourceNode;
  soundGainNode: GainNode;
  toHeadphonesGain: GainNode;
  toCableGain: GainNode;
  startTime: number;
  trimStart?: number;
  trimEnd?: number;
  muteVoice?: boolean;
  isPaused?: boolean;
  speed: number;
  pitch: number;
}

interface PitchShifterHandle {
  input: AudioNode;
  output: AudioNode;
  setParams: (enabled: boolean, semitones: number) => void;
  dispose: () => void;
}

class AudioEngine {
  private ctx: AudioContext | null = null;
  private activePlaybacks: Map<string, ActivePlayback[]> = new Map();
  private settings: AudioSettings = {
    inputDeviceId: '',
    primaryDeviceId: 'default',
    secondaryDeviceId: '',
    isSecondaryEnabled: true,
    isMicPassThroughEnabled: true,
    hearMyself: false,
    masterSpeakerVolume: 100,
    masterMicVolume: 100,
    micInputVolume: 100,
    isNoiseGateEnabled: false,
    noiseGateThreshold: -39,
    panicHotkey: 'Escape',
    overlayHotkey: 'F8',
    recordHotkey: 'F9',
    recordDuration: 5,
    recordSource: 'all',
    theme: 'dark',
    accentColor: '#38bdf8',
    minimizeToTray: true,
  };

  // Live Physical Microphone Source & Gain
  private micStream: MediaStream | null = null;
  private micSourceNode: MediaStreamAudioSourceNode | null = null;
  private noiseGateGainNode: GainNode | null = null;
  private micMasterGain: GainNode | null = null;
  private rawMicAnalyserNode: AnalyserNode | null = null;
  private postGateAnalyserNode: AnalyserNode | null = null;
  private currentRawDb: number = -100;
  private isGateOpen: boolean = true;

  // Headphone Monitor (Hear Myself directly into ctx.destination)
  private monitorGainNode: GainNode | null = null;

  // Public accessor for real physical mic MediaStream for mixed video clipping
  public getMicrophoneStream(): MediaStream | null {
    return this.micStream;
  }

  // Public accessor for active system desktop audio stream (for videoClipper fallback if needed)
  public getSystemDesktopStream(): MediaStream | null {
    return this.systemDesktopStream;
  }
  private soundsMasterGainNode: GainNode | null = null;

  // Dedicated Virtual Cable Sound Mix Destination (Soundboard Sounds ONLY — voice goes directly via cableVoiceSourceNode to prevent double-voice echo)
  private cableMixDestination: MediaStreamAudioDestinationNode | null = null;

  // Continuous Rolling Circular Buffer for Clipping the Last N Seconds (Microphone & Computer Sounds)
  private bufferSampleRate: number = 48000;
  private maxRollingSeconds: number = 65;
  private clipWorkletNode: AudioWorkletNode | null = null;
  private clipWorkletSilentGain: GainNode | null = null;
  private clipProcessorNode: ScriptProcessorNode | null = null;
  private clipProcessorSilentGain: GainNode | null = null;
  private clipMixGainNode: GainNode | null = null;
  private micClipGainNode: GainNode | null = null;
  private sysClipGainNode: GainNode | null = null;
  private systemDesktopStream: MediaStream | null = null;
  private systemDesktopSourceNode: MediaStreamAudioSourceNode | null = null;
  private systemAudioRetryTimer: ReturnType<typeof setTimeout> | null = null;
  private systemAudioAttachPromise: Promise<boolean> | null = null;
  private workletRegisteredContexts: WeakSet<AudioContext> = new WeakSet();
  private deviceChangeHandlerBound: (() => void) | null = null;
  private pendingClipRequests: Map<string, (data: { samples: Float32Array; sampleRate: number; duration: number; channels?: number }) => void> = new Map();
  private fallbackRollingBuffer: Float32Array | null = null; // Allocated lazily only if AudioWorklet fails
  private fallbackWriteIndex: number = 0;
  private fallbackTotalWritten: number = 0;
  private clipSetupPromise: Promise<void> | null = null;
  private clipSetupQueued: boolean = false;
  private graphSetupPromise: Promise<void> | null = null;
  private graphSetupQueued: boolean = false;
  private lastGateTarget: number | null = null;
  private lastCableVoiceTarget: number | null = null;

  // Dedicated AudioContext routed exclusively to CABLE Input hardware sink (Zero DOM audio element, zero headphone leak!)
  private cableCtx: AudioContext | null = null;
  private cableVoiceSourceNode: MediaStreamAudioSourceNode | null = null;
  private cableVoiceGainNode: GainNode | null = null;
  private cableSoundSourceNode: MediaStreamAudioSourceNode | null = null;
  private cableSoundGainNode: GainNode | null = null;
  private cablePitchShifter: PitchShifterHandle | null = null;
  private monitorPitchShifter: PitchShifterHandle | null = null;
  private pitchAttachPromise: Promise<void> | null = null;
  private pitchWorkletRegisteredContexts: WeakSet<AudioContext> = new WeakSet();

  private onStateChangeListeners: Set<() => void> = new Set();
  private onMicLevelListeners: Set<(level: number) => void> = new Set();
  private isVoiceMutedBySound = false;
  private micMeterLoopActive = false;
  private isInitialized = false;
  private currentMicLevel = 0;
  public isLoopbackPrevented = false;

  public getAudioContext(): AudioContext {
    if (!this.ctx) {
      const AudioCtxClass = window.AudioContext || (window as any).webkitAudioContext;
      this.ctx = new AudioCtxClass({ latencyHint: 'interactive' });
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(console.warn);
    }
    return this.ctx;
  }

  public async ensureDeviceLabelsUnlocked(): Promise<MediaDeviceInfo[]> {
    let devs = await navigator.mediaDevices.enumerateDevices();
    if (!devs.some((d) => d.label)) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        stream.getTracks().forEach((t) => t.stop());
        devs = await navigator.mediaDevices.enumerateDevices();
      } catch (e) {
        console.warn('getUserMedia prompt failed in ensureDeviceLabelsUnlocked:', e);
      }
    }
    return devs;
  }

  // Find dedicated hardware sink for CABLE Input (EXCLUDES 'default' so it never plays into physical speakers!)
  public async findCableInputDeviceId(): Promise<string> {
    try {
      const devs = await this.ensureDeviceLabelsUnlocked();
      // MUST exclude 'default' and 'communications' to prevent routing into physical speakers!
      const outputs = devs.filter((d) => d.kind === 'audiooutput' && d.deviceId !== 'default' && d.deviceId !== 'communications');
      
      const found =
        outputs.find((d) => d.label.toLowerCase().includes('cable input')) ||
        outputs.find((d) => d.label.toLowerCase().includes('vb-audio') && d.label.toLowerCase().includes('cable')) ||
        outputs.find((d) => d.label.toLowerCase().includes('voicemod')) ||
        outputs.find((d) => d.label.toLowerCase().includes('vb-audio'));

      return found ? found.deviceId : '';
    } catch (e) {
      return '';
    }
  }

  // Find dedicated physical hardware microphone (EXCLUDES virtual devices so loopback never occurs)
  public async findRealPhysicalMicId(): Promise<string> {
    try {
      const devs = await this.ensureDeviceLabelsUnlocked();
      const inputs = devs.filter((d) => d.kind === 'audioinput' && d.deviceId !== 'default' && d.deviceId !== 'communications');
      const physicalMics = inputs.filter((d) => {
        const l = d.label.toLowerCase();
        return !l.includes('cable') && !l.includes('vb-audio') && !l.includes('voicemod') && !l.includes('stereo mix');
      });
      const preferred = physicalMics.find((d) => d.label.toLowerCase().includes('hyperx') || d.label.toLowerCase().includes('solocast') || d.label.toLowerCase().includes('usb'));
      if (preferred) return preferred.deviceId;
      if (physicalMics.length > 0) return physicalMics[0].deviceId;
      return '';
    } catch (e) {
      return '';
    }
  }

  // Find dedicated physical headphones / speakers (EXCLUDES virtual cable)
  public async findPhysicalSpeakerId(): Promise<string> {
    try {
      const devs = await this.ensureDeviceLabelsUnlocked();
      const outputs = devs.filter((d) => d.kind === 'audiooutput' && d.deviceId !== 'default' && d.deviceId !== 'communications');
      const physicalOutputs = outputs.filter((d) => {
        const l = d.label.toLowerCase();
        return !l.includes('cable') && !l.includes('vb-audio') && !l.includes('voicemod');
      });
      const preferred = physicalOutputs.find((d) => d.label.toLowerCase().includes('headset') || d.label.toLowerCase().includes('hyperx'));
      if (preferred) return preferred.deviceId;
      if (physicalOutputs.length > 0) return physicalOutputs[0].deviceId;
      return 'default';
    } catch (e) {
      return 'default';
    }
  }

  public async init() {
    if (this.isInitialized) return;
    this.isInitialized = true;
    try {
      const ctx = this.getAudioContext();
      if (ctx.state === 'suspended') {
        await ctx.resume().catch(console.warn);
      }

      const unlock = () => {
        if (this.ctx && this.ctx.state === 'suspended') {
          this.ctx.resume().catch(console.warn);
        }
      };
      window.addEventListener('click', unlock, { passive: true });
      window.addEventListener('keydown', unlock, { passive: true });

      // Clean up any stray DOM audio elements from prior sessions
      try {
        document.querySelectorAll('audio').forEach((el) => {
          if (el.srcObject) {
            el.pause();
            el.srcObject = null;
            el.remove();
          }
        });
      } catch (e) {}

      // 1. Force Chromium to unlock real hardware device labels
      await this.ensureDeviceLabelsUnlocked();

      // 2. Auto-detect real physical hardware microphone and dedicated CABLE Input
      const realMic = await this.findRealPhysicalMicId();
      if (realMic) {
        this.settings.inputDeviceId = realMic;
      }

      const cableId = await this.findCableInputDeviceId();
      if (cableId) {
        this.settings.secondaryDeviceId = cableId;
      }

      const realSpeaker = await this.findPhysicalSpeakerId();
      if (realSpeaker && (!this.settings.primaryDeviceId || this.settings.primaryDeviceId === 'default')) {
        this.settings.primaryDeviceId = realSpeaker;
      }

      await this.setupAudioGraph();
      this.startMicMeterLoop();

      // Auto-heal browser system loopback audio only when not using native WASAPI replay engine
      if (navigator.mediaDevices && !this.deviceChangeHandlerBound && !window.soundboardAPI?.replaySaveAudioClip) {
        this.deviceChangeHandlerBound = () => {
          if (!this.isSystemAudioHealthy() && this.ctx && this.clipMixGainNode) {
            console.log('[Prism Audio Engine] Audio devices changed and system loopback is unhealthy — re-attaching...');
            this.attachSystemSoundCapture(this.ctx, 0.85).catch(console.warn);
          }
        };
        navigator.mediaDevices.addEventListener('devicechange', this.deviceChangeHandlerBound);
      }
    } catch (e) {
      console.warn('AudioEngine init notice:', e);
    }
  }

  public async updateSettings(newSettings: AudioSettings) {
    const prevInput = this.settings.inputDeviceId;
    const prevPrimary = this.settings.primaryDeviceId;
    const prevHearMyself = this.settings.hearMyself;
    const prevMicVol = this.settings.micInputVolume;
    const prevSpkVol = this.settings.masterSpeakerVolume;
    const prevPassThrough = this.settings.isMicPassThroughEnabled;

    this.settings = {
      ...this.settings,
      ...newSettings,
      // Always record both mic and screen audio (100% mic + screen)
      recordSource: 'all',
    };

    const ctx = this.getAudioContext();
    if (ctx.state === 'suspended') {
      await ctx.resume().catch(console.warn);
    }

    // Set physical headphone sink on ctx (never set invalid 'communications' or 'default')
    if (this.settings.primaryDeviceId && this.settings.primaryDeviceId !== 'default' && this.settings.primaryDeviceId !== 'communications' && 'setSinkId' in ctx) {
      (ctx as any).setSinkId(this.settings.primaryDeviceId).catch(console.warn);
    }

    // 1. Live Voice Input Volume or Mic Pass-Through Toggle
    if (prevMicVol !== this.settings.micInputVolume || prevPassThrough !== this.settings.isMicPassThroughEnabled) {
      this.setMicInputVolume(this.settings.micInputVolume ?? 100);
    }

    // 2. Live Hear Myself Toggle
    if (this.monitorGainNode && (prevHearMyself !== this.settings.hearMyself || prevMicVol !== this.settings.micInputVolume)) {
      const isHearMyself = Boolean(this.settings.hearMyself);
      const vol = Math.max(0, Math.min(2.0, (this.settings.micInputVolume ?? 100) / 100));
      this.monitorGainNode.gain.setValueAtTime(isHearMyself ? vol : 0.0, ctx.currentTime);
    }

    // 3. Live Master Volumes
    if (prevSpkVol !== this.settings.masterSpeakerVolume) {
      this.setMasterSpeakerVolume(this.settings.masterSpeakerVolume ?? 100);
      this.setMasterMicVolume(this.settings.masterMicVolume ?? 100);
    }

    // 4. Live Voice Changer sync
    this.setVoiceChangerEnabled(Boolean(this.settings.voiceChangerEnabled));
    this.setVoicePitch(this.settings.voicePitchSemitones ?? 0);

    const needsGraphSetup = !this.micStream || (newSettings.inputDeviceId && prevInput !== newSettings.inputDeviceId) || (newSettings.primaryDeviceId && prevPrimary !== newSettings.primaryDeviceId);
    if (needsGraphSetup) {
      await this.ensureDeviceLabelsUnlocked();
      const cableId = await this.findCableInputDeviceId();
      if (cableId) {
        this.settings.secondaryDeviceId = cableId;
      }
      await this.setupAudioGraph();
    } else if (!window.soundboardAPI?.replaySaveAudioClip && !this.isSystemAudioHealthy()) {
      await this.attachSystemSoundCapture(ctx, 0.85);
    }
  }

  // Live Sound Volume Control (Immediate real-time adjustment while playing!)
  public setSoundVolume(soundId: string, volume: number) {
    const playbacks = this.activePlaybacks.get(soundId);
    if (!playbacks || !this.ctx) return;
    const gainVal = Math.max(0, Math.min(2.0, volume / 100));
    playbacks.forEach((p) => {
      try {
        p.soundGainNode.gain.setValueAtTime(gainVal, this.ctx!.currentTime);
      } catch (e) {}
    });
  }

  private applyPlaybackRateAndPitch(
    audioEl: HTMLAudioElement,
    speed: number,
    pitch: number,
    isLiveUpdate = false
  ) {
    const clampedSpeed = Math.max(0.25, Math.min(2.0, Number.isFinite(speed) ? speed : 1.0));
    const clampedPitch = Math.max(-12, Math.min(12, Number.isFinite(pitch) ? pitch : 0));
    const el = audioEl as HTMLAudioElement & {
      preservesPitch?: boolean;
      webkitPreservesPitch?: boolean;
    };
    const nextPreservesPitch = Math.abs(clampedPitch) < 0.01;
    const prevPreservesPitch = el.preservesPitch ?? el.webkitPreservesPitch ?? true;
    const targetRate = nextPreservesPitch
      ? clampedSpeed
      : Math.max(0.25, Math.min(4.0, clampedSpeed * Math.pow(2, clampedPitch / 12)));

    el.preservesPitch = nextPreservesPitch;
    el.webkitPreservesPitch = nextPreservesPitch;
    audioEl.defaultPlaybackRate = targetRate;
    audioEl.playbackRate = targetRate;

    // Chromium's MediaElementAudioSourceNode buffers audio in AudioRendererImpl;
    // when preservesPitch flips while playing, a same-position seek flushes the
    // algorithm immediately so the pitch/speed change is audible right away.
    if (isLiveUpdate && !audioEl.paused && audioEl.readyState >= 2) {
      if (prevPreservesPitch !== nextPreservesPitch) {
        try {
          const t = audioEl.currentTime;
          audioEl.currentTime = t;
        } catch (_) {}
      }
    }
  }

  // Live Sound Speed / Playback Rate Control (Immediate real-time adjustment while playing!)
  public setSoundSpeed(soundId: string, speed: number) {
    const playbacks = this.activePlaybacks.get(soundId);
    if (!playbacks) return;
    const clampedSpeed = Math.max(0.25, Math.min(2.0, speed));
    playbacks.forEach((p) => {
      try {
        p.speed = clampedSpeed;
        if (p.audioEl) {
          this.applyPlaybackRateAndPitch(p.audioEl, p.speed, p.pitch, true);
        }
      } catch (e) {}
    });
  }

  // Live Sound Pitch Control in semitones (-12 to +12)
  public setSoundPitch(soundId: string, pitch: number) {
    const playbacks = this.activePlaybacks.get(soundId);
    if (!playbacks) return;
    const clampedPitch = Math.max(-12, Math.min(12, pitch));
    playbacks.forEach((p) => {
      try {
        p.pitch = clampedPitch;
        if (p.audioEl) {
          this.applyPlaybackRateAndPitch(p.audioEl, p.speed, p.pitch, true);
        }
      } catch (e) {}
    });
  }

  // Live Master Speaker & Mic Projection Sounds Volume Control (Affects SOUNDS ONLY, real-time live adjustment)
  private async createPitchShifter(targetCtx: AudioContext): Promise<PitchShifterHandle> {
    const getParams = () => ({
      enabled: Boolean(this.settings.voiceChangerEnabled),
      semitones: Math.max(-12, Math.min(12, Number(this.settings.voicePitchSemitones ?? 0) || 0)),
    });

    // Primary Path: Real-time AudioWorkletNode (external file first, Blob URL fallback)
    if ('audioWorklet' in targetCtx && typeof targetCtx.audioWorklet?.addModule === 'function') {
      try {
        if (!this.pitchWorkletRegisteredContexts.has(targetCtx)) {
          let loaded = false;
          try {
            await targetCtx.audioWorklet.addModule('./voice-pitch-worklet.js');
            loaded = true;
          } catch (_) {
            const processorCode = `
              class VoicePitchWorkletProcessor extends AudioWorkletProcessor {
                static get parameterDescriptors() {
                  return [
                    { name: 'pitchSemitones', defaultValue: 0, minValue: -12, maxValue: 12, automationRate: 'k-rate' },
                    { name: 'enabled', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' }
                  ];
                }
                constructor() {
                  super();
                  this.bufSize = 8192;
                  this.bufMask = this.bufSize - 1;
                  this.windowSize = 2048;
                  this.minDelay = 8;
                  this.buffers = [new Float32Array(this.bufSize), new Float32Array(this.bufSize)];
                  this.writeIdx = 0;
                  this.phase = 0;
                  this.currentSemitones = 0;
                  this.wetMix = 0;
                }
                readSampleCubic(buf, readPos) {
                  const size = this.bufSize;
                  const mask = this.bufMask;
                  const pos = ((readPos % size) + size) % size;
                  const i1 = Math.floor(pos);
                  const t = pos - i1;
                  const y0 = buf[(i1 - 1 + size) & mask];
                  const y1 = buf[i1 & mask];
                  const y2 = buf[(i1 + 1) & mask];
                  const y3 = buf[(i1 + 2) & mask];
                  const c0 = y1;
                  const c1 = 0.5 * (y2 - y0);
                  const c2 = y0 - 2.5 * y1 + 2.0 * y2 - 0.5 * y3;
                  const c3 = 0.5 * (y3 - y0) + 1.5 * (y1 - y2);
                  return ((c3 * t + c2) * t + c1) * t + c0;
                }
                process(inputs, outputs, parameters) {
                  const input = inputs[0];
                  const output = outputs[0];
                  if (!input || input.length === 0 || !output || output.length === 0) return true;
                  const inChCount = input.length;
                  const outChCount = output.length;
                  const len = input[0].length;
                  const targetEnabled = parameters.enabled[0] >= 0.5;
                  const targetSemitones = parameters.pitchSemitones[0];
                  const activeTarget = targetEnabled && Math.abs(targetSemitones) >= 0.01 ? 1.0 : 0.0;
                  if (activeTarget === 0 && this.wetMix < 0.0005) {
                    this.wetMix = 0;
                    this.currentSemitones = targetSemitones;
                    for (let ch = 0; ch < outChCount; ch++) {
                      output[ch].set(input[ch < inChCount ? ch : 0]);
                    }
                    for (let i = 0; i < len; i++) {
                      this.buffers[0][this.writeIdx] = input[0][i];
                      this.buffers[1][this.writeIdx] = inChCount > 1 ? input[1][i] : input[0][i];
                      this.writeIdx = (this.writeIdx + 1) & this.bufMask;
                    }
                    return true;
                  }
                  const processChannels = Math.min(inChCount, 2);
                  for (let i = 0; i < len; i++) {
                    this.currentSemitones += (targetSemitones - this.currentSemitones) * 0.0025;
                    this.wetMix += (activeTarget - this.wetMix) * 0.004;
                    const pitchRatio = Math.pow(2, this.currentSemitones / 12);
                    const phaseStep = (1.0 - pitchRatio) / this.windowSize;
                    const p1 = this.phase;
                    const p2 = p1 >= 0.5 ? p1 - 0.5 : p1 + 0.5;
                    const d1 = this.minDelay + p1 * this.windowSize;
                    const d2 = this.minDelay + p2 * this.windowSize;
                    const w1 = 0.5 * (1.0 - Math.cos(2.0 * Math.PI * p1));
                    const w2 = 1.0 - w1;
                    for (let ch = 0; ch < processChannels; ch++) {
                      const dry = input[ch][i];
                      const buf = this.buffers[ch];
                      buf[this.writeIdx] = dry;
                      const s1 = this.readSampleCubic(buf, this.writeIdx - d1);
                      const s2 = this.readSampleCubic(buf, this.writeIdx - d2);
                      output[ch][i] = dry * (1.0 - this.wetMix) + (s1 * w1 + s2 * w2) * this.wetMix;
                    }
                    if (processChannels === 1 && outChCount >= 2) output[1][i] = output[0][i];
                    this.writeIdx = (this.writeIdx + 1) & this.bufMask;
                    let nextPhase = this.phase + phaseStep;
                    if (nextPhase >= 1.0) nextPhase -= Math.floor(nextPhase);
                    else if (nextPhase < 0.0) nextPhase += Math.ceil(-nextPhase);
                    this.phase = nextPhase;
                  }
                  return true;
                }
              }
              registerProcessor('voice-pitch-worklet', VoicePitchWorkletProcessor);
            `;
            const blob = new Blob([processorCode], { type: 'application/javascript' });
            const url = URL.createObjectURL(blob);
            try {
              await targetCtx.audioWorklet.addModule(url);
              loaded = true;
            } finally {
              URL.revokeObjectURL(url);
            }
          }
          if (loaded) {
            this.pitchWorkletRegisteredContexts.add(targetCtx);
          }
        }

        const node = new AudioWorkletNode(targetCtx, 'voice-pitch-worklet', {
          numberOfInputs: 1,
          numberOfOutputs: 1,
          outputChannelCount: [2],
        });

        const setParams = (enabled: boolean, semitones: number) => {
          try {
            const pVal = Math.max(-12, Math.min(12, semitones));
            node.parameters.get('enabled')?.setValueAtTime(enabled ? 1 : 0, targetCtx.currentTime);
            node.parameters.get('pitchSemitones')?.setValueAtTime(pVal, targetCtx.currentTime);
          } catch (_) {}
        };

        const initial = getParams();
        setParams(initial.enabled, initial.semitones);

        return {
          input: node,
          output: node,
          setParams,
          dispose: () => {
            try {
              node.disconnect();
            } catch (_) {}
          },
        };
      } catch (err) {
        console.warn('[Prism Audio Engine] AudioWorklet pitch shifter failed, using ScriptProcessor fallback:', err);
      }
    }

    // Guaranteed Fallback: ScriptProcessorNode (same dual-tap cubic Hann granular shifter)
    const proc = targetCtx.createScriptProcessor(1024, 1, 2);
    const bufSize = 8192;
    const bufMask = bufSize - 1;
    const windowSize = 2048;
    const minDelay = 8;
    const buf = new Float32Array(bufSize);
    let writeIdx = 0;
    let phase = 0;
    let currentSemitones = getParams().semitones;
    let wetMix = getParams().enabled && Math.abs(currentSemitones) >= 0.01 ? 1.0 : 0.0;
    let targetEnabled = getParams().enabled;
    let targetSemitones = getParams().semitones;

    const readCubic = (readPos: number) => {
      const pos = ((readPos % bufSize) + bufSize) % bufSize;
      const i1 = Math.floor(pos);
      const t = pos - i1;
      const y0 = buf[(i1 - 1 + bufSize) & bufMask];
      const y1 = buf[i1 & bufMask];
      const y2 = buf[(i1 + 1) & bufMask];
      const y3 = buf[(i1 + 2) & bufMask];
      const c0 = y1;
      const c1 = 0.5 * (y2 - y0);
      const c2 = y0 - 2.5 * y1 + 2.0 * y2 - 0.5 * y3;
      const c3 = 0.5 * (y3 - y0) + 1.5 * (y1 - y2);
      return ((c3 * t + c2) * t + c1) * t + c0;
    };

    proc.onaudioprocess = (ev) => {
      const input = ev.inputBuffer.getChannelData(0);
      const outL = ev.outputBuffer.getChannelData(0);
      const outR = ev.outputBuffer.numberOfChannels > 1 ? ev.outputBuffer.getChannelData(1) : null;
      const len = input.length;
      const activeTarget = targetEnabled && Math.abs(targetSemitones) >= 0.01 ? 1.0 : 0.0;

      if (activeTarget === 0 && wetMix < 0.0005) {
        wetMix = 0;
        currentSemitones = targetSemitones;
        outL.set(input);
        if (outR) outR.set(input);
        for (let i = 0; i < len; i++) {
          buf[writeIdx] = input[i];
          writeIdx = (writeIdx + 1) & bufMask;
        }
        return;
      }

      for (let i = 0; i < len; i++) {
        currentSemitones += (targetSemitones - currentSemitones) * 0.0025;
        wetMix += (activeTarget - wetMix) * 0.004;

        const pitchRatio = Math.pow(2, currentSemitones / 12);
        const phaseStep = (1.0 - pitchRatio) / windowSize;
        const p1 = phase;
        const p2 = p1 >= 0.5 ? p1 - 0.5 : p1 + 0.5;
        const d1 = minDelay + p1 * windowSize;
        const d2 = minDelay + p2 * windowSize;
        const w1 = 0.5 * (1.0 - Math.cos(2.0 * Math.PI * p1));
        const w2 = 1.0 - w1;

        const dry = input[i];
        buf[writeIdx] = dry;
        const s1 = readCubic(writeIdx - d1);
        const s2 = readCubic(writeIdx - d2);
        const sample = dry * (1.0 - wetMix) + (s1 * w1 + s2 * w2) * wetMix;
        outL[i] = sample;
        if (outR) outR[i] = sample;

        writeIdx = (writeIdx + 1) & bufMask;
        let nextPhase = phase + phaseStep;
        if (nextPhase >= 1.0) nextPhase -= Math.floor(nextPhase);
        else if (nextPhase < 0.0) nextPhase += Math.ceil(-nextPhase);
        phase = nextPhase;
      }
    };

    return {
      input: proc,
      output: proc,
      setParams: (enabled: boolean, semitones: number) => {
        targetEnabled = enabled;
        targetSemitones = Math.max(-12, Math.min(12, semitones));
      },
      dispose: () => {
        try {
          proc.onaudioprocess = null;
          proc.disconnect();
        } catch (_) {}
      },
    };
  }

  private async ensurePitchShiftersAttached() {
    if (this.pitchAttachPromise) return this.pitchAttachPromise;
    this.pitchAttachPromise = (async () => {
      try {
        if (this.ctx && this.micMasterGain && this.monitorGainNode && !this.monitorPitchShifter) {
          try {
            this.micMasterGain.disconnect(this.monitorGainNode);
          } catch (_) {}
          this.monitorPitchShifter = await this.createPitchShifter(this.ctx);
          this.micMasterGain.connect(this.monitorPitchShifter.input);
          this.monitorPitchShifter.output.connect(this.monitorGainNode);
        }
        if (this.cableCtx && this.cableVoiceSourceNode && this.cableVoiceGainNode && !this.cablePitchShifter) {
          try {
            this.cableVoiceSourceNode.disconnect(this.cableVoiceGainNode);
          } catch (_) {}
          this.cablePitchShifter = await this.createPitchShifter(this.cableCtx);
          this.cableVoiceSourceNode.connect(this.cablePitchShifter.input);
          this.cablePitchShifter.output.connect(this.cableVoiceGainNode);
        }
      } catch (err) {
        console.warn('[Prism Audio Engine] ensurePitchShiftersAttached error:', err);
      }
    })().finally(() => {
      this.pitchAttachPromise = null;
    });
    return this.pitchAttachPromise;
  }

  public setVoiceChangerEnabled(enabled: boolean) {
    this.settings.voiceChangerEnabled = enabled;
    const pitch = Math.max(-12, Math.min(12, this.settings.voicePitchSemitones ?? 0));
    this.cablePitchShifter?.setParams(enabled, pitch);
    this.monitorPitchShifter?.setParams(enabled, pitch);
    if (enabled && this.micStream && (!this.cablePitchShifter || !this.monitorPitchShifter)) {
      this.ensurePitchShiftersAttached();
    }
  }

  public setVoicePitch(semitones: number) {
    const clamped = Math.max(-12, Math.min(12, Math.round(semitones * 2) / 2));
    this.settings.voicePitchSemitones = clamped;
    const enabled = Boolean(this.settings.voiceChangerEnabled);
    this.cablePitchShifter?.setParams(enabled, clamped);
    this.monitorPitchShifter?.setParams(enabled, clamped);
    if (enabled && this.micStream && (!this.cablePitchShifter || !this.monitorPitchShifter)) {
      this.ensurePitchShiftersAttached();
    }
  }

  public setMasterSpeakerVolume(volume: number) {
    this.settings.masterSpeakerVolume = volume;
    this.settings.masterMicVolume = volume;
    if (!this.ctx) return;
    const targetGain = Math.max(0, Math.min(2.0, volume / 100));
    if (this.soundsMasterGainNode) {
      try {
        this.soundsMasterGainNode.gain.setValueAtTime(targetGain, this.ctx.currentTime);
      } catch (e) {}
    }
    this.activePlaybacks.forEach((playbacks) => {
      playbacks.forEach((p) => {
        try {
          p.toHeadphonesGain.gain.setValueAtTime(targetGain, this.ctx!.currentTime);
          p.toCableGain.gain.setValueAtTime(targetGain, this.ctx!.currentTime);
        } catch (e) {}
      });
    });
  }

  // Live Master Virtual Mic Volume Control
  public setMasterMicVolume(volume: number) {
    this.settings.masterMicVolume = volume;
    if (!this.ctx) return;
    const targetGain = Math.max(0, Math.min(2.0, volume / 100));
    this.activePlaybacks.forEach((playbacks) => {
      playbacks.forEach((p) => {
        try {
          p.toCableGain.gain.setValueAtTime(targetGain, this.ctx!.currentTime);
        } catch (e) {}
      });
    });
  }

  // Live Physical Voice Volume (scales both virtual projection & "Hear Myself" headphone monitor in real-time)
  public setMicInputVolume(volume: number) {
    this.settings.micInputVolume = volume;
    if (!this.ctx) return;
    const vol = Math.max(0, Math.min(2.0, volume / 100));

    // A) Voice into Virtual Cable (Discord/Games — single direct path via cableCtx)
    const shouldVoicePass =
      this.settings.isMicPassThroughEnabled !== false &&
      !this.isLoopbackPrevented &&
      !this.isVoiceMutedBySound;
    if (this.cableVoiceGainNode && this.cableCtx) {
      const targetCableVol = shouldVoicePass ? vol : 0.0;
      this.cableVoiceGainNode.gain.setValueAtTime(targetCableVol, this.cableCtx.currentTime);
      this.lastCableVoiceTarget = targetCableVol;
    }

    // B) Headphone Monitor (Hear Myself -> ONLY audible when hearMyself is ON!)
    if (this.monitorGainNode) {
      const isHearMyself = Boolean(this.settings.hearMyself);
      this.monitorGainNode.gain.setValueAtTime(isHearMyself ? vol : 0.0, this.ctx.currentTime);
    }

    // C) Master Gain stays at unity so VU Analyser always measures accurate microphone levels
    if (this.micMasterGain) {
      this.micMasterGain.gain.setValueAtTime(1.0, this.ctx.currentTime);
    }
  }

  public setupAudioGraph(): Promise<void> {
    if (this.graphSetupPromise) {
      this.graphSetupQueued = true;
      return this.graphSetupPromise;
    }
    this.graphSetupPromise = (async () => {
      do {
        this.graphSetupQueued = false;
        await this.setupAudioGraphInternal();
      } while (this.graphSetupQueued);
    })().finally(() => {
      this.graphSetupPromise = null;
    });
    return this.graphSetupPromise;
  }

  private async setupAudioGraphInternal() {
    try {
      const ctx = this.getAudioContext();
      if (ctx.state === 'suspended') {
        await ctx.resume().catch(console.warn);
      }

      // Clean up any stray DOM audio elements
      try {
        document.querySelectorAll('audio').forEach((el) => {
          if (el.srcObject) {
            el.pause();
            el.srcObject = null;
            el.remove();
          }
        });
      } catch (e) {}

      // 1. Force real hardware device labels to be unlocked first
      const devs = await this.ensureDeviceLabelsUnlocked();

      // 2. Setup Headphone Sink on ctx (Your physical speakers/headphones)
      const realSpeakerId = await this.findPhysicalSpeakerId();
      let targetSpeakerId = this.settings.primaryDeviceId;
      const curSpeaker = devs.find((d) => d.deviceId === targetSpeakerId && d.kind === 'audiooutput');
      if (
        !targetSpeakerId ||
        targetSpeakerId === 'default' ||
        targetSpeakerId === 'communications' ||
        !curSpeaker ||
        curSpeaker.label.toLowerCase().includes('cable') ||
        curSpeaker.label.toLowerCase().includes('voicemod')
      ) {
        if (realSpeakerId && realSpeakerId !== 'default') {
          targetSpeakerId = realSpeakerId;
          this.settings.primaryDeviceId = realSpeakerId;
        }
      }

      if (targetSpeakerId && targetSpeakerId !== 'default' && targetSpeakerId !== 'communications' && 'setSinkId' in ctx) {
        (ctx as any).setSinkId(targetSpeakerId).catch(console.warn);
      }

      // 3. Setup Unified Virtual Cable Mix Destination in Primary Context (Voice + Soundboard clips)
      if (!this.cableMixDestination) {
        this.cableMixDestination = ctx.createMediaStreamDestination();
      }

      // 4. Setup Dedicated Virtual Cable AudioContext (Guaranteed hardware sink lock to CABLE Input, NEVER default headphones!)
      let cableDeviceId = await this.findCableInputDeviceId();
      if (cableDeviceId) {
        this.settings.secondaryDeviceId = cableDeviceId;

        if (!this.cableCtx) {
          const AudioCtxClass = window.AudioContext || (window as any).webkitAudioContext;
          this.cableCtx = new AudioCtxClass({ latencyHint: 'interactive' });
        }

        if (this.cableCtx.state === 'suspended') {
          await this.cableCtx.resume().catch(console.warn);
        }

        if ('setSinkId' in this.cableCtx) {
          try {
            await (this.cableCtx as any).setSinkId(cableDeviceId);
          } catch (e) {
            console.warn('[Prism Audio Engine] cableCtx setSinkId error:', e);
          }
        }

        // STRICT SINK VERIFICATION:
        // Only pipe audio if cableCtx.sinkId is actively locked to cableDeviceId.
        // This guarantees that audio NEVER plays out of headphones!
        const activeSink = (this.cableCtx as any).sinkId;
        if (activeSink === cableDeviceId) {
          if (!this.cableSoundSourceNode && this.cableMixDestination) {
            this.cableSoundSourceNode = this.cableCtx.createMediaStreamSource(this.cableMixDestination.stream);
            this.cableSoundGainNode = this.cableCtx.createGain();
            this.cableSoundGainNode.gain.setValueAtTime(1.0, this.cableCtx.currentTime);
            this.cableSoundSourceNode.connect(this.cableSoundGainNode);
            this.cableSoundGainNode.connect(this.cableCtx.destination);
          }
          console.log('[Prism Audio Engine] Dedicated Virtual Cable context connected directly to CABLE Input:', cableDeviceId);
        } else {
          console.warn('[Prism Audio Engine] cableCtx sink mismatch. Suspending to prevent headphone bleed:', activeSink);
          if (this.cableCtx.state === 'running') {
            await this.cableCtx.suspend().catch(console.warn);
          }
        }
      } else {
        console.warn('[Prism Audio Engine] Virtual CABLE Input not detected. Virtual cable context suspended.');
        if (this.cableCtx && this.cableCtx.state === 'running') {
          await this.cableCtx.suspend().catch(console.warn);
        }
      }

      // 5. Setup Master Voice Nodes & Real-time Noise Gate
      if (!this.noiseGateGainNode) {
        this.noiseGateGainNode = ctx.createGain();
      }
      this.noiseGateGainNode.gain.setValueAtTime(1.0, ctx.currentTime);

      if (!this.micMasterGain) {
        this.micMasterGain = ctx.createGain();
      }
      this.micMasterGain.gain.setValueAtTime(1.0, ctx.currentTime);

      if (!this.rawMicAnalyserNode) {
        this.rawMicAnalyserNode = ctx.createAnalyser();
        this.rawMicAnalyserNode.fftSize = 128;
        this.rawMicAnalyserNode.smoothingTimeConstant = 0.2;
      }

      if (!this.postGateAnalyserNode) {
        this.postGateAnalyserNode = ctx.createAnalyser();
        this.postGateAnalyserNode.fftSize = 128;
        this.postGateAnalyserNode.smoothingTimeConstant = 0.3;
      }

      // Monitor Gain Node (Physical Voice to Headphones -> Audible ONLY when Hear Myself is ON!)
      if (!this.monitorGainNode) {
        this.monitorGainNode = ctx.createGain();
        this.monitorGainNode.connect(ctx.destination);
      }
      const isHearMyself = Boolean(this.settings.hearMyself);
      const monitorVol = Math.max(0, Math.min(2.0, (this.settings.micInputVolume ?? 100) / 100));
      this.monitorGainNode.gain.setValueAtTime(isHearMyself ? monitorVol : 0.0, ctx.currentTime);

      // 6. Acquire Physical Hardware Microphone Stream (Strictly real hardware, never virtual CABLE Output)
      if (this.micStream) {
        this.micStream.getTracks().forEach((t) => t.stop());
        this.micStream = null;
      }
      if (this.micSourceNode) {
        try {
          this.micSourceNode.disconnect();
        } catch (e) {}
        this.micSourceNode = null;
      }

      let targetMicId = this.settings.inputDeviceId;
      const realHardwareMicId = await this.findRealPhysicalMicId();
      const curMicDev = devs.find((d) => d.deviceId === targetMicId && d.kind === 'audioinput');

      // If targetMicId is invalid, stale, 'default', or points to a virtual cable, force use of real hardware mic
      if (
        !targetMicId ||
        targetMicId === 'default' ||
        targetMicId === 'communications' ||
        !curMicDev ||
        curMicDev.label.toLowerCase().includes('cable') ||
        curMicDev.label.toLowerCase().includes('voicemod') ||
        curMicDev.label.toLowerCase().includes('stereo mix')
      ) {
        if (realHardwareMicId) {
          targetMicId = realHardwareMicId;
          this.settings.inputDeviceId = realHardwareMicId;
        }
      }

      let stream: MediaStream | null = null;
      if (targetMicId && targetMicId !== 'default' && targetMicId !== 'communications') {
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            audio: {
              deviceId: { exact: targetMicId },
              echoCancellation: false,
              noiseSuppression: false,
              autoGainControl: false,
              channelCount: 2,
              sampleRate: 48000,
            },
            video: false,
          });
        } catch (err) {
          console.warn('[Prism Audio Engine] Could not acquire exact mic, falling back to real hardware mic:', err);
        }
      }

      if (!stream && realHardwareMicId) {
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            audio: {
              deviceId: { exact: realHardwareMicId },
              echoCancellation: false,
              noiseSuppression: false,
              autoGainControl: false,
              channelCount: 2,
              sampleRate: 48000,
            },
            video: false,
          });
        } catch (err) {}
      }

      if (!stream) {
        console.warn('[Prism Audio Engine] No physical mic stream acquired. Screen-only clipping remains active.');
        await this.rebuildClipBuffer(ctx);
        return;
      }

      this.micStream = stream;

      // Anti-Loop Protection
      const tracks = stream.getAudioTracks();
      const trackLabel = (tracks[0]?.label || '').toLowerCase();
      if (
        trackLabel.includes('cable') ||
        trackLabel.includes('vb-audio') ||
        trackLabel.includes('voicemod') ||
        trackLabel.includes('stereo mix')
      ) {
        console.warn('[Prism Audio Engine] Anti-loop: Physical mic is a virtual device. Voice-to-cable link muted.');
        this.isLoopbackPrevented = true;
      } else {
        this.isLoopbackPrevented = false;
      }

      // 7. Connect Physical Mic into Web Audio Graph
      this.micSourceNode = ctx.createMediaStreamSource(this.micStream);

      // Raw mic level connects to Raw Analyser (measures raw mic dB for Noise Gate calibration & Live Signal)
      if (this.rawMicAnalyserNode) {
        this.micSourceNode.connect(this.rawMicAnalyserNode);
      }

      // Mic routes through Noise Gate Gain Node into micMasterGain
      if (this.noiseGateGainNode) {
        this.micSourceNode.connect(this.noiseGateGainNode);
        this.noiseGateGainNode.connect(this.micMasterGain);
      } else {
        this.micSourceNode.connect(this.micMasterGain);
      }

      // Post-Gate Analyser: measures gated audio so visualizer and mic level cut when noise gate closes!
      if (this.postGateAnalyserNode) {
        this.micMasterGain.connect(this.postGateAnalyserNode);
      }

      // Mic Master Gain routes to:
      // a) Headphone Monitor (Hear Myself -> ONLY audible when hearMyself is ON!)
      if (this.monitorPitchShifter) {
        this.monitorPitchShifter.dispose();
        this.monitorPitchShifter = null;
      }
      this.monitorPitchShifter = await this.createPitchShifter(ctx);
      this.micMasterGain.connect(this.monitorPitchShifter.input);
      this.monitorPitchShifter.output.connect(this.monitorGainNode);

      // b) Continuous Rolling Buffer for Clipping the Last 3s/5s/10s etc. (Zero Soundboard Bleed)
      await this.rebuildClipBuffer(ctx);

      // 8. Connect Physical Mic DIRECTLY into Dedicated CABLE Input AudioContext (single low-latency path — no duplicate voice via cableMixDestination)
      if (this.cableCtx && (this.cableCtx as any).sinkId === cableDeviceId) {
        if (this.cableVoiceSourceNode) {
          try {
            this.cableVoiceSourceNode.disconnect();
          } catch (e) {}
          this.cableVoiceSourceNode = null;
        }
        if (this.cablePitchShifter) {
          this.cablePitchShifter.dispose();
          this.cablePitchShifter = null;
        }
        if (this.cableVoiceGainNode) {
          try {
            this.cableVoiceGainNode.disconnect();
          } catch (e) {}
          this.cableVoiceGainNode = null;
        }
        try {
          this.cableVoiceSourceNode = this.cableCtx.createMediaStreamSource(this.micStream);
          this.cableVoiceGainNode = this.cableCtx.createGain();
          const shouldPass =
            this.settings.isMicPassThroughEnabled !== false &&
            !this.isLoopbackPrevented &&
            !this.isVoiceMutedBySound;
          const vol = Math.max(0, Math.min(2.0, (this.settings.micInputVolume ?? 100) / 100));
          const initialCableVol = shouldPass ? vol : 0.0;
          this.cableVoiceGainNode.gain.setValueAtTime(initialCableVol, this.cableCtx.currentTime);
          this.lastCableVoiceTarget = initialCableVol;

          this.cablePitchShifter = await this.createPitchShifter(this.cableCtx);
          this.cableVoiceSourceNode.connect(this.cablePitchShifter.input);
          this.cablePitchShifter.output.connect(this.cableVoiceGainNode);
          this.cableVoiceGainNode.connect(this.cableCtx.destination);
          console.log('[Prism Audio Engine] Physical Mic voice piped directly to CABLE Input hardware sink!');
        } catch (e) {
          console.warn('[Prism Audio Engine] Error connecting mic directly to cableCtx:', e);
        }
      }

      this.startMicMeterLoop();
      console.log('[Prism Audio Engine] Physical Mic linked to hardware:', trackLabel || 'Microphone');
    } catch (err) {
      console.error('[Prism Audio Engine] Setup Error:', err);
    }
  }

  private startMicMeterLoop() {
    if (this.micMeterLoopActive) return;
    this.micMeterLoopActive = true;

    const rawData = new Uint8Array(64);
    const postData = new Uint8Array(64);

    const scheduleNext = () => {
      // When window is hidden, noise gate is off, and no UI listeners are subscribed,
      // avoid burning 60-144Hz animation frames in the background.
      if (document.hidden && !this.settings.isNoiseGateEnabled && this.onMicLevelListeners.size === 0) {
        setTimeout(checkLevel, 250);
      } else {
        requestAnimationFrame(checkLevel);
      }
    };

    const checkLevel = () => {
      // 1. Measure RAW physical microphone signal (dB) for Noise Gate threshold comparison
      if (this.rawMicAnalyserNode) {
        this.rawMicAnalyserNode.getByteTimeDomainData(rawData);
        let sumSquares = 0;
        for (let i = 0; i < rawData.length; i++) {
          const norm = (rawData[i] - 128) / 128;
          sumSquares += norm * norm;
        }
        const rms = Math.sqrt(sumSquares / rawData.length);
        const currentDb = rms > 0.00001 ? 20 * Math.log10(rms) : -100;
        this.currentRawDb = Math.max(-100, Math.min(0, currentDb));

        // Process Real-time Noise Gate (only schedule Web Audio transitions when target changes)
        if (this.ctx) {
          const shouldPass =
            this.settings.isMicPassThroughEnabled !== false &&
            !this.isLoopbackPrevented &&
            !this.isVoiceMutedBySound;
          const baseVol = Math.max(0, Math.min(2.0, (this.settings.micInputVolume ?? 100) / 100));

          if (this.settings.isNoiseGateEnabled) {
            const threshold = this.settings.noiseGateThreshold ?? -39;
            const gateOpen = currentDb >= threshold;
            this.isGateOpen = gateOpen;

            // Fast attack 15ms, smooth natural release decay 180ms
            const targetGain = gateOpen ? 1.0 : 0.0;
            const timeConstant = gateOpen ? 0.015 : 0.18;
            if (this.noiseGateGainNode && this.lastGateTarget !== targetGain) {
              this.noiseGateGainNode.gain.setTargetAtTime(targetGain, this.ctx.currentTime, timeConstant);
              this.lastGateTarget = targetGain;
            }

            if (this.cableVoiceGainNode && this.cableCtx) {
              const targetVol = shouldPass ? (gateOpen ? baseVol : 0.0) : 0.0;
              if (this.lastCableVoiceTarget !== targetVol) {
                this.cableVoiceGainNode.gain.setTargetAtTime(targetVol, this.cableCtx.currentTime, timeConstant);
                this.lastCableVoiceTarget = targetVol;
              }
            }
          } else {
            this.isGateOpen = true;
            if (this.noiseGateGainNode && this.lastGateTarget !== 1.0) {
              this.noiseGateGainNode.gain.setTargetAtTime(1.0, this.ctx.currentTime, 0.01);
              this.lastGateTarget = 1.0;
            }
            if (this.cableVoiceGainNode && this.cableCtx) {
              const targetVol = shouldPass ? baseVol : 0.0;
              if (this.lastCableVoiceTarget !== targetVol) {
                this.cableVoiceGainNode.gain.setTargetAtTime(targetVol, this.cableCtx.currentTime, 0.01);
                this.lastCableVoiceTarget = targetVol;
              }
            }
          }
        }
      }

      // 2. Measure POST-GATE audio: if Noise Gate is active and closed, mic level is 0!
      if (this.postGateAnalyserNode && (this.onMicLevelListeners.size > 0 || !document.hidden)) {
        this.postGateAnalyserNode.getByteTimeDomainData(postData);
        let sumSquares = 0;
        for (let i = 0; i < postData.length; i++) {
          const norm = (postData[i] - 128) / 128;
          sumSquares += norm * norm;
        }
        const rms = Math.sqrt(sumSquares / postData.length);
        const level = Math.min(100, Math.round(Math.pow(rms, 0.6) * 160));
        this.currentMicLevel = level;

        if (this.onMicLevelListeners.size > 0) {
          this.onMicLevelListeners.forEach((fn) => fn(level));
        }
      }

      scheduleNext();
    };

    scheduleNext();
  }

  public getRawMicDb(): number {
    return this.currentRawDb;
  }

  public getIsGateOpen(): boolean {
    return this.isGateOpen;
  }

  public setNoiseGateEnabled(enabled: boolean) {
    this.settings.isNoiseGateEnabled = enabled;
  }

  public setNoiseGateThreshold(thresholdDb: number) {
    this.settings.noiseGateThreshold = thresholdDb;
  }

  public onMicLevel(listener: (level: number) => void) {
    this.onMicLevelListeners.add(listener);
    return () => this.onMicLevelListeners.delete(listener);
  }

  public getMicLevel(): number {
    return this.currentMicLevel;
  }

  // Real-time frequency spectrum data from POST-GATE microphone (cuts voice when noise gate closes!)
  public getMicFrequencyData(outputArray: any): void {
    if (this.postGateAnalyserNode) {
      this.postGateAnalyserNode.getByteFrequencyData(outputArray);
    } else if (this.rawMicAnalyserNode) {
      this.rawMicAnalyserNode.getByteFrequencyData(outputArray);
    }
  }

  // Real-time waveform oscilloscope data from POST-GATE microphone
  public getMicWaveformData(outputArray: any): void {
    if (this.postGateAnalyserNode) {
      this.postGateAnalyserNode.getByteTimeDomainData(outputArray);
    } else if (this.rawMicAnalyserNode) {
      this.rawMicAnalyserNode.getByteTimeDomainData(outputArray);
    }
  }

  public subscribe(listener: () => void) {
    this.onStateChangeListeners.add(listener);
    return () => this.onStateChangeListeners.delete(listener);
  }

  private notify() {
    this.onStateChangeListeners.forEach((l) => l());
  }

  public isPlaying(soundId: string): boolean {
    const list = this.activePlaybacks.get(soundId);
    if (!list || list.length === 0) return false;
    return list.some((p) => !p.isPaused && p.audioEl && !p.audioEl.ended);
  }

  public getActiveSoundIds(): string[] {
    const ids: string[] = [];
    this.activePlaybacks.forEach((list, id) => {
      // Return sounds that are currently playing OR paused (not stopped)
      const isStillLoaded = list.some((p) => p.audioEl && !p.audioEl.ended && p.audioEl.src !== '');
      if (isStillLoaded) {
        ids.push(id);
      }
    });
    return ids;
  }

  public getPausedSoundIds(): string[] {
    const ids: string[] = [];
    this.activePlaybacks.forEach((list, id) => {
      if (list && list.length > 0 && list.every((p) => p.isPaused || (p.audioEl && p.audioEl.paused))) {
        ids.push(id);
      }
    });
    return ids;
  }

  private disposePlayback(p: ActivePlayback) {
    try {
      p.audioEl.pause();
      p.audioEl.currentTime = 0;
      p.audioEl.src = '';
      p.audioEl.load();
    } catch (e) {}
    try {
      p.sourceNode.disconnect();
    } catch (e) {}
    try {
      p.soundGainNode.disconnect();
    } catch (e) {}
    try {
      p.toHeadphonesGain.disconnect();
    } catch (e) {}
    try {
      p.toCableGain.disconnect();
    } catch (e) {}
  }

  public stopAll() {
    this.activePlaybacks.forEach((playbacks) => {
      playbacks.forEach((p) => {
        this.disposePlayback(p);
      });
    });
    this.activePlaybacks.clear();

    // Also stop any other audio elements across the document
    try {
      document.querySelectorAll('audio').forEach((el) => {
        try {
          el.pause();
          el.currentTime = 0;
        } catch (e) {}
      });
    } catch (e) {}

    this.checkVoiceMuteState();
    this.notify();
  }

  public getPlaybackProgress(soundId: string): number {
    const list = this.activePlaybacks.get(soundId);
    if (!list || list.length === 0) return 0;
    // For overlapping instances, use the latest active instance
    const p = list[list.length - 1];
    if (!p.audioEl) return 0;
    const duration = p.audioEl.duration;
    if (!duration || duration <= 0) return 0;

    const start = p.trimStart && p.trimStart > 0 ? p.trimStart : 0;
    const end = p.trimEnd && p.trimEnd > start ? Math.min(p.trimEnd, duration) : duration;
    const span = end - start;
    if (span <= 0) return 0;

    const cur = Math.max(start, Math.min(end, p.audioEl.currentTime));
    return Math.min(1, Math.max(0, (cur - start) / span));
  }

  public getAllPlaybackProgress(): Record<string, number> {
    const progressMap: Record<string, number> = {};
    this.activePlaybacks.forEach((list, id) => {
      if (list && list.length > 0) {
        // Track the latest active instance for overlapping sounds
        const p = list[list.length - 1];
        if (p && p.audioEl) {
          const el = p.audioEl;
          const duration = el.duration;
          if (duration && duration > 0) {
            const start = p.trimStart && p.trimStart > 0 ? p.trimStart : 0;
            const end = p.trimEnd && p.trimEnd > start ? Math.min(p.trimEnd, duration) : duration;
            const span = end - start;
            if (span > 0) {
              const cur = Math.max(start, Math.min(end, el.currentTime));
              progressMap[id] = Math.min(1, Math.max(0, (cur - start) / span));
            }
          }
        }
      }
    });
    return progressMap;
  }

  public stopSound(soundId: string) {
    const list = this.activePlaybacks.get(soundId);
    if (list) {
      list.forEach((p) => {
        this.disposePlayback(p);
      });
      this.activePlaybacks.delete(soundId);
      this.checkVoiceMuteState();
      this.notify();
    }
  }

  public pauseSound(soundId: string) {
    const list = this.activePlaybacks.get(soundId);
    if (list && list.length > 0) {
      list.forEach((p) => {
        p.isPaused = true;
        try {
          p.audioEl.pause();
        } catch (e) {}
      });
      this.checkVoiceMuteState();
      this.notify();
    }
  }

  public resumeSound(soundId: string) {
    const list = this.activePlaybacks.get(soundId);
    if (list && list.length > 0) {
      list.forEach((p) => {
        p.isPaused = false;
        try {
          p.audioEl.play().catch(console.warn);
        } catch (e) {}
      });
      this.checkVoiceMuteState();
      this.notify();
    }
  }

  public isPaused(soundId: string): boolean {
    const list = this.activePlaybacks.get(soundId);
    if (!list || list.length === 0) return false;
    return !!(list[0].isPaused || (list[0].audioEl && list[0].audioEl.paused));
  }

  public seekSound(soundId: string, progress: number) {
    const list = this.activePlaybacks.get(soundId);
    if (!list || list.length === 0) return;
    const clampedProgress = Math.max(0, Math.min(1, progress));
    list.forEach((p) => {
      if (p.audioEl && p.audioEl.duration && p.audioEl.duration > 0) {
        const start = p.trimStart && p.trimStart > 0 ? p.trimStart : 0;
        const end = p.trimEnd && p.trimEnd > start ? Math.min(p.trimEnd, p.audioEl.duration) : p.audioEl.duration;
        const targetTime = start + (end - start) * clampedProgress;
        try {
          p.audioEl.currentTime = targetTime;
        } catch (e) {}
      }
    });
    this.notify();
  }

  public skipSound(soundId: string, deltaSeconds: number) {
    const list = this.activePlaybacks.get(soundId);
    if (!list || list.length === 0) return;
    list.forEach((p) => {
      if (p.audioEl && p.audioEl.duration && p.audioEl.duration > 0) {
        const start = p.trimStart && p.trimStart > 0 ? p.trimStart : 0;
        const end = p.trimEnd && p.trimEnd > start ? Math.min(p.trimEnd, p.audioEl.duration) : p.audioEl.duration;
        const newTime = Math.max(start, Math.min(end, p.audioEl.currentTime + deltaSeconds));
        try {
          p.audioEl.currentTime = newTime;
        } catch (e) {}
      }
    });
    this.notify();
  }

  public togglePlayPauseSound(soundId: string) {
    if (this.isPaused(soundId)) {
      this.resumeSound(soundId);
    } else {
      this.pauseSound(soundId);
    }
  }

  public triggerSound(sound: SoundItem, allSounds: SoundItem[]) {
    this.getAudioContext();

    const isCurrentlyPlaying = this.isPlaying(sound.id);
    const mode = sound.reproductionMode || 'stop';

    switch (mode) {
      case 'overlap':
        this.startNewPlayback(sound, allSounds);
        break;

      case 'pause':
        if (isCurrentlyPlaying) {
          if (this.isPaused(sound.id)) {
            this.resumeSound(sound.id);
          } else {
            this.pauseSound(sound.id);
          }
        } else {
          this.startNewPlayback(sound, allSounds);
        }
        break;

      case 'stop':
        if (isCurrentlyPlaying) {
          this.stopSound(sound.id);
        } else {
          this.startNewPlayback(sound, allSounds);
        }
        break;

      case 'restart':
        if (isCurrentlyPlaying) {
          const list = this.activePlaybacks.get(sound.id);
          if (list && list.length > 0) {
            try {
              list[0].audioEl.currentTime = sound.trimStart || 0;
              list[0].audioEl.play().catch(console.warn);
            } catch (e) {}
          }
        } else {
          this.startNewPlayback(sound, allSounds);
        }
        break;

      case 'push_loop':
        if (isCurrentlyPlaying) {
          this.stopSound(sound.id);
        } else {
          this.startNewPlayback(sound, allSounds, true);
        }
        break;

      default:
        if (isCurrentlyPlaying) {
          this.stopSound(sound.id);
        } else {
          this.startNewPlayback(sound, allSounds);
        }
    }
  }

  private async startNewPlayback(sound: SoundItem, allSounds: SoundItem[], forceLoop = false) {
    const ctx = this.getAudioContext();
    if (ctx.state === 'suspended') {
      await ctx.resume().catch(console.warn);
    }

    const options = sound.reproductionOptions || {
      stopOtherSounds: false,
      muteOtherSounds: false,
      muteVoice: false,
      loop: false,
    };

    if (options.stopOtherSounds && sound.reproductionMode !== 'overlap') {
      allSounds.forEach((other) => {
        if (other.id !== sound.id) {
          this.stopSound(other.id);
        }
      });
    }

    let audioSrc = sound.audioPath || sound.audioData;
    if (!audioSrc) {
      console.warn('Cannot play sound: No audio data or audio path for', sound.title);
      return;
    }

    if (
      !audioSrc.startsWith('data:') &&
      !audioSrc.startsWith('http://') &&
      !audioSrc.startsWith('https://') &&
      !audioSrc.startsWith('file://')
    ) {
      audioSrc = 'file:///' + audioSrc.replace(/\\/g, '/');
    }

    // 1. Single HTMLAudioElement routed through Web Audio
    const audioEl = new Audio(audioSrc);
    if (audioSrc.startsWith('http://') || audioSrc.startsWith('https://')) {
      audioEl.crossOrigin = 'anonymous';
    }
    const initialSpeed = sound.speed ?? 1.0;
    const initialPitch = sound.pitch ?? 0;
    this.applyPlaybackRateAndPitch(audioEl, initialSpeed, initialPitch);
    audioEl.loop = forceLoop || options.loop || false;

    if (sound.trimStart && sound.trimStart > 0) {
      audioEl.currentTime = sound.trimStart;
    }

    // 2. Web Audio Routing: sourceNode -> soundGainNode -> [toHeadphonesGain & toCableGain]
    const sourceNode = ctx.createMediaElementSource(audioEl);

    // Individual Sound Gain (0% - 200% volume boost)
    const soundGainNode = ctx.createGain();
    const soundVol = Math.max(0, Math.min(2.0, (sound.volume ?? 100) / 100));
    soundGainNode.gain.setValueAtTime(soundVol, ctx.currentTime);

    // Branch A: To Personal Headphones (ctx.destination)
    const toHeadphonesGain = ctx.createGain();
    const soundsVol = Math.max(0, Math.min(2.0, (this.settings.masterSpeakerVolume ?? 100) / 100));
    toHeadphonesGain.gain.setValueAtTime(soundsVol, ctx.currentTime);
    soundGainNode.connect(toHeadphonesGain);
    toHeadphonesGain.connect(ctx.destination);

    // Branch B: To Virtual Cable Output (Piped to Discord/Games via cableMixDestination)
    const toCableGain = ctx.createGain();
    toCableGain.gain.setValueAtTime(soundsVol, ctx.currentTime);
    soundGainNode.connect(toCableGain);
    if (this.cableMixDestination) {
      toCableGain.connect(this.cableMixDestination);
    }

    sourceNode.connect(soundGainNode);

    // Handle trim end
    if (sound.trimEnd && sound.trimEnd > (sound.trimStart || 0)) {
      const checkTrimEnd = () => {
        if (audioEl.currentTime >= (sound.trimEnd || 99999)) {
          if (audioEl.loop) {
            audioEl.currentTime = sound.trimStart || 0;
          } else {
            // Remove/stop only this specific playback instance so overlapping instances continue playing
            audioEl.removeEventListener('timeupdate', checkTrimEnd);
            try {
              audioEl.pause();
              audioEl.currentTime = 0;
            } catch (e) {}
            onEnded();
          }
        }
      };
      audioEl.addEventListener('timeupdate', checkTrimEnd);
    }

    const handleStateChange = () => {
      this.checkVoiceMuteState();
      // Notify only when not triggered directly by internal pause/play to prevent feedback loops
    };

    audioEl.addEventListener('play', handleStateChange);
    audioEl.addEventListener('playing', handleStateChange);
    audioEl.addEventListener('pause', handleStateChange);

    const onEnded = () => {
      this.removePlayback(sound.id, audioEl);
      handleStateChange();
      this.notify();
    };

    audioEl.addEventListener('ended', onEnded);
    audioEl.addEventListener('error', onEnded);

    const playback: ActivePlayback = {
      soundId: sound.id,
      audioEl,
      sourceNode,
      soundGainNode,
      toHeadphonesGain,
      toCableGain,
      startTime: Date.now(),
      trimStart: sound.trimStart || 0,
      trimEnd: sound.trimEnd || 0,
      muteVoice: !!options.muteVoice,
      isPaused: false,
      speed: initialSpeed,
      pitch: initialPitch,
    };

    const existing = this.activePlaybacks.get(sound.id) || [];
    existing.push(playback);
    this.activePlaybacks.set(sound.id, existing);

    audioEl.addEventListener('loadedmetadata', () => {
      this.applyPlaybackRateAndPitch(audioEl, playback.speed, playback.pitch, false);
    });

    // Immediately notify UI that a sound playback was triggered!
    this.notify();

    await audioEl.play().catch((e) => {
      console.warn('Audio playback error:', e);
      onEnded();
    });

    this.applyPlaybackRateAndPitch(audioEl, playback.speed, playback.pitch, false);

    if (options.muteVoice) {
      this.checkVoiceMuteState();
    }

    this.notify();
  }

  private removePlayback(soundId: string, audioEl: HTMLAudioElement) {
    const list = this.activePlaybacks.get(soundId);
    if (!list) return;
    const target = list.find((p) => p.audioEl === audioEl);
    if (target) {
      this.disposePlayback(target);
    }
    const remaining = list.filter((p) => p.audioEl !== audioEl);
    if (remaining.length === 0) {
      this.activePlaybacks.delete(soundId);
    } else {
      this.activePlaybacks.set(soundId, remaining);
    }
  }

  private checkVoiceMuteState() {
    let shouldMuteVoice = false;
    this.activePlaybacks.forEach((playbacks) => {
      playbacks.forEach((p) => {
        if (p.muteVoice) {
          shouldMuteVoice = true;
        }
      });
    });

    this.isVoiceMutedBySound = shouldMuteVoice;

    const shouldPass =
      this.settings.isMicPassThroughEnabled !== false &&
      !this.isLoopbackPrevented &&
      !this.isVoiceMutedBySound;
    const vol = Math.max(0, Math.min(2.0, (this.settings.micInputVolume ?? 100) / 100));

    if (this.cableVoiceGainNode && this.cableCtx) {
      const targetVol = shouldPass ? vol : 0.0;
      this.cableVoiceGainNode.gain.setValueAtTime(targetVol, this.cableCtx.currentTime);
      this.lastCableVoiceTarget = targetVol;
    }
  }

  public cleanup() {
    this.stopAll();
    if (this.systemAudioRetryTimer) {
      clearTimeout(this.systemAudioRetryTimer);
      this.systemAudioRetryTimer = null;
    }
    if (this.deviceChangeHandlerBound && navigator.mediaDevices) {
      try {
        navigator.mediaDevices.removeEventListener('devicechange', this.deviceChangeHandlerBound);
      } catch (e) {}
      this.deviceChangeHandlerBound = null;
    }
    if (this.micStream) {
      this.micStream.getTracks().forEach((t) => t.stop());
      this.micStream = null;
    }
    if (this.systemDesktopStream) {
      this.systemDesktopStream.getTracks().forEach((t) => t.stop());
      this.systemDesktopStream = null;
    }
    if (this.systemDesktopSourceNode) {
      try {
        this.systemDesktopSourceNode.disconnect();
      } catch (e) {}
      this.systemDesktopSourceNode = null;
    }
    if (this.micClipGainNode) {
      try {
        this.micClipGainNode.disconnect();
      } catch (e) {}
      this.micClipGainNode = null;
    }
    if (this.sysClipGainNode) {
      try {
        this.sysClipGainNode.disconnect();
      } catch (e) {}
      this.sysClipGainNode = null;
    }
    if (this.clipWorkletNode) {
      try {
        this.clipWorkletNode.disconnect();
      } catch (e) {}
      this.clipWorkletNode = null;
    }
    if (this.clipWorkletSilentGain) {
      try {
        this.clipWorkletSilentGain.disconnect();
      } catch (e) {}
      this.clipWorkletSilentGain = null;
    }
    if (this.clipProcessorNode) {
      try {
        this.clipProcessorNode.disconnect();
      } catch (e) {}
      this.clipProcessorNode = null;
    }
    if (this.clipProcessorSilentGain) {
      try {
        this.clipProcessorSilentGain.disconnect();
      } catch (e) {}
      this.clipProcessorSilentGain = null;
    }
    if (this.clipMixGainNode) {
      try {
        this.clipMixGainNode.disconnect();
      } catch (e) {}
      this.clipMixGainNode = null;
    }
    this.fallbackRollingBuffer = null;
    if (this.cablePitchShifter) {
      this.cablePitchShifter.dispose();
      this.cablePitchShifter = null;
    }
    if (this.monitorPitchShifter) {
      this.monitorPitchShifter.dispose();
      this.monitorPitchShifter = null;
    }
    if (this.cableVoiceSourceNode) {
      try {
        this.cableVoiceSourceNode.disconnect();
      } catch (e) {}
      this.cableVoiceSourceNode = null;
    }
    if (this.cableVoiceGainNode) {
      try {
        this.cableVoiceGainNode.disconnect();
      } catch (e) {}
      this.cableVoiceGainNode = null;
    }
    if (this.cableSoundSourceNode) {
      try {
        this.cableSoundSourceNode.disconnect();
      } catch (e) {}
      this.cableSoundSourceNode = null;
    }
    if (this.cableSoundGainNode) {
      try {
        this.cableSoundGainNode.disconnect();
      } catch (e) {}
      this.cableSoundGainNode = null;
    }
    if (this.cableCtx && this.cableCtx.state !== 'closed') {
      this.cableCtx.close().catch(console.warn);
      this.cableCtx = null;
    }
    if (this.ctx && this.ctx.state !== 'closed') {
      this.ctx.close().catch(console.warn);
      this.ctx = null;
    }
  }

  private isSystemAudioHealthy(): boolean {
    if (!this.systemDesktopStream || !this.systemDesktopSourceNode) return false;
    const tracks = this.systemDesktopStream.getAudioTracks();
    return tracks.length > 0 && tracks.some((t) => t.readyState === 'live' && t.enabled);
  }

  private rebuildClipBuffer(ctx: AudioContext): Promise<void> {
    if (this.clipSetupPromise) {
      this.clipSetupQueued = true;
      return this.clipSetupPromise;
    }
    this.clipSetupPromise = (async () => {
      do {
        this.clipSetupQueued = false;
        await this.setupRollingClipBuffer(ctx);
      } while (this.clipSetupQueued);
    })().finally(() => {
      this.clipSetupPromise = null;
    });
    return this.clipSetupPromise;
  }

  private async setupRollingClipBuffer(ctx: AudioContext) {
    if (this.micClipGainNode) {
      try {
        this.micClipGainNode.disconnect();
      } catch (e) {}
      this.micClipGainNode = null;
    }
    if (this.sysClipGainNode) {
      try {
        this.sysClipGainNode.disconnect();
      } catch (e) {}
      this.sysClipGainNode = null;
    }
    if (this.clipWorkletNode) {
      try {
        this.clipWorkletNode.disconnect();
      } catch (e) {}
      this.clipWorkletNode = null;
    }
    if (this.clipWorkletSilentGain) {
      try {
        this.clipWorkletSilentGain.disconnect();
      } catch (e) {}
      this.clipWorkletSilentGain = null;
    }
    if (this.clipProcessorNode) {
      try {
        this.clipProcessorNode.disconnect();
      } catch (e) {}
      this.clipProcessorNode = null;
    }
    if (this.clipProcessorSilentGain) {
      try {
        this.clipProcessorSilentGain.disconnect();
      } catch (e) {}
      this.clipProcessorSilentGain = null;
    }

    try {
      this.bufferSampleRate = ctx.sampleRate || 48000;

      // Clip mix gain node: clean separate bus for Physical Mic + Computer system sounds (ALWAYS BOTH)
      if (this.clipMixGainNode) {
        try {
          this.clipMixGainNode.disconnect();
        } catch (e) {}
      }
      this.clipMixGainNode = ctx.createGain();
      this.clipMixGainNode.gain.setValueAtTime(1.0, ctx.currentTime);

      // Always mix BOTH microphone and screen/system audio at balanced studio gain
      const micGainVal = 0.85;
      const sysGainVal = 0.85;

      // 1. Always connect physical microphone stream (Clean direct feed from noise gate or micSourceNode)
      if (this.noiseGateGainNode) {
        try {
          const micClipGain = ctx.createGain();
          micClipGain.gain.setValueAtTime(micGainVal, ctx.currentTime);
          this.noiseGateGainNode.connect(micClipGain);
          micClipGain.connect(this.clipMixGainNode);
          this.micClipGainNode = micClipGain;
        } catch (e) {
          console.warn('[Prism Audio Engine] Mic clip bus connect error:', e);
        }
      } else if (this.micSourceNode) {
        try {
          const micClipGain = ctx.createGain();
          micClipGain.gain.setValueAtTime(micGainVal, ctx.currentTime);
          this.micSourceNode.connect(micClipGain);
          micClipGain.connect(this.clipMixGainNode);
          this.micClipGainNode = micClipGain;
        } catch (e) {
          console.warn('[Prism Audio Engine] Mic clip bus connect error:', e);
        }
      }

      // 2. Computer system sounds:
      // In Electron, native WasapiCapture.exe inside ReplayEngine captures 100% mic + screen audio
      // natively with zero WebRTC desktop/cursor overhead. Only attach browser getDisplayMedia loopback
      // when running outside Electron without the native replay engine.
      if (!window.soundboardAPI?.replaySaveAudioClip) {
        await this.attachSystemSoundCapture(ctx, sysGainVal);
      }

      // 3. AudioWorklet Real-Time Ring Buffer (Runs on real-time audio thread: 0 dropped frames, exact 1.0x native speed)
      let workletInitialized = false;
      if ('audioWorklet' in ctx && typeof ctx.audioWorklet.addModule === 'function') {
        try {
          // Only register the AudioWorklet module ONCE per AudioContext to prevent NotSupportedError on rebuilds!
          if (!this.workletRegisteredContexts.has(ctx)) {
            const workletCode = `
class RollingClipWorkletProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.sampleRate = 48000;
    this.maxSeconds = 65;
    this.numChannels = 2; // Full High-Resolution Stereo
    this.bufferSize = 48000 * 65 * 2; // Interleaved Left and Right samples
    this.buffer = new Float32Array(this.bufferSize);
    this.writeIndex = 0;
    this.totalFramesWritten = 0;

    this.port.onmessage = (event) => {
      const data = event.data;
      if (!data) return;
      if (data.type === 'init') {
        this.sampleRate = data.sampleRate || 48000;
        this.maxSeconds = data.maxSeconds || 65;
        this.numChannels = 2;
        const targetSize = Math.floor(this.sampleRate * this.maxSeconds * 2);
        if (!this.buffer || this.buffer.length !== targetSize) {
          this.bufferSize = targetSize;
          this.buffer = new Float32Array(this.bufferSize);
        }
        this.writeIndex = 0;
        this.totalFramesWritten = 0;
      } else if (data.type === 'get_clip') {
        const seconds = data.seconds || 5;
        const requestedFrames = Math.min(
          Math.floor(seconds * this.sampleRate),
          this.totalFramesWritten,
          Math.floor(this.bufferSize / 2)
        );
        const requestedSamples = requestedFrames * 2;
        const out = new Float32Array(requestedSamples);
        if (this.buffer && requestedSamples > 0) {
          const start = (this.writeIndex - requestedSamples + this.bufferSize) % this.bufferSize;
          const firstPart = Math.min(requestedSamples, this.bufferSize - start);
          out.set(this.buffer.subarray(start, start + firstPart), 0);
          if (firstPart < requestedSamples) {
            out.set(this.buffer.subarray(0, requestedSamples - firstPart), firstPart);
          }
        }
        this.port.postMessage(
          {
            type: 'clip_data',
            requestId: data.requestId,
            samples: out,
            channels: 2,
            sampleRate: this.sampleRate,
            duration: requestedFrames / this.sampleRate,
          },
          [out.buffer]
        );
      }
    };
  }

  process(inputs) {
    const input = inputs[0];
    if (input && input.length > 0 && this.buffer) {
      const ch0 = input[0];
      const ch1 = input.length > 1 ? input[1] : ch0; // If mono input, copy to both channels
      const len = ch0.length;
      const bSize = this.bufferSize;
      const buf = this.buffer;
      let wIdx = this.writeIndex;

      for (let i = 0; i < len; i++) {
        buf[wIdx] = ch0[i];
        buf[wIdx + 1] = ch1[i];
        wIdx += 2;
        if (wIdx >= bSize) wIdx = 0;
      }

      this.writeIndex = wIdx;
      this.totalFramesWritten += len;
    }
    return true;
  }
}
registerProcessor('rolling-clip-worklet', RollingClipWorkletProcessor);
`;
            const blob = new Blob([workletCode], { type: 'application/javascript' });
            const workletUrl = URL.createObjectURL(blob);
            try {
              await ctx.audioWorklet.addModule(workletUrl);
              this.workletRegisteredContexts.add(ctx);
            } finally {
              URL.revokeObjectURL(workletUrl);
            }
          }

          const worklet = new AudioWorkletNode(ctx, 'rolling-clip-worklet', {
            numberOfInputs: 1,
            numberOfOutputs: 1,
            channelCount: 2,
            channelCountMode: 'explicit',
            channelInterpretation: 'speakers',
          });
          worklet.port.postMessage({
            type: 'init',
            sampleRate: this.bufferSampleRate,
            maxSeconds: this.maxRollingSeconds,
          });

          worklet.port.onmessage = (event) => {
            const data = event.data;
            if (data && data.type === 'clip_data' && data.requestId) {
              const handler = this.pendingClipRequests.get(data.requestId);
              if (handler) {
                this.pendingClipRequests.delete(data.requestId);
                handler(data);
              }
            }
          };

          // Connect worklet through a silent 0-gain sink to ctx.destination so Chromium
          // ALWAYS pulls process() on every audio quantum and never suspends/GCs the node!
          const silentSink = ctx.createGain();
          silentSink.gain.setValueAtTime(0, ctx.currentTime);
          this.clipMixGainNode.connect(worklet);
          worklet.connect(silentSink);
          silentSink.connect(ctx.destination);

          this.clipWorkletNode = worklet;
          this.clipWorkletSilentGain = silentSink;
          this.fallbackRollingBuffer = null; // Free main-thread 25MB buffer when worklet is active
          workletInitialized = true;
          console.log('[Prism Audio Engine] AudioWorklet Instant Replay buffer initialized at', this.bufferSampleRate, 'Hz (mic + screen, 0 drops).');
        } catch (workletErr) {
          console.warn('[Prism Audio Engine] AudioWorklet setup failed, using fallback buffer:', workletErr);
        }
      }

      // Fallback processor if AudioWorklet could not be initialized
      if (!workletInitialized) {
        console.warn('[Prism Audio Engine] AudioWorklet not initialized, using stereo ScriptProcessor fallback buffer.');
        const bufferLen = this.bufferSampleRate * this.maxRollingSeconds * 2;
        if (!this.fallbackRollingBuffer || this.fallbackRollingBuffer.length !== bufferLen) {
          this.fallbackRollingBuffer = new Float32Array(bufferLen);
          this.fallbackWriteIndex = 0;
          this.fallbackTotalWritten = 0;
        }
        const proc = ctx.createScriptProcessor(4096, 2, 2);
        proc.onaudioprocess = (e) => {
          if (!this.fallbackRollingBuffer) return;
          const ch0 = e.inputBuffer.getChannelData(0);
          const ch1 = e.inputBuffer.numberOfChannels > 1 ? e.inputBuffer.getChannelData(1) : ch0;
          const len = ch0.length;
          const totalLen = this.fallbackRollingBuffer.length;
          let wIdx = this.fallbackWriteIndex;
          for (let i = 0; i < len; i++) {
            this.fallbackRollingBuffer[wIdx] = ch0[i];
            this.fallbackRollingBuffer[wIdx + 1] = ch1[i];
            wIdx += 2;
            if (wIdx >= totalLen) wIdx = 0;
          }
          this.fallbackWriteIndex = wIdx;
          this.fallbackTotalWritten += len;
        };
        this.clipMixGainNode.connect(proc);
        const muteGain = ctx.createGain();
        muteGain.gain.setValueAtTime(0, ctx.currentTime);
        proc.connect(muteGain);
        muteGain.connect(ctx.destination);
        this.clipProcessorNode = proc;
        this.clipProcessorSilentGain = muteGain;
        console.log('[Prism Audio Engine] Fallback buffer active.');
      }
    } catch (err) {
      console.warn('[Prism Audio Engine] Could not initialize Rolling Clip Buffer:', err);
    }
  }

  private scheduleSystemAudioRetry(ctx: AudioContext, gainValue: number, attempt: number) {
    if (this.systemAudioRetryTimer) {
      clearTimeout(this.systemAudioRetryTimer);
      this.systemAudioRetryTimer = null;
    }
    if (attempt > 6) {
      console.warn('[Prism Audio Engine] System audio loopback retry limit reached.');
      return;
    }
    const delayMs = Math.min(15000, 1500 * attempt);
    console.warn(`[Prism Audio Engine] Scheduling system audio loopback retry #${attempt} in ${delayMs}ms...`);
    this.systemAudioRetryTimer = setTimeout(() => {
      this.systemAudioRetryTimer = null;
      if (this.ctx === ctx && this.clipMixGainNode && !this.isSystemAudioHealthy()) {
        this.attachSystemSoundCapture(ctx, gainValue, attempt).catch(console.warn);
      }
    }, delayMs);
  }

  private connectSystemAudioStream(ctx: AudioContext, stream: MediaStream, gainValue: number, sourceLabel: string): boolean {
    const audioTracks = stream.getAudioTracks().filter((t) => t.readyState === 'live');
    if (audioTracks.length === 0 || !this.clipMixGainNode) {
      stream.getTracks().forEach((t) => {
        try { t.stop(); } catch (e) {}
      });
      return false;
    }

    const audioTrack = audioTracks[0];
    this.systemDesktopStream = stream;

    // Pass an audio-only MediaStream wrapper to Web Audio while keeping the full stream alive
    // (with video tracks disabled, never stopped) so Chromium maintains the WASAPI loopback session.
    const audioOnlyStream = new MediaStream([audioTrack]);
    this.systemDesktopSourceNode = ctx.createMediaStreamSource(audioOnlyStream);
    const sysGain = ctx.createGain();
    sysGain.gain.setValueAtTime(gainValue, ctx.currentTime);
    this.systemDesktopSourceNode.connect(sysGain);
    sysGain.connect(this.clipMixGainNode);
    this.sysClipGainNode = sysGain;

    // Self-heal automatically if Windows resets WASAPI loopback (e.g. audio device change / display change)
    audioTrack.onended = () => {
      if (this.systemDesktopStream === stream) {
        console.warn('[Prism Audio Engine] System loopback audio track ended — auto-reconnecting...');
        this.scheduleSystemAudioRetry(ctx, gainValue, 1);
      }
    };

    console.log(`[Prism Audio Engine] Computer system sounds linked via ${sourceLabel}! Track:`, audioTrack.label);
    return true;
  }

  // Acquire system computer sound stream (via Electron getDisplayMedia loopback, desktopCapturer, or Windows Stereo Mix)
  private attachSystemSoundCapture(ctx: AudioContext, gainValue: number = 0.85, retryAttempt: number = 0): Promise<boolean> {
    if (this.systemAudioAttachPromise) {
      return this.systemAudioAttachPromise;
    }

    this.systemAudioAttachPromise = (async (): Promise<boolean> => {
      if (this.systemAudioRetryTimer) {
        clearTimeout(this.systemAudioRetryTimer);
        this.systemAudioRetryTimer = null;
      }

      // If we already have a live, healthy system audio stream, simply re-wire it to the current clipMixGainNode
      if (this.systemDesktopStream && this.clipMixGainNode) {
        const liveAudio = this.systemDesktopStream.getAudioTracks().filter((t) => t.readyState === 'live');
        if (liveAudio.length > 0) {
          if (this.systemDesktopSourceNode) {
            try { this.systemDesktopSourceNode.disconnect(); } catch (e) {}
            this.systemDesktopSourceNode = null;
          }
          if (this.sysClipGainNode) {
            try { this.sysClipGainNode.disconnect(); } catch (e) {}
            this.sysClipGainNode = null;
          }
          if (this.connectSystemAudioStream(ctx, this.systemDesktopStream, gainValue, 'existing live loopback')) {
            return true;
          }
        }
      }

      if (this.systemDesktopSourceNode) {
        try {
          this.systemDesktopSourceNode.disconnect();
        } catch (e) {}
        this.systemDesktopSourceNode = null;
      }
      if (this.sysClipGainNode) {
        try {
          this.sysClipGainNode.disconnect();
        } catch (e) {}
        this.sysClipGainNode = null;
      }
      if (this.systemDesktopStream) {
        this.systemDesktopStream.getTracks().forEach((t) => {
          try { t.stop(); } catch (e) {}
        });
        this.systemDesktopStream = null;
      }

      // 1. Primary: Modern Native Electron getDisplayMedia Loopback (Session-level WASAPI loopback)
      if (navigator.mediaDevices && typeof navigator.mediaDevices.getDisplayMedia === 'function') {
        try {
          const stream = await navigator.mediaDevices.getDisplayMedia({
            video: {
              cursor: 'never',
              width: { ideal: 160 },
              height: { ideal: 90 },
              frameRate: { ideal: 1, max: 5 },
            } as any,
            audio: {
              echoCancellation: false,
              noiseSuppression: false,
              autoGainControl: false,
              channelCount: 2,
              sampleRate: 48000,
            } as any,
          });

          // Keep video track alive but disabled (zero GPU usage)
          // Calling track.stop() kills the underlying Chromium display session on Windows and silences loopback audio!
          stream.getVideoTracks().forEach((t) => {
            t.enabled = false;
          });

          if (this.connectSystemAudioStream(ctx, stream, gainValue, 'high-res getDisplayMedia loopback')) {
            return true;
          }
        } catch (gdmErr) {
          console.warn('[Prism Audio Engine] getDisplayMedia loopback failed, falling back:', gdmErr);
        }
      }

      // 2. Fallback: Electron Desktop Audio Source ID
      if (window.soundboardAPI?.getDesktopAudioSource) {
        try {
          const sourceId = await window.soundboardAPI.getDesktopAudioSource();
          if (sourceId) {
            const stream = await navigator.mediaDevices.getUserMedia({
              audio: {
                mandatory: {
                  chromeMediaSource: 'desktop',
                  chromeMediaSourceId: sourceId,
                },
              } as any,
              video: {
                mandatory: {
                  chromeMediaSource: 'desktop',
                  chromeMediaSourceId: sourceId,
                  minWidth: 2,
                  maxWidth: 2,
                  minHeight: 2,
                  maxHeight: 2,
                  maxFrameRate: 1,
                },
              } as any,
            });

            stream.getVideoTracks().forEach((t) => {
              t.enabled = false;
            });

            if (this.connectSystemAudioStream(ctx, stream, gainValue, 'desktop audio loopback')) {
              return true;
            }
          }
        } catch (err) {
          console.warn('[Prism Audio Engine] Desktop loopback getUserMedia failed, attempting Stereo Mix fallback:', err);
        }
      }

      // 3. Fallback: Windows Stereo Mix or What U Hear device
      try {
        const devs = await navigator.mediaDevices.enumerateDevices();
        const stereoMix = devs.find(
          (d) =>
            d.kind === 'audioinput' &&
            (d.label.toLowerCase().includes('stereo mix') ||
              d.label.toLowerCase().includes('what u hear') ||
              d.label.toLowerCase().includes('wave out'))
        );

        if (stereoMix && this.clipMixGainNode) {
          const stream = await navigator.mediaDevices.getUserMedia({
            audio: { deviceId: { exact: stereoMix.deviceId } },
            video: false,
          });
          if (this.connectSystemAudioStream(ctx, stream, gainValue, `Stereo Mix (${stereoMix.label})`)) {
            return true;
          }
        }
      } catch (e) {
        console.warn('[Prism Audio Engine] Stereo Mix fallback could not be acquired:', e);
      }

      // If all methods failed (e.g. startup race or OS audio service restart), schedule automatic retry
      this.scheduleSystemAudioRetry(ctx, gainValue, retryAttempt + 1);
      return false;
    })().finally(() => {
      this.systemAudioAttachPromise = null;
    });

    return this.systemAudioAttachPromise;
  }

  // Convert raw Float32Array PCM samples to a studio-grade 16-bit PCM Stereo WAV Blob (Format 1 - 100% universal player compatibility)
  // Automatically normalizes audio to deliver loud, clear, punchy playback without clipping distortion
  private encodeWav(samples: Float32Array, sampleRate: number, numChannels: number = 2): Blob {
    // 1. Peak normalization: Find maximum amplitude in recorded clip
    let maxPeak = 0;
    for (let i = 0; i < samples.length; i++) {
      const absVal = Math.abs(samples[i]);
      if (absVal > maxPeak) {
        maxPeak = absVal;
      }
    }

    // Boost gain up to 3.5x if signal is quiet, targeting -0.3 dB (0.96 peak)
    let normalizeMultiplier = 1.0;
    if (maxPeak > 0.005) {
      normalizeMultiplier = Math.min(3.5, 0.96 / maxPeak);
    } else {
      normalizeMultiplier = 1.0;
    }

    const bytesPerSample = 2; // 16-bit PCM (Format 1)
    const blockAlign = numChannels * bytesPerSample;
    const byteRate = sampleRate * blockAlign;
    const dataByteLen = samples.length * bytesPerSample;
    const buffer = new ArrayBuffer(44 + dataByteLen);
    const view = new DataView(buffer);

    const writeString = (offset: number, str: string) => {
      for (let i = 0; i < str.length; i++) {
        view.setUint8(offset + i, str.charCodeAt(i));
      }
    };

    /* RIFF identifier */
    writeString(0, 'RIFF');
    /* file length */
    view.setUint32(4, 36 + dataByteLen, true);
    /* RIFF type */
    writeString(8, 'WAVE');
    /* format chunk identifier */
    writeString(12, 'fmt ');
    /* format chunk length */
    view.setUint32(16, 16, true);
    /* sample format (1 = PCM) */
    view.setUint16(20, 1, true);
    /* channel count (2 = Stereo, 1 = Mono) */
    view.setUint16(22, numChannels, true);
    /* sample rate (e.g. 48000 Hz) */
    view.setUint32(24, sampleRate, true);
    /* byte rate */
    view.setUint32(28, byteRate, true);
    /* block align */
    view.setUint16(32, blockAlign, true);
    /* bits per sample (16-bit) */
    view.setUint16(34, 16, true);
    /* data chunk identifier */
    writeString(36, 'data');
    /* data chunk length */
    view.setUint32(40, dataByteLen, true);

    // Convert Float32 (-1.0 to 1.0) with normalization to signed 16-bit PCM with soft clamping
    let offset = 44;
    for (let i = 0; i < samples.length; i++, offset += 2) {
      const amplified = samples[i] * normalizeMultiplier;
      const s = Math.max(-1, Math.min(1, amplified));
      const intSample = s < 0 ? s * 0x8000 : s * 0x7FFF;
      view.setInt16(offset, intSample, true);
    }

    return new Blob([view], { type: 'audio/wav' });
  }

  // Clip the PREVIOUS N seconds (e.g. 3s, 5s, 10s) instantly from the live rolling buffer (ALWAYS mic + screen)
  public async clipLastSeconds(seconds: number = 5): Promise<{ base64: string; duration: number }> {
    const ctx = this.getAudioContext();
    if (ctx.state === 'suspended') {
      await ctx.resume().catch(console.warn);
    }

    // Self-heal system loopback if it died before the next clip
    if (!this.isSystemAudioHealthy() && this.clipMixGainNode) {
      this.attachSystemSoundCapture(ctx, 0.85).catch(console.warn);
    }

    // 1. AudioWorklet path (Runs on real-time audio thread: zero dropped frames, exact 1.0x native playback speed, studio stereo)
    if (this.clipWorkletNode) {
      return new Promise((resolve, reject) => {
        const requestId = Math.random().toString(36).substring(7);
        const timeout = setTimeout(() => {
          this.pendingClipRequests.delete(requestId);
          console.error('[Prism Audio Engine] AudioWorklet clip request timed out after 3000ms. Falling back...');
          this.clipFromFallbackBuffer(seconds).then(resolve).catch(reject);
        }, 3000);

        this.pendingClipRequests.set(requestId, ({ samples, sampleRate, duration, channels }) => {
          clearTimeout(timeout);
          try {
            if (!samples || samples.length === 0) {
              console.error('[Prism Audio Engine] Worklet returned empty samples.');
              this.clipFromFallbackBuffer(seconds).then(resolve).catch(reject);
              return;
            }
            const wavBlob = this.encodeWav(samples, sampleRate || this.bufferSampleRate || 48000, channels || 2);
            const reader = new FileReader();
            reader.onloadend = () => {
              resolve({
                base64: reader.result as string,
                duration: duration || seconds,
              });
            };
            reader.onerror = (e) => {
              console.error('[Prism Audio Engine] FileReader failed encoding clip:', e);
              reject(e);
            };
            reader.readAsDataURL(wavBlob);
          } catch (err) {
            console.error('[Prism Audio Engine] Error processing worklet clip data:', err);
            this.clipFromFallbackBuffer(seconds).then(resolve).catch(reject);
          }
        });

        this.clipWorkletNode!.port.postMessage({
          type: 'get_clip',
          requestId,
          seconds,
        });
      });
    }

    console.warn('[Prism Audio Engine] clipWorkletNode not active, using fallback buffer.');
    return this.clipFromFallbackBuffer(seconds);
  }

  // Fallback slice from standard memory buffer
  private async clipFromFallbackBuffer(seconds: number = 5): Promise<{ base64: string; duration: number }> {
    const sampleRate = this.bufferSampleRate || 48000;
    const buf = this.fallbackRollingBuffer;
    const requestedFrames = buf
      ? Math.min(
          Math.floor(seconds * sampleRate),
          this.fallbackTotalWritten,
          Math.floor(buf.length / 2)
        )
      : 0;
    const requestedSamples = requestedFrames * 2;

    if (!buf || requestedFrames <= sampleRate * 0.2) {
      return this.recordClip(seconds);
    }

    const outputSamples = new Float32Array(requestedSamples);
    const totalLen = buf.length;
    const readStart = (this.fallbackWriteIndex - requestedSamples + totalLen) % totalLen;
    const firstPart = Math.min(requestedSamples, totalLen - readStart);
    outputSamples.set(buf.subarray(readStart, readStart + firstPart), 0);
    if (firstPart < requestedSamples) {
      outputSamples.set(buf.subarray(0, requestedSamples - firstPart), firstPart);
    }

    const wavBlob = this.encodeWav(outputSamples, sampleRate, 2);
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        resolve({
          base64: reader.result as string,
          duration: requestedFrames / sampleRate,
        });
      };
      reader.onerror = reject;
      reader.readAsDataURL(wavBlob);
    });
  }

  // Fallback Record audio forward if rolling buffer is empty — ALWAYS mixes BOTH mic + screen audio
  public async recordClip(durationSec: number = 5): Promise<{ base64: string; duration: number }> {
    const ctx = this.getAudioContext();
    if (ctx.state === 'suspended') {
      await ctx.resume().catch(console.warn);
    }
    const dest = ctx.createMediaStreamDestination();
    const nodesToDisconnect: AudioNode[] = [];
    const tempStreamsToStop: MediaStream[] = [];

    // 1. Ensure system audio is attached and connected to recording destination
    if (!this.isSystemAudioHealthy() && this.clipMixGainNode) {
      await this.attachSystemSoundCapture(ctx, 0.85);
    }
    if (this.clipMixGainNode) {
      this.clipMixGainNode.connect(dest);
      nodesToDisconnect.push(this.clipMixGainNode);
    } else {
      // Connect mic + system streams directly if clipMixGainNode doesn't exist yet
      let micToRecord = this.micStream && this.micStream.active ? this.micStream : null;
      if (!micToRecord) {
        const realMic = await this.findRealPhysicalMicId();
        try {
          micToRecord = await navigator.mediaDevices.getUserMedia({
            audio: realMic ? { deviceId: { exact: realMic } } : true,
            video: false,
          });
          tempStreamsToStop.push(micToRecord);
        } catch (e) {
          console.warn('Could not acquire mic stream for recording:', e);
        }
      }
      if (micToRecord) {
        const micSrc = ctx.createMediaStreamSource(micToRecord);
        const micGain = ctx.createGain();
        micGain.gain.setValueAtTime(0.85, ctx.currentTime);
        micSrc.connect(micGain);
        micGain.connect(dest);
        nodesToDisconnect.push(micSrc, micGain);
      }

      if (this.systemDesktopStream) {
        const liveSysTracks = this.systemDesktopStream.getAudioTracks().filter((t) => t.readyState === 'live');
        if (liveSysTracks.length > 0) {
          const sysSrc = ctx.createMediaStreamSource(new MediaStream([liveSysTracks[0]]));
          const sysGain = ctx.createGain();
          sysGain.gain.setValueAtTime(0.85, ctx.currentTime);
          sysSrc.connect(sysGain);
          sysGain.connect(dest);
          nodesToDisconnect.push(sysSrc, sysGain);
        }
      }
    }

    const cleanupNodes = () => {
      for (const n of nodesToDisconnect) {
        try {
          if (n === this.clipMixGainNode) {
            n.disconnect(dest);
          } else {
            n.disconnect();
          }
        } catch (e) {}
      }
      for (const s of tempStreamsToStop) {
        s.getTracks().forEach((t) => {
          try { t.stop(); } catch (e) {}
        });
      }
    };

    if (nodesToDisconnect.length === 0) {
      throw new Error('No microphone or system audio input available for recording.');
    }

    return new Promise((resolve, reject) => {
      try {
        const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
          ? 'audio/webm;codecs=opus'
          : MediaRecorder.isTypeSupported('audio/webm')
          ? 'audio/webm'
          : '';

        const recorder = mimeType
          ? new MediaRecorder(dest.stream, { mimeType })
          : new MediaRecorder(dest.stream);

        const chunks: Blob[] = [];

        recorder.ondataavailable = (e) => {
          if (e.data && e.data.size > 0) {
            chunks.push(e.data);
          }
        };

        recorder.onstop = async () => {
          try {
            cleanupNodes();
            const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
            const reader = new FileReader();
            reader.onloadend = () => {
              const base64 = reader.result as string;
              resolve({
                base64,
                duration: durationSec,
              });
            };
            reader.onerror = reject;
            reader.readAsDataURL(blob);
          } catch (err) {
            reject(err);
          }
        };

        recorder.start();

        // Stop automatically after specified duration
        setTimeout(() => {
          if (recorder.state === 'recording') {
            recorder.stop();
          }
        }, durationSec * 1000);
      } catch (err) {
        cleanupNodes();
        reject(err);
      }
    });
  }

  /**
   * Synthesizes a clean, subtle UI chime routed strictly to local headphones/speakers
   * (never to the virtual mic) when a video or audio clip is saved.
   */
  public playClipSavedSfx(kind: 'video' | 'audio' = 'video'): void {
    try {
      const ctx = this.getAudioContext();
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }

      const now = ctx.currentTime + 0.01;
      const master = ctx.createGain();
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(kind === 'video' ? 4200 : 3200, now);
      filter.Q.setValueAtTime(0.7, now);

      const spkScale = Math.max(0.15, Math.min(1.0, (this.settings.masterSpeakerVolume ?? 100) / 100));
      master.gain.setValueAtTime((kind === 'video' ? 0.17 : 0.15) * spkScale, now);
      master.connect(filter);
      filter.connect(ctx.destination);

      const playTone = (freq: number, startOffset: number, duration: number, harmGain: number) => {
        const t0 = now + startOffset;
        const osc = ctx.createOscillator();
        const overtone = ctx.createOscillator();
        const env = ctx.createGain();
        const overtoneGain = ctx.createGain();

        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, t0);

        overtone.type = 'triangle';
        overtone.frequency.setValueAtTime(freq * 2, t0);
        overtoneGain.gain.setValueAtTime(harmGain, t0);

        env.gain.setValueAtTime(0.0001, t0);
        env.gain.linearRampToValueAtTime(1.0, t0 + 0.009);
        env.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);

        osc.connect(env);
        overtone.connect(overtoneGain);
        overtoneGain.connect(env);
        env.connect(master);

        osc.start(t0);
        overtone.start(t0);
        osc.stop(t0 + duration + 0.03);
        overtone.stop(t0 + duration + 0.03);
      };

      if (kind === 'video') {
        // Airy crystalline ascending fifth (C6 -> G6)
        playTone(1046.5, 0.0, 0.22, 0.14);
        playTone(1567.98, 0.075, 0.28, 0.12);
      } else {
        // Crisp warm ascending fourth (E5 -> A5)
        playTone(659.25, 0.0, 0.17, 0.12);
        playTone(880.0, 0.06, 0.22, 0.10);
      }
    } catch (_) {}
  }
}

const existingEngine: AudioEngine | undefined =
  typeof window !== 'undefined' ? (window as any).__prismAudioEngine : undefined;
export const audioEngine: AudioEngine = existingEngine || new AudioEngine();
if (typeof window !== 'undefined') {
  (window as any).__prismAudioEngine = audioEngine;
  (window as any).audioEngine = audioEngine;
}
