import * as THREE from 'three';
import { THERMALS, createInitialState, stepFlight, togglePause } from './flightModel';
import type { Env, FlightState, Input } from './flightModel';
import { createWorld, loadWorldData } from './world';
import type { WorldHandle } from './world';
import { createHud } from './hud';
import type { CameraMode, HudHandle } from './hud';
import { createAudio } from './audio';

// Pitch yönü: false = stick mantığı (S/↓ çekme = burun yukarı). İşaret çevirme yalnızca buradadır (AGENTS.md #4).
const INVERT_PITCH = false;

// --- Sabitler (PLAN.md bölüm 4, 8, 9) ---
const MAX_FRAME_DT_S = 0.033; // 33 ms kırpma
const MAX_PHYSICS_STEP_S = 1 / 60;
const CONTEXT_LOST_TEXT = 'WebGL bağlamı kaybedildi. Lütfen sayfayı yenileyin.';

const CHASE_DEFAULT_DIST_M = 14;
const CHASE_MIN_DIST_M = 8;
const CHASE_MAX_DIST_M = 25;
const CHASE_HEIGHT_M = 3;
const CHASE_TAU_S = 0.15;
const COCKPIT_HEAD_Y_M = 0.7; // pilot başı: kanopi içi, gövde ekseninde
const COCKPIT_HEAD_Z_M = -1.15;
const LOOK_AHEAD_M = 12;

const ORBIT_MIN_DIST_M = 5;
const ORBIT_MAX_DIST_M = 60;
const ORBIT_MIN_ELEV_RAD = (-10 * Math.PI) / 180;
const ORBIT_MAX_ELEV_RAD = (80 * Math.PI) / 180;

const DRAG_DECAY_TAU_S = 0.4;
const DRAG_RAD_PER_PX = 0.005;
const DRAG_PITCH_LIMIT_RAD = ORBIT_MAX_ELEV_RAD;
const GROUND_CLEARANCE_M = 1.5;

const WHEEL_LINE_PX = 16; // deltaMode 1 (satır)
const WHEEL_PAGE_PX = 800; // deltaMode 2 (sayfa)
const WHEEL_M_PER_UNIT = 0.02;
const WHEEL_MAX_STEP_M = 4;

const DEG_TO_RAD = Math.PI / 180;

const FLIGHT_CODES: ReadonlySet<string> = new Set([
  'KeyW', 'KeyA', 'KeyS', 'KeyD',
  'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
  'KeyQ', 'KeyE',
]);
const PREVENT_DEFAULT_CODES: ReadonlySet<string> = new Set([
  ...FLIGHT_CODES, 'KeyR', 'KeyP', 'KeyC', 'KeyM',
]);

// Ses: bağlam tembel kurulur; ilk girdide resume() çağrılır (4A).
const audio = createAudio();

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

