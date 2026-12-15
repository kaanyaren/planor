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
const TREE_SEED = 20261215;

// Arazi renk eşikleri: yükseklik/eğim kırılımları (buildTerrainMesh).
const ROCK_HEIGHT_M = 350;
const ROCK_HEIGHT_BAND_M = 250;
const ROCK_SLOPE_DEG = 14;
const ROCK_SLOPE_BAND_DEG = 16;
const SNOW_LINE_M = 900;
const SNOW_BAND_M = 220;

// Gökyüzü/ışık (PLAN.md §6): ufuk rengi sisle birebir aynı; güneş güneybatıda, alçak-orta yükseklikte.
const HORIZON_COLOR_HEX = 0x87b5d6;
const ZENITH_COLOR_HEX = 0x2b5ea6;
const SUN_COLOR_HEX = 0xffe9bb;
const SUN_DIRECTION = new THREE.Vector3(-1600, 1500, 1200).normalize();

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

// mulberry32: tohumlu deterministik PRNG (ağaç/bulut yerleşimi her açılışta aynı).
function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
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

// Ham üçgen sampler: tahsissiz skaler yol; hücre içi (u,v) + mesh ile aynı köşegen.
// heights indeksi: base = iz*GRID_VERTICES+ix (→h00), +1 →h10, +GRID_VERTICES →h01, +GRID_VERTICES+1 →h11.
function heightAt(x: number, z: number): number {
  const cx = Number.isNaN(x) ? 0 : Math.min(HALF_WORLD_M, Math.max(-HALF_WORLD_M, x));
  const cz = Number.isNaN(z) ? 0 : Math.min(HALF_WORLD_M, Math.max(-HALF_WORLD_M, z));
  const fx = (cx + HALF_WORLD_M) / CELL_SIZE_M;
  const fz = (cz + HALF_WORLD_M) / CELL_SIZE_M;
  const ix = Math.min(GRID_N - 1, Math.max(0, Math.floor(fx)));
  const iz = Math.min(GRID_N - 1, Math.max(0, Math.floor(fz)));
  const u = clamp01(fx - ix);
  const v = clamp01(fz - iz);
  const base = iz * GRID_VERTICES + ix;
  const h00 = HEIGHTFIELD[base];
  const h10 = HEIGHTFIELD[base + 1];
  const h01 = HEIGHTFIELD[base + GRID_VERTICES];
  const h11 = HEIGHTFIELD[base + GRID_VERTICES + 1];
  // Köşegen (x1,z0)-(x0,z1): u+v<=1 ilk üçgen [h00,h01,h10], aksi hâlde ikinci [h10,h01,h11].
  if (u + v <= 1) return (1 - u - v) * h00 + v * h01 + u * h10;
  return (1 - v) * h10 + (1 - u) * h01 + (u + v - 1) * h11;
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

// --- Arazi detay dokusu (runtime canvas; dış asset yok) ---

// 256×256, tohumlu 3 oktav değer gürültüsü → 205-255 gri benek. Vertex renkleriyle çarpılır;
// temel ton açık olduğu için arazi koyulaşmaz, mesafe solması mipmaps ile düşer.
function buildTerrainDetailTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 256;
  const rng = mulberry32(SEED);
  const octaveDefs: ReadonlyArray<readonly [number, number]> = [
    [8, 0.5],
    [32, 0.3],
    [128, 0.2],
  ];
  const octaves = octaveDefs.map(([cells, amplitude]) => {
    const values = new Float32Array(cells * cells);
    for (let i = 0; i < values.length; i++) values[i] = rng();
    return { cells, amplitude, values };
  });

  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Arazi detay dokusu için 2D canvas bağlamı gerekli.');
  const image = ctx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let noise = 0;
      for (const { cells, amplitude, values } of octaves) {
        const gx = (x / size) * cells;
        const gy = (y / size) * cells;
        const ix = Math.floor(gx);
        const iy = Math.floor(gy);
        const sx = smoothstep01(gx - ix);
        const sy = smoothstep01(gy - iy);
        const x0 = ((ix % cells) + cells) % cells;
        const x1 = (x0 + 1) % cells;
        const y0 = ((iy % cells) + cells) % cells;
        const y1 = (y0 + 1) % cells;
        const top = values[y0 * cells + x0] + (values[y0 * cells + x1] - values[y0 * cells + x0]) * sx;
        const bottom = values[y1 * cells + x0] + (values[y1 * cells + x1] - values[y1 * cells + x0]) * sx;
        noise += amplitude * (top + (bottom - top) * sy);
      }
      const v = Math.round(205 + clamp01(noise) * 50);
      const p = (y * size + x) * 4;
      image.data[p] = v;
      image.data[p + 1] = v;
      image.data[p + 2] = v;
      image.data[p + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = maxAnisotropy;
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

// --- Arazi mesh'i ---

function buildTerrainMesh(detailMap: THREE.Texture): THREE.Mesh {
  const vertexCount = GRID_VERTICES * GRID_VERTICES;
  const positions = new Float32Array(vertexCount * 3);
  const colors = new Float32Array(vertexCount * 3);
  const uvs = new Float32Array(vertexCount * 2);

  const grass = new THREE.Color(0x5d9c59);
  const grassAlt = new THREE.Color(0x6fa860);
  const dryGrass = new THREE.Color(0xcbb87a);
  const rock = new THREE.Color(0x74685c);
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
      // Köşe başına deterministik çimen varyasyonu (build-time; eşikler/ova rengi aşağıda korunur).
      color.lerp(grassAlt, hashLattice(ix, iz, 99) * 0.55);
      color.lerp(rock, smoothstep01((h - ROCK_HEIGHT_M) / ROCK_HEIGHT_BAND_M) * 0.65);
      color.lerp(rock, smoothstep01((slopeDeg - ROCK_SLOPE_DEG) / ROCK_SLOPE_BAND_DEG));
      color.lerp(snow, smoothstep01((h - SNOW_LINE_M) / SNOW_BAND_M));
      color.lerp(dryGrass, plainFactorAt(Math.hypot(x, z)) * 0.85);

      colors[index * 3] = color.r;
      colors[index * 3 + 1] = color.g;
      colors[index * 3 + 2] = color.b;

      // Detay dokusu tekrarı UV'ye işli: 180 tile tüm arazide (texture.repeat = 1).
      uvs[index * 2] = (ix / GRID_N) * 180;
      uvs[index * 2 + 1] = (iz / GRID_N) * 180;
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
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  geometry.computeVertexNormals();

  const material = new THREE.MeshStandardMaterial({ vertexColors: true, map: detailMap, roughness: 1, metalness: 0 });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.matrixAutoUpdate = false;
  mesh.updateMatrix();
  return mesh;
}

// --- Termal görselleri ---
// İşaretler fog'u kapatır: silindir + kümülüs + spiral 2-3 km'den de seçilir (sis 2200-7500 m).

const THERMAL_CYLINDER_OPACITY = 0.14;
const THERMAL_RING_OPACITY = 0.38;
const THERMAL_RISE_COUNT = 14; // termal başına spiral yükselen puff sayısı
const THERMAL_RISE_PERIOD_S = 22; // bir puff'ın tabandan tepeye yükselme süresi
const THERMAL_RISE_TURNS = 3;

const CLOUD_PUFFS = [
  { dx: 0, dz: 0, scale: 1, dy: 0 },
  { dx: -0.55, dz: 0.15, scale: 0.65, dy: 12 },
  { dx: 0.55, dz: -0.1, scale: 0.7, dy: -8 },
  { dx: -0.25, dz: -0.35, scale: 0.55, dy: 18 },
  { dx: 0.3, dz: 0.35, scale: 0.6, dy: 6 },
  { dx: -0.78, dz: -0.08, scale: 0.5, dy: 4 },
  { dx: 0.82, dz: 0.22, scale: 0.5, dy: -4 },
  { dx: 0.05, dz: 0.58, scale: 0.55, dy: 10 },
  { dx: -0.12, dz: -0.62, scale: 0.5, dy: -10 },
] as const;

interface ThermalSpiral {
  x: number;
  z: number;
  radius: number;
  baseY: number;
  topY: number;
}

function buildThermalVisuals(scene: THREE.Scene): (dt: number) => void {
  const cylinderMaterial = new THREE.MeshBasicMaterial({
    color: 0xffd2a0,
    transparent: true,
    opacity: THERMAL_CYLINDER_OPACITY,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: false,
  });
  const ringMaterial = new THREE.MeshBasicMaterial({
    color: 0xffc98a,
    transparent: true,
    opacity: THERMAL_RING_OPACITY,
    depthWrite: false,
    fog: false,
  });
  const cloudMaterial = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.92,
    depthWrite: false,
    roughness: 1,
    metalness: 0,
    fog: false,
  });
  const cloudPuffs = new THREE.InstancedMesh(
    new THREE.SphereGeometry(1, 7, 5),
    cloudMaterial,
    THERMALS.length * CLOUD_PUFFS.length,
  );
  cloudPuffs.renderOrder = 3;
  cloudPuffs.frustumCulled = false;
  const puffMatrix = new THREE.Matrix4();
  const puffQuaternion = new THREE.Quaternion();
  const puffPosition = new THREE.Vector3();
  const puffScale = new THREE.Vector3();
  let puffIndex = 0;
  const spirals: ThermalSpiral[] = [];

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

    // Silindir kenar halkaları (tepede + ortada): uzaktan kolon sınırını çizer.
    const ringGeometry = new THREE.TorusGeometry(thermal.radius, 2.5, 6, 48);
    ringGeometry.rotateX(Math.PI / 2);
    for (const ringY of [topY, centerGroundY + 600]) {
      const ring = new THREE.Mesh(ringGeometry, ringMaterial);
      ring.position.set(thermal.x, ringY, thermal.z);
      ring.renderOrder = 2;
      scene.add(ring);
    }
    spirals.push({ x: thermal.x, z: thermal.z, radius: thermal.radius, baseY, topY });

    for (const puff of CLOUD_PUFFS) {
      const puffRadius = thermal.radius * 0.8 * puff.scale;
      puffScale.set(puffRadius, puffRadius * 0.32, puffRadius * 0.75);
      puffPosition.set(
        thermal.x + puff.dx * thermal.radius,
        topY + puff.dy,
        thermal.z + puff.dz * thermal.radius,
      );
      puffMatrix.compose(puffPosition, puffQuaternion, puffScale);
      cloudPuffs.setMatrixAt(puffIndex++, puffMatrix);
    }
  }

  cloudPuffs.instanceMatrix.needsUpdate = true;
  scene.add(cloudPuffs);

  // Spiral yükselen puff'lar: kolon içinde dönerken tırmanır; zaman world.ts
  // akümülatöründen gelir, fiziğe zaman/rastgele girmez. Güncelleme tahsissizdir.
  const riseMaterial = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
    fog: false,
  });
  const risingPuffs = new THREE.InstancedMesh(
    new THREE.SphereGeometry(1, 5, 4),
    riseMaterial,
    spirals.length * THERMAL_RISE_COUNT,
  );
  risingPuffs.renderOrder = 3;
  risingPuffs.frustumCulled = false;
  scene.add(risingPuffs);

  let riseTimeS = 0;
  function paintRisingPuffs(): void {
    let index = 0;
    for (const spiral of spirals) {
      for (let i = 0; i < THERMAL_RISE_COUNT; i++) {
        const phase = i / THERMAL_RISE_COUNT;
        const cycle = (riseTimeS / THERMAL_RISE_PERIOD_S + phase) % 1;
        const angle = phase * Math.PI * 2 + cycle * THERMAL_RISE_TURNS * Math.PI * 2;
        const radial = spiral.radius * 0.62 * (1 - 0.25 * cycle);
        puffPosition.set(
          spiral.x + Math.cos(angle) * radial,
          spiral.baseY + cycle * (spiral.topY - spiral.baseY),
          spiral.z + Math.sin(angle) * radial,
        );
        const puffRadius = spiral.radius * 0.15 * (0.35 + 0.65 * Math.sin(Math.PI * cycle));
        puffScale.set(puffRadius, puffRadius * 0.72, puffRadius);
        puffMatrix.compose(puffPosition, puffQuaternion, puffScale);
        risingPuffs.setMatrixAt(index++, puffMatrix);
      }
    }
    risingPuffs.instanceMatrix.needsUpdate = true;
  }
  paintRisingPuffs();

  return (dt: number): void => {
    if (Number.isFinite(dt) && dt > 0) {
      riseTimeS += dt;
      paintRisingPuffs();
    }
  };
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
  const white = new THREE.MeshStandardMaterial({ color: 0xf5f5f2, roughness: 0.35, metalness: 0.1 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x2b2f33, roughness: 0.7, metalness: 0.1 });
  const accent = new THREE.MeshStandardMaterial({ color: 0xff6b1a, roughness: 0.35, metalness: 0.1 });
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

  // İnceltilmiş gövde (~6.8 m): rotX(π/2) ile +Y→+Z (kuyruk); radiusTop küçük→kuyruk, radiusBottom geniş→burun.
  // Silindir z∈[-2.7, 3.4], burun küresi ön ucu z=-3.4'e kapatır; yalnızca gövde grubu hafif yukarı kayık (kanopi oturuşu).
  const fuselage = new THREE.Group();
  fuselage.position.set(0, fuselageY + 0.08, 0);
  const bodyGeometry = new THREE.CylinderGeometry(0.12, 0.58, 6.1, 18);
  bodyGeometry.rotateX(Math.PI / 2);
  const body = new THREE.Mesh(bodyGeometry, white);
  body.position.set(0, 0, 0.35);
  fuselage.add(body);
  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.58, 18, 12), white);
  nose.scale.set(1, 1, 0.7 / 0.58);
  nose.position.set(0, 0, -2.7);
  fuselage.add(nose);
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

    // Turuncu uç kapağı: kanat ucundaki son 0.9 m (wingGroup dihedral'i miras alır).
    const tipGeometry = new THREE.BoxGeometry(0.9, 0.12, 1.07);
    tipGeometry.translate(side * 7.05, 0, 0);
    wingGroup.add(new THREE.Mesh(tipGeometry, accent));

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

  const finBand = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.15, 1.07), accent);
  finBand.position.set(0, fuselageY + 1.08, 2.82);
  group.add(finBand);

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

