/**
 * Subtle acoustic-style Web Audio synthesizer (marimba / warm sine tones).
 * Calm, tactile, zero external dependencies.
 */

const PENTATONIC_HZ = [
  440.0,  // A4
  493.88, // B4
  554.37, // C#5
  659.25, // E5
  739.99, // F#5
];

export class SoundEngine {
  constructor({ enabled = true, volume = 0.42 } = {}) {
    this.enabled = enabled;
    this.volume = volume;
    this.ctx = null;
    this.master = null;
  }

  ensureContext() {
    if (!this.enabled || typeof globalThis === 'undefined') return null;
    const AudioCtx = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!AudioCtx) return null;

    if (!this.ctx) {
      this.ctx = new AudioCtx();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.volume;
      this.master.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  setEnabled(enabled) {
    this.enabled = Boolean(enabled);
  }

  playTone({ freq = 440, endFreq = null, type = 'sine', duration = 0.12, gain = 0.24, delay = 0 }) {
    const ctx = this.ensureContext();
    if (!ctx || !this.master) return;

    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const env = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(30, endFreq), now + duration);
    }

    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(gain, now + 0.01);
    env.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(env);
    env.connect(this.master);

    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  playEat(combo = 1, isBoosting = false) {
    const idx = Math.min(Math.max(0, combo - 1), PENTATONIC_HZ.length - 1);
    const base = PENTATONIC_HZ[idx];
    this.playTone({ freq: base, type: 'sine', duration: 0.11, gain: 0.28 });
    this.playTone({ freq: base * 2, type: 'triangle', duration: 0.06, gain: isBoosting ? 0.12 : 0.07, delay: 0.015 });
  }

  playBonus() {
    this.playTone({ freq: 587.33, type: 'sine', duration: 0.14, gain: 0.22 });
    this.playTone({ freq: 880.0, type: 'sine', duration: 0.18, gain: 0.2, delay: 0.055 });
  }

  playShieldPickup() {
    this.playTone({ freq: 523.25, endFreq: 783.99, type: 'sine', duration: 0.16, gain: 0.2 });
  }

  playShieldBreak() {
    this.playTone({ freq: 220, endFreq: 110, type: 'triangle', duration: 0.2, gain: 0.24 });
    this.playTone({ freq: 660, endFreq: 330, type: 'sine', duration: 0.15, gain: 0.14, delay: 0.02 });
  }

  playGateOpen() {
    this.playTone({ freq: 440, type: 'sine', duration: 0.16, gain: 0.2 });
    this.playTone({ freq: 659.25, type: 'sine', duration: 0.22, gain: 0.18, delay: 0.08 });
  }

  playLevelClear() {
    const notes = [440, 554.37, 659.25, 880];
    notes.forEach((f, i) => {
      this.playTone({ freq: f, type: 'sine', duration: 0.18, gain: 0.22, delay: i * 0.075 });
    });
  }

  playCampaignVictory() {
    // Serene music-box arpeggio for clearing Level 10
    const notes = [440, 554.37, 659.25, 739.99, 880, 1108.73, 1318.51];
    notes.forEach((f, i) => {
      this.playTone({ freq: f, type: 'sine', duration: 0.28, gain: 0.2, delay: i * 0.095 });
      if (i === notes.length - 1) {
        this.playTone({ freq: f * 0.5, type: 'triangle', duration: 0.45, gain: 0.14, delay: i * 0.095 });
      }
    });
  }

  playGameOver() {
    this.playTone({ freq: 329.63, endFreq: 261.63, type: 'triangle', duration: 0.2, gain: 0.2 });
    this.playTone({ freq: 246.94, endFreq: 174.61, type: 'sine', duration: 0.28, gain: 0.18, delay: 0.12 });
  }

  playDuckChirp() {
    // Playful soft double-chirp when poking the keepsake duck
    this.playTone({ freq: 620, endFreq: 860, type: 'triangle', duration: 0.085, gain: 0.19 });
    this.playTone({ freq: 720, endFreq: 980, type: 'sine', duration: 0.095, gain: 0.17, delay: 0.095 });
  }

  playClick() {
    this.playTone({ freq: 560, endFreq: 640, type: 'sine', duration: 0.035, gain: 0.1 });
  }
}
