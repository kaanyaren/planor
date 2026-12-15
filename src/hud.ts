import { THERMALS } from './flightModel';
import type { FlightState } from './flightModel';

export type CameraMode = 'chase' | 'orbit';

export interface HudHandle {
  update(state: FlightState, dt: number, cameraMode: CameraMode, fps: number): void; // vario yumuşatması dt ile; değişmeyen metni yazmaz
  reset(): void; // vario tamponu + kart durumu sıfırlanır; yardım kartının açıklığı DEĞİŞMEZ
  dismissHelpOnFlightInput(): void; // ilk uçuş girdisinde yardım kartını kapatır (kapalıysa hiçbir şey yapmaz)
}

// Kullanıcıya görünen tüm metinler tek yerde (AGENTS.md değişmez 6).
const TEXT = {
  speedLabel: 'Hız',
  speedUnit: 'km/h',
  altitudeLabel: 'İrtifa (AGL)',
  altitudeUnit: 'm',
  mslLabel: 'MSL',
  varioLabel: 'Vario',
  varioUnit: 'm/s',
  thermal: 'TERMAL',
  thermalNavLabel: 'Termal',
  thermalNavArrow: '↑',
  thermalNavInside: 'Termalde',
  landingLabel: 'Meydan',
  landingHigh: 'YÜKSEK',
  landingOk: 'TAM',
  landingLow: 'ALÇAK',
  glideLabel: 'Süzülüş',
  compassLabel: 'Pusula',
  stall: 'STALL',
  boundary: 'BÖLGE SINIRI — geri dön',
  cameraChase: 'Kamera: Takip',
  cameraOrbit: 'Kamera: Serbest',
  fpsUnit: 'FPS',
  timeLabel: 'Süre',
  distanceLabel: 'Mesafe',
  maxAltLabel: 'Azami irtifa',
  distanceUnit: 'km',
  helpTitle: 'Yardım',
  helpRows: [
    ['W / ↑', 'Burun aşağı'],
    ['S / ↓', 'Burun yukarı'],
    ['A / ←', 'Sola yatış'],
    ['D / →', 'Sağa yatış'],
    ['Q / E', 'İstikamet dümeni'],
    ['R', 'Uçuşu sıfırla'],
    ['P', 'Duraklat / devam'],
    ['C', 'Kamera modu'],
    ['M', 'Sesi aç/kapat'],
    ['H', 'Yardım kartı'],
    ['Fare sürükle', 'Bakış yönü'],
    ['Tekerlek', 'Kamera mesafesi'],
    ['Yerde S / A / D', 'Fren + yönlendirme'],
  ] as readonly (readonly [string, string])[],
  helpGuide: 'Yaklaşma: hedef 80–90 km/h, sink < 2 m/s (son anda flare: S çek), kanatlar düz, iniş ovada. Yerde S fren yapar. Pusula altındaki termal oku en yakın termal kolonunu gösterir.',
  pauseTitle: 'Duraklatıldı',
  pauseHint: 'Devam etmek için P tuşuna basın',
  landedTitle: 'Yumuşak iniş',
  crashedTitle: 'Çarpma',
  crashedReasonFallback: 'Sebep belirtilmedi',
  resultHint: 'R ile tekrar uç',
  touchBadge: 'Bu simülatör klavye gerektirir',
} as const;

const COMPASS_LETTERS = ['K', 'KD', 'D', 'GD', 'G', 'GB', 'B', 'KB'] as const;
const VARIO_TAU_S = 0.25;
const CRASHED_RESULT_DELAY_S = 2.2; // çarpma kartı kırılma önce izlensin diye gecikir; iniş kartı anında
const CAMERA_TRANSITION_S = 1.5;
const SPEED_WARN_KMH = 75;
const THERMAL_LABEL_MIN = 0.3;
const GLIDE_MAX_SINK_ABS = -0.1; // varioAero bu değerin altındaysa (daha negatifse) süzülüş gösterilir
let helpKeyAbort: AbortController | null = null;

