import { describe, expect, it } from 'vitest';
import {
  CONFIG,
  THERMALS,
  classifyTouchdown,
  createInitialState,
  nextOverspeedLevel,
  nextStalled,
  stepFlight,
  thermalLiftAt,
  togglePause,
  type Env,
  type FlightState,
  type Input,
} from './flightModel';

const DT = 1 / 60;
const NEUTRAL: Input = { pitch: 0, roll: 0, yaw: 0 };

const flatEnv: Env = {
  terrainAt: () => ({ y: 0, slopeDeg: 0 }),
  thermals: [],
};

const thermalEnv: Env = {
  terrainAt: () => ({ y: 0, slopeDeg: 0 }),
  thermals: THERMALS,
};

function stepMany(state: FlightState, input: Input, steps: number, env: Env = flatEnv): FlightState {
  for (let i = 0; i < steps; i++) stepFlight(state, input, DT, env);
  return state;
}

function expectAllFinite(state: FlightState): void {
  const values = [
    state.pos.x, state.pos.y, state.pos.z,
    state.headingDeg, state.velocity, state.gammaDeg,
    state.pitchDeg, state.rollDeg, state.aoaDeg,
    state.varioAero, state.thermalLift, state.varioTotal,
    state.groundY, state.flightTimeS, state.distanceM, state.maxAltM,
  ];
  for (const v of values) expect(Number.isFinite(v)).toBe(true);
}

function headingDeltaDeg(from: number, to: number): number {
  return (((to - from) % 360) + 540) % 360 - 180;
}

describe('başlangıç koşulu', () => {
  it('spawn tablosunu birebir kurar', () => {
    const env: Env = { terrainAt: () => ({ y: 100, slopeDeg: 0 }), thermals: [] };
    const s = createInitialState(env);
    expect(s.pos).toEqual({ x: 0, y: 1300, z: 0 });
    expect(s.headingDeg).toBe(0);
    expect(s.pitchDeg).toBe(CONFIG.trimPitchDeg);
    expect(s.rollDeg).toBe(0);
    expect(s.gammaDeg).toBe(CONFIG.spawnGammaDeg);
    expect(s.velocity).toBe(CONFIG.spawnSpeedMs);
    expect(s.aoaDeg).toBe(8);
    expect(s.stalled).toBe(false);
    expect(s.varioAero).toBeCloseTo(25 * Math.sin(-2 * Math.PI / 180), 10);
    expect(s.varioAero).toBeCloseTo(-0.87, 1);
    expect(s.thermalLift).toBe(0);
    expect(s.varioTotal).toBe(s.varioAero);
    expect(s.groundY).toBe(100);
    expect(s.flightTimeS).toBe(0);
    expect(s.distanceM).toBe(0);
    expect(s.maxAltM).toBe(1300);
    expect(s.outOfBounds).toBe(false);
    expect(s.mode).toBe('flying');
    expect(s.crashReason).toBeNull();
  });
});

describe('test 1 — nötr çubuk dengesi (trim)', () => {
  it('600 adım sonunda trim aralığında kalır, stall olmaz', () => {
    const s = stepMany(createInitialState(flatEnv), NEUTRAL, 600);
    expect(s.varioTotal).toBeGreaterThanOrEqual(-1.2);
    expect(s.varioTotal).toBeLessThanOrEqual(-0.4);
    expect(s.velocity).toBeGreaterThanOrEqual(22);
    expect(s.velocity).toBeLessThanOrEqual(28);
    const vh = s.velocity * Math.cos(s.gammaDeg * Math.PI / 180);
    expect(vh / Math.abs(s.varioAero)).toBeGreaterThan(25);
    expect(s.stalled).toBe(false);
  });
});

