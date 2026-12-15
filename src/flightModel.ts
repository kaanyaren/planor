// Saf uçuş fiziği. Three.js/DOM import etmek yasaktır (AGENTS.md değişmez 1).
// Sabitlerin tek kaynağı CONFIG'tir; değerler PLAN.md bölüm 5 tablosundandır.

export interface Thermal { x: number; z: number; radius: number; maxLift: number; topAgl: number }

export interface Env {
  terrainAt(x: number, z: number): { y: number; slopeDeg: number };
  thermals: readonly Thermal[];
}

export interface Input { pitch: number; roll: number; yaw: number; brake?: number } // her alan [-1, 1]; brake [0, 1]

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
  speedbrake: boolean;
  overspeedLevel: 0 | 1 | 2;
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
  groundEffectHeightM: 12,
  groundEffectDragMin: 0.45,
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
  speedbrakeCd: 0.05,
  overspeedWarnMs: 60,
  overspeedExitMs: 56,
  overspeedCritMs: 70,
  overspeedCritExitMs: 66,
  landingMaxSinkMs: 2.0,
  landingMaxRollDeg: 12,
  landingMinPitchDeg: -8,
  landingMaxSlopeDeg: 15,
  severeSinkMs: 3.0,
  worldLimitM: 30000,
  worldWarnLimitM: 27000,
  thermalMaxTotalLiftMs: 6,
  thermalFalloffPower: 4,
  thermalEnvelopeFadeM: 400,
  thermalGroundFadeM: 10,
  rolloutTauS: 0.7,
  rolloutBrakeTauS: 0.25,
  rolloutSteerDegS: 25,
  rolloutYawDegS: 12,
  rolloutStopSpeedMs: 0.1,
  rolloutLevelRateDegS: 30,
  contactOffsetM: 0.6,
  yawInputRateDegS: 6,
  minSpeedForCalcMs: 5,
  minCosGamma: 0.3,
  spawnAglM: 1200,
  spawnSpeedMs: 25,
  spawnGammaDeg: -2,
} as const;

// PLAN.md bölüm 6 tablosu (6 kolon), topAgl = 1800 m.
// Spawn termali (0, -700) belirgin güçlüdür; yarıçaplar ~25° yatışlı
// dairenin (R ≈ 140 m) tamamını plato içinde tutacak büyüklüktedir.
export const THERMALS: readonly Thermal[] = [
  { x: 0, z: -700, radius: 240, maxLift: 4.8, topAgl: 1800 },
  { x: -1400, z: -1200, radius: 180, maxLift: 3.6, topAgl: 1800 },
  { x: 1500, z: -900, radius: 210, maxLift: 4.3, topAgl: 1800 },
  { x: -1800, z: 900, radius: 240, maxLift: 5.0, topAgl: 1800 },
  { x: 1200, z: 1400, radius: 195, maxLift: 3.8, topAgl: 1800 },
  { x: 300, z: -1900, radius: 165, maxLift: 3.2, topAgl: 1800 },
];

const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function sanitizeInput(value: number): number {
  return Number.isFinite(value) ? clamp(value, -1, 1) : 0;
}

export function createInitialState(env: Env): FlightState {
  const groundY = env.terrainAt(0, 0).y;
  const y = groundY + CONFIG.spawnAglM;
  const varioAero = CONFIG.spawnSpeedMs * Math.sin(CONFIG.spawnGammaDeg * DEG_TO_RAD);
  return {
    pos: { x: 0, y, z: 0 },
    headingDeg: 0,
    velocity: CONFIG.spawnSpeedMs,
    gammaDeg: CONFIG.spawnGammaDeg,
    pitchDeg: CONFIG.trimPitchDeg,
    rollDeg: 0,
    aoaDeg: CONFIG.trimPitchDeg - CONFIG.spawnGammaDeg,
    stalled: false,
    speedbrake: false,
    overspeedLevel: 0,
    varioAero,
    thermalLift: 0,
    varioTotal: varioAero,
    groundY,
    flightTimeS: 0,
    distanceM: 0,
    maxAltM: y,
    outOfBounds: false,
    mode: 'flying',
    crashReason: null,
  };
}

