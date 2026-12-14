import * as THREE from 'three';
import { THERMALS } from './flightModel';
import type { FlightState, Input } from './flightModel';

// --- Dünya sabitleri (tek kaynak) ---
const WORLD_SIZE_M = 8000;
const HALF_WORLD_M = WORLD_SIZE_M / 2;
const GRID_N = 256; // segment; köşe sayısı GRID_N + 1
const GRID_VERTICES = GRID_N + 1;
const CELL_SIZE_M = WORLD_SIZE_M / GRID_N;
const SEED = 20261214;

const VALLEY_BASE_M = 100;
const RIDGE_RISE_M = 450;
const EDGE_RING_RADIUS_M = 3000;
const EDGE_BLEND_M = 1000;
const EDGE_RISE_M = 650;
const PLAIN_FLAT_RADIUS_M = 150;
const PLAIN_BLEND_RADIUS_M = 500;
const SLOPE_SAMPLE_M = 5;

export interface WorldHandle {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  terrainAt(x: number, z: number): { y: number; slopeDeg: number };
  syncGlider(state: FlightState, input: Input, dt: number): void; // konum + YXZ euler + yüzeyler + blob gölge
  setSize(width: number, height: number): void; // renderer + kamera oranı + DPR kırpma
}

// --- Yardımcılar ---

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

// Kontrol girdisi kırpma: [-1, 1] dışı kırpılır, sonlu değilse 0.
function clampControlInput(value: number): number {
  return Number.isFinite(value) ? Math.min(1, Math.max(-1, value)) : 0;
}

function smoothstep01(value: number): number {
  const t = clamp01(value);
  return t * t * (3 - 2 * t);
}

function plainFactorAt(radiusM: number): number {
  if (radiusM <= PLAIN_FLAT_RADIUS_M) return 1;
  if (radiusM >= PLAIN_BLEND_RADIUS_M) return 0;
  return 1 - smoothstep01((radiusM - PLAIN_FLAT_RADIUS_M) / (PLAIN_BLEND_RADIUS_M - PLAIN_FLAT_RADIUS_M));
}