describe('test 2 — enerji', () => {
  it('pitch=-1 ile 4 s içinde hız > 32 m/s', () => {
    const s = createInitialState(flatEnv);
    let maxV = 0;
    for (let i = 0; i < 240; i++) {
      stepFlight(s, { pitch: -1, roll: 0, yaw: 0 }, DT, flatEnv);
      maxV = Math.max(maxV, s.velocity);
    }
    expect(maxV).toBeGreaterThan(32);
    expect(s.velocity).toBeGreaterThan(32);
  });

  it('pitch=+1 ile 2 s içinde stall ve hız düşüşü', () => {
    const s = createInitialState(flatEnv);
    let sawStall = false;
    let minV = s.velocity;
    for (let i = 0; i < 120; i++) {
      stepFlight(s, { pitch: 1, roll: 0, yaw: 0 }, DT, flatEnv);
      sawStall = sawStall || s.stalled;
      minV = Math.min(minV, s.velocity);
    }
    expect(sawStall).toBe(true);
    expect(s.stalled).toBe(true);
    expect(minV).toBeLessThan(24.5);
    expect(s.velocity).toBeLessThan(24.5);
  });
});

describe('test 3 — stall ve kurtuluş + histerezis', () => {
  it('nextStalled histerezis sınırları', () => {
    expect(nextStalled(true, 13, 19)).toBe(true);
    expect(nextStalled(true, 12, 19.5)).toBe(false);
    expect(nextStalled(false, 14.9, 20)).toBe(false);
    // Giriş sınırları da kilitlenir.
    expect(nextStalled(false, 15.1, 25)).toBe(true);
    expect(nextStalled(false, 10, 17.7)).toBe(true);
  });

  it('elle kurulu stall durumu 1 s içinde stall olur, pitch=-1 ile 8 s içinde kurtulur', () => {
    const s = createInitialState(flatEnv);
    s.velocity = 15;
    s.pitchDeg = 20;
    s.gammaDeg = 0;
    s.stalled = false;

    let sawStall = false;
    for (let i = 0; i < 60; i++) {
      stepFlight(s, { pitch: 1, roll: 0, yaw: 0 }, DT, flatEnv);
      sawStall = sawStall || s.stalled;
    }
    expect(sawStall).toBe(true);
    expect(s.stalled).toBe(true);

    stepMany(s, { pitch: -1, roll: 0, yaw: 0 }, 480);
    expect(s.stalled).toBe(false);
    expect(s.aoaDeg).toBeLessThan(12);
    expect(s.velocity).toBeGreaterThan(19.5);
  });
});

describe('test 4 — yön işareti ve dönüşte batma', () => {
  it('roll=+0.6 heading\'i artırır, roll=-0.6 azaltır', () => {
    const right = stepMany(createInitialState(flatEnv), { pitch: 0, roll: 0.6, yaw: 0 }, 120);
    expect(headingDeltaDeg(0, right.headingDeg)).toBeGreaterThan(0);

    const left = stepMany(createInitialState(flatEnv), { pitch: 0, roll: -0.6, yaw: 0 }, 120);
    expect(headingDeltaDeg(0, left.headingDeg)).toBeLessThan(0);
  });

  it('roll=1 yerleşmiş dönüşte sink düz süzülüşten belirgin büyük', () => {
    const straight = stepMany(createInitialState(flatEnv), NEUTRAL, 600);
    const straightSink = -straight.varioTotal;

    const turn = stepMany(createInitialState(flatEnv), { pitch: 0, roll: 1, yaw: 0 }, 600);
    const turnSink = -turn.varioTotal;

    expect(turnSink).toBeGreaterThan(straightSink + 0.3);
    expect(turnSink).toBeGreaterThan(1.2);
  });
});

describe('test 5 — tutum işareti regresyonu', () => {
  it('pitch=+1 pitchDeg artırır, roll=+1 rollDeg artırır', () => {
    const pitched = stepMany(createInitialState(flatEnv), { pitch: 1, roll: 0, yaw: 0 }, 10);
    expect(pitched.pitchDeg).toBeGreaterThan(CONFIG.trimPitchDeg);

    const rolled = stepMany(createInitialState(flatEnv), { pitch: 0, roll: 1, yaw: 0 }, 10);
    expect(rolled.rollDeg).toBeGreaterThan(0);
  });
});