export function stepFlight(state: FlightState, input: Input, dt: number, env: Env): FlightState {
  if (!Number.isFinite(dt) || dt <= 0) return state;
  if (state.mode === 'paused' || state.mode === 'crashed') return state;
  if (state.mode === 'landed') {
    // Yuvarlanma: hava kuvveti yok; pitch fren, roll/yaw yönlendirme; istatistikler donar.
    const pitchInput = sanitizeInput(input.pitch);
    const rollInput = sanitizeInput(input.roll);
    const yawInput = sanitizeInput(input.yaw);
    const brakeInput = sanitizeInput(input.brake ?? 0);
    state.speedbrake = brakeInput > 0.5;
    const tau = pitchInput >= 0.5 ? CONFIG.rolloutBrakeTauS : CONFIG.rolloutTauS;
    const decay = Math.exp(-dt / tau);
    state.velocity *= decay;
    if (state.velocity < CONFIG.rolloutStopSpeedMs) state.velocity = 0;
    state.overspeedLevel = nextOverspeedLevel(state.overspeedLevel, state.velocity);
    const steerDeltaDeg =
      (rollInput * CONFIG.rolloutSteerDegS + yawInput * CONFIG.rolloutYawDegS) *
      clamp(state.velocity / 15, 0, 1) *
      dt;
    state.headingDeg = (((state.headingDeg + steerDeltaDeg) % 360) + 360) % 360;
    const headingRad = state.headingDeg * DEG_TO_RAD;
    state.pos.x = clamp(state.pos.x + Math.sin(headingRad) * state.velocity * dt, -CONFIG.worldLimitM, CONFIG.worldLimitM);
    state.pos.z = clamp(state.pos.z - Math.cos(headingRad) * state.velocity * dt, -CONFIG.worldLimitM, CONFIG.worldLimitM);
    state.outOfBounds = Math.abs(state.pos.x) > CONFIG.worldWarnLimitM || Math.abs(state.pos.z) > CONFIG.worldWarnLimitM;
    const ground = env.terrainAt(state.pos.x, state.pos.z);
    state.groundY = ground.y;
    state.pos.y = ground.y + CONFIG.contactOffsetM;
    const levelStep = CONFIG.rolloutLevelRateDegS * dt;
    state.pitchDeg += clamp(-state.pitchDeg, -levelStep, levelStep);
    state.rollDeg += clamp(-state.rollDeg, -levelStep, levelStep);
    state.varioAero *= decay;
    state.varioTotal *= decay;
    state.thermalLift = 0;
    return state;
  }

  const pitchInput = sanitizeInput(input.pitch);
  const rollInput = sanitizeInput(input.roll);
  const yawInput = sanitizeInput(input.yaw);
  const brakeInput = sanitizeInput(input.brake ?? 0);

  // 1. Tutum: hız sınırlı yaklaşım, sonra durum sınırları.
  const pitchTarget = clamp(
    CONFIG.trimPitchDeg + pitchInput * CONFIG.pitchInputRangeDeg,
    CONFIG.pitchTargetMinDeg,
    CONFIG.pitchTargetMaxDeg,
  );
  const rollTarget = rollInput * CONFIG.rollTargetMaxDeg;
  state.pitchDeg = clamp(
    state.pitchDeg + clamp(pitchTarget - state.pitchDeg, -CONFIG.pitchRateDegS * dt, CONFIG.pitchRateDegS * dt),
    CONFIG.pitchMinDeg,
    CONFIG.pitchMaxDeg,
  );
  state.rollDeg = clamp(
    state.rollDeg + clamp(rollTarget - state.rollDeg, -CONFIG.rollRateDegS * dt, CONFIG.rollRateDegS * dt),
    CONFIG.rollMinDeg,
    CONFIG.rollMaxDeg,
  );

  // 2. Hücum açısı ve stall; düşürme etkileri aynı alt adımda uygulanır.
  const aoaDeg = clamp(state.pitchDeg - state.gammaDeg, CONFIG.aoaMinDeg, CONFIG.aoaMaxDeg);
  state.aoaDeg = aoaDeg;
  state.stalled = nextStalled(state.stalled, aoaDeg, state.velocity);
  if (state.stalled) {
    state.pitchDeg = clamp(state.pitchDeg - CONFIG.stallPitchDropDegS * dt, CONFIG.pitchMinDeg, CONFIG.pitchMaxDeg);
    state.rollDeg = clamp(
      state.rollDeg + (state.rollDeg >= 0 ? 1 : -1) * CONFIG.stallWingDropDegS * dt,
      CONFIG.rollMinDeg,
      CONFIG.rollMaxDeg,
    );
  }

  // 3. Kuvvetler. Stall lift'i yarıya indirir; sürükleme nominal Cl'den hesaplanır.
  // Yer etkisi: AGL kuvvetlerden önce tek terrainAt çağrısıyla; yalnızca indüklenmiş sürükleme ölçeklenir, Cl/L etkilenmez.
  const aglM = state.pos.y - env.terrainAt(state.pos.x, state.pos.z).y;
  const kEff =
    CONFIG.inducedDragK *
    (CONFIG.groundEffectDragMin +
      (1 - CONFIG.groundEffectDragMin) * clamp(aglM / CONFIG.groundEffectHeightM, 0, 1));
  const clNominal = clamp(CONFIG.clPerAoaDeg * aoaDeg, CONFIG.clMin, CONFIG.clMax);
  const cl = state.stalled ? clNominal * CONFIG.stalledClFactor : clNominal;
  const velocityBefore = state.velocity;
  const q = 0.5 * CONFIG.airDensity * velocityBefore * velocityBefore;
  const lift = q * CONFIG.wingAreaM2 * cl;
  const drag = q * CONFIG.wingAreaM2 * (CONFIG.cd0 + kEff * clNominal * clNominal + CONFIG.speedbrakeCd * brakeInput);
  state.speedbrake = brakeInput > 0.5;
  const rollRad = state.rollDeg * DEG_TO_RAD;

  // 4. Uçuş yolu açısı γ.
  const gammaRadBefore = state.gammaDeg * DEG_TO_RAD;
  const gammaDeltaDeg = (
    (lift * Math.cos(rollRad) - CONFIG.massKg * CONFIG.gravity * Math.cos(gammaRadBefore)) /
      (CONFIG.massKg * Math.max(velocityBefore, CONFIG.minSpeedForCalcMs)) *
      dt
  ) * RAD_TO_DEG;
  state.gammaDeg = clamp(state.gammaDeg + gammaDeltaDeg, CONFIG.gammaMinDeg, CONFIG.gammaMaxDeg);
  const gammaRad = state.gammaDeg * DEG_TO_RAD;

  // 5. Hız.
  state.velocity = clamp(
    state.velocity + (-drag / CONFIG.massKg - CONFIG.gravity * Math.sin(gammaRad)) * dt,
    CONFIG.velocityMinMs,
    CONFIG.velocityMaxMs,
  );
  state.overspeedLevel = nextOverspeedLevel(state.overspeedLevel, state.velocity);

  // 6. Yön; heading [0, 360)'a sarılır.
  const turnRadS = (lift * Math.sin(rollRad)) /
    (CONFIG.massKg * Math.max(state.velocity, CONFIG.minSpeedForCalcMs) * Math.max(Math.cos(gammaRad), CONFIG.minCosGamma));
  const headingDeltaDeg = (turnRadS + yawInput * CONFIG.yawInputRateDegS * DEG_TO_RAD) * dt * RAD_TO_DEG;
  state.headingDeg = (((state.headingDeg + headingDeltaDeg) % 360) + 360) % 360;

  // 7. Dikey hız ve termal.
  state.varioAero = state.velocity * Math.sin(gammaRad);
  state.thermalLift = thermalLiftAt(state.pos, env);
  state.varioTotal = state.varioAero + state.thermalLift;

  // 8. Konum ve dünya sınırı.
  const vh = state.velocity * Math.cos(gammaRad);
  const headingRad = state.headingDeg * DEG_TO_RAD;
  state.pos.x = clamp(state.pos.x + Math.sin(headingRad) * vh * dt, -CONFIG.worldLimitM, CONFIG.worldLimitM);
  state.pos.z = clamp(state.pos.z - Math.cos(headingRad) * vh * dt, -CONFIG.worldLimitM, CONFIG.worldLimitM);
  state.pos.y += state.varioTotal * dt;
  state.outOfBounds = Math.abs(state.pos.x) > CONFIG.worldWarnLimitM || Math.abs(state.pos.z) > CONFIG.worldWarnLimitM;

  // 9. İstatistikler; yalnızca flying'de (diğer modlar yukarıda döndü).
  state.flightTimeS += dt;
  state.distanceM += vh * dt;
  state.maxAltM = Math.max(state.maxAltM, state.pos.y);

  // 10. Zemin (J): temas oturur, tek karar fonksiyonuna göre mod geçer.
  const ground = env.terrainAt(state.pos.x, state.pos.z);
  state.groundY = ground.y;
  if (state.pos.y <= ground.y + CONFIG.contactOffsetM) {
    state.pos.y = ground.y + CONFIG.contactOffsetM;
    const result = classifyTouchdown(state, ground);
    if (result.mode === 'landed') {
      state.mode = 'landed';
      state.thermalLift = 0;
    } else {
      state.mode = 'crashed';
      state.crashReason = result.reason;
      state.thermalLift = 0; // varioAero/varioTotal bu alt adımdaki değerle donar
    }
  }
  return state;
}