// Küre tanımı (takip + serbest aynı): cam = target + dist*(cos(el)*sin(az), sin(el), cos(el)*cos(az)).
// Tersi: az = atan2(dx, dz), el = asin(dy/dist). Başlangıçta hud yardım için kendi KeyH dinleyicisini kurar; main H'ye dokunmaz.
async function boot(): Promise<void> {
  const app = document.getElementById('app');
  const hudRoot = document.getElementById('hud');
  const fallbackEl = document.getElementById('webgl-fallback');
  const loadingEl = document.getElementById('loading');
  const loadingBarEl = document.getElementById('loading-bar');
  const loadingTextEl = document.getElementById('loading-text');
  const loadingSourcesEl = document.getElementById('loading-sources');
  if (!app || !hudRoot || !fallbackEl) return;
  const fallbackTextEl = fallbackEl.querySelector('p') ?? fallbackEl;

  let lastProgressPct = -1;
  let lastProgressLabel = '';
  const onProgress = (pct: number, label: string): void => {
    const rounded = Math.round(pct);
    if (rounded === lastProgressPct && label === lastProgressLabel) return;
    lastProgressPct = rounded;
    lastProgressLabel = label;
    if (loadingBarEl) loadingBarEl.style.width = `${rounded}%`;
    if (loadingTextEl) loadingTextEl.textContent = label;
  };

  let world: WorldHandle;
  let menuAttribution = '';
  try {
    const data = await loadWorldData(onProgress);
    const attribution = data.meta?.sources?.attribution;
    if (attribution && loadingSourcesEl) loadingSourcesEl.textContent = attribution;
    const menuSources = data.meta?.sources;
    menuAttribution = menuSources?.attribution
      ?? [menuSources?.dem, menuSources?.sat, menuSources?.osm]
        .filter((v): v is string => typeof v === 'string' && v.length > 0)
        .join(' · ');
    world = await createWorld(app, data, onProgress);
  } catch {
    if (loadingEl) loadingEl.hidden = true;
    fallbackEl.hidden = false;
    return;
  }
  if (loadingEl) loadingEl.hidden = true;

  world.setSize(app.clientWidth, app.clientHeight);
  const env: Env = { terrainAt: world.terrainAt, thermals: THERMALS };
  let state: FlightState = createInitialState(env);
  const hud: HudHandle = createHud(hudRoot);
  hudRoot.style.display = 'none'; // menü süresince boş HUD panelleri görünmez; startFlight'ta geri açılır
  const camera = world.camera;
  const canvas = world.renderer.domElement;

  // --- Giriş kapısı: menüdeyken fizik/HUD/ses başlamaz, kamera attract turundadır ---
  let started = false;
  const ZERO_INPUT: Input = { pitch: 0, roll: 0, yaw: 0, brake: 0 };

  // --- Kamera durumu ---
  let cameraMode: CameraMode = 'chase';
  let chaseDistM = CHASE_DEFAULT_DIST_M;
  let dragYawOffsetRad = 0;
  let dragPitchOffsetRad = 0;
  let orbitAzimuthRad = 0;
  let orbitElevationRad = 0;
  let orbitDistM = CHASE_DEFAULT_DIST_M;
  // Hava freni: B ile aç/kapa; analog çubuk girdisi değildir.
  let speedbrakeOn = false;

  const camTarget = new THREE.Vector3();
  const gliderVec = new THREE.Vector3();
  // Kokpit kamerası geçicileri: sıcak yolda tahsis yok, boot'ta bir kez kurulur.
  const cockpitEuler = new THREE.Euler(0, 0, 0, 'YXZ');
  const cockpitQuat = new THREE.Quaternion();
  const lookEuler = new THREE.Euler(0, 0, 0, 'YXZ');
  const cockpitOffset = new THREE.Vector3(0, COCKPIT_HEAD_Y_M, COCKPIT_HEAD_Z_M);
  const cockpitDir = new THREE.Vector3();

  function clampAboveGround(pos: THREE.Vector3): void {
    const groundY = env.terrainAt(pos.x, pos.z).y;
    pos.y = Math.max(pos.y, groundY + GROUND_CLEARANCE_M);
  }

  function spherePoint(target: THREE.Vector3, azimuthRad: number, elevationRad: number, distM: number): void {
    const cosEl = Math.cos(elevationRad);
    camTarget.set(
      target.x + distM * cosEl * Math.sin(azimuthRad),
      target.y + distM * Math.sin(elevationRad),
      target.z + distM * cosEl * Math.cos(azimuthRad),
    );
  }

  function gliderPosVec(): THREE.Vector3 {
    return gliderVec.set(state.pos.x, state.pos.y, state.pos.z);
  }

  // Dikey ekranda yatay görüş daralır: saklanan mesafe nominal kalır, konum hesabında etkin mesafe büyür (aspect 0.462'de ~2.16x, tavan 2.2x).
  function distScale(): number {
    const aspect = camera.aspect;
    return aspect > 0 ? clamp(1 / aspect, 1, 2.2) : 1;
  }

  function effectiveDist(distM: number): number {
    return distM * distScale();
  }

  // Mevcut kamera konumundan serbest yörünge küresini türetir (C geçişinde sıçrama olmaz).
  function deriveOrbitFromCamera(): void {
    const dx = camera.position.x - state.pos.x;
    const dy = camera.position.y - state.pos.y;
    const dz = camera.position.z - state.pos.z;
    const len = Math.hypot(dx, dy, dz);
    if (len <= 0) return;
    orbitDistM = clamp(len / distScale(), ORBIT_MIN_DIST_M, ORBIT_MAX_DIST_M); // Konum etkin mesafededir; saklanan nominale çevir (çift ölçekleme yok).
    orbitElevationRad = clamp(Math.asin(clamp(dy / len, -1, 1)), ORBIT_MIN_ELEV_RAD, ORBIT_MAX_ELEV_RAD);
    orbitAzimuthRad = Math.atan2(dx, dz);
  }

  function applyLookAt(): void {
    if (cameraMode === 'orbit') {
      camera.lookAt(state.pos.x, state.pos.y, state.pos.z);
    } else {
      const h = state.headingDeg * DEG_TO_RAD;
      camera.lookAt(
        state.pos.x + Math.sin(h) * LOOK_AHEAD_M,
        state.pos.y,
        state.pos.z - Math.cos(h) * LOOK_AHEAD_M,
      );
    }
  }

  // Anında oturt (boot + R reset): takip varsayılanı, sonra orbit küresi bu konumdan türetilir.
  function snapCamera(): void {
    dragYawOffsetRad = 0;
    dragPitchOffsetRad = 0;
    chaseDistM = CHASE_DEFAULT_DIST_M;
    const headingRad = state.headingDeg * DEG_TO_RAD;
    // Taban azim -heading: offset -(sin h, -cos h) yönündedir (planörün arkası); atan2(x,z) tanımıyla tutarlı.
    const az = -headingRad;
    const el = Math.asin(CHASE_HEIGHT_M / chaseDistM);
    spherePoint(gliderPosVec(), az, el, effectiveDist(chaseDistM));
    clampAboveGround(camTarget);
    camera.position.copy(camTarget);
    clampAboveGround(camera.position);
    deriveOrbitFromCamera();
    applyLookAt();
  }

  function startFlight(): void {
    if (started) return;
    started = true;
    if (hudRoot) hudRoot.style.display = '';
    hud.hideMenu();
    if (state.mode === 'paused') togglePause(state);
    cameraMode = 'chase';
    snapCamera();
    audio.resume();
  }

  function updateCamera(dt: number): void {
    // Sürükleme ofseti sönümü chase + kokpitte ortaktır; orbit kendi küresinde döner, etkilenmez.
    if (cameraMode !== 'orbit' && activePointerId === null && dt > 0) {
      const decay = Math.exp(-dt / DRAG_DECAY_TAU_S);
      dragYawOffsetRad *= decay;
      dragPitchOffsetRad *= decay;
    }
    if (cameraMode === 'chase') {
      const az = -state.headingDeg * DEG_TO_RAD + dragYawOffsetRad;
      const baseEl = Math.asin(CHASE_HEIGHT_M / chaseDistM);
      const el = clamp(baseEl + dragPitchOffsetRad, ORBIT_MIN_ELEV_RAD, ORBIT_MAX_ELEV_RAD);
      spherePoint(gliderPosVec(), az, el, effectiveDist(chaseDistM));
      clampAboveGround(camTarget);
      const k = 1 - Math.exp(-dt / CHASE_TAU_S);
      camera.position.lerp(camTarget, k);
      clampAboveGround(camera.position);
    } else if (cameraMode === 'orbit') {
      spherePoint(gliderPosVec(), orbitAzimuthRad, orbitElevationRad, effectiveDist(orbitDistM));
      clampAboveGround(camTarget);
      camera.position.copy(camTarget);
    } else {
      // Kokpit: gövde tutumu (syncGlider YXZ eşlemesi) + sürükleme bakış ofseti.
      const headingRad = state.headingDeg * DEG_TO_RAD;
      const pitchRad = state.pitchDeg * DEG_TO_RAD;
      const rollRad = state.rollDeg * DEG_TO_RAD;
      cockpitEuler.set(pitchRad, -headingRad, -rollRad);
      cockpitQuat.setFromEuler(cockpitEuler);
      camera.position.copy(cockpitOffset).applyQuaternion(cockpitQuat).add(gliderPosVec());
      clampAboveGround(camera.position);
      lookEuler.set(dragPitchOffsetRad, dragYawOffsetRad, 0);
      cockpitDir.set(0, 0, -1).applyEuler(lookEuler).applyQuaternion(cockpitQuat);
      camera.lookAt(camTarget.copy(camera.position).addScaledVector(cockpitDir, 10));
    }
    if (cameraMode !== 'cockpit') applyLookAt();
    // Dinamik near: oran küçülür, uzak yüzeylerde derinlik hassasiyeti artar (deniz/arazi z-fighting giderir).
    // Tavanlar: hedefe mesafenin beşte biri (planör kırpılmaz) ve irtifanın %8'i büyütür.
    const camDistM = camera.position.distanceTo(gliderPosVec());
    const aglM = Math.max(0, state.pos.y - state.groundY);
    camera.near = clamp(Math.min(aglM * 0.08, camDistM * 0.2), 0.5, 100);
    camera.updateProjectionMatrix();
  }

  snapCamera();
  cameraMode = 'orbit';
  orbitDistM = 26;
  orbitElevationRad = 0.16;
  hud.showMenu(startFlight, menuAttribution || undefined);

  // --- Girdi durumu ---
  const keys = new Set<string>();
  let activePointerId: number | null = null;
  let lastPointerX = 0;
  let lastPointerY = 0;
  let lastTimeMs = performance.now();

  function computeInput(): Input {
    let pitch = 0;
    if (keys.has('KeyS') || keys.has('ArrowDown')) pitch += 1;
    if (keys.has('KeyW') || keys.has('ArrowUp')) pitch -= 1;
    if (INVERT_PITCH) pitch = -pitch;
    const roll = (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0);
    const yaw = (keys.has('KeyE') ? 1 : 0) - (keys.has('KeyQ') ? 1 : 0);
    return { pitch: clamp(pitch, -1, 1), roll: clamp(roll, -1, 1), yaw: clamp(yaw, -1, 1), brake: speedbrakeOn ? 1 : 0 };
  }

  function resetFlight(): void {
    speedbrakeOn = false;
    state = createInitialState(env); // tuş kümesine dokunulmaz; basılı tuşlar canlı kalır
    hud.reset();
    snapCamera();
    lastTimeMs = performance.now();
  }

  // test/debug kancası: ?debug=1 ile etkin; getState arrow'u güncel state referansını döndürür.
  if (new URLSearchParams(location.search).get('debug') === '1') {
    (window as Window & {
      __planor?: {
        getState: () => FlightState;
        reset: () => void;
        terrainAt: (x: number, z: number) => { y: number; slopeDeg: number };
      };
    }).__planor = {
      getState: () => state,
      reset: resetFlight,
      terrainAt: env.terrainAt,
    };
  }

  function endDrag(): void {
    if (activePointerId === null) return;
    const id = activePointerId;
    activePointerId = null;
    try {
      canvas.releasePointerCapture(id);
    } catch {
      // capture zaten bırakılmış olabilir
    }
  }

  function clearInputAndAutoPause(): void {
    keys.clear();
    endDrag();
    if (state.mode === 'flying') togglePause(state);
  }

  function toggleCameraMode(): void {
    if (cameraMode === 'chase') {
      cameraMode = 'orbit';
      deriveOrbitFromCamera();
    } else if (cameraMode === 'orbit') {
      cameraMode = 'cockpit';
    } else {
      cameraMode = 'chase';
      dragYawOffsetRad = 0;
      dragPitchOffsetRad = 0;
    }
    if (cameraMode !== 'cockpit') applyLookAt();
  }

  const ac = new AbortController();
  const signal = ac.signal;

  window.addEventListener('keydown', (e: KeyboardEvent) => {
    if (e.repeat) return;
    if (!started) {
      if (e.code === 'Enter' || e.code === 'Space') {
        e.preventDefault();
        startFlight();
      }
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    audio.resume(); // ilk kullanıcı girdisi: tembel AudioContext
    if (PREVENT_DEFAULT_CODES.has(e.code)) e.preventDefault();
    if (FLIGHT_CODES.has(e.code)) {
      hud.dismissHelpOnFlightInput();
      keys.add(e.code);
      return;
    }
    if (e.code === 'KeyR') resetFlight();
    else if (e.code === 'KeyP') {
      const before = state.mode;
      togglePause(state);
      if (before === 'paused' && state.mode === 'flying') lastTimeMs = performance.now();
    } else if (e.code === 'KeyC') toggleCameraMode();
    else if (e.code === 'KeyM') audio.toggleMute();
    else if (e.code === 'KeyB') speedbrakeOn = !speedbrakeOn;
  }, { signal });

  window.addEventListener('keyup', (e: KeyboardEvent) => {
    keys.delete(e.code);
  }, { signal });

  window.addEventListener('blur', () => {
    clearInputAndAutoPause();
  }, { signal });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) clearInputAndAutoPause();
    else lastTimeMs = performance.now();
  }, { signal });

  canvas.addEventListener('pointerdown', (e: PointerEvent) => {
    audio.resume();
    if (activePointerId !== null) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    activePointerId = e.pointerId;
    lastPointerX = e.clientX;
    lastPointerY = e.clientY;
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      // capture desteklenmiyorsa sürükleme yine de izlenir
    }
  }, { signal });

  canvas.addEventListener('pointermove', (e: PointerEvent) => {
    if (activePointerId !== e.pointerId) return;
    const dx = e.clientX - lastPointerX;
    const dy = e.clientY - lastPointerY;
    lastPointerX = e.clientX;
    lastPointerY = e.clientY;
    if (cameraMode === 'chase' || cameraMode === 'cockpit') {
      dragYawOffsetRad -= dx * DRAG_RAD_PER_PX;
      dragPitchOffsetRad = clamp(dragPitchOffsetRad - dy * DRAG_RAD_PER_PX, -DRAG_PITCH_LIMIT_RAD, DRAG_PITCH_LIMIT_RAD);
    } else {
      orbitAzimuthRad -= dx * DRAG_RAD_PER_PX;
      orbitElevationRad = clamp(orbitElevationRad - dy * DRAG_RAD_PER_PX, ORBIT_MIN_ELEV_RAD, ORBIT_MAX_ELEV_RAD);
    }
  }, { signal });

  const onDragEnd = (e: PointerEvent): void => {
    if (activePointerId === e.pointerId) activePointerId = null;
  };
  canvas.addEventListener('pointerup', onDragEnd, { signal });
  canvas.addEventListener('pointercancel', onDragEnd, { signal });
  canvas.addEventListener('lostpointercapture', onDragEnd, { signal });

  canvas.addEventListener('wheel', (e: WheelEvent) => {
    e.preventDefault();
    const unitPx = e.deltaMode === 1 ? WHEEL_LINE_PX : e.deltaMode === 2 ? WHEEL_PAGE_PX : 1;
    const stepM = clamp(e.deltaY * unitPx * WHEEL_M_PER_UNIT, -WHEEL_MAX_STEP_M, WHEEL_MAX_STEP_M);
    if (cameraMode === 'chase') chaseDistM = clamp(chaseDistM + stepM, CHASE_MIN_DIST_M, CHASE_MAX_DIST_M);
    else if (cameraMode === 'orbit') orbitDistM = clamp(orbitDistM + stepM, ORBIT_MIN_DIST_M, ORBIT_MAX_DIST_M);
    // Kokpit: tekerlek yok sayılır (mesafe gövdeye sabit).
  }, { passive: false, signal });

  canvas.addEventListener('webglcontextlost', (e: Event) => {
    e.preventDefault();
    fallbackTextEl.textContent = CONTEXT_LOST_TEXT;
    fallbackEl.hidden = false;
  }, { signal });

  canvas.addEventListener('webglcontextrestored', () => {
    fallbackEl.hidden = true;
    console.info('WebGL bağlamı geri yüklendi. Görüntü gelmezse sayfayı yenileyin.');
  }, { signal });

  // Tek boyut kaynağı: ResizeObserver (#app). Pencere resize dinlenmez.
  const resizeObserver = new ResizeObserver(() => {
    const w = app.clientWidth;
    const h = app.clientHeight;
    if (w <= 0 || h <= 0) return;
    world.setSize(w, h);
  });
  resizeObserver.observe(app);

  // --- Ana döngü ---
  let rafId = 0;
  let fpsEma = 0; // ham kare aralığından (kırpılmamış dt) üstel ortalama; HUD göstergesi için
  function frame(nowMs: number): void {
    rafId = requestAnimationFrame(frame);
    const rawDtMs = nowMs - lastTimeMs;
    if (rawDtMs > 0) {
      const instantFps = 1000 / rawDtMs;
      fpsEma = fpsEma > 0 ? fpsEma * 0.9 + instantFps * 0.1 : instantFps;
    }
    const dt = clamp(rawDtMs / 1000, 0, MAX_FRAME_DT_S);
    lastTimeMs = nowMs;
    const input = started ? computeInput() : ZERO_INPUT;
    if (started && dt > 0 && state.mode !== 'paused') {
      const n = Math.ceil(dt / MAX_PHYSICS_STEP_S);
      const h = dt / n;
      for (let i = 0; i < n; i += 1) stepFlight(state, input, h, env);
    } else if (!started) {
      orbitAzimuthRad += dt * 0.06;
    }
    world.syncGlider(state, input, dt, cameraMode === 'cockpit');
    updateCamera(dt);
    world.renderer.render(world.scene, camera);
    if (started) {
      hud.update(state, dt, cameraMode, fpsEma);
      audio?.setFlight(state);
    }
  }
  rafId = requestAnimationFrame(frame);

  import.meta.hot?.dispose(() => {
    ac.abort();
    cancelAnimationFrame(rafId);
    resizeObserver.disconnect();
  });
}

void boot();