describe('yer etkisi (ground effect)', () => {
  it('flare: AGL 4 m, AGL 80 m\'ye göre 180 adımda belirgin daha az irtifa kaybeder', () => {
    const flare: Input = { pitch: 0.7, roll: 0, yaw: 0 };
    const run = (agl: number) => {
      const s = createInitialState(flatEnv);
      s.pos.y = agl;
      return stepMany(s, flare, 180);
    };
    const low = run(4);
    const high = run(80);
    expect(low.mode).toBe('flying');
    expect(high.mode).toBe('flying');
    // Ölçülen kayıplar: alçak ≈1,575 m, yüksek ≈2,079 m (fark ≈0,505 m); marj 0,3 m.
    // Sürekli çekme pitch hızı (45°/s) γ yanıtını aştığı için stall'a girer; fark yine de
    // nominal Cl'den hesaplanan indüklenmiş sürüklemede görülür (GE çarpanı Cl'e dokunmaz).
    expect(4 - low.pos.y).toBeLessThan(80 - high.pos.y - 0.3);
  });
});

describe('test 6 — termal (gerçek THERMALS)', () => {
  const first = THERMALS[0]!;

  it('merkez lift, yarıçap ötesinin 2 katından büyük', () => {
    const center = thermalLiftAt({ x: first.x, y: 100, z: first.z }, thermalEnv);
    const atRadius = thermalLiftAt({ x: first.x + first.radius, y: 100, z: first.z }, thermalEnv);
    expect(center).toBeGreaterThan(atRadius * 2);
    expect(center).toBeLessThanOrEqual(CONFIG.thermalMaxTotalLiftMs);
    // Süper-gauss plato: yarıçapın yarısında lift merkezinkinin %85'inden büyük kalır.
    const atHalfRadius = thermalLiftAt({ x: first.x + first.radius / 2, y: 100, z: first.z }, thermalEnv);
    expect(atHalfRadius).toBeGreaterThan(center * 0.85);
  });

  it('spawn termali çevresinde dairede 60 s içinde en az 100 m kazanır', () => {
    const s = createInitialState(thermalEnv);
    // Daire: merkez spawn termali, R = 140 m; güney noktasından doğuya teğet başla.
    s.pos = { x: first.x, y: 400, z: first.z + 140 };
    s.headingDeg = 90;
    s.velocity = 25;
    s.gammaDeg = CONFIG.spawnGammaDeg;
    s.pitchDeg = CONFIG.trimPitchDeg;
    s.rollDeg = 0;
    const startY = s.pos.y;
    const orbitR = 140;
    for (let i = 0; i < 60 * 60; i++) {
      // Oyuncu gibi merkezle: polar açının ilerisindeki daire noktasına dümenle/roll ile yönel.
      // Roll girdisi ±0,5 ile sınırlı (bank hedefi en çok ~25°); pitch nötr (trim).
      const dx = s.pos.x - first.x;
      const dz = s.pos.z - first.z;
      const polar = Math.atan2(dz, dx);
      const targetPolar = polar - 0.45; // doğu teğeti yönünde (azalan polar açı) ilerle
      const tx = first.x + Math.cos(targetPolar) * orbitR;
      const tz = first.z + Math.sin(targetPolar) * orbitR;
      const desiredDeg = (Math.atan2(tx - s.pos.x, -(tz - s.pos.z)) * 180) / Math.PI;
      const errDeg = (((desiredDeg - s.headingDeg) % 360) + 540) % 360 - 180;
      const roll = Math.min(0.5, Math.max(-0.5, errDeg / 45));
      stepFlight(s, { pitch: 0, roll, yaw: 0 }, DT, thermalEnv);
    }
    expectAllFinite(s);
    expect(s.mode).toBe('flying');
    expect(s.stalled).toBe(false);
    expect(s.pos.y - startY).toBeGreaterThanOrEqual(100);
  });

  it('merkezde varioTotal > 0 olur', () => {
    const s = createInitialState(thermalEnv);
    s.pos = { x: first.x, y: 100, z: first.z };
    stepFlight(s, NEUTRAL, DT, thermalEnv);
    expect(s.thermalLift).toBeGreaterThan(0);
    expect(s.varioTotal).toBeGreaterThan(0);
  });

  it('toplam katkı 6 m/s tavanını geçmez (üst üste binen kolonlar)', () => {
    const overlapping: Env = {
      terrainAt: () => ({ y: 0, slopeDeg: 0 }),
      thermals: [first, first],
    };
    expect(thermalLiftAt({ x: first.x, y: 100, z: first.z }, overlapping)).toBeLessThanOrEqual(6);
    expect(thermalLiftAt({ x: first.x, y: 100, z: first.z }, thermalEnv)).toBeLessThanOrEqual(6);
  });

  it('AGL 10 m altında söner, topAgl üstünde sıfırdır', () => {
    const at100 = thermalLiftAt({ x: first.x, y: 100, z: first.z }, thermalEnv);
    const at5 = thermalLiftAt({ x: first.x, y: 5, z: first.z }, thermalEnv);
    const atGround = thermalLiftAt({ x: first.x, y: 0, z: first.z }, thermalEnv);
    expect(at5).toBeLessThan(at100);
    expect(atGround).toBe(0);
    expect(thermalLiftAt({ x: first.x, y: 1900, z: first.z }, thermalEnv)).toBe(0);
    expect(thermalLiftAt({ x: first.x, y: first.topAgl, z: first.z }, thermalEnv)).toBe(0);
  });
});