// Tohumlu kafes hash'i (mulberry32 tarzı karıştırma); çağrı sırasından bağımsız, deterministik.
function hashLattice(ix: number, iz: number, octave: number): number {
  let h = SEED ^ Math.imul(ix, 374761393) ^ Math.imul(iz, 668265263) ^ Math.imul(octave + 1, 974634211);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

function valueNoise(x: number, z: number, frequency: number, octave: number): number {
  const gx = ((x + HALF_WORLD_M) / WORLD_SIZE_M) * frequency;
  const gz = ((z + HALF_WORLD_M) / WORLD_SIZE_M) * frequency;
  const ix = Math.floor(gx);
  const iz = Math.floor(gz);
  const sx = smoothstep01(gx - ix);
  const sz = smoothstep01(gz - iz);
  const h00 = hashLattice(ix, iz, octave);
  const h10 = hashLattice(ix + 1, iz, octave);
  const h01 = hashLattice(ix, iz + 1, octave);
  const h11 = hashLattice(ix + 1, iz + 1, octave);
  const top = h00 + (h10 - h00) * sx;
  const bottom = h01 + (h11 - h01) * sx;
  return top + (bottom - top) * sz;
}

// Düzleştirmeden önceki ham yükseklik: vadi ~100 m taban + fBm sırtları (+~450 m) + kenar halkası.
function rawHeightAt(x: number, z: number): number {
  const frequencies = [2, 4, 8, 16];
  const amplitudes = [1, 0.5, 0.25, 0.125];
  let sum = 0;
  let total = 0;
  for (let octave = 0; octave < frequencies.length; octave++) {
    sum += valueNoise(x, z, frequencies[octave], octave) * amplitudes[octave];
    total += amplitudes[octave];
  }
  let height = VALLEY_BASE_M + (sum / total) * RIDGE_RISE_M;
  const radius = Math.hypot(x, z);
  height += smoothstep01((radius - EDGE_RING_RADIUS_M) / EDGE_BLEND_M) * EDGE_RISE_M;
  return height;
}

function vertexIndex(ix: number, iz: number): number {
  return iz * GRID_VERTICES + ix;
}

// TEK üçgen bölünmesi: her hücre köşegeni (x1,z0)-(x0,z1) kullanır.
// Üçgenler (sırasız): [(x0,z0),(x1,z0),(x0,z1)] ve [(x1,z0),(x1,z1),(x0,z1)].
// Aşağıdaki dizi sırası +Y normale bakacak şekilde çevrilmiştir; köşegen aynıdır.
// Hem arazi mesh'i hem heightAt sampler'ı bu yardımcıyı kullanır.
function cellTriangles(ix: number, iz: number): [[number, number, number], [number, number, number]] {
  const i00 = vertexIndex(ix, iz);
  const i10 = vertexIndex(ix + 1, iz);
  const i01 = vertexIndex(ix, iz + 1);
  const i11 = vertexIndex(ix + 1, iz + 1);
  return [
    [i00, i01, i10],
    [i10, i01, i11],
  ];
}

function buildHeightfield(): Float32Array {
  const heights = new Float32Array(GRID_VERTICES * GRID_VERTICES);
  const centerRawM = rawHeightAt(0, 0); // ovanın düz değeri: düzleştirme öncesi merkez yüksekliği
  for (let iz = 0; iz < GRID_VERTICES; iz++) {
    for (let ix = 0; ix < GRID_VERTICES; ix++) {
      const x = -HALF_WORLD_M + ix * CELL_SIZE_M;
      const z = -HALF_WORLD_M + iz * CELL_SIZE_M;
      const raw = rawHeightAt(x, z);
      const plain = plainFactorAt(Math.hypot(x, z));
      heights[vertexIndex(ix, iz)] = raw + (centerRawM - raw) * plain;
    }
  }
  return heights;
}

const HEIGHTFIELD = buildHeightfield();

// Ham üçgen sampler: hücreye kırpma + barycentric interpolasyon (mesh ile aynı köşegen).
function heightAt(x: number, z: number): number {
  const cx = Number.isNaN(x) ? 0 : Math.min(HALF_WORLD_M, Math.max(-HALF_WORLD_M, x));
  const cz = Number.isNaN(z) ? 0 : Math.min(HALF_WORLD_M, Math.max(-HALF_WORLD_M, z));
  const fx = (cx + HALF_WORLD_M) / CELL_SIZE_M;
  const fz = (cz + HALF_WORLD_M) / CELL_SIZE_M;
  const ix = Math.min(GRID_N - 1, Math.max(0, Math.floor(fx)));
  const iz = Math.min(GRID_N - 1, Math.max(0, Math.floor(fz)));
  const u = clamp01(fx - ix);
  const v = clamp01(fz - iz);
  const [first, second] = cellTriangles(ix, iz);
  const tri = u + v <= 1 ? first : second;

  const vertexXZ = (index: number): [number, number] => [
    -HALF_WORLD_M + (index % GRID_VERTICES) * CELL_SIZE_M,
    -HALF_WORLD_M + Math.floor(index / GRID_VERTICES) * CELL_SIZE_M,
  ];
  const [x0, z0] = vertexXZ(tri[0]);
  const [x1, z1] = vertexXZ(tri[1]);
  const [x2, z2] = vertexXZ(tri[2]);
  const denom = (z1 - z2) * (x0 - x2) + (x2 - x1) * (z0 - z2);
  if (denom === 0) return HEIGHTFIELD[tri[0]];
  const w0 = ((z1 - z2) * (cx - x2) + (x2 - x1) * (cz - z2)) / denom;
  const w1 = ((z2 - z0) * (cx - x2) + (x0 - x2) * (cz - z2)) / denom;
  const w2 = 1 - w0 - w1;
  return w0 * HEIGHTFIELD[tri[0]] + w1 * HEIGHTFIELD[tri[1]] + w2 * HEIGHTFIELD[tri[2]];
}

function gradientAt(x: number, z: number): { dhdx: number; dhdz: number } {
  const step = SLOPE_SAMPLE_M;
  const inv = 1 / (2 * step);
  return {
    dhdx: (heightAt(x + step, z) - heightAt(x - step, z)) * inv,
    dhdz: (heightAt(x, z + step) - heightAt(x, z - step)) * inv,
  };
}

function terrainAt(x: number, z: number): { y: number; slopeDeg: number } {
  const y = heightAt(x, z);
  const { dhdx, dhdz } = gradientAt(x, z);
  return { y, slopeDeg: (Math.atan(Math.hypot(dhdx, dhdz)) * 180) / Math.PI };
}

// --- Arazi mesh'i ---

function buildTerrainMesh(): THREE.Mesh {
  const vertexCount = GRID_VERTICES * GRID_VERTICES;
  const positions = new Float32Array(vertexCount * 3);
  const colors = new Float32Array(vertexCount * 3);

  const grass = new THREE.Color(0x5d9c59);
  const dryGrass = new THREE.Color(0xcbb87a);
  const rock = new THREE.Color(0x8d857b);
  const snow = new THREE.Color(0xf4f7f8);
  const color = new THREE.Color();

  for (let iz = 0; iz < GRID_VERTICES; iz++) {
    for (let ix = 0; ix < GRID_VERTICES; ix++) {
      const index = vertexIndex(ix, iz);
      const x = -HALF_WORLD_M + ix * CELL_SIZE_M;
      const z = -HALF_WORLD_M + iz * CELL_SIZE_M;
      const h = HEIGHTFIELD[index];
      positions[index * 3] = x;
      positions[index * 3 + 1] = h;
      positions[index * 3 + 2] = z;

      const ixL = Math.max(0, ix - 1);
      const ixR = Math.min(GRID_N, ix + 1);
      const izT = Math.max(0, iz - 1);
      const izB = Math.min(GRID_N, iz + 1);
      const dhdx = (HEIGHTFIELD[vertexIndex(ixR, iz)] - HEIGHTFIELD[vertexIndex(ixL, iz)]) / ((ixR - ixL) * CELL_SIZE_M);
      const dhdz = (HEIGHTFIELD[vertexIndex(ix, izB)] - HEIGHTFIELD[vertexIndex(ix, izT)]) / ((izB - izT) * CELL_SIZE_M);
      const slopeDeg = (Math.atan(Math.hypot(dhdx, dhdz)) * 180) / Math.PI;

      color.copy(grass);
      color.lerp(rock, smoothstep01((h - 350) / 250) * 0.65);
      color.lerp(rock, smoothstep01((slopeDeg - 14) / 16));
      color.lerp(snow, smoothstep01((h - 750) / 220));
      color.lerp(dryGrass, plainFactorAt(Math.hypot(x, z)) * 0.85);

      colors[index * 3] = color.r;
      colors[index * 3 + 1] = color.g;
      colors[index * 3 + 2] = color.b;
    }
  }

  const indices = new Uint32Array(GRID_N * GRID_N * 6);
  let p = 0;
  for (let iz = 0; iz < GRID_N; iz++) {
    for (let ix = 0; ix < GRID_N; ix++) {
      const [first, second] = cellTriangles(ix, iz);
      indices[p++] = first[0];
      indices[p++] = first[1];
      indices[p++] = first[2];
      indices[p++] = second[0];
      indices[p++] = second[1];
      indices[p++] = second[2];
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  geometry.computeVertexNormals();

  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0 });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.matrixAutoUpdate = false;
  mesh.updateMatrix();
  return mesh;
}

// --- Termal görselleri ---

const CLOUD_PUFFS = [
  { dx: 0, dz: 0, scale: 1, dy: 0 },
  { dx: -0.55, dz: 0.15, scale: 0.65, dy: 12 },
  { dx: 0.55, dz: -0.1, scale: 0.7, dy: -8 },
  { dx: -0.25, dz: -0.35, scale: 0.55, dy: 18 },
  { dx: 0.3, dz: 0.35, scale: 0.6, dy: 6 },
] as const;

function buildThermalVisuals(scene: THREE.Scene): void {
  const cylinderMaterial = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.07,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const cloudMaterial = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.85,
    depthWrite: false,
    roughness: 1,
    metalness: 0,
  });
  const cloudGeometry = new THREE.SphereGeometry(1, 18, 12);

  for (const thermal of THERMALS) {
    const centerGroundY = heightAt(thermal.x, thermal.z);
    let minGroundY = centerGroundY;
    const ixMin = Math.max(0, Math.floor((thermal.x - thermal.radius + HALF_WORLD_M) / CELL_SIZE_M));
    const ixMax = Math.min(GRID_N, Math.ceil((thermal.x + thermal.radius + HALF_WORLD_M) / CELL_SIZE_M));
    const izMin = Math.max(0, Math.floor((thermal.z - thermal.radius + HALF_WORLD_M) / CELL_SIZE_M));
    const izMax = Math.min(GRID_N, Math.ceil((thermal.z + thermal.radius + HALF_WORLD_M) / CELL_SIZE_M));
    for (let iz = izMin; iz <= izMax; iz++) {
      for (let ix = ixMin; ix <= ixMax; ix++) {
        const vx = -HALF_WORLD_M + ix * CELL_SIZE_M;
        const vz = -HALF_WORLD_M + iz * CELL_SIZE_M;
        if (Math.hypot(vx - thermal.x, vz - thermal.z) <= thermal.radius) {
          minGroundY = Math.min(minGroundY, HEIGHTFIELD[vertexIndex(ix, iz)]);
        }
      }
    }

    const baseY = minGroundY - 5;
    const topY = centerGroundY + thermal.topAgl;
    const cylinderHeight = topY - baseY;
    const cylinder = new THREE.Mesh(
      new THREE.CylinderGeometry(thermal.radius, thermal.radius, cylinderHeight, 32, 1, true),
      cylinderMaterial,
    );
    cylinder.position.set(thermal.x, (baseY + topY) / 2, thermal.z);
    cylinder.renderOrder = 2;
    scene.add(cylinder);

    for (const puff of CLOUD_PUFFS) {
      const cloud = new THREE.Mesh(cloudGeometry, cloudMaterial);
      const puffRadius = thermal.radius * 0.8 * puff.scale;
      cloud.scale.set(puffRadius, puffRadius * 0.32, puffRadius * 0.75);
      cloud.position.set(
        thermal.x + puff.dx * thermal.radius,
        topY + puff.dy,
        thermal.z + puff.dz * thermal.radius,
      );
      cloud.renderOrder = 3;
      scene.add(cloud);
    }
  }
}

