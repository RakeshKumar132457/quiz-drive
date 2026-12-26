import { RankGrade } from '../game-state';

/**
 * Pure Web Audio API procedural sound effects & optional synthwave cruise groove.
 * Safely no-ops if Web Audio API is unavailable (e.g. headless test environments).
 */
export class AudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private engineOsc: OscillatorNode | null = null;
  private engineSubOsc: OscillatorNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private engineGain: GainNode | null = null;

  private muted: boolean = false;
  private musicEnabled: boolean = true;
  private musicTimer: number | null = null;
  private musicStep: number = 0;
  private engineRunning: boolean = false;

  public unlock(): void {
    if (typeof window === 'undefined') return;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    if (!this.ctx) {
      try {
        this.ctx = new AudioCtx();
        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.value = this.muted ? 0 : 0.35;
        this.masterGain.connect(this.ctx.destination);
      } catch {
        return;
      }
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public isMusicEnabled(): boolean {
    return this.musicEnabled;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.35, this.ctx.currentTime, 0.04);
    }
  }

  public toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  public setMusicEnabled(enabled: boolean): void {
    this.musicEnabled = enabled;
    if (!enabled) {
      this.stopMusicLoop();
    } else if (this.engineRunning) {
      this.startMusicLoop();
    }
  }

  public startDrivingAudio(): void {
    this.unlock();
    this.engineRunning = true;
    this.startEngineHum();
    if (this.musicEnabled) {
      this.startMusicLoop();
    }
  }

  public stopDrivingAudio(): void {
    this.engineRunning = false;
    this.stopEngineHum();
    this.stopMusicLoop();
  }

  public updateEngine(speedKmh: number, isNitro: boolean, isBraking: boolean): void {
    if (!this.ctx || !this.engineOsc || !this.engineSubOsc || !this.engineFilter || !this.engineGain) {
      return;
    }
    const now = this.ctx.currentTime;
    const norm = Math.max(0, Math.min(1.6, speedKmh / 240));
    const baseFreq = 58 + norm * 88 + (isNitro ? 34 : 0) - (isBraking ? 14 : 0);

    this.engineOsc.frequency.setTargetAtTime(baseFreq, now, 0.06);
    this.engineSubOsc.frequency.setTargetAtTime(baseFreq * 0.5, now, 0.06);
    this.engineFilter.frequency.setTargetAtTime(
      isNitro ? 720 : 280 + norm * 240,
      now,
      0.08
    );
    this.engineGain.gain.setTargetAtTime(isNitro ? 0.14 : 0.085, now, 0.08);
  }

  private startEngineHum(): void {
    if (!this.ctx || !this.masterGain || this.engineOsc) return;
    const now = this.ctx.currentTime;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 320;
    filter.Q.value = 2.4;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.085, now + 0.35);

    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.value = 72;

    const sub = this.ctx.createOscillator();
    sub.type = 'triangle';
    sub.frequency.value = 36;

    osc.connect(filter);
    sub.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);

    osc.start(now);
    sub.start(now);

    this.engineOsc = osc;
    this.engineSubOsc = sub;
    this.engineFilter = filter;
    this.engineGain = gain;
  }

  public suspend(): void {
    if (this.ctx && this.ctx.state === 'running') {
      void this.ctx.suspend().catch(() => {});
    }
  }

  public stopEngineHum(): void {
    if (!this.ctx || !this.engineOsc || !this.engineSubOsc || !this.engineGain) return;
    const now = this.ctx.currentTime;
    const osc = this.engineOsc;
    const sub = this.engineSubOsc;
    const filter = this.engineFilter;
    const gain = this.engineGain;

    this.engineOsc = null;
    this.engineSubOsc = null;
    this.engineFilter = null;
    this.engineGain = null;

    osc.onended = () => {
      try {
        osc.disconnect();
        sub.disconnect();
        filter?.disconnect();
        gain.disconnect();
      } catch {
        // Ignore already disconnected nodes
      }
    };

    try {
      gain.gain.cancelScheduledValues(now);
      gain.gain.setTargetAtTime(0.0001, now, 0.05);
      osc.stop(now + 0.18);
      sub.stop(now + 0.18);
    } catch {
      // Already stopped
    }
  }

  private startMusicLoop(): void {
    if (this.musicTimer !== null || !this.ctx) return;

    // 118 BPM 8th-note synthwave bassline & bright arp (Am -> F -> C -> G)
    const bassRoots = [55.0, 55.0, 43.65, 43.65, 65.41, 65.41, 49.0, 49.0];
    const arpChords = [
      [220, 261.63, 329.63, 440],
      [174.61, 220, 261.63, 349.23],
      [261.63, 329.63, 392.0, 523.25],
      [196.0, 246.94, 293.66, 392.0],
    ];

    this.musicTimer = window.setInterval(() => {
      if (!this.ctx || !this.masterGain || this.muted || !this.musicEnabled) return;
      if (this.ctx.state !== 'running') return;

      const step = this.musicStep++;
      const bar = Math.floor(step / 8) % 4;
      const root = bassRoots[(bar * 2) % bassRoots.length];
      const now = this.ctx.currentTime;

      // Pulsing synth bass
      this.playTone(root * (step % 2 === 0 ? 1 : 2), 0.18, 'sawtooth', 0.08, 420, now);

      // Subtle nostalgic upper arp on every other 8th
      const chord = arpChords[bar];
      const note = chord[step % chord.length];
      this.playTone(note * 2, 0.16, 'triangle', 0.042, 1800, now);
    }, 254);
  }

  private stopMusicLoop(): void {
    if (this.musicTimer !== null) {
      window.clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
  }

  private playTone(
    freq: number,
    durationSec: number,
    type: OscillatorType,
    volume: number,
    cutoffHz: number = 2800,
    startAt?: number
  ): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = startAt ?? this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(cutoffHz, now);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(volume, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + durationSec);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);

    osc.start(now);
    osc.stop(now + durationSec + 0.02);
  }

  public playLaneShift(): void {
    this.unlock();
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(240, now);
    osc.frequency.exponentialRampToValueAtTime(420, now + 0.075);
    gain.gain.setValueAtTime(0.09, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.1);
  }

  public playPickup(kind: 'coin' | 'nitro'): void {
    this.unlock();
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    if (kind === 'coin') {
      this.playTone(880, 0.11, 'triangle', 0.16, 3600, now);
      this.playTone(1318.5, 0.14, 'triangle', 0.15, 4000, now + 0.055);
    } else {
      this.playTone(523.25, 0.12, 'sawtooth', 0.14, 2400, now);
      this.playTone(783.99, 0.14, 'sawtooth', 0.14, 2800, now + 0.06);
      this.playTone(1046.5, 0.22, 'triangle', 0.18, 3600, now + 0.12);
    }
  }

  public playGateCorrect(streak: number, feverActivated: boolean): void {
    this.unlock();
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    const semitoneBoost = Math.min(7, Math.max(0, streak - 1));
    const factor = Math.pow(2, semitoneBoost / 12);
    const notes = feverActivated
      ? [523.25, 659.25, 783.99, 1046.5, 1318.5]
      : [440, 554.37, 659.25, 880];

    notes.forEach((n, idx) => {
      this.playTone(n * factor, 0.24, 'triangle', 0.19, 3800, now + idx * 0.055);
    });
  }

  public playGateWrong(): void {
    this.unlock();
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    this.playTone(185, 0.2, 'sawtooth', 0.2, 650, now);
    this.playTone(138, 0.28, 'sawtooth', 0.18, 520, now + 0.12);
  }

  public playNitroBurst(): void {
    this.unlock();
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(160, now);
    osc.frequency.exponentialRampToValueAtTime(640, now + 0.34);
    gain.gain.setValueAtTime(0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.4);
  }

  public playCountdownTick(secondsLeft: number): void {
    this.unlock();
    if (!this.ctx || this.muted) return;
    const isGo = secondsLeft <= 0;
    this.playTone(isGo ? 880 : 440, isGo ? 0.32 : 0.14, 'triangle', 0.18, 3000);
  }

  public playFinishFanfare(rank: RankGrade): void {
    this.unlock();
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    const isTop = rank === 'S' || rank === 'A';
    const notes = isTop ? [523.25, 659.25, 783.99, 1046.5] : [392.0, 440.0, 523.25];
    notes.forEach((n, i) => {
      this.playTone(n, 0.34, 'triangle', 0.18, 3200, now + i * 0.1);
    });
  }

  public dispose(): void {
    this.stopDrivingAudio();
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
      this.masterGain = null;
    }
  }
}