describe('test 7 — zemin geçişleri (classifyTouchdown)', () => {
  function directCase(patch: Partial<FlightState>, slopeDeg: number) {
    const s = createInitialState(flatEnv);
    Object.assign(s, patch);
    const before = structuredClone(s);
    const result = classifyTouchdown(s, { y: 0, slopeDeg });
    expect(s).toEqual(before); // saf: durumu değiştirmez
    return result;
  }

  it('öncelik tablosu ve kapsayıcı sınırlar', () => {
    const landed = { mode: 'landed' } as const;
    const crashed = (reason: string) => ({ mode: 'crashed', reason }) as const;
    const mild = { pitchDeg: 6, rollDeg: 0, varioTotal: -1.0 };
    expect(directCase(mild, 0)).toEqual(landed);
    expect(directCase({ ...mild, varioTotal: -1.8 }, 0)).toEqual(landed);
    expect(directCase({ ...mild, varioTotal: -2.2 }, 0)).toEqual(crashed('Sert iniş'));
    expect(directCase({ ...mild, varioTotal: -3.5 }, 0)).toEqual(crashed('Çok sert iniş'));
    expect(directCase({ ...mild, rollDeg: 20 }, 0)).toEqual(crashed('Yatışla temas'));
    expect(directCase({ ...mild, pitchDeg: -12 }, 0)).toEqual(crashed('Burunla temas'));
    expect(directCase(mild, 20)).toEqual(crashed('Eğimli zemine iniş'));
    // Çoklu ihlal: tek sebep, eğim en yüksek öncelikli.
    expect(directCase({ pitchDeg: -12, rollDeg: 20, varioTotal: -3.5 }, 20)).toEqual(crashed('Eğimli zemine iniş'));
    // Sınırlar kapsayıcıdır: pitch=-8, roll=±12, slope=15, varioTotal=-2.0 landed; -3.0 çok sert.
    expect(directCase({ ...mild, pitchDeg: -8 }, 0)).toEqual(landed);
    expect(directCase({ ...mild, rollDeg: 12 }, 0)).toEqual(landed);
    expect(directCase({ ...mild, rollDeg: -12 }, 0)).toEqual(landed);
    expect(directCase(mild, 15)).toEqual(landed);
    expect(directCase({ ...mild, varioTotal: -2.0 }, 0)).toEqual(landed);
    expect(directCase({ ...mild, varioTotal: -3.0 }, 0)).toEqual(crashed('Çok sert iniş'));
  });

  function nearGround(sinkMs: number, env: Env = flatEnv): FlightState {
    const s = createInitialState(env);
    s.pos.y = CONFIG.contactOffsetM + 0.01;
    s.velocity = 25;
    s.gammaDeg = (Math.asin(-sinkMs / 25) * 180) / Math.PI;
    s.pitchDeg = CONFIG.trimPitchDeg;
    s.rollDeg = 0;
    return s;
  }

  it('stepFlight entegrasyonu: sink, yatış, burun, eğim ve öncelik', () => {
    const ok = nearGround(1.0);
    stepFlight(ok, NEUTRAL, DT, flatEnv);
    expect(ok.mode).toBe('landed');
    expect(ok.pos.y).toBe(CONFIG.contactOffsetM);
    expect(ok.crashReason).toBeNull();
    expect(ok.thermalLift).toBe(0);

    const firmOk = nearGround(1.8);
    stepFlight(firmOk, NEUTRAL, DT, flatEnv);
    expect(firmOk.mode).toBe('landed');
    expect(firmOk.crashReason).toBeNull();

    const firm = nearGround(2.2);
    stepFlight(firm, NEUTRAL, DT, flatEnv);
    expect(firm.mode).toBe('crashed');
    expect(firm.crashReason).toBe('Sert iniş');
    expect(firm.pos.y).toBe(CONFIG.contactOffsetM);
    expect(firm.thermalLift).toBe(0);
    const frozen = structuredClone(firm);
    stepFlight(firm, NEUTRAL, DT, flatEnv);
    expect(firm).toEqual(frozen);

    const severe = nearGround(3.5);
    stepFlight(severe, NEUTRAL, DT, flatEnv);
    expect(severe.mode).toBe('crashed');
    expect(severe.crashReason).toBe('Çok sert iniş');

    const rolled = nearGround(1.0);
    rolled.rollDeg = 20;
    stepFlight(rolled, { pitch: 0, roll: 0.4, yaw: 0 }, DT, flatEnv);
    expect(rolled.crashReason).toBe('Yatışla temas');

    const nose = nearGround(1.0);
    nose.pitchDeg = -12;
    stepFlight(nose, { pitch: -1, roll: 0, yaw: 0 }, DT, flatEnv);
    expect(nose.crashReason).toBe('Burunla temas');

    const slopeEnv: Env = { terrainAt: () => ({ y: 0, slopeDeg: 20 }), thermals: [] };
    const sloped = nearGround(1.0, slopeEnv);
    stepFlight(sloped, NEUTRAL, DT, slopeEnv);
    expect(sloped.crashReason).toBe('Eğimli zemine iniş');

    const slopedRolled = nearGround(1.0, slopeEnv);
    slopedRolled.rollDeg = 20;
    stepFlight(slopedRolled, { pitch: 0, roll: 0.4, yaw: 0 }, DT, slopeEnv);
    expect(slopedRolled.crashReason).toBe('Eğimli zemine iniş');
  });
});