// --- Planör modeli (burnu -Z'ye bakar; hareket Wave 2B) ---

interface GliderRig {
  group: THREE.Group;
  elevatorPivot: THREE.Group;
  aileronLeftPivot: THREE.Group;
  aileronRightPivot: THREE.Group;
  rudderPivot: THREE.Group;
}

function buildGlider(): GliderRig {
  const white = new THREE.MeshStandardMaterial({ color: 0xf5f5f2, roughness: 0.35, metalness: 0.08 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x2b2f33, roughness: 0.7, metalness: 0.1 });
  const canopyMaterial = new THREE.MeshStandardMaterial({
    color: 0x182838,
    transparent: true,
    opacity: 0.78,
    roughness: 0.15,
    metalness: 0.1,
  });

  const group = new THREE.Group();
  group.rotation.order = 'YXZ';
  const fuselageY = 0.15;

  const fuselageGeometry = new THREE.CapsuleGeometry(0.55, 5.7, 6, 18); // toplam ~6.8 m
  fuselageGeometry.rotateX(Math.PI / 2);
  const fuselage = new THREE.Mesh(fuselageGeometry, white);
  fuselage.position.set(0, fuselageY, 0);
  group.add(fuselage);

  const canopy = new THREE.Mesh(new THREE.SphereGeometry(0.58, 24, 16, 0, Math.PI * 2, 0, Math.PI / 2), canopyMaterial);
  canopy.scale.set(0.9, 0.6, 2.0);
  canopy.position.set(0, fuselageY + 0.32, -1.15);
  group.add(canopy);

  // Kanat: iki yarı kanat, ~3° dihedral; sabit +6° trim hücumu (PLAN.md §7 notu):
  // +rotation.x, -Z'ye bakan ön kenarı yukarı kaldırır. Grup pitch'inden ayrı
  // sabit ofsettir; tutum açısıyla çift sayılmaz.
  const incidenceRad = THREE.MathUtils.degToRad(6);
  const dihedralRad = THREE.MathUtils.degToRad(3);
  const makeWingHalf = (side: 1 | -1): { wingGroup: THREE.Group; aileronPivot: THREE.Group } => {
    const wingGroup = new THREE.Group();
    wingGroup.position.set(0, fuselageY + 0.3, -0.5);
    wingGroup.rotation.x = incidenceRad;
    wingGroup.rotation.z = side * dihedralRad;

    const wingGeometry = new THREE.BoxGeometry(7.5, 0.1, 1.05);
    wingGeometry.translate(side * 3.75, 0, 0);
    wingGroup.add(new THREE.Mesh(wingGeometry, white));

    const aileronPivot = new THREE.Group();
    aileronPivot.position.set(side * 6.25, 0, 0.52);
    const aileronGeometry = new THREE.BoxGeometry(2.1, 0.07, 0.38);
    aileronGeometry.translate(0, 0, 0.19);
    aileronPivot.add(new THREE.Mesh(aileronGeometry, white));
    wingGroup.add(aileronPivot);
    return { wingGroup, aileronPivot };
  };
  const rightWing = makeWingHalf(1);
  const leftWing = makeWingHalf(-1);
  group.add(rightWing.wingGroup);
  group.add(leftWing.wingGroup);

  const stabilizer = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.09, 0.65), white);
  stabilizer.position.set(0, fuselageY + 0.15, 2.78);
  group.add(stabilizer);

  const elevatorPivot = new THREE.Group();
  elevatorPivot.position.set(0, fuselageY + 0.15, 3.1);
  const elevatorGeometry = new THREE.BoxGeometry(3.2, 0.07, 0.38);
  elevatorGeometry.translate(0, 0, 0.19);
  elevatorPivot.add(new THREE.Mesh(elevatorGeometry, white));
  group.add(elevatorPivot);

  const fin = new THREE.Mesh(new THREE.BoxGeometry(0.09, 1.15, 1.05), white);
  fin.position.set(0, fuselageY + 0.57, 2.82);
  group.add(fin);

  const rudderPivot = new THREE.Group();
  rudderPivot.position.set(0, fuselageY + 0.57, 3.34);
  const rudderGeometry = new THREE.BoxGeometry(0.07, 1.05, 0.42);
  rudderGeometry.translate(0, -0.03, 0.21);
  rudderPivot.add(new THREE.Mesh(rudderGeometry, white));
  group.add(rudderPivot);

  const wheelGeometry = new THREE.CylinderGeometry(0.19, 0.19, 0.13, 20);
  wheelGeometry.rotateZ(Math.PI / 2);
  const wheel = new THREE.Mesh(wheelGeometry, dark);
  wheel.position.set(0, -0.41, -0.35); // alt kenar ~-0.6 m (temas payının görsel karşılığı)
  group.add(wheel);

  return {
    group,
    elevatorPivot,
    aileronLeftPivot: leftWing.aileronPivot,
    aileronRightPivot: rightWing.aileronPivot,
    rudderPivot,
  };
}