// --- Gökyüzü kubbesi / ağaçlar / dekoratif bulutlar (Wave 4B) ---

function buildSkyDome(): THREE.Mesh {
  const material = new THREE.ShaderMaterial({
    uniforms: {
      horizonColor: { value: new THREE.Color(HORIZON_COLOR_HEX) },
      zenithColor: { value: new THREE.Color(ZENITH_COLOR_HEX) },
      sunColor: { value: new THREE.Color(SUN_COLOR_HEX) },
      sunDirection: { value: SUN_DIRECTION },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 horizonColor;
      uniform vec3 zenithColor;
      uniform vec3 sunColor;
      uniform vec3 sunDirection;
      varying vec3 vDir;
      void main() {
        vec3 dir = normalize(vDir);
        vec3 color = mix(horizonColor, zenithColor, pow(max(dir.y, 0.0), 0.6));
        color += sunColor * pow(max(dot(dir, sunDirection), 0.0), 90.0) * 0.45;
        gl_FragColor = vec4(color, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(9000, 32, 15), material);
  dome.renderOrder = -10;
  dome.frustumCulled = false;
  return dome;
}

function buildTrees(scene: THREE.Scene): void {
  const targetCount = 1400;
  const trunkGeometry = new THREE.CylinderGeometry(0.18, 0.28, 2.2, 6);
  const canopyGeometry = new THREE.ConeGeometry(2.2, 6.5, 7);
  const trunkMaterial = new THREE.MeshStandardMaterial({ color: 0x6b4a2f, roughness: 1, metalness: 0 });
  const canopyMaterial = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 1,
    metalness: 0,
    flatShading: true,
  });
  const trunks = new THREE.InstancedMesh(trunkGeometry, trunkMaterial, targetCount);
  const canopies = new THREE.InstancedMesh(canopyGeometry, canopyMaterial, targetCount);
  trunks.frustumCulled = false;
  canopies.frustumCulled = false;

  const rng = mulberry32(TREE_SEED);
  const matrix = new THREE.Matrix4();
  const quaternion = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const position = new THREE.Vector3();
  const scaleVec = new THREE.Vector3();
  const color = new THREE.Color();

  let placed = 0;
  for (let attempt = 0; attempt < 20000 && placed < targetCount; attempt++) {
    const angle = rng() * Math.PI * 2;
    const radius = 3800 * Math.sqrt(rng());
    const x = Math.cos(angle) * radius;
    const z = Math.sin(angle) * radius;
    if (Math.hypot(x, z) < 550) continue; // iniş ovası
    if (THERMALS.some((t) => Math.hypot(x - t.x, z - t.z) < t.radius * 1.3)) continue;
    const { dhdx, dhdz } = gradientAt(x, z); // ±5 m sonlu fark (heightAt üzerinden)
    if ((Math.atan(Math.hypot(dhdx, dhdz)) * 180) / Math.PI > 25) continue;

    const scale = 0.8 + rng() * 0.8;
    quaternion.setFromEuler(euler.set(0, rng() * Math.PI * 2, 0));
    scaleVec.set(scale, scale, scale);
    const rootY = heightAt(x, z) - 0.3;

    matrix.compose(position.set(x, rootY + 1.1 * scale, z), quaternion, scaleVec);
    trunks.setMatrixAt(placed, matrix);
    matrix.compose(position.set(x, rootY + (2.2 + 3.25) * scale, z), quaternion, scaleVec);
    canopies.setMatrixAt(placed, matrix);
    color.setHSL(0.27 + rng() * 0.05, 0.55, 0.16 + rng() * 0.11);
    canopies.setColorAt(placed, color);
    placed++;
  }

  trunks.count = placed;
  canopies.count = placed;
  trunks.instanceMatrix.needsUpdate = true;
  canopies.instanceMatrix.needsUpdate = true;
  if (canopies.instanceColor) canopies.instanceColor.needsUpdate = true;
  scene.add(trunks, canopies);
}

function buildDecorativeClouds(): THREE.Group {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Bulut dokusu için 2D canvas bağlamı gerekli.');
  const gradient = ctx.createRadialGradient(128, 128, 0, 128, 128, 128);
  gradient.addColorStop(0, 'rgba(255, 255, 255, 0.95)');
  gradient.addColorStop(0.45, 'rgba(255, 255, 255, 0.55)');
  gradient.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 256, 256);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  // ponytail: tek paylaşılan materyal (sprite başına rotasyon/opaklık yok); yumuşak radyal doku yeterli.
  const material = new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    opacity: 0.7,
    depthWrite: false,
    fog: false,
  });

  const group = new THREE.Group();
  const rng = mulberry32(20261216);
  const addSprite = (x: number, z: number): void => {
    const sprite = new THREE.Sprite(material);
    const width = 200 + rng() * 250;
    sprite.position.set(x, 2000 + rng() * 500, z);
    sprite.scale.set(width, width / 2, 1);
    group.add(sprite);
  };

  // Termal başına sprite yok: termali kümülüs + spiral işaretler; rastgele
  // dekoratif bulut termal çevresine saçılırsa kolonu yanlış işaretlerdi.
  for (let i = 0; i < 25; i++) {
    const angle = rng() * Math.PI * 2;
    const radius = 3200 * Math.sqrt(rng());
    addSprite(Math.cos(angle) * radius, Math.sin(angle) * radius);
  }
  return group;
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
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.1;
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(HORIZON_COLOR_HEX);
  scene.fog = new THREE.Fog(HORIZON_COLOR_HEX, 2200, 7500);

  const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.5, 15000);
  const groundAtOrigin = heightAt(0, 0);
  camera.position.set(18, groundAtOrigin + 12, 24);
  camera.lookAt(0, groundAtOrigin, 0);

  const hemisphere = new THREE.HemisphereLight(0xcfe6ff, 0x77694e, 0.95);
  scene.add(hemisphere);
  const sun = new THREE.DirectionalLight(0xffffff, 2.5);
  sun.position.copy(SUN_DIRECTION).multiplyScalar(3000);
  scene.add(sun);
  // Gerçek gölge haritası yok; gölge yalnızca blob lekesidir.

  scene.add(buildSkyDome());

  const detailTexture = buildTerrainDetailTexture(
    Math.min(8, renderer.capabilities.getMaxAnisotropy()),
  );
  scene.add(buildTerrainMesh(detailTexture));
  buildTrees(scene);
  const cloudGroup = buildDecorativeClouds();
  scene.add(cloudGroup);
  const updateThermalVisuals = buildThermalVisuals(scene);

  const blobGeometry = new THREE.CircleGeometry(5, 32);
  blobGeometry.rotateX(-Math.PI / 2);
  const blobCanvas = document.createElement('canvas');
  blobCanvas.width = 128;
  blobCanvas.height = 128;
  const blobCtx = blobCanvas.getContext('2d');
  if (!blobCtx) throw new Error('Blob gölge dokusu için 2D canvas bağlamı gerekli.');
  const blobGradient = blobCtx.createRadialGradient(64, 64, 0, 64, 64, 64);
  blobGradient.addColorStop(0, 'rgba(0,0,0,0.85)');
  blobGradient.addColorStop(1, 'rgba(0,0,0,0)');
  blobCtx.fillStyle = blobGradient;
  blobCtx.fillRect(0, 0, 128, 128);
  const blobShadow = new THREE.Mesh(
    blobGeometry,
    new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(blobCanvas), transparent: true, opacity: 0.35, depthWrite: false }),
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

    // Dekoratif bulutlar çok yavaş sürüklenir (sonlu/pozitif dt dışında 0).
    cloudGroup.rotation.y += (Number.isFinite(dt) && dt > 0 ? dt : 0) * 0.002;
    updateThermalVisuals(dt);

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
    blobShadow.material.opacity = 0.6 * blobFactor;
    blobShadow.scale.setScalar(0.75 + 0.65 * blobFactor);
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