describe('test 8 — iniş yuvarlanması', () => {
  function landedState(velocity: number, headingDeg: number): FlightState {
    const s = createInitialState(flatEnv);
    s.mode = 'landed';
    s.velocity = velocity;
    s.headingDeg = headingDeg;
    s.pos.y = CONFIG.contactOffsetM;
    s.pitchDeg = CONFIG.trimPitchDeg;
    s.rollDeg = 0;
    return s;
  }

  it('hız ve vario söner, pitch/roll 0\'a döner, istatistikler donar (fren+yönlendirme girdileri aktif)', () => {
    const s = createInitialState(flatEnv);
    s.pos.y = CONFIG.contactOffsetM + 0.01;
    s.velocity = 25;
    s.gammaDeg = (Math.asin(-1 / 25) * 180) / Math.PI;
    s.pitchDeg = CONFIG.trimPitchDeg;
    s.rollDeg = 10;
    stepFlight(s, { pitch: 0, roll: 0.2, yaw: 0 }, DT, flatEnv);
    expect(s.mode).toBe('landed');
    expect(s.rollDeg).toBeCloseTo(10, 10);

    const frozen = {
      flightTimeS: s.flightTimeS,
      distanceM: s.distanceM,
      maxAltM: s.maxAltM,
      headingDeg: s.headingDeg,
      gammaDeg: s.gammaDeg,
      aoaDeg: s.aoaDeg,
      stalled: s.stalled,
      velocity: s.velocity,
      varioAero: s.varioAero,
    };
    const adverse: Input = { pitch: 1, roll: -1, yaw: 1 };
    stepMany(s, adverse, 60);
    expect(s.velocity).toBeLessThan(frozen.velocity);
    expect(s.velocity).toBeGreaterThan(0);
    expect(s.pitchDeg).toBe(0);
    expect(s.rollDeg).toBe(0);
    // adverse: pitch=1 fren (τ=0,25), net yönlendirme roll·25+yaw·12 = −13°/s → heading azalır.
    expect(headingDeltaDeg(frozen.headingDeg, s.headingDeg)).toBeLessThan(-2);
    expect(s.gammaDeg).toBe(frozen.gammaDeg);
    expect(s.aoaDeg).toBe(frozen.aoaDeg);
    expect(s.stalled).toBe(frozen.stalled);
    expect(s.flightTimeS).toBe(frozen.flightTimeS);
    expect(s.distanceM).toBe(frozen.distanceM);
    expect(s.maxAltM).toBe(frozen.maxAltM);
    expect(s.pos.x).toBeLessThan(0);
    expect(s.pos.x).toBeGreaterThan(-2);
    expect(s.pos.z).toBeLessThan(0);
    expect(s.pos.y).toBe(CONFIG.contactOffsetM);
    expect(s.groundY).toBe(0);
    expect(Math.abs(s.varioAero)).toBeLessThan(Math.abs(frozen.varioAero));
    expect(s.thermalLift).toBe(0);

    stepMany(s, adverse, 240);
    expect(s.velocity).toBe(0);
    expect(Math.abs(s.varioAero)).toBeLessThan(0.01);
    expect(Math.abs(s.varioTotal)).toBeLessThan(0.01);
    expect(s.pos.y).toBe(CONFIG.contactOffsetM);
    expect(s.flightTimeS).toBe(frozen.flightTimeS);
    expect(s.distanceM).toBe(frozen.distanceM);
  });

  it('yuvarlanma freni: pitch=1, 2 s sonunda hızı frensiz duruma göre belirgin düşürür', () => {
    const braked = landedState(20, 0);
    const free = landedState(20, 0);
    stepMany(braked, { pitch: 1, roll: 0, yaw: 0 }, 120);
    stepMany(free, NEUTRAL, 120);
    expect(braked.velocity).toBe(0); // 20·exp(−2/0,25) < 0,1 durma eşiği
    expect(braked.velocity).toBeLessThan(free.velocity - 0.5);
    expect(free.velocity).toBeGreaterThan(0); // 20·exp(−2/0,7) ≈ 1,14
  });

  it('yuvarlanma yönlendirme: roll=1 heading\'i 2 s içinde belirgin artırır (sarma dahil)', () => {
    const s = landedState(20, 350);
    stepMany(s, { pitch: 0, roll: 1, yaw: 0 }, 120);
    // Ölçülen artış ≈21,0° (350° başlangıcıyla sarma dahil); marj 15°.
    expect(headingDeltaDeg(350, s.headingDeg)).toBeGreaterThan(15);
  });
});