// --- createWorld ---

export function createWorld(container: HTMLElement): WorldHandle {
  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true });
  } catch (error) {
    throw error;
  }
  renderer.domElement.setAttribute('aria-label', '3D planör simülasyonu');
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x87b5d6);
  scene.fog = new THREE.Fog(0x87b5d6, 1800, 6500);

  const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.5, 15000);
  const groundAtOrigin = heightAt(0, 0);
  camera.position.set(18, groundAtOrigin + 12, 24);
  camera.lookAt(0, groundAtOrigin, 0);

  const hemisphere = new THREE.HemisphereLight(0xcfe6ff, 0x77694e, 0.95);
  scene.add(hemisphere);
  const sun = new THREE.DirectionalLight(0xffffff, 1.8);
  sun.position.set(-1200, 2200, 900);
  scene.add(sun);
  // Gerçek gölge haritası yok; gölge yalnızca blob lekesidir.

  scene.add(buildTerrainMesh());
  buildThermalVisuals(scene);

  const blobGeometry = new THREE.CircleGeometry(5, 32);
  blobGeometry.rotateX(-Math.PI / 2);
  const blobShadow = new THREE.Mesh(
    blobGeometry,
    new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.35, depthWrite: false }),
  );
  blobShadow.renderOrder = 1;
  blobShadow.position.set(0, groundAtOrigin + 0.4, 0);
  scene.add(blobShadow);

  const gliderRig = buildGlider(); // pivot referansları syncGlider tarafından sürülür
  gliderRig.group.position.set(0, groundAtOrigin + 1, 0);
  scene.add(gliderRig.group);

  const blobNormal = new THREE.Vector3();
  const upY = new THREE.Vector3(0, 1, 0);

  // Kontrol yüzeyi yumuşatma durumu (τ = 0.08 s lerp; bkz. PLAN.md §7).
  let smoothedPitchRad = 0;
  let smoothedRollRad = 0;
  let smoothedYawRad = 0;

  function syncGlider(state: FlightState, input: Input, dt: number): void {
    gliderRig.group.position.set(state.pos.x, state.pos.y, state.pos.z);

    // Euler işaret tablosu PLAN.md §7 ile birebir (grup rotation.order 'YXZ').
    const headingRad = THREE.MathUtils.degToRad(state.headingDeg);
    const pitchRad = THREE.MathUtils.degToRad(state.pitchDeg);
    const rollRad = THREE.MathUtils.degToRad(state.rollDeg);
    gliderRig.group.rotation.y = -headingRad;
    gliderRig.group.rotation.x = pitchRad;
    gliderRig.group.rotation.z = -rollRad;

    // Menteşe eksenleri: elevator/kanatçık geometrisi +Z'ye (art kenar) uzanır;
    // rotation.x negatifse art kenar yukarı kalkar. Dümen +Z uzanımıyla
    // rotation.y pozitifte +X'e (sağa) sapar. Pivotlar bu eksenlerle kuruldu.
    const surfaceFactor =
      Number.isFinite(dt) && dt > 0 ? 1 - Math.exp(-dt / 0.08) : 0;
    const surfaceMaxRad = THREE.MathUtils.degToRad(20);
    smoothedPitchRad += (clampControlInput(input.pitch) * surfaceMaxRad - smoothedPitchRad) * surfaceFactor;
    smoothedRollRad += (clampControlInput(input.roll) * surfaceMaxRad - smoothedRollRad) * surfaceFactor;
    smoothedYawRad += (clampControlInput(input.yaw) * surfaceMaxRad - smoothedYawRad) * surfaceFactor;
    gliderRig.elevatorPivot.rotation.x = -smoothedPitchRad;
    gliderRig.aileronRightPivot.rotation.x = -smoothedRollRad;
    gliderRig.aileronLeftPivot.rotation.x = smoothedRollRad;
    gliderRig.rudderPivot.rotation.y = smoothedYawRad;

    const groundY = heightAt(state.pos.x, state.pos.z);
    const { dhdx, dhdz } = gradientAt(state.pos.x, state.pos.z);
    blobShadow.position.set(state.pos.x, groundY + 0.4, state.pos.z);
    blobNormal.set(-dhdx, 1, -dhdz).normalize();
    blobShadow.quaternion.setFromUnitVectors(upY, blobNormal);

    // Blob gölge AGL ölçeği (PLAN.md §6): 250 m üstünde opaklık 0; alçaldıkça
    // koyulaşır ve büyür. AGL negatifse 0 sayılır.
    const aglM = Math.max(0, state.pos.y - groundY);
    const blobFactor = clamp01(1 - aglM / 250);
    blobShadow.material.opacity = 0.4 * blobFactor;
    blobShadow.scale.setScalar(0.7 + 0.9 * blobFactor);
    blobShadow.visible = blobFactor > 0;
  }

  function setSize(width: number, height: number): void {
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height);
    camera.aspect = height > 0 ? width / height : 1;
    camera.updateProjectionMatrix();
  }

  return { renderer, scene, camera, terrainAt, syncGlider, setSize };
}
