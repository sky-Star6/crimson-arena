import type { SkillSlot } from './InputManager';

type BgmTrack = 'none' | 'dungeon' | 'boss';

/**
 * Web Audio API 기반 경량 프로시저럴 사운드 엔진 (Phase 4)
 * - 외부 오디오 파일 없이 즉시 실행, 모바일(iOS/Android) 첫 터치/키 입력 시 자동 언락
 * - 타격음, 베기, 스킬 3종, 점프, 대시, 보스 경고, 클리어/실패 팡파르 + 던전/보스 BGM
 */
class SoundManager {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private bgmGain: GainNode | null = null;

  public muted = false;
  private currentTrack: BgmTrack = 'none';
  private bgmTimer: number | null = null;
  private bgmStep = 0;

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;

    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return null;

      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 0.7;
      this.masterGain.connect(this.ctx.destination);

      this.sfxGain = this.ctx.createGain();
      this.sfxGain.gain.value = 0.85;
      this.sfxGain.connect(this.masterGain);

      this.bgmGain = this.ctx.createGain();
      this.bgmGain.gain.value = 0.28;
      this.bgmGain.connect(this.masterGain);
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  public unlock(): void {
    this.ensureContext();
  }

  public toggleMute(): boolean {
    this.muted = !this.muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(
        this.muted ? 0 : 0.7,
        this.ctx.currentTime,
        0.02,
      );
    }
    return this.muted;
  }

  public playBgm(track: BgmTrack): void {
    if (this.currentTrack === track) return;
    this.stopBgm();
    this.currentTrack = track;
    if (track === 'none') return;

    this.bgmStep = 0;
    const tempoMs = track === 'boss' ? 145 : 190;

    // Dark-fantasy D-minor / Phrygian bass & arp patterns
    const dungeonBass = [73.42, 73.42, 87.31, 73.42, 98.0, 98.0, 82.41, 65.41];
    const dungeonArp = [293.66, 349.23, 440.0, 349.23, 329.63, 440.0, 523.25, 440.0];

    const bossBass = [65.41, 65.41, 69.3, 65.41, 77.78, 73.42, 69.3, 65.41];
    const bossArp = [261.63, 277.18, 392.0, 311.13, 392.0, 415.3, 523.25, 392.0];

    this.bgmTimer = window.setInterval(() => {
      if (this.muted) return;
      const ctx = this.ctx;
      if (!ctx || ctx.state !== 'running' || !this.bgmGain) return;

      const now = ctx.currentTime;
      const idx = this.bgmStep % 8;
      const bassNotes = track === 'boss' ? bossBass : dungeonBass;
      const arpNotes = track === 'boss' ? bossArp : dungeonArp;

      // Bass pulse
      this.playTone(
        bassNotes[idx],
        'sawtooth',
        0.15,
        0.38,
        this.bgmGain,
        now,
        bassNotes[idx] * 0.98,
      );

      // Lead arpeggio on alternating steps
      if (this.bgmStep % 2 === 0 || track === 'boss') {
        this.playTone(
          arpNotes[idx],
          'triangle',
          0.11,
          0.18,
          this.bgmGain,
          now,
        );
      }

      // Kick / hi-hat rhythmic pulse
      if (idx % 2 === 0) {
        this.playTone(110, 'sine', 0.08, 0.35, this.bgmGain, now, 42);
      }

      this.bgmStep += 1;
    }, tempoMs);
  }

  public stopBgm(): void {
    if (this.bgmTimer !== null) {
      window.clearInterval(this.bgmTimer);
      this.bgmTimer = null;
    }
    this.currentTrack = 'none';
  }

  public playSlash(step: 1 | 2 | 3 | 'uppercut' | 'air'): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxGain) return;
    const now = ctx.currentTime;

    const startFreq =
      step === 3 ? 520 : step === 'uppercut' ? 360 : step === 2 ? 640 : 580;
    const endFreq =
      step === 'uppercut' ? 980 : step === 3 ? 130 : 190;
    const dur = step === 3 ? 0.16 : 0.11;

    this.playNoise(dur, 0.22, startFreq * 2.2, now);
    this.playTone(startFreq, 'triangle', dur, 0.24, this.sfxGain, now, endFreq);
  }

  public playHit(isCrit: boolean): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxGain) return;
    const now = ctx.currentTime;

    // Punchy low thud
    this.playTone(isCrit ? 190 : 150, 'sine', 0.09, isCrit ? 0.55 : 0.42, this.sfxGain, now, 45);
    // Crisp impact snap
    this.playNoise(isCrit ? 0.11 : 0.07, isCrit ? 0.38 : 0.25, isCrit ? 2600 : 1800, now);

    if (isCrit) {
      // High metallic crit chime
      this.playTone(880, 'square', 0.12, 0.18, this.sfxGain, now, 1320);
    }
  }

  public playJump(): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxGain) return;
    const now = ctx.currentTime;
    this.playTone(210, 'sine', 0.11, 0.22, this.sfxGain, now, 460);
  }

  public playDash(): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxGain) return;
    const now = ctx.currentTime;
    this.playNoise(0.1, 0.18, 1200, now);
    this.playTone(280, 'triangle', 0.09, 0.15, this.sfxGain, now, 120);
  }

  public playSkill(slot: SkillSlot): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxGain) return;
    const now = ctx.currentTime;

    if (slot === 'wave') {
      this.playNoise(0.22, 0.28, 2200, now);
      this.playTone(620, 'sawtooth', 0.22, 0.26, this.sfxGain, now, 220);
    } else if (slot === 'spin') {
      this.playNoise(0.16, 0.22, 1600, now);
      this.playTone(340, 'triangle', 0.16, 0.24, this.sfxGain, now, 580);
    } else {
      // Meteor Slam heavy impact boom
      this.playTone(150, 'sawtooth', 0.35, 0.5, this.sfxGain, now, 34);
      this.playNoise(0.32, 0.45, 900, now);
    }
  }

  public playPlayerHurt(): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxGain) return;
    const now = ctx.currentTime;
    this.playTone(180, 'sawtooth', 0.16, 0.32, this.sfxGain, now, 75);
  }

  public playBossWarning(): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxGain) return;
    const now = ctx.currentTime;
    this.playTone(146.83, 'sawtooth', 0.42, 0.3, this.sfxGain, now, 110);
    this.playTone(146.83, 'sawtooth', 0.45, 0.3, this.sfxGain, now + 0.48, 98);
  }

  public playVictory(): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxGain) return;
    const now = ctx.currentTime;
    const notes = [440, 554.37, 659.25, 880];
    notes.forEach((freq, i) => {
      this.playTone(freq, 'triangle', 0.22, 0.26, this.sfxGain!, now + i * 0.11);
    });
  }

  public playGameOver(): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxGain) return;
    const now = ctx.currentTime;
    const notes = [329.63, 293.66, 261.63, 196.0];
    notes.forEach((freq, i) => {
      this.playTone(freq, 'sawtooth', 0.28, 0.22, this.sfxGain!, now + i * 0.16);
    });
  }

  public playGunshot(): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxGain) return;
    const now = ctx.currentTime;
    this.playNoise(0.08, 0.28, 2800, now);
    this.playTone(540, 'square', 0.07, 0.2, this.sfxGain, now, 140);
  }

  public playDodge(): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxGain) return;
    const now = ctx.currentTime;
    this.playNoise(0.14, 0.22, 1900, now);
    this.playTone(420, 'sine', 0.13, 0.22, this.sfxGain, now, 780);
  }

  public playPickup(): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxGain) return;
    const now = ctx.currentTime;
    this.playTone(660, 'sine', 0.08, 0.22, this.sfxGain, now);
    this.playTone(990, 'triangle', 0.12, 0.22, this.sfxGain, now + 0.07);
  }

  public playUpgrade(): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxGain) return;
    const now = ctx.currentTime;
    this.playTone(523.25, 'triangle', 0.09, 0.25, this.sfxGain, now);
    this.playTone(659.25, 'triangle', 0.09, 0.25, this.sfxGain, now + 0.08);
    this.playTone(1046.5, 'triangle', 0.2, 0.28, this.sfxGain, now + 0.16);
  }

  public playAwakening(): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxGain) return;
    const now = ctx.currentTime;
    this.playTone(110, 'sawtooth', 0.55, 0.45, this.sfxGain, now, 440);
    this.playNoise(0.5, 0.35, 1600, now + 0.08);
    this.playTone(880, 'triangle', 0.35, 0.3, this.sfxGain, now + 0.25, 1320);
  }

  private playTone(
    freq: number,
    type: OscillatorType,
    duration: number,
    volume: number,
    dest: AudioNode,
    startTime: number,
    endFreq?: number,
  ): void {
    if (!this.ctx) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, startTime);
    if (endFreq !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(
        Math.max(20, endFreq),
        startTime + duration,
      );
    }

    gain.gain.setValueAtTime(0.001, startTime);
    gain.gain.linearRampToValueAtTime(volume, startTime + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.001, startTime + duration);

    osc.connect(gain);
    gain.connect(dest);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.02);
  }

  private playNoise(
    duration: number,
    volume: number,
    filterFreq: number,
    startTime: number,
  ): void {
    if (!this.ctx || !this.sfxGain) return;
    const bufferSize = Math.max(1, Math.floor(this.ctx.sampleRate * duration));
    const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = Math.random() * 2 - 1;
    }

    const source = this.ctx.createBufferSource();
    source.buffer = buffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(filterFreq, startTime);
    filter.Q.value = 1.2;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(volume, startTime);
    gain.gain.exponentialRampToValueAtTime(0.001, startTime + duration);

    source.connect(filter);
    filter.connect(gain);
    gain.connect(this.sfxGain);

    source.start(startTime);
    source.stop(startTime + duration + 0.02);
  }
}

export const soundManager = new SoundManager();
