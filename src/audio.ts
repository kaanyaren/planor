import type { FlightState } from './flightModel';

export interface AudioHandle {
  setFlight(state: FlightState): void;
  resume(): void;
  toggleMute(): boolean;
}

const TAU_S = 0.1;
const WIND_MAX_GAIN = 0.15;
const WIND_MIN_SPEED_MS = 15;
const WIND_SPEED_RANGE_MS = 45; // 15..60 m/s
const FILTER_MIN_HZ = 400;
const FILTER_MAX_HZ = 1200;
const BEEP_MAX_GAIN = 0.12;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function finiteOrZero(value: number): number {
  return Number.isFinite(value) ? value : 0;
}

export function createAudio(): AudioHandle {
  let ctx: AudioContext | null = null;
  let windFilter: BiquadFilterNode | null = null;
  let windGain: GainNode | null = null;
  let beepOsc: OscillatorNode | null = null;
  let beepGain: GainNode | null = null;
  let masterGain: GainNode | null = null;
  let muted = false;
  let unavailable = false;
  let nextBeepAt = 0;

  // Graf yalnizca ilk resume() icinde kurulur; otomatik baslatma denenmez.
  function buildGraph(context: AudioContext): void {
    masterGain = context.createGain();
    masterGain.gain.value = muted ? 0 : 1;
    masterGain.connect(context.destination);

    const buffer = context.createBuffer(1, context.sampleRate * 2, context.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    const noise = context.createBufferSource();
    noise.buffer = buffer;
    noise.loop = true;

    windFilter = context.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.value = FILTER_MIN_HZ;
    windFilter.Q.value = 0.7;

    windGain = context.createGain();
    windGain.gain.value = 0;

    noise.connect(windFilter);
    windFilter.connect(windGain);
    windGain.connect(masterGain);
    noise.start();

    beepOsc = context.createOscillator();
    beepOsc.type = 'sine';
    beepOsc.frequency.value = 500;
    beepGain = context.createGain();
    beepGain.gain.value = 0;
    beepOsc.connect(beepGain);
    beepGain.connect(masterGain);
    beepOsc.start();
  }

  function resume(): void {
    if (unavailable) return;
    if (!ctx) {
      const webkit = typeof window === 'undefined'
        ? undefined
        : (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      const Ctor = typeof window === 'undefined' ? undefined : (window.AudioContext ?? webkit);
      if (!Ctor) {
        unavailable = true;
        return;
      }
      try {
        ctx = new Ctor();
      } catch {
        unavailable = true;
        ctx = null;
        return;
      }
      buildGraph(ctx);
    }
    if (ctx.state === 'suspended' || ctx.state === 'interrupted') void ctx.resume();
  }

  function setFlight(state: FlightState): void {
    if (!ctx || !windFilter || !windGain || !beepOsc || !beepGain || !masterGain) return;

    const now = ctx.currentTime;
    const velocity = finiteOrZero(state.velocity);
    const vario = finiteOrZero(state.varioTotal);
    const flying = state.mode === 'flying';
    const speedFrac = clamp((velocity - WIND_MIN_SPEED_MS) / WIND_SPEED_RANGE_MS, 0, 1);

    windGain.gain.setTargetAtTime(flying ? speedFrac * WIND_MAX_GAIN : 0, now, TAU_S);
    windFilter.frequency.setTargetAtTime(
      FILTER_MIN_HZ + (FILTER_MAX_HZ - FILTER_MIN_HZ) * speedFrac,
      now,
      TAU_S,
    );
    masterGain.gain.setTargetAtTime(muted ? 0 : 1, now, TAU_S);

    // Stall aktifken bip oncelikli susar; ruzgar gain'i surer.
    if (!flying || state.stalled || vario <= 0.5) {
      beepGain.gain.setTargetAtTime(0, now, TAU_S);
      return;
    }
    if (now < nextBeepAt) return;

    beepOsc.frequency.setValueAtTime(Math.min(500 + vario * 150, 1400), now);
    const gain = beepGain.gain;
    gain.cancelScheduledValues(now);
    gain.setValueAtTime(0, now);
    gain.linearRampToValueAtTime(BEEP_MAX_GAIN, now + 0.01);
    gain.linearRampToValueAtTime(0, now + 0.01 + 0.15);
    nextBeepAt = now + clamp(1.2 - vario * 0.15, 0.35, 1.2);
  }

  function toggleMute(): boolean {
    muted = !muted;
    if (ctx && masterGain) {
      masterGain.gain.setTargetAtTime(muted ? 0 : 1, ctx.currentTime, TAU_S);
    }
    return muted;
  }

  return { setFlight, resume, toggleMute };
}
