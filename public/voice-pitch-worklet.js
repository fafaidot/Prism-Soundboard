// PRISM Real-Time Voice Pitch Shifter (Dual-Tap Hann-Windowed Granular Delay Line)
class VoicePitchWorkletProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: 'pitchSemitones', defaultValue: 0, minValue: -12, maxValue: 12, automationRate: 'k-rate' },
      { name: 'enabled', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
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
    if (!input || input.length === 0 || !output || output.length === 0) {
      return true;
    }

    const inChCount = input.length;
    const outChCount = output.length;
    const len = input[0].length;

    const targetEnabled = parameters.enabled[0] >= 0.5;
    const targetSemitones = parameters.pitchSemitones[0];
    const activeTarget = targetEnabled && Math.abs(targetSemitones) >= 0.01 ? 1.0 : 0.0;

    // Fast pure-bypass path when fully dry and disabled
    if (activeTarget === 0 && this.wetMix < 0.0005) {
      this.wetMix = 0;
      this.currentSemitones = targetSemitones;
      for (let ch = 0; ch < outChCount; ch++) {
        const src = input[ch < inChCount ? ch : 0];
        output[ch].set(src);
      }
      // Keep delay ring buffer warm so enabling has zero pop/silence
      for (let i = 0; i < len; i++) {
        this.buffers[0][this.writeIdx] = input[0][i];
        this.buffers[1][this.writeIdx] = inChCount > 1 ? input[1][i] : input[0][i];
        this.writeIdx = (this.writeIdx + 1) & this.bufMask;
      }
      return true;
    }

    const processChannels = Math.min(inChCount, 2);

    for (let i = 0; i < len; i++) {
      // Smooth parameter slewing (no zipper noise or toggle pops)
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
        const wet = s1 * w1 + s2 * w2;
        output[ch][i] = dry * (1.0 - this.wetMix) + wet * this.wetMix;
      }

      // Mirror mono mic cleanly to stereo output so both ears/Discord get full centered audio
      if (processChannels === 1 && outChCount >= 2) {
        output[1][i] = output[0][i];
      }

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