export function togglePause(state: FlightState): FlightState {
  if (state.mode === 'flying') state.mode = 'paused';
  else if (state.mode === 'paused') state.mode = 'flying';
  return state;
}

export function nextStalled(stalled: boolean, aoaDeg: number, v: number): boolean {
  if (aoaDeg > CONFIG.stallAoaDeg || v < CONFIG.stallSpeedMs) return true;
  if (aoaDeg <= CONFIG.stallExitAoaDeg && v >= CONFIG.stallExitSpeedMs) return false;
  return stalled;
}

// Histerezis: uyarı eşikte gidip gelmesin diye çıkışlar girişlerin 4 m/s altında.
export function nextOverspeedLevel(prev: 0 | 1 | 2, v: number): 0 | 1 | 2 {
  if (v >= CONFIG.overspeedCritMs) return 2;
  if (prev === 2 && v >= CONFIG.overspeedCritExitMs) return 2;
  if (v >= CONFIG.overspeedWarnMs) return 1;
  if (prev >= 1 && v >= CONFIG.overspeedExitMs) return 1;
  return 0;
}

export function classifyTouchdown(
  state: FlightState,
  ground: { y: number; slopeDeg: number },
): { mode: 'landed' } | { mode: 'crashed'; reason: string } {
  if (ground.slopeDeg > CONFIG.landingMaxSlopeDeg) return { mode: 'crashed', reason: 'Eğimli zemine iniş' };
  if (Math.abs(state.rollDeg) > CONFIG.landingMaxRollDeg) return { mode: 'crashed', reason: 'Yatışla temas' };
  if (state.pitchDeg < CONFIG.landingMinPitchDeg) return { mode: 'crashed', reason: 'Burunla temas' };
  if (state.varioTotal <= -CONFIG.severeSinkMs) return { mode: 'crashed', reason: 'Çok sert iniş' };
  if (state.varioTotal < -CONFIG.landingMaxSinkMs) return { mode: 'crashed', reason: 'Sert iniş' };
  return { mode: 'landed' };
}

export function thermalLiftAt(pos: { x: number; y: number; z: number }, env: Env): number {
  const groundY = env.terrainAt(pos.x, pos.z).y;
  const agl = Math.max(0, pos.y - groundY);
  let total = 0;
  for (const t of env.thermals) {
    const d = Math.hypot(pos.x - t.x, pos.z - t.z);
    // Süper-gauss plato: d = 0,5r'de %94, d = r'de %37; dairede ortalama lift korunur.
    const falloff = Math.exp(-((d / t.radius) ** CONFIG.thermalFalloffPower));
    const upperEnvelope = clamp((t.topAgl - agl) / CONFIG.thermalEnvelopeFadeM, 0, 1);
    const lowerEnvelope = clamp(agl / CONFIG.thermalGroundFadeM, 0, 1);
    total += t.maxLift * falloff * upperEnvelope * lowerEnvelope;
  }
  return Math.min(total, CONFIG.thermalMaxTotalLiftMs);
}
