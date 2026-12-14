// Saf uçuş fiziği. Three.js/DOM import etmek yasaktır (AGENTS.md değişmez 1).
// Sabitlerin tek kaynağı CONFIG'tir; değerler PLAN.md bölüm 5 tablosundandır.

export interface Thermal { x: number; z: number; radius: number; maxLift: number; topAgl: number }

export interface Env {
  terrainAt(x: number, z: number): { y: number; slopeDeg: number };
  thermals: readonly Thermal[];
}

export interface Input { pitch: number; roll: number; yaw: number } // her alan [-1, 1]

export type Mode = 'flying' | 'paused' | 'landed' | 'crashed';

export interface FlightState {
  pos: { x: number; y: number; z: number }; // metre; y = MSL
  headingDeg: number; // [0, 360)
  velocity: number; // [0, 75] m/s
  gammaDeg: number; // [-70°, +45°]
  pitchDeg: number; // [-35°, +25°]
  rollDeg: number; // [-70°, +70°]
  aoaDeg: number; // kırpılmış [-12°, +25°]
  stalled: boolean;
  varioAero: number; thermalLift: number; varioTotal: number; // m/s
  groundY: number; // son alt adımın zemin kotu (m)
  flightTimeS: number; distanceM: number; maxAltM: number; // istatistikler
  outOfBounds: boolean;
  mode: Mode;
  crashReason: string | null;
}

export const CONFIG = {
  massKg: 500,
  wingAreaM2: 18,
  airDensity: 1.225,
  gravity: 9.81,
  cd0: 0.011,
  inducedDragK: 0.02,
  clPerAoaDeg: 0.09,
  clMin: -0.8,
  clMax: 1.4,
  trimPitchDeg: 6,
  pitchInputRangeDeg: 22,
  pitchTargetMinDeg: -16,
  pitchTargetMaxDeg: 25,
  rollTargetMaxDeg: 50,
  pitchRateDegS: 45,
  rollRateDegS: 90,
  pitchMinDeg: -35,
  pitchMaxDeg: 25,
  rollMinDeg: -70,
  rollMaxDeg: 70,
  aoaMinDeg: -12,
  aoaMaxDeg: 25,
  stallAoaDeg: 15,
  stallExitAoaDeg: 12,
  stallSpeedMs: 17.8,
  stallExitSpeedMs: 19.5,
  stalledClFactor: 0.5,
  stallPitchDropDegS: 25,
  stallWingDropDegS: 12,
  gammaMinDeg: -70,
  gammaMaxDeg: 45,
  velocityMinMs: 0,
  velocityMaxMs: 75,
  landingMaxSinkMs: 1.5,
  landingMaxRollDeg: 12,
  landingMinPitchDeg: -8,
  landingMaxSlopeDeg: 15,
  severeSinkMs: 3.0,
  worldLimitM: 3900,
  worldWarnLimitM: 3600,
  thermalMaxTotalLiftMs: 6,
  thermalEnvelopeFadeM: 400,
  thermalGroundFadeM: 10,
  rolloutTauS: 0.7,
  rolloutStopSpeedMs: 0.1,
  contactOffsetM: 0.6,
  yawInputRateDegS: 6,
  minSpeedForCalcMs: 5,
  minCosGamma: 0.3,
  spawnAglM: 1200,
  spawnSpeedMs: 25,
  spawnGammaDeg: -2,
} as const;

// PLAN.md bölüm 6 tablosu (6 kolon), topAgl = 1800 m.
export const THERMALS: readonly Thermal[] = [
  { x: 0, z: -700, radius: 140, maxLift: 3.2, topAgl: 1800 },
  { x: -1400, z: -1200, radius: 110, maxLift: 2.4, topAgl: 1800 },
  { x: 1500, z: -900, radius: 130, maxLift: 3.0, topAgl: 1800 },
  { x: -1800, z: 900, radius: 150, maxLift: 3.6, topAgl: 1800 },
  { x: 1200, z: 1400, radius: 120, maxLift: 2.6, topAgl: 1800 },
  { x: 300, z: -1900, radius: 100, maxLift: 2.2, topAgl: 1800 },
];

export function createInitialState(env: Env): FlightState {
  void env;
  throw new Error('not implemented');
}

export function stepFlight(state: FlightState, input: Input, dt: number, env: Env): FlightState {
  void state; void input; void dt; void env;
  throw new Error('not implemented');
}

export function togglePause(state: FlightState): FlightState {
  void state;
  throw new Error('not implemented');
}

export function nextStalled(stalled: boolean, aoaDeg: number, v: number): boolean {
  void stalled; void aoaDeg; void v;
  throw new Error('not implemented');
}

export function classifyTouchdown(
  state: FlightState,
  ground: { y: number; slopeDeg: number },
): { mode: 'landed' } | { mode: 'crashed'; reason: string } {
  void state; void ground;
  throw new Error('not implemented');
}

export function thermalLiftAt(pos: { x: number; y: number; z: number }, env: Env): number {
  void pos; void env;
  throw new Error('not implemented');
}