function formatDuration(totalS: number): string {
  const s = Math.max(0, Math.floor(Number.isFinite(totalS) ? totalS : 0));
  const sec = String(s % 60).padStart(2, '0');
  const min = String(Math.floor(s / 60) % 60).padStart(2, '0');
  if (s < 3600) return `${String(Math.floor(s / 60)).padStart(2, '0')}:${sec}`;
  return `${Math.floor(s / 3600)}:${min}:${sec}`;
}

export function createHud(root: HTMLElement): HudHandle {
  root.replaceChildren();

  // Biçimleyiciler bir kez kurulur ve kare boyunca yeniden kullanılır.
  const intFmt = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 0 });
  const oneFmt = new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

  function make<K extends keyof HTMLElementTagNameMap>(
    tag: K,
    className: string,
    text?: string,
  ): HTMLElementTagNameMap[K] {
    const el = document.createElement(tag);
    el.className = className;
    if (text !== undefined) el.textContent = text;
    return el;
  }

  // --- Paneller (merkez boş: pusula üst orta, hız sol, irtifa sağ, vario sağ alt) ---
  const compass = make('div', 'hud-compass hud-no-click');
  compass.setAttribute('aria-hidden', 'true');
  const compassVal = make('span', 'hud-compass-val');
  compass.append(compassVal);

  // En yakın termal göstergesi: pusulanın altı, ekran merkezi boş kalır.
  const thermalNav = make('div', 'hud-thermal-nav hud-no-click');
  thermalNav.setAttribute('aria-hidden', 'true');
  const thermalNavArrow = make('span', 'hud-thermal-nav-arrow', TEXT.thermalNavArrow);
  const thermalNavLabel = make('span', 'hud-thermal-nav-label', TEXT.thermalNavLabel);
  const thermalNavVal = make('span', 'hud-thermal-nav-val');
  thermalNav.append(thermalNavArrow, thermalNavLabel, thermalNavVal);
  thermalNav.hidden = true;

  // Meydan yaklaşma göstergesi: termalin altı; yalnızca flying'de görünür.
  const landingNav = make('div', 'hud-landing-nav hud-no-click');
  landingNav.setAttribute('aria-hidden', 'true');
  const landingNavLabel = make('span', 'hud-landing-nav-label', TEXT.landingLabel);
  const landingNavVal = make('span', 'hud-landing-nav-val');
  landingNav.append(landingNavLabel, landingNavVal);
  landingNav.hidden = true;

  const cameraLabel = make('div', 'hud-camera hud-no-click', TEXT.cameraChase);
  cameraLabel.setAttribute('aria-hidden', 'true');
  const cameraTransition = make('div', 'hud-camera-transition hud-no-click', '');
  cameraTransition.hidden = true;
  cameraTransition.setAttribute('aria-hidden', 'true');
  const fpsLabel = make('div', 'hud-fps hud-no-click', '— FPS');
  fpsLabel.setAttribute('aria-hidden', 'true');

  const speedPanel = make('div', 'hud-panel hud-speed hud-no-click');
  speedPanel.setAttribute('aria-hidden', 'true');
  const speedVal = make('span', 'hud-value-num');
  speedPanel.append(
    make('span', 'hud-label', TEXT.speedLabel),
    make('span', 'hud-value-big', undefined),
  );
  const speedBig = speedPanel.lastElementChild as HTMLElement;
  speedBig.append(speedVal, make('span', 'hud-unit', TEXT.speedUnit));

  const altPanel = make('div', 'hud-panel hud-alt hud-no-click');
  altPanel.setAttribute('aria-hidden', 'true');
  const aglVal = make('span', 'hud-value-num');
  const aglBig = make('span', 'hud-value-big');
  aglBig.append(aglVal, make('span', 'hud-unit', TEXT.altitudeUnit));
  const mslVal = make('span', 'hud-value-num hud-sub-val');
  const altSub = make('span', 'hud-sub');
  altSub.append(make('span', '', `${TEXT.mslLabel} `), mslVal, make('span', '', ` ${TEXT.altitudeUnit}`));
  altPanel.append(make('span', 'hud-label', TEXT.altitudeLabel), aglBig, altSub);

  const varioPanel = make('div', 'hud-panel hud-vario hud-no-click');
  varioPanel.setAttribute('aria-hidden', 'true');
  const varioArrow = make('span', 'hud-vario-arrow');
  const varioVal = make('span', 'hud-value-num');
  const varioBig = make('span', 'hud-value-big');
  varioBig.append(varioArrow, make('span', 'hud-vario-space', ' '), varioVal, make('span', 'hud-unit', TEXT.varioUnit));
  const thermalChip = make('span', 'hud-thermal', TEXT.thermal);
  thermalChip.hidden = true;
  const glideRow = make('span', 'hud-glide');
  glideRow.hidden = true;
  const glideVal = make('span', 'hud-value-num hud-glide-val');
  glideRow.append(make('span', 'hud-glide-label', TEXT.glideLabel), make('span', 'hud-vario-space', ' '), glideVal);
  varioPanel.append(make('span', 'hud-label', TEXT.varioLabel), varioBig, thermalChip, glideRow);

  const statsPanel = make('div', 'hud-stats hud-no-click');
  statsPanel.setAttribute('aria-hidden', 'true');
  const timeVal = make('span', 'hud-stats-val');
  const distanceVal = make('span', 'hud-stats-val');
  const maxAltVal = make('span', 'hud-stats-val');
  statsPanel.append(
    make('span', '', `${TEXT.timeLabel} `), timeVal,
    make('span', 'hud-stats-sep', ' · '), make('span', '', `${TEXT.distanceLabel} `), distanceVal,
    make('span', 'hud-stats-sep', ' · '), make('span', '', `${TEXT.maxAltLabel} `), maxAltVal,
  );

  const warnings = make('div', 'hud-warnings hud-no-click');
  const stallBanner = make('div', 'hud-stall', TEXT.stall);
  stallBanner.hidden = true;
  const boundaryBanner = make('div', 'hud-boundary', TEXT.boundary);
  boundaryBanner.hidden = true;
  warnings.append(stallBanner, boundaryBanner);

  const touchBadge = make('div', 'hud-touch-badge hud-no-click', TEXT.touchBadge);
  touchBadge.hidden = false; // Görünürlük CSS medya sorgusuyla denetlenir.

  // --- Yardım kartı: ilk açılışta açık, içerik tek sabit tablodan kurulur ---
  const helpCard = make('section', 'hud-help-card');
  const helpTable = make('table', 'hud-help-table');
  const helpBody = document.createElement('tbody');
  for (const [key, desc] of TEXT.helpRows) {
    const row = document.createElement('tr');
    const keyCell = make('td', 'hud-help-key');
    keyCell.append(make('kbd', '', key));
    row.append(keyCell, make('td', '', desc));
    helpBody.append(row);
  }
  helpTable.append(helpBody);
  helpCard.append(
    make('h2', 'hud-card-title hud-help-title', TEXT.helpTitle),
    helpTable,
    make('p', 'hud-help-guide', TEXT.helpGuide),
  );

  // --- Duraklatma kartı ---
  const pauseCard = make('section', 'hud-pause-card hud-card-center');
  pauseCard.hidden = true;
  pauseCard.append(
    make('h2', 'hud-card-title', TEXT.pauseTitle),
    make('p', 'hud-card-hint', TEXT.pauseHint),
  );

  // --- Sonuç kartı (iniş / çarpma) ---
  const resultCard = make('section', 'hud-result-card hud-card-center');
  resultCard.hidden = true;
  const resultTitle = make('h2', 'hud-card-title');
  const crashReasonEl = make('p', 'hud-result-reason');
  crashReasonEl.hidden = true;
  const rTimeVal = make('span', 'hud-stats-val');
  const rDistanceVal = make('span', 'hud-stats-val');
  const rMaxAltVal = make('span', 'hud-stats-val');
  const resultStats = make('p', 'hud-result-stats');
  resultStats.append(
    make('span', '', `${TEXT.timeLabel} `), rTimeVal,
    make('span', 'hud-stats-sep', ' · '), make('span', '', `${TEXT.distanceLabel} `), rDistanceVal,
    make('span', 'hud-stats-sep', ' · '), make('span', '', `${TEXT.maxAltLabel} `), rMaxAltVal,
  );
  resultCard.append(resultTitle, crashReasonEl, resultStats, make('p', 'hud-card-hint', TEXT.resultHint));

  root.append(
    compass, thermalNav, landingNav, cameraLabel, cameraTransition, fpsLabel, statsPanel, speedPanel, altPanel,
    varioPanel, warnings, touchBadge, helpCard, pauseCard, resultCard,
  );

  // Metin önbelleği: yalnızca değişen metin DOM'a yazılır.
  const textCache = new Map<HTMLElement, string>();
  function setText(el: HTMLElement, text: string): void {
    if (textCache.get(el) !== text) {
      textCache.set(el, text);
      el.textContent = text;
    }
  }
  function setHidden(el: HTMLElement, hidden: boolean): void {
    if (el.hidden !== hidden) el.hidden = hidden;
  }

  let varioBuf = 0;
  let crashedResultT = 0;
  let prevCameraMode: CameraMode | null = null;
  let cameraTransitionT = 0;
  let helpOpen = true;
  let speedColor = '';
  let varioColor = '';
  let landingColor = '';
  let lastThermalArrowDeg: number | null = null;

  function setHelp(open: boolean): void {
    helpOpen = open;
    setHidden(helpCard, !open);
  }

  // H tuşu arayüzde yoktur (dondurulan imza); hud kendi dinleyicisiyle açar/kapatır.
  helpKeyAbort?.abort();
  helpKeyAbort = new AbortController();
  window.addEventListener('keydown', (e: KeyboardEvent) => {
    if (e.code === 'KeyH' && !e.altKey && !e.ctrlKey && !e.metaKey && !e.repeat) {
      setHelp(!helpOpen);
    }
  }, { signal: helpKeyAbort.signal });

  function update(state: FlightState, dt: number, cameraMode: CameraMode, fps: number): void {
    const dtOk = Number.isFinite(dt) && dt > 0 ? dt : 0;
    const flying = state.mode === 'flying';
    const terminal = state.mode === 'landed' || state.mode === 'crashed';

    // FPS: main ham kare aralığından yumuşatılmış değeri verir; HUD yalnız gösterir.
    setText(fpsLabel, `${Number.isFinite(fps) && fps > 0 ? Math.round(fps) : 0} ${TEXT.fpsUnit}`);

    // Hız: km/h tam sayı; <75 kehribar, stall kırmızı (yalnızca flying; terminalde uyarı sınıfı yok).
    const kmh = state.velocity * 3.6;
    setText(speedVal, intFmt.format(Math.round(kmh)));
    const nextSpeedColor = flying && state.stalled ? 'danger' : flying && kmh < SPEED_WARN_KMH ? 'warn' : '';
    if (nextSpeedColor !== speedColor) {
      speedColor = nextSpeedColor;
      speedBig.classList.toggle('is-danger', speedColor === 'danger');
      speedBig.classList.toggle('is-warn', speedColor === 'warn');
    }

    // İrtifa: AGL büyük, MSL küçük.
    setText(aglVal, intFmt.format(Math.max(0, Math.round(state.pos.y - state.groundY))));
    setText(mslVal, intFmt.format(Math.round(state.pos.y)));

    // Vario: τ=0.25 s yumuşatma; geçersiz dt faktörü 0 yapar. Terminalde hedef 0: tampon 0'a söner.
    const varioTarget = terminal ? 0 : state.varioTotal;
    const factor = dtOk > 0 ? 1 - Math.exp(-dtOk / VARIO_TAU_S) : 0;
    if (factor > 0 && Number.isFinite(varioTarget)) {
      varioBuf += (varioTarget - varioBuf) * factor;
    }
    const dispVario = Math.round(varioBuf * 10) / 10;
    setText(varioArrow, terminal ? '–' : dispVario < 0 ? '▼' : '▲');
    setText(varioVal, terminal ? oneFmt.format(0) : `${dispVario < 0 ? '−' : '+'}${oneFmt.format(Math.abs(dispVario))}`);
    const nextVarioColor = terminal ? '' : dispVario > 0 ? 'good' : dispVario < 0 ? 'danger' : '';
    if (nextVarioColor !== varioColor) {
      varioColor = nextVarioColor;
      varioBig.classList.toggle('is-good', varioColor === 'good');
      varioBig.classList.toggle('is-danger', varioColor === 'danger');
    }
    // TERMAL etiketi ve süzülüş oranı yalnızca flying'de gösterilir.
    setHidden(thermalChip, !flying || !(state.thermalLift > THERMAL_LABEL_MIN));
    const showGlide = flying && state.thermalLift < THERMAL_LABEL_MIN && state.varioAero < GLIDE_MAX_SINK_ABS;
    setHidden(glideRow, !showGlide);
    if (showGlide) {
      const vh = state.velocity * Math.cos((state.gammaDeg * Math.PI) / 180);
      const ratio = vh / Math.abs(state.varioAero);
      setText(glideVal, ratio > 99 ? '99+:1' : `${Math.round(ratio)}:1`);
    }

    // Pusula: derece + 8 yön harfi.
    const heading = ((state.headingDeg % 360) + 360) % 360;
    const deg = Math.round(heading) % 360;
    const idx = Math.floor(((heading + 22.5) % 360) / 45);
    setText(compassVal, `${String(deg).padStart(3, '0')}° ${COMPASS_LETTERS[idx]}`);

    // En yakın termal: nispi kerteriz oku (CSS rotate) + mesafe; termal içindeyse
    // mesafe yerine lift gösterilir. Yalnızca flying'de.
    setHidden(thermalNav, !flying);
    if (flying && THERMALS.length > 0) {
      let nearest = THERMALS[0]!;
      let nearestDistM = Number.POSITIVE_INFINITY;
      for (const thermal of THERMALS) {
        const d = Math.hypot(thermal.x - state.pos.x, thermal.z - state.pos.z);
        if (d < nearestDistM) {
          nearestDistM = d;
          nearest = thermal;
        }
      }
      const dx = nearest.x - state.pos.x;
      const dz = nearest.z - state.pos.z;
      const bearingDeg = (Math.atan2(dx, -dz) * 180) / Math.PI;
      const relDeg = Math.round((((bearingDeg - heading + 540) % 360) - 180));
      if (relDeg !== lastThermalArrowDeg) {
        lastThermalArrowDeg = relDeg;
        thermalNavArrow.style.transform = `rotate(${relDeg}deg)`;
      }
      const insideThermal = nearestDistM < nearest.radius && state.thermalLift > THERMAL_LABEL_MIN;
      setHidden(thermalNavLabel, insideThermal);
      setText(
        thermalNavVal,
        insideThermal
          ? `${TEXT.thermalNavInside} +${oneFmt.format(state.thermalLift)} ${TEXT.varioUnit}`
          : nearestDistM < 1000
            ? `${intFmt.format(Math.round(nearestDistM))} ${TEXT.altitudeUnit}`
            : `${oneFmt.format(nearestDistM / 1000)} ${TEXT.distanceUnit}`,
      );
    }

    // Meydan yaklaşması: ova merkezine (0,0) ters süzülüş erişimi; yalnızca flying'de.
    setHidden(landingNav, !flying);
    if (flying) {
      const distM = Math.hypot(state.pos.x, state.pos.z);
      const aglM = Math.max(0, state.pos.y - state.groundY);
      const vh = state.velocity * Math.cos((state.gammaDeg * Math.PI) / 180);
      const reachM = state.varioAero < -0.1 ? (aglM * vh) / Math.abs(state.varioAero) : Number.POSITIVE_INFINITY;
      let statusText: string;
      let nextLandingColor: string;
      if (distM < 1) {
        statusText = TEXT.landingOk;
        nextLandingColor = 'good';
      } else {
        const ratio = reachM / distM;
        statusText = ratio > 1.25 ? TEXT.landingHigh : ratio < 0.8 ? TEXT.landingLow : TEXT.landingOk;
        nextLandingColor = statusText === TEXT.landingOk ? 'good' : 'warn';
      }
      if (nextLandingColor !== landingColor) {
        landingColor = nextLandingColor;
        landingNav.classList.toggle('is-good', landingColor === 'good');
        landingNav.classList.toggle('is-warn', landingColor === 'warn');
      }
      const distText =
        distM < 1000
          ? `${intFmt.format(Math.round(distM))} ${TEXT.altitudeUnit}`
          : `${oneFmt.format(distM / 1000)} ${TEXT.distanceUnit}`;
      setText(landingNavVal, `${distText} · ${statusText}`);
    }

    // Uyarılar.
    setHidden(stallBanner, !(state.stalled && flying));
    setHidden(boundaryBanner, !state.outOfBounds);

    // Kamera: kalıcı etiket her kare, geçiş etiketi değişimde 1,5 sn.
    const camText = cameraMode === 'chase' ? TEXT.cameraChase : TEXT.cameraOrbit;
    setText(cameraLabel, camText);
    if (prevCameraMode === null) {
      prevCameraMode = cameraMode;
    } else if (cameraMode !== prevCameraMode) {
      prevCameraMode = cameraMode;
      cameraTransitionT = CAMERA_TRANSITION_S;
    }
    if (cameraTransitionT > 0) {
      cameraTransitionT = Math.max(0, cameraTransitionT - dtOk);
    }
    setText(cameraTransition, camText);
    setHidden(cameraTransition, cameraTransitionT <= 0);

    // İstatistikler (alt köşe + sonuç kartı paylaşır).
    const timeText = formatDuration(state.flightTimeS);
    const distanceText = `${oneFmt.format(state.distanceM / 1000)} ${TEXT.distanceUnit}`;
    const maxAltText = `${intFmt.format(Math.round(state.maxAltM))} ${TEXT.altitudeUnit}`;
    setText(timeVal, timeText);
    setText(distanceVal, distanceText);
    setText(maxAltVal, maxAltText);
    setText(rTimeVal, timeText);
    setText(rDistanceVal, distanceText);
    setText(rMaxAltVal, maxAltText);

    // Kartlar: durumdan türetilir; yardım kartı kendi bayrağını korur.
    // Çarpma kartı 1,4 s gecikmeli (dt akümülatörü); iniş kartı anında çıkar.
    if (state.mode === 'crashed') crashedResultT += dtOk;
    else if (state.mode === 'flying') crashedResultT = 0;
    setHidden(pauseCard, state.mode !== 'paused');
    const showResult =
      state.mode === 'landed' || (state.mode === 'crashed' && crashedResultT >= CRASHED_RESULT_DELAY_S);
    setHidden(resultCard, !showResult);
    if (showResult) {
      setText(resultTitle, state.mode === 'landed' ? TEXT.landedTitle : TEXT.crashedTitle);
      const reason = state.mode === 'crashed' ? state.crashReason || TEXT.crashedReasonFallback : '';
      setText(crashReasonEl, reason);
      setHidden(crashReasonEl, reason.length === 0);
    }
  }

  function reset(): void {
    varioBuf = 0;
    crashedResultT = 0;
    cameraTransitionT = 0;
    prevCameraMode = null;
    speedColor = '';
    varioColor = '';
    landingColor = '';
    speedBig.classList.remove('is-warn', 'is-danger');
    varioBig.classList.remove('is-good', 'is-danger');
    landingNav.classList.remove('is-good', 'is-warn');
    setHidden(pauseCard, true);
    setHidden(resultCard, true);
    setHidden(thermalNav, true);
    setHidden(landingNav, true);
    lastThermalArrowDeg = null;
    setHidden(cameraTransition, true);
    textCache.clear();
    // Yardım kartının açıklığı değişmez; diğer kart görünümleri sonraki update'te yeniden türetilir.
  }

  function dismissHelpOnFlightInput(): void {
    if (helpOpen) setHelp(false);
  }

  return { update, reset, dismissHelpOnFlightInput };
}