describe('test 9 — dünya sınırı', () => {
  // Sınır 30000 m'ye büyüdüğünden dönüş bacağı uyarı sınırının (27000 m) altına inmek için
  // >3000 m kat eder; adım sayısı bu mesafeye göre artırıldı, yön/sınır iddiaları aynı.
  it('x sınırı: doğuda 30000\'e kırpılır, batıda 27000 altına döner', () => {
    const s = createInitialState(flatEnv);
    s.pos = { x: 29990, y: 2000, z: 0 };
    s.headingDeg = 90;
    s.velocity = 25;
    s.gammaDeg = CONFIG.spawnGammaDeg;
    s.pitchDeg = CONFIG.trimPitchDeg;
    s.rollDeg = 0;
    stepMany(s, NEUTRAL, 60);
    expect(s.pos.x).toBe(CONFIG.worldLimitM);
    expect(s.outOfBounds).toBe(true);

    s.headingDeg = 270;
    stepMany(s, NEUTRAL, 120);
    expect(s.pos.x).toBeLessThan(CONFIG.worldLimitM);
    stepMany(s, NEUTRAL, 12000);
    expect(s.pos.x).toBeLessThan(CONFIG.worldWarnLimitM);
    expect(s.outOfBounds).toBe(false);
  });

  it('z sınırı: güneyde 30000\'e kırpılır, kuzeyde 27000 altına döner', () => {
    const s = createInitialState(flatEnv);
    s.pos = { x: 0, y: 2000, z: 29990 };
    s.headingDeg = 180;
    s.velocity = 25;
    s.gammaDeg = CONFIG.spawnGammaDeg;
    s.pitchDeg = CONFIG.trimPitchDeg;
    s.rollDeg = 0;
    stepMany(s, NEUTRAL, 60);
    expect(s.pos.z).toBe(CONFIG.worldLimitM);
    expect(s.outOfBounds).toBe(true);

    s.headingDeg = 0;
    stepMany(s, NEUTRAL, 120);
    expect(s.pos.z).toBeLessThan(CONFIG.worldLimitM);
    stepMany(s, NEUTRAL, 12000);
    expect(s.pos.z).toBeLessThan(CONFIG.worldWarnLimitM);
    expect(s.outOfBounds).toBe(false);
  });
});

describe('test 10 — deterministik reset', () => {
  it('tohumlu LCG dizisi iki taze durumda bit-bit aynı, reset taze durumla aynı', () => {
    let seed = 0x12345678;
    const next = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const sequence: Input[] = Array.from({ length: 300 }, () => ({
      pitch: next() * 2 - 1,
      roll: next() * 2 - 1,
      yaw: next() * 2 - 1,
    }));
    const run = () => {
      const s = createInitialState(flatEnv);
      for (const input of sequence) stepFlight(s, input, DT, flatEnv);
      return s;
    };
    const a = run();
    const b = run();
    expect(b).toEqual(a);
    expect(JSON.stringify(b)).toBe(JSON.stringify(a));

    const reset = createInitialState(flatEnv);
    expect(reset).toEqual(createInitialState(flatEnv));
    for (const input of sequence) stepFlight(reset, input, DT, flatEnv);
    expect(reset).toEqual(a);
  });
});

describe('test 11 — duraklatma', () => {
  it('paused modunda stepFlight hiçbir şeyi değiştirmez', () => {
    const s = createInitialState(flatEnv);
    stepMany(s, NEUTRAL, 10);
    togglePause(s);
    expect(s.mode).toBe('paused');
    const before = structuredClone(s);
    const result = stepFlight(s, { pitch: 1, roll: 1, yaw: 1 }, DT, flatEnv);
    expect(result).toBe(s);
    expect(s).toEqual(before);
  });

  it('crashed modunda stepFlight hiçbir şeyi değiştirmez', () => {
    const s = createInitialState(flatEnv);
    s.mode = 'crashed';
    s.crashReason = 'test';
    const before = structuredClone(s);
    expect(stepFlight(s, NEUTRAL, DT, flatEnv)).toBe(s);
    expect(s).toEqual(before);
  });

  it('togglePause yalnızca flying <-> paused geçirir', () => {
    const s = createInitialState(flatEnv);
    togglePause(s);
    expect(s.mode).toBe('paused');
    togglePause(s);
    expect(s.mode).toBe('flying');

    for (const mode of ['landed', 'crashed'] as const) {
      const terminal = createInitialState(flatEnv);
      terminal.mode = mode;
      const before = structuredClone(terminal);
      togglePause(terminal);
      expect(terminal).toEqual(before);
      expect(terminal.mode).toBe(mode);
    }
  });
});

describe('test 12 — NaN güvenliği, girdi ve dt savunması', () => {
  it('uç koşullarda (v=0, γ=±70°, pitch ±35°) tüm alanlar sonlu', () => {
    for (const velocity of [0, 25]) {
      for (const gammaDeg of [-70, 70]) {
        for (const pitchDeg of [-35, 35]) {
          const s = createInitialState(flatEnv);
          s.velocity = velocity;
          s.gammaDeg = gammaDeg;
          s.pitchDeg = pitchDeg;
          stepMany(s, NEUTRAL, 30);
          expectAllFinite(s);
        }
      }
    }
  });

  it('NaN/±Infinity girdilerde tüm alanlar sonlu kalır', () => {
    const inputs: Input[] = [
      { pitch: Number.NaN, roll: Number.POSITIVE_INFINITY, yaw: Number.NaN },
      { pitch: Number.NEGATIVE_INFINITY, roll: Number.NaN, yaw: Number.POSITIVE_INFINITY },
    ];
    for (const input of inputs) {
      const s = stepMany(createInitialState(flatEnv), input, 60);
      expectAllFinite(s);
    }
  });

  it('±2 girdiler ±1 girdilerle aynı davranışı verir (kırpma)', () => {
    for (const sign of [1, -1] as const) {
      const clamped = stepMany(createInitialState(flatEnv), { pitch: sign, roll: sign, yaw: sign }, 60);
      const over = stepMany(createInitialState(flatEnv), { pitch: sign * 2, roll: sign * 2, yaw: sign * 2 }, 60);
      expectAllFinite(over);
      expect(over).toEqual(clamped);
    }
  });

  it('geçersiz dt durumu değiştirmeden döndürür', () => {
    for (const dt of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      const s = createInitialState(flatEnv);
      const before = structuredClone(s);
      expect(stepFlight(s, { pitch: 1, roll: 1, yaw: 1 }, dt, flatEnv)).toBe(s);
      expect(s).toEqual(before);
    }
  });
});

describe('test 13 — hava freni ve overspeed', () => {
  it('nextOverspeedLevel histerezis sınırları', () => {
    expect(nextOverspeedLevel(0, 59)).toBe(0);
    expect(nextOverspeedLevel(0, 60)).toBe(1);
    expect(nextOverspeedLevel(1, 59)).toBe(1);
    expect(nextOverspeedLevel(1, 55)).toBe(0);
    expect(nextOverspeedLevel(1, 70)).toBe(2);
    expect(nextOverspeedLevel(2, 67)).toBe(2);
    expect(nextOverspeedLevel(2, 65)).toBe(1);
    expect(nextOverspeedLevel(2, 56)).toBe(1);
    expect(nextOverspeedLevel(2, 55)).toBe(0);
  });

  it('başlangıç durumu brakesiz ve overspeedsiz başlar', () => {
    const s = createInitialState(flatEnv);
    expect(s.speedbrake).toBe(false);
    expect(s.overspeedLevel).toBe(0);
  });

  it('tam burun aşağıda fren hızı belirgin düşürür', () => {
    const free = stepMany(createInitialState(flatEnv), { pitch: -1, roll: 0, yaw: 0 }, 240);
    const braked = stepMany(createInitialState(flatEnv), { pitch: -1, roll: 0, yaw: 0, brake: 1 }, 240);
    expect(braked.speedbrake).toBe(true);
    expect(braked.velocity).toBeLessThan(free.velocity - 3);
  });

  it('nötr çubuk fren batışı belirgin artırır', () => {
    const free = stepMany(createInitialState(flatEnv), NEUTRAL, 600);
    const braked = stepMany(createInitialState(flatEnv), { pitch: 0, roll: 0, yaw: 0, brake: 1 }, 600);
    expect(braked.varioAero).toBeLessThan(free.varioAero - 0.5);
  });

  it('brake alanı yoksa brake:0 ile birebir aynı hızı verir', () => {
    const noBrakeField = stepMany(createInitialState(flatEnv), { pitch: -1, roll: 0, yaw: 0 }, 120);
    const zeroBrake = stepMany(createInitialState(flatEnv), { pitch: -1, roll: 0, yaw: 0, brake: 0 }, 120);
    expect(zeroBrake.velocity).toBe(noBrakeField.velocity);
  });

  it('brake: NaN brakesiz gibi davranır', () => {
    const free = stepMany(createInitialState(flatEnv), { pitch: -1, roll: 0, yaw: 0 }, 120);
    const nanBrake = stepMany(createInitialState(flatEnv), { pitch: -1, roll: 0, yaw: 0, brake: Number.NaN }, 120);
    expect(nanBrake.velocity).toBe(free.velocity);
    expect(nanBrake.speedbrake).toBe(false);
  });
});
