import * as THREE from 'three';
import { CONFIG, THERMALS } from './flightModel';
import type { FlightState, Input } from './flightModel';

// --- Dünya sabitleri (tek kaynak) ---
const WORLD_SIZE_M = 8000;
const HALF_WORLD_M = WORLD_SIZE_M / 2;
const GRID_N = 256; // segment; köşe sayısı GRID_N + 1
const GRID_VERTICES = GRID_N + 1;
const CELL_SIZE_M = WORLD_SIZE_M / GRID_N;
const SEED = 20261214;

const COAST_BASE_M = 5;
const SOUTH_RISE_M = 1750;
const RIDGE_AMP_BASE_M = 60;
const RIDGE_AMP_SOUTH_M = 550;
const VALLEY_CARVE_M = 280;
const VALLEY_HEAD_M = 1200;
const VALLEY_HEAD_BAND_M = 300;
const EDGE_RING_RADIUS_M = 3000;
const EDGE_BLEND_M = 1000;
const EDGE_RISE_M = 650;
const PLAIN_FLAT_RADIUS_M = 150;
const PLAIN_BLEND_RADIUS_M = 500;
const SLOPE_SAMPLE_M = 5;
const TREE_SEED = 20261215;

// Arazi renk eşikleri: yükseklik/eğim kırılımları (buildTerrainMesh).
const ROCK_HEIGHT_M = 1500;
const ROCK_HEIGHT_BAND_M = 250;
const ROCK_SLOPE_DEG = 38;
const ROCK_SLOPE_BAND_DEG = 16;
const SNOW_LINE_M = 1900;
const SNOW_BAND_M = 250;
const TEA_HEIGHT_M = 320;
const TEA_PARCEL_M = 220;
const BEACH_Z_M = -2400;
const BEACH_MAX_M = 2.5;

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

function valueNoiseAniso(x: number, z: number, frequencyX: number, frequencyZ: number, octave: number): number {
  const gx = ((x + HALF_WORLD_M) / WORLD_SIZE_M) * frequencyX;
  const gz = ((z + HALF_WORLD_M) / WORLD_SIZE_M) * frequencyZ;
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

function valueNoise(x: number, z: number, frequency: number, octave: number): number {
  return valueNoiseAniso(x, z, frequency, frequency, octave);
}

// Ham yükseklik (PLAN.md §6): kuzeyde deniz platosu, güneye yükselen sırtlar,
// K-G uzanımlı kıvrımlı vadiler; kenar halkası kuzeyde (denizde) söner.
function rawHeightAt(x: number, z: number): number {
  // Meander: x örnekleme noktası z ile sinüs biçiminde kaydırılır (vadiler kıvrılır).
  const meanderX = x + 280 * Math.sin(z * 0.0009 + 2.0) + 120 * Math.sin(z * 0.0027 + 0.5);
  const frequencies = [2, 4, 8, 16];
  const amplitudes = [1, 0.5, 0.25, 0.125];
  let sum = 0;
  let total = 0;
  for (let octave = 0; octave < frequencies.length; octave++) {
    // x'te sık, z'de seyrek hücre: biçimler K-G uzanımlı; son oktav (16) ince detayı korur.
    sum += valueNoiseAniso(meanderX, z, frequencies[octave], frequencies[octave] * 0.5, octave) * amplitudes[octave];
    total += amplitudes[octave];
  }
  const u = clamp01((z + 2800) / 6300);
  const base = COAST_BASE_M + SOUTH_RISE_M * u * u * u;
  const ridgeAmp = RIDGE_AMP_BASE_M + RIDGE_AMP_SOUTH_M * u * u;
  let height = base + ((sum / total) - 0.5) * ridgeAmp;

  // Vadi oyma: ayrı K-G gürültünün (10 x 2,2 hücre, meander'lı) düşük hattı boyunca.
  // z=-2200..-1000'de açılır; pre-oyma kot 1200 m üstünde baş duvarında söner.
  // Derinlik base ile ölçeklenir: kuzey ağzında sığ, iç kesimde tam ~280 m.
  const valleyNoise = valueNoiseAniso(meanderX, z, 10, 2.2, 77);
  const valleyMask = smoothstep01((0.42 - valleyNoise) / 0.18);
  const valleyOpen = smoothstep01((z + 2200) / 1200);
  const valleyHead = 1 - smoothstep01((height - VALLEY_HEAD_M) / VALLEY_HEAD_BAND_M);
  height -= VALLEY_CARVE_M * valleyMask * valleyOpen * valleyHead * clamp01(base / 350);

  const radius = Math.hypot(x, z);
  height +=
    smoothstep01((radius - EDGE_RING_RADIUS_M) / EDGE_BLEND_M) *
    EDGE_RISE_M *
    smoothstep01((z + 3400) / 900); // kuzeyde (denizde) kenar duvarı yok

  // Deniz platosu (halka sonrası): z<=-3000'de h=0; kıyı düzlüğü -3000..-2300'de açılır.
  return Math.max(height, 0) * smoothstep01((z + 3000) / 700);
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

// 256×256, tohumlu 3 oktav değer gürültüsü → 185-255 gri benek. Vertex renkleriyle çarpılır;
// yakın geçişte gren görünür, mesafe solması mipmaps ile düşer.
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
      const v = Math.round(185 + clamp01(noise) * 70);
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

  const grass = new THREE.Color(0x3a6b35);
  const grassAlt = new THREE.Color(0x527f3d);
  const moistDark = new THREE.Color(0x2d5a2e);
  const moistLight = new THREE.Color(0x5f8f4a);
  const teaLight = new THREE.Color(0x86b95e);
  const teaDark = new THREE.Color(0x679c4b);
  const sand = new THREE.Color(0xd9c49a);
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
      // Köşe başına deterministik çimen varyasyonu + nem alanı yamaları (koyu/açık yeşil).
      color.lerp(grassAlt, hashLattice(ix, iz, 99) * 0.55);
      const moisture = valueNoise(x, z, 5, 30);
      color.lerp(moistDark, smoothstep01((moisture - 0.55) / 0.45) * 0.55);
      color.lerp(moistLight, smoothstep01((0.45 - moisture) / 0.45) * 0.45);
      // Çay parselleri: alçak, yatık, kuzeye bakan (dhdz>0) yamaçta 220 m'lik iki yeşil mozaik.
      if (h < TEA_HEIGHT_M && slopeDeg < 20 && dhdz > 0) {
        const parcelX = Math.floor((x + HALF_WORLD_M) / TEA_PARCEL_M);
        const parcelZ = Math.floor((z + HALF_WORLD_M) / TEA_PARCEL_M);
        const teaColor = hashLattice(parcelX, parcelZ, 31) < 0.5 ? teaLight : teaDark;
        const teaAmt =
          smoothstep01((TEA_HEIGHT_M - h) / 60) *
          smoothstep01((20 - slopeDeg) / 6) *
          smoothstep01(dhdz / 0.1);
        color.lerp(teaColor, teaAmt * 0.9);
      }
      color.lerp(rock, smoothstep01((h - ROCK_HEIGHT_M) / ROCK_HEIGHT_BAND_M) * 0.65);
      color.lerp(rock, smoothstep01((slopeDeg - ROCK_SLOPE_DEG) / ROCK_SLOPE_BAND_DEG));
      color.lerp(snow, smoothstep01((h - SNOW_LINE_M) / SNOW_BAND_M));
      if (z < BEACH_Z_M && h < BEACH_MAX_M) color.lerp(sand, 0.9);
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

const THERMAL_CYLINDER_OPACITY = 0.10;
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
  // Düz beyaz (Basic): Standard alt yüzleri koyu gri yapıp "taş yığını" gösteriyordu.
  const cloudMaterial = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.92,
    depthWrite: false,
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

interface BreakPart {
  name: string;
  obj: THREE.Object3D;
  radius: number; // build-time Box3'ten yaklaşık yarıçap (bkz. buildGlider)
  groundLift: number; // zemin temasında yerleşim yüksekliği (radius yerine; bkz. integrateDebris)
  mass: number; // saçılma faktörü olarak kullanılır: küçük = büyük gövde az saçılır
  drag: number;
}

interface DebrisPieceState {
  part: BreakPart;
  vel: THREE.Vector3;
  axis: THREE.Vector3;
  angVel: number; // rad/s, işaretli büyüklük axis yönünde
  settled: boolean;
}

interface GliderRig {
  group: THREE.Group;
  elevatorPivot: THREE.Group;
  aileronLeftPivot: THREE.Group;
  aileronRightPivot: THREE.Group;
  flexLeftPivot: THREE.Group;
  flexRightPivot: THREE.Group;
  rudderPivot: THREE.Group;
  breakParts: ReadonlyArray<BreakPart>;
}

function buildGlider(): GliderRig {
  const white = new THREE.MeshStandardMaterial({ color: 0xf5f5f2, roughness: 0.35, metalness: 0.1 });
  const controlSurface = new THREE.MeshStandardMaterial({ color: 0xdfe3e6, roughness: 0.35, metalness: 0.1 });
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

  // Gövde: lathe profili (burun z=-3,4 r~0,015 → kokpit r~0,41 → kuyruk z=+3,5 r~0,02),
  // rotateX(π/2) ile eksen +Y→+Z. Grup scale.x=0,80 ile kesit ovaldir (gen ~0,66 / yük ~0,82).
  // Kuyruk upsweep'i: z>0,8 köşeleri smoothstep ile +0,12 m'ye kadar yükselir.
  const fuselage = new THREE.Group();
  fuselage.position.set(0, fuselageY + 0.08, 0);
  fuselage.scale.x = 0.8;
  const profilePoints: ReadonlyArray<readonly [number, number]> = [
    [-3.4, 0.015], [-3.28, 0.1], [-3.05, 0.2], [-2.7, 0.285], [-2.25, 0.35], [-1.7, 0.395],
    [-1.1, 0.41], [-0.4, 0.4], [0.3, 0.36], [0.9, 0.3], [1.5, 0.24], [2.1, 0.185],
    [2.7, 0.13], [3.15, 0.085], [3.5, 0.02],
  ];
  const bodyGeometry = new THREE.LatheGeometry(
    profilePoints.map(([z, radius]) => new THREE.Vector2(radius, z)),
    20,
  );
  bodyGeometry.rotateX(Math.PI / 2);
  const bodyPositions = bodyGeometry.getAttribute('position');
  for (let i = 0; i < bodyPositions.count; i++) {
    const z = bodyPositions.getZ(i);
    if (z > 0.8) {
      const t = Math.min(1, (z - 0.8) / 2.7);
      bodyPositions.setY(i, bodyPositions.getY(i) + 0.12 * t * t * (3 - 2 * t));
    }
  }
  bodyGeometry.computeVertexNormals();
  fuselage.add(new THREE.Mesh(bodyGeometry, white));
  group.add(fuselage);

  // Kanopi: sfer kubbe, gövde üstünden ~0,2 m taşar; iki çerçeve halkası (±0,55 dz)
  // ve içinde koyu başlık bloğu. Ara grup -1,60 merkezinde -6° eğilir: ön (-Z) aşağı
  // inip burun hattına oturur, çerçeve/başlık aynı merkezden birlikte döner.
  const canopyGroup = new THREE.Group();
  canopyGroup.position.set(0, fuselageY + 0.4, -1.6);
  canopyGroup.rotation.x = THREE.MathUtils.degToRad(-6);
  const canopy = new THREE.Mesh(new THREE.SphereGeometry(0.58, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2), canopyMaterial);
  canopy.scale.set(0.58, 0.5, 1.6);
  canopyGroup.add(canopy);
  for (const frameDz of [-0.55, 0.55]) {
    const frameFactor = Math.sqrt(Math.max(0, 1 - (frameDz / 0.928) ** 2));
    const frame = new THREE.Mesh(new THREE.TorusGeometry(0.58 * 0.58 * frameFactor, 0.022, 5, 16), dark);
    frame.scale.set(1, 0.5 / 0.58, 1);
    frame.position.set(0, 0, frameDz);
    canopyGroup.add(frame);
  }
  const headBlock = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.24, 0.42), dark);
  headBlock.position.set(0, 0, 0.65);
  canopyGroup.add(headBlock);
  group.add(canopyGroup);

  // Kanat: iki yarı kanat, ~3° dihedral; sabit +6° trim hücumu (PLAN.md §7 notu):
  // +rotation.x, -Z'ye bakan ön kenarı yukarı kaldırır. Grup pitch'inden ayrı
  // sabit ofsettir; tutum açısıyla çift sayılmaz.
  const incidenceRad = THREE.MathUtils.degToRad(6);
  const dihedralRad = THREE.MathUtils.degToRad(3);
  const innerSpanM = 2.8;

  // Airfoil loft: simetrik NACA yarı-kalınlığı kesitleri, istasyonlar arası quadlar
  // ve iki uçta centroid fan kapağı. Halka 17 nokta: LE tek, üst, TE üst, TE alt
  // (ayrı köşe — keskin firar), alt. Yerel eksenler: x işaretli span, y kalınlık,
  // z hücum kenarından (leZ) firara. Washout çeyrek kiriş etrafı küçük açı dönüşü.
  type LoftStation = { spanX: number; chord: number; tRatio: number; leZ: number; washDeg?: number };
  const loft = (stations: ReadonlyArray<LoftStation>): THREE.BufferGeometry => {
    const chordX = [0, 0.05, 0.12, 0.25, 0.4, 0.55, 0.7, 0.85, 1];
    const ring: Array<readonly [number, number]> = [[0, 0]];
    for (let i = 1; i < chordX.length - 1; i++) ring.push([chordX[i], 1]);
    ring.push([1, 1], [1, -1]);
    for (let i = chordX.length - 2; i >= 1; i--) ring.push([chordX[i], -1]);
    const halfThickness = (xc: number, tRatio: number): number =>
      5 * tRatio *
      (0.2969 * Math.sqrt(xc) - 0.126 * xc - 0.3516 * xc ** 2 + 0.2843 * xc ** 3 - 0.1036 * xc ** 4);
    const positions: number[] = [];
    const centroids: Array<readonly [number, number, number]> = [];
    for (const station of stations) {
      const washRad = THREE.MathUtils.degToRad(station.washDeg ?? 0);
      const cosW = Math.cos(washRad);
      const sinW = Math.sin(washRad);
      const quarterZ = station.leZ + 0.25 * station.chord;
      let cy = 0;
      let cz = 0;
      const points: Array<readonly [number, number, number]> = [];
      for (const [xc, sign] of ring) {
        const y0 = sign * halfThickness(xc, station.tRatio) * station.chord;
        const dz = station.leZ + xc * station.chord - quarterZ;
        const y = y0 * cosW - dz * sinW;
        const z = quarterZ + y0 * sinW + dz * cosW;
        points.push([station.spanX, y, z]);
        cy += y;
        cz += z;
      }
      centroids.push([station.spanX, cy / ring.length, cz / ring.length]);
      for (const point of points) positions.push(point[0], point[1], point[2]);
    }
    positions.push(...centroids[0], ...centroids[centroids.length - 1]);
    const startCapIndex = stations.length * ring.length;
    const endCapIndex = startCapIndex + 1;
    const flip = stations[stations.length - 1].spanX < stations[0].spanX;
    const indices: number[] = [];
    const tri = (a: number, b: number, c: number): void => {
      if (flip) indices.push(a, c, b);
      else indices.push(a, b, c);
    };
    const ringCount = ring.length;
    for (let i = 0; i < stations.length - 1; i++) {
      for (let j = 0; j < ringCount; j++) {
        const j2 = (j + 1) % ringCount;
        const a = i * ringCount + j;
        const b = i * ringCount + j2;
        const c = (i + 1) * ringCount + j2;
        const d = (i + 1) * ringCount + j;
        tri(a, b, c);
        tri(a, c, d);
      }
    }
    for (let j = 0; j < ringCount; j++) tri(startCapIndex, (j + 1) % ringCount, j);
    const lastBase = (stations.length - 1) * ringCount;
    for (let j = 0; j < ringCount; j++) tri(endCapIndex, lastBase + j, lastBase + ((j + 1) % ringCount));
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    return geometry;
  };

  const makeWingHalf = (
    side: 1 | -1,
  ): { wingGroup: THREE.Group; flexPivot: THREE.Group; aileronPivot: THREE.Group; innerRadius: number } => {
    const wingGroup = new THREE.Group();
    wingGroup.position.set(0, fuselageY + 0.3, -0.5);
    wingGroup.rotation.x = incidenceRad;
    wingGroup.rotation.z = side * dihedralRad;
    const at = (spanM: number): number => side * spanM;

    // İç parça: kök→2,8 m, kiriş 0,98→0,80, kalınlık %13→11, leZ -0,45→-0,30.
    wingGroup.add(
      new THREE.Mesh(
        loft([
          { spanX: at(0), chord: 0.98, tRatio: 0.13, leZ: -0.45 },
          { spanX: at(1.4), chord: 0.89, tRatio: 0.12, leZ: -0.375 },
          { spanX: at(innerSpanM), chord: 0.8, tRatio: 0.11, leZ: -0.3 },
        ]),
        white,
      ),
    );

    // Flap: iç parça firarında mini-loft, sabit ~8° droop (rotation.x + = art kenar aşağı).
    // Firarı iç kanat firarıyla hizalı (iç kenar z~0,51).
    const flapPivot = new THREE.Group();
    flapPivot.position.set(side * 1.4, -0.01, 0.21);
    flapPivot.rotation.x = THREE.MathUtils.degToRad(8);
    flapPivot.add(
      new THREE.Mesh(
        loft([
          { spanX: -side * 1.15, chord: 0.3, tRatio: 0.08, leZ: 0 },
          { spanX: side * 1.15, chord: 0.26, tRatio: 0.08, leZ: 0.03 },
        ]),
        controlSurface,
      ),
    );
    wingGroup.add(flapPivot);

    // İç yarıçap flex eklenmeden ölçülür: kopan iç kanat yalnızca bu alt ağaçtır
    // (tüm yarı kanat Box3'ü dış parçayı da kapsardı).
    const innerRadius = new THREE.Box3().setFromObject(wingGroup).getBoundingSphere(new THREE.Sphere()).radius;

    // Dış parça flex pivotunun çocuğu: 2,8→6,6 m ana loft + 6,6→7,62 m turuncu uç parçası.
    // Kiriş 0,80→0,62 (4,6)→0,47 (6,2)→0,38 (7,5)→0,16 (7,62), kalınlık %11→8, hilal leZ, uç washout -2°.
    const flexPivot = new THREE.Group();
    flexPivot.position.set(side * innerSpanM, 0, 0);
    flexPivot.add(
      new THREE.Mesh(
        loft([
          { spanX: at(0), chord: 0.8, tRatio: 0.11, leZ: -0.3 },
          { spanX: at(1.8), chord: 0.62, tRatio: 0.098, leZ: -0.05, washDeg: -0.77 },
          { spanX: at(3.4), chord: 0.47, tRatio: 0.088, leZ: 0.01, washDeg: -1.45 },
          { spanX: at(3.8), chord: 0.442, tRatio: 0.085, leZ: 0.019, washDeg: -1.62 },
        ]),
        white,
      ),
    );
    flexPivot.add(
      new THREE.Mesh(
        loft([
          { spanX: at(3.8), chord: 0.442, tRatio: 0.085, leZ: 0.019, washDeg: -1.62 },
          { spanX: at(4.7), chord: 0.38, tRatio: 0.08, leZ: 0.05, washDeg: -2 },
          { spanX: at(4.82), chord: 0.16, tRatio: 0.08, leZ: 0.16, washDeg: -2 },
        ]),
        accent,
      ),
    );

    // Winglet: span 0,47 loft, düşeyden 12° dışa cant, kökte fillet sferi, üstte turuncu şerit.
    const wingletGroup = new THREE.Group();
    wingletGroup.position.set(side * 4.62, -0.01, 0.13);
    wingletGroup.rotation.z = -side * THREE.MathUtils.degToRad(12);
    const wingletGeometry = loft([
      { spanX: 0, chord: 0.2, tRatio: 0.09, leZ: 0 },
      { spanX: 0.47, chord: 0.11, tRatio: 0.09, leZ: 0.08 },
    ]);
    wingletGeometry.rotateZ(Math.PI / 2);
    wingletGroup.add(new THREE.Mesh(wingletGeometry, white));
    const wingletTip = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.19, 0.13), accent);
    wingletTip.position.set(0, 0.375, 0.09);
    wingletGroup.add(wingletTip);
    const wingletFillet = new THREE.Mesh(new THREE.SphereGeometry(0.075, 8, 5), white);
    wingletFillet.scale.set(1, 0.55, 1.5);
    wingletFillet.position.set(0, 0.01, 0.08);
    wingletGroup.add(wingletFillet);
    flexPivot.add(wingletGroup);

    // Aileron: flex çocuğu mini-loft; firarı kanat firarıyla hizalı (uçta z~0,44).
    const aileronPivot = new THREE.Group();
    aileronPivot.position.set(side * 3.45, 0, 0.15);
    aileronPivot.add(
      new THREE.Mesh(
        loft([
          { spanX: -side * 1.05, chord: 0.32, tRatio: 0.07, leZ: 0.07 },
          { spanX: side * 1.05, chord: 0.24, tRatio: 0.07, leZ: 0.05 },
        ]),
        controlSurface,
      ),
    );
    flexPivot.add(aileronPivot);
    wingGroup.add(flexPivot);
    return { wingGroup, flexPivot, aileronPivot, innerRadius };
  };
  const rightWing = makeWingHalf(1);
  const leftWing = makeWingHalf(-1);
  group.add(rightWing.wingGroup);
  group.add(leftWing.wingGroup);

  // Kanat kökü kaportası: basık sfer, kök eklemini örter.
  const rootFairing = new THREE.Mesh(new THREE.SphereGeometry(0.6, 12, 8), white);
  rootFairing.scale.set(1.6, 0.28, 0.95);
  rootFairing.position.set(0, fuselageY + 0.3, -0.5);
  group.add(rootFairing);

  // T-kuyruk: fin düşey loft (yükseklik 1,25, kiriş 0,95→0,62, leZ geriye 0,30 süpürme).
  // Loft span ekseni +X→+Y döndürülür; kök merkez konumunun 0,625 altına oturur.
  const finGeometry = loft([
    { spanX: 0, chord: 0.95, tRatio: 0.09, leZ: -0.53 },
    { spanX: 1.25, chord: 0.62, tRatio: 0.09, leZ: -0.23 },
  ]);
  finGeometry.rotateZ(Math.PI / 2);
  const fin = new THREE.Mesh(finGeometry, white);
  fin.position.set(0, fuselageY + 0.62 - 0.625, 2.88);
  group.add(fin);

  // Fin tabanı filesi: basık uzun sfer, upsweep'li kuyruk üstüne gömülü; ön ucu
  // dorsal hatta gömülerek birleşir, omuzları fin kalınlığından geniş kaporta yapar.
  const finFillet = new THREE.Mesh(new THREE.SphereGeometry(0.35, 12, 8), white);
  finFillet.scale.set(0.3, 0.5, 1.7);
  finFillet.position.set(0, fuselageY + 0.25, 2.65);
  group.add(finFillet);

  const finBand = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.15, 0.68), accent);
  finBand.position.set(0, fuselageY + 1.13, 2.94);
  group.add(finBand);

  // Dikey hücumu probu: fin ön kenarına ince düşey silindir.
  const teProbe = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.3, 6), dark);
  teProbe.position.set(0, fuselageY + 0.85, 2.53);
  group.add(teProbe);

  const stabilizer = new THREE.Mesh(
    loft([
      { spanX: -1.15, chord: 0.24, tRatio: 0.09, leZ: -0.14 },
      { spanX: 0, chord: 0.4, tRatio: 0.09, leZ: -0.2 },
      { spanX: 1.15, chord: 0.24, tRatio: 0.09, leZ: -0.14 },
    ]),
    white,
  );
  stabilizer.position.set(0, fuselageY + 1.25, 3.02); // firar kökte 3,22, uçta 3,12
  group.add(stabilizer);

  const elevatorPivot = new THREE.Group();
  elevatorPivot.position.set(0, fuselageY + 1.25, 2.9); // firar 3,22 ile hizalı
  elevatorPivot.add(
    new THREE.Mesh(
      loft([
        { spanX: -1.45, chord: 0.22, tRatio: 0.08, leZ: 0 },
        { spanX: 0, chord: 0.32, tRatio: 0.08, leZ: 0 },
        { spanX: 1.45, chord: 0.22, tRatio: 0.08, leZ: 0 },
      ]),
      controlSurface,
    ),
  );
  group.add(elevatorPivot);

  // Dümen: fin arkası alt kısımda düşey mini-loft (firar ~3,26 ile hizalı).
  const rudderPivot = new THREE.Group();
  rudderPivot.position.set(0, fuselageY + 0.5, 2.9);
  const rudderGeometry = loft([
    { spanX: 0, chord: 0.36, tRatio: 0.09, leZ: 0 },
    { spanX: 0.8, chord: 0.3, tRatio: 0.09, leZ: 0.06 },
  ]);
  rudderGeometry.rotateZ(Math.PI / 2);
  rudderGeometry.translate(0, -0.44, 0);
  rudderPivot.add(new THREE.Mesh(rudderGeometry, controlSurface));
  group.add(rudderPivot);

  // Ana tekerlek: torus lastik Ø0,35 + hub; alt kenar tam -0,60 m
  // (temas payının görsel karşılığı). Üstünde gövde altı kapak plakası.
  const wheel = new THREE.Group();
  wheel.position.set(0, -0.425, -0.35); // -0,425 - (0,13 + 0,045) = -0,60
  const tyreGeometry = new THREE.TorusGeometry(0.13, 0.045, 6, 16);
  tyreGeometry.rotateY(Math.PI / 2);
  wheel.add(new THREE.Mesh(tyreGeometry, dark));
  const hubGeometry = new THREE.CylinderGeometry(0.075, 0.075, 0.15, 12);
  hubGeometry.rotateZ(Math.PI / 2);
  wheel.add(new THREE.Mesh(hubGeometry, white));
  group.add(wheel);
  const wheelPlate = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.02, 0.55), dark);
  wheelPlate.position.set(0, -0.185, -0.35);
  group.add(wheelPlate);

  // Kuyruk tekerleği: gövde altında küçük torus.
  const tailWheelGeometry = new THREE.TorusGeometry(0.07, 0.03, 5, 12);
  tailWheelGeometry.rotateY(Math.PI / 2);
  const tailWheel = new THREE.Mesh(tailWheelGeometry, dark);
  tailWheel.position.set(0, fuselageY + 0.06, 3.15);
  group.add(tailWheel);

  // Burun pitotu: ince silindir, burun ucundan ileriye.
  const pitotGeometry = new THREE.CylinderGeometry(0.016, 0.016, 0.5, 6);
  pitotGeometry.rotateX(Math.PI / 2);
  const pitot = new THREE.Mesh(pitotGeometry, dark);
  pitot.position.set(0, fuselageY + 0.08, -3.62);
  group.add(pitot);

  // Kuyruk gövdesinde turuncu halka (z=2,1'de r~0,185 + upsweep y ofseti ~0,057; oval için scale.x 0,8).
  const tailRing = new THREE.Mesh(new THREE.TorusGeometry(0.185, 0.03, 5, 20), accent);
  tailRing.scale.x = 0.8;
  tailRing.position.set(0, fuselageY + 0.137, 2.1);
  group.add(tailRing);

  // Anten: gövde üstünde geriye eğik küçük kanatçık.
  const antenna = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.2, 0.12), dark);
  antenna.position.set(0, fuselageY + 0.62, 0.95);
  antenna.rotation.x = THREE.MathUtils.degToRad(20);
  group.add(antenna);

  // Kırılma parçaları: yarıçaplar build-time tek kez Box3 küresinden ölçülür.
  // İç kanatlarda önceden ölçülmüş innerRadius kullanılır (flex çocuğu hariç).
  group.updateMatrixWorld(true);
  const breakPart = (
    name: string,
    obj: THREE.Object3D,
    mass: number,
    drag: number,
    groundLift: number,
    radius?: number,
  ): BreakPart => ({
    name,
    obj,
    radius: radius ?? new THREE.Box3().setFromObject(obj).getBoundingSphere(new THREE.Sphere()).radius,
    groundLift,
    mass,
    drag,
  });
  const breakParts: ReadonlyArray<BreakPart> = [
    breakPart('fuselage', fuselage, 0.35, 0.15, 0.32),
    breakPart('canopy', canopyGroup, 1.2, 0.5, 0.25),
    breakPart('wingInnerLeft', leftWing.wingGroup, 0.6, 0.6, 0.15, leftWing.innerRadius),
    breakPart('wingInnerRight', rightWing.wingGroup, 0.6, 0.6, 0.15, rightWing.innerRadius),
    breakPart('flexLeft', leftWing.flexPivot, 1.0, 0.9, 0.15),
    breakPart('flexRight', rightWing.flexPivot, 1.0, 0.9, 0.15),
    breakPart('fin', fin, 0.8, 0.6, 0.15),
    breakPart('stabilizer', stabilizer, 1.1, 0.5, 0.15),
    breakPart('elevator', elevatorPivot, 1.3, 0.7, 0.15),
    breakPart('rudder', rudderPivot, 1.3, 0.7, 0.15),
    breakPart('wheel', wheel, 1.4, 0.4, 0.18),
    breakPart('tailRing', tailRing, 1.4, 0.4, 0.2),
    breakPart('rootFairing', rootFairing, 1.2, 0.5, 0.2),
  ];

  return {
    group,
    elevatorPivot,
    aileronLeftPivot: leftWing.aileronPivot,
    aileronRightPivot: rightWing.aileronPivot,
    flexLeftPivot: leftWing.flexPivot,
    flexRightPivot: rightWing.flexPivot,
    rudderPivot,
    breakParts,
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
  type Placement = { x: number; y: number; z: number; scale: number; rotY: number; color: THREE.Color };
  const spruces: Placement[] = [];
  const broadleafs: Placement[] = [];
  const rng = mulberry32(TREE_SEED);

  // Küme merkezi ve ağaç adayları aynı maskeden geçer: nemli, 30<h<1600 (plaj/deniz dışı),
  // eğim<32°, ova (r>550) ve termal (1,3r) dışı, çay parseli dışı.
  const siteOk = (x: number, z: number): boolean => {
    if (Math.abs(x) > 3900 || Math.abs(z) > 3900) return false;
    if (Math.hypot(x, z) <= 550) return false; // iniş ovası
    if (THERMALS.some((t) => Math.hypot(x - t.x, z - t.z) < t.radius * 1.3)) return false;
    const h = heightAt(x, z);
    if (h <= 30 || h >= 1600) return false;
    const { dhdx, dhdz } = gradientAt(x, z); // ±5 m sonlu fark (heightAt üzerinden)
    const slopeDeg = (Math.atan(Math.hypot(dhdx, dhdz)) * 180) / Math.PI;
    if (slopeDeg >= 32) return false;
    if (h < TEA_HEIGHT_M && slopeDeg < 20 && dhdz > 0) return false; // çay parseli
    return valueNoise(x, z, 5, 30) > 0.45;
  };

  // ~180 küme merkezi; küme başına 8-18 ağaç, ±180 m üçgen dağılımlı ofset.
  // Tür kotla seçilir: ladin yüksekte, yapraklı alçakta baskın.
  let centers = 0;
  for (let attempt = 0; attempt < 30000 && centers < 180; attempt++) {
    const angle = rng() * Math.PI * 2;
    const radius = 3800 * Math.sqrt(rng());
    const cx = Math.cos(angle) * radius;
    const cz = Math.sin(angle) * radius;
    if (!siteOk(cx, cz)) continue;
    centers++;

    const wanted = 8 + Math.floor(rng() * 11);
    let placedInCluster = 0;
    for (let i = 0; i < wanted * 4 && placedInCluster < wanted; i++) {
      const tx = cx + (rng() + rng() - 1) * 180;
      const tz = cz + (rng() + rng() - 1) * 180;
      if (!siteOk(tx, tz)) continue;
      const h = heightAt(tx, tz);
      const color = new THREE.Color();
      const placement: Placement = {
        x: tx,
        y: h - 0.3,
        z: tz,
        scale: 1.2 + rng() * 0.8,
        rotY: rng() * Math.PI * 2,
        color,
      };
      if (rng() < clamp01((h - 150) / 450)) {
        color.setHSL(0.37 + rng() * 0.04, 0.5, 0.15 + rng() * 0.08);
        spruces.push(placement);
      } else {
        color.setHSL(0.26 + rng() * 0.06, 0.55, 0.22 + rng() * 0.12);
        broadleafs.push(placement);
      }
      placedInCluster++;
    }
  }

  // Geometriler tabandan yukarı taşındı: tek matris gövde + tepeyi yerleştirir.
  // Üçgen: gövde 10 (açık silindir, 5 seg), ladin 6 (açık koni, 6 seg), yapraklı 20 (icosahedron).
  const trunkGeometry = new THREE.CylinderGeometry(0.18, 0.28, 2.2, 5, 1, true);
  trunkGeometry.translate(0, 1.1, 0);
  const spruceGeometry = new THREE.ConeGeometry(2.1, 6, 6, 1, true);
  spruceGeometry.translate(0, 4.6, 0);
  const broadleafGeometry = new THREE.IcosahedronGeometry(2.3, 0);
  broadleafGeometry.translate(0, 4.2, 0);
  const trunkMaterial = new THREE.MeshStandardMaterial({ color: 0x6b4a2f, roughness: 1, metalness: 0 });
  const canopyMaterial = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 1,
    metalness: 0,
    flatShading: true,
  });
  const trunks = new THREE.InstancedMesh(trunkGeometry, trunkMaterial, spruces.length + broadleafs.length);
  const spruceMesh = new THREE.InstancedMesh(spruceGeometry, canopyMaterial, spruces.length);
  const broadleafMesh = new THREE.InstancedMesh(broadleafGeometry, canopyMaterial, broadleafs.length);
  trunks.frustumCulled = false;
  spruceMesh.frustumCulled = false;
  broadleafMesh.frustumCulled = false;

  const matrix = new THREE.Matrix4();
  const quaternion = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const position = new THREE.Vector3();
  const scaleVec = new THREE.Vector3();
  const fill = (mesh: THREE.InstancedMesh, placements: Placement[], offset: number): void => {
    for (let i = 0; i < placements.length; i++) {
      const p = placements[i];
      quaternion.setFromEuler(euler.set(0, p.rotY, 0));
      scaleVec.set(p.scale, p.scale, p.scale);
      matrix.compose(position.set(p.x, p.y, p.z), quaternion, scaleVec);
      mesh.setMatrixAt(offset + i, matrix);
      if (mesh !== trunks) mesh.setColorAt(offset + i, p.color);
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  };
  fill(trunks, spruces, 0);
  fill(trunks, broadleafs, spruces.length);
  fill(spruceMesh, spruces, 0);
  fill(broadleafMesh, broadleafs, 0);
  scene.add(trunks, spruceMesh, broadleafMesh);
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

// Kıyı köpüğü şeridi: heightAt'in h=0,5 konturu boyunca ~35 m genişlikte düz şerit (build-time).
function buildShoreFoam(): THREE.Mesh {
  const points: Array<number | null> = [];
  for (let x = -3900; x <= 3900; x += 100) {
    let shoreZ: number | null = null;
    for (let z = -3000; z <= HALF_WORLD_M; z += 10) {
      if (heightAt(x, z) > 0.5) {
        shoreZ = z;
        break;
      }
    }
    points.push(shoreZ);
  }

  const positions: number[] = [];
  const indices: number[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const z0 = points[i];
    const z1 = points[i + 1];
    if (z0 === null || z1 === null) continue; // nokta yoksa şerit kopar
    const x0 = -3900 + i * 100;
    const base = positions.length / 3;
    positions.push(x0, 0.55, z0 - 17.5, x0 + 100, 0.55, z1 - 17.5, x0, 0.55, z0 + 17.5, x0 + 100, 0.55, z1 + 17.5);
    indices.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(positions), 3));
  geometry.setIndex(new THREE.BufferAttribute(new Uint32Array(indices), 1));
  const mesh = new THREE.Mesh(
    geometry,
    new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.5, depthWrite: false }),
  );
  mesh.renderOrder = 1;
  mesh.matrixAutoUpdate = false;
  mesh.updateMatrix();
  return mesh;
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

  // Karadeniz düzlemi: z=-3500'den kuzeye ufka uzanır; arazi platosu (h=0) altında kalır.
  const seaGeometry = new THREE.PlaneGeometry(16000, 8000);
  seaGeometry.rotateX(-Math.PI / 2);
  const sea = new THREE.Mesh(
    seaGeometry,
    new THREE.MeshStandardMaterial({ color: 0x1d4e4a, roughness: 0.3, metalness: 0 }),
  );
  sea.position.set(0, 0.5, -7500);
  sea.matrixAutoUpdate = false;
  sea.updateMatrix();
  scene.add(sea);
  scene.add(buildShoreFoam());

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

  let gliderRig = buildGlider(); // pivot referansları syncGlider tarafından sürülür; reset'te yenilenir
  gliderRig.group.position.set(0, groundAtOrigin + 1, 0);
  scene.add(gliderRig.group);

  const blobNormal = new THREE.Vector3();
  const upY = new THREE.Vector3(0, 1, 0);

  // Kontrol yüzeyi yumuşatma durumu (τ = 0.08 s lerp; bkz. PLAN.md §7).
  let smoothedPitchRad = 0;
  let smoothedRollRad = 0;
  let smoothedYawRad = 0;

  // Kanat esnekliği yay durumu (açı/hız derece biriminde; hedef ve kırpma PLAN.md §7).
  const flexLeft = { angleDeg: 0, velocityDegS: 0 };
  const flexRight = { angleDeg: 0, velocityDegS: 0 };

  // Yay-sönüm yarı örtük Euler: önce hız, sonra açı; açı [-10°, +18°] kırpılır.
  function stepWingFlex(
    flex: { angleDeg: number; velocityDegS: number },
    targetDeg: number,
    flexDt: number,
  ): void {
    const omegaRadS = Math.PI * 2 * 1.1;
    const accelDegS2 =
      omegaRadS * omegaRadS * (targetDeg - flex.angleDeg) - 2 * 0.18 * omegaRadS * flex.velocityDegS;
    flex.velocityDegS += accelDegS2 * flexDt;
    flex.angleDeg += flex.velocityDegS * flexDt;
    const clampedDeg = THREE.MathUtils.clamp(flex.angleDeg, -10, 18);
    if (clampedDeg !== flex.angleDeg) {
      flex.angleDeg = clampedDeg;
      flex.velocityDegS = 0; // sınırda dışa hız birikmesin
    }
  }

  // --- Çarpışma kırılması (yalnızca görsel; karar flightModel classifyTouchdown'da, PLAN.md §7) ---
  let debrisActive = false;
  let prevMode: FlightState['mode'] | null = null;
  let debrisPieces: DebrisPieceState[] = [];
  let fuselageBounced = false;
  let debrisRng: (() => number) | null = null;
  const debrisTmpCenter = new THREE.Vector3();
  const debrisTmpRadial = new THREE.Vector3();
  const debrisTmpQuat = new THREE.Quaternion();

  // Toz havuzu: 20 sprite, halka imleçle yazılır; her sprite kendi SpriteMaterial
  // klonuna sahiptir (opaklık ayrı). Doku, dekoratif bulutlardaki gibi canvas radyal
  // gradyandır ve build-time bir kez üretilir. Yaşam bitince sprite gizlenir.
  const DUST_CAPACITY = 20;
  const dustPos = new Float32Array(DUST_CAPACITY * 3);
  const dustVel = new Float32Array(DUST_CAPACITY * 3);
  const dustLife = new Float32Array(DUST_CAPACITY);
  const dustMaxLife = new Float32Array(DUST_CAPACITY);
  const dustSize = new Float32Array(DUST_CAPACITY);
  let dustCursor = 0;
  const dustCanvas = document.createElement('canvas');
  dustCanvas.width = 128;
  dustCanvas.height = 128;
  const dustCtx = dustCanvas.getContext('2d');
  if (!dustCtx) throw new Error('Toz dokusu için 2D canvas bağlamı gerekli.');
  const dustGradient = dustCtx.createRadialGradient(64, 64, 0, 64, 64, 64);
  dustGradient.addColorStop(0, 'rgba(255, 255, 255, 0.9)');
  dustGradient.addColorStop(0.45, 'rgba(255, 255, 255, 0.5)');
  dustGradient.addColorStop(1, 'rgba(255, 255, 255, 0)');
  dustCtx.fillStyle = dustGradient;
  dustCtx.fillRect(0, 0, 128, 128);
  const dustTexture = new THREE.CanvasTexture(dustCanvas);
  dustTexture.colorSpace = THREE.SRGBColorSpace;
  const dustBaseMaterial = new THREE.SpriteMaterial({
    map: dustTexture,
    color: 0xcbb79b,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    fog: true,
  });
  const dustSprites: THREE.Sprite[] = [];
  const dustMaterials: THREE.SpriteMaterial[] = [];
  for (let i = 0; i < DUST_CAPACITY; i++) {
    const material = dustBaseMaterial.clone();
    const sprite = new THREE.Sprite(material);
    sprite.renderOrder = 4;
    sprite.visible = false;
    sprite.scale.setScalar(0);
    scene.add(sprite);
    dustSprites.push(sprite);
    dustMaterials.push(material);
  }

  function hideDustSprite(index: number): void {
    const sprite = dustSprites[index]!;
    sprite.visible = false;
    sprite.scale.setScalar(0);
    dustMaterials[index]!.opacity = 0;
  }

  function hideDustPool(): void {
    dustLife.fill(0);
    for (let i = 0; i < DUST_CAPACITY; i++) hideDustSprite(i);
  }
  hideDustPool();

  function spawnDust(count: number, cx: number, cy: number, cz: number, rng: () => number): void {
    for (let n = 0; n < count; n++) {
      const i = dustCursor;
      dustCursor = (dustCursor + 1) % DUST_CAPACITY;
      const angle = rng() * Math.PI * 2;
      const outSpeed = 1 + rng() * 3.2;
      const off = rng() * 1.5;
      dustPos[i * 3] = cx + Math.cos(angle) * off;
      dustPos[i * 3 + 1] = cy + 0.2 + rng() * 0.5;
      dustPos[i * 3 + 2] = cz + Math.sin(angle) * off;
      dustVel[i * 3] = Math.cos(angle) * outSpeed;
      dustVel[i * 3 + 1] = 0.8 + rng() * 2.0;
      dustVel[i * 3 + 2] = Math.sin(angle) * outSpeed;
      dustMaxLife[i] = 1.2 + rng() * 0.6;
      dustLife[i] = dustMaxLife[i]!;
      dustSize[i] = 2 + rng() * 2;
      const sprite = dustSprites[i]!;
      sprite.position.set(dustPos[i * 3]!, dustPos[i * 3 + 1]!, dustPos[i * 3 + 2]!);
      sprite.scale.set(dustSize[i]!, dustSize[i]!, 1);
      sprite.visible = true;
      dustMaterials[i]!.opacity = 0.32;
    }
  }

  function updateDustPool(dustDt: number): void {
    if (dustDt <= 0) return;
    const damp = Math.exp(-1.2 * dustDt);
    for (let i = 0; i < DUST_CAPACITY; i++) {
      if (dustLife[i]! <= 0) continue;
      dustLife[i] = dustLife[i]! - dustDt;
      if (dustLife[i]! <= 0) {
        dustLife[i] = 0;
        hideDustSprite(i);
        continue;
      }
      dustVel[i * 3] = dustVel[i * 3]! * damp;
      dustVel[i * 3 + 1] = dustVel[i * 3 + 1]! * damp;
      dustVel[i * 3 + 2] = dustVel[i * 3 + 2]! * damp;
      dustPos[i * 3] = dustPos[i * 3]! + dustVel[i * 3]! * dustDt;
      dustPos[i * 3 + 1] = dustPos[i * 3 + 1]! + dustVel[i * 3 + 1]! * dustDt;
      dustPos[i * 3 + 2] = dustPos[i * 3 + 2]! + dustVel[i * 3 + 2]! * dustDt;
      const remFrac = dustLife[i]! / dustMaxLife[i]!;
      const ageFrac = 1 - remFrac;
      const sprite = dustSprites[i]!;
      sprite.position.set(dustPos[i * 3]!, dustPos[i * 3 + 1]!, dustPos[i * 3 + 2]!);
      const scale = dustSize[i]! + 3 * ageFrac;
      sprite.scale.set(scale, scale, 1);
      dustMaterials[i]!.opacity = ageFrac <= 0.6 ? 0.32 : 0.32 * (remFrac / 0.4);
    }
  }

  function startBreakup(state: FlightState): void {
    debrisActive = true;
    fuselageBounced = false;
    const rng = mulberry32(20261218);
    debrisRng = rng;
    const sink = Math.abs(state.varioTotal);
    const severity = THREE.MathUtils.clamp(0.5 + sink * 0.25 + state.velocity * 0.008, 0.6, 1.8);
    const headingRad = THREE.MathUtils.degToRad(state.headingDeg);
    const gammaRad = THREE.MathUtils.degToRad(state.gammaDeg);
    const vh = state.velocity * Math.cos(gammaRad);
    // Temel hız: heading 0° = kuzey, x = sin, z = −cos (fizik konum adımıyla aynı sözleşme).
    const baseVel = new THREE.Vector3(
      Math.sin(headingRad) * vh,
      state.velocity * Math.sin(gammaRad),
      -Math.cos(headingRad) * vh,
    );
    const forwardDir = baseVel.clone();
    if (forwardDir.lengthSq() > 1e-6) forwardDir.normalize();
    else forwardDir.set(0, 0, -1);
    const center = new THREE.Vector3(state.pos.x, state.pos.y, state.pos.z);

    // Sıra: önce flex pivotları, sonra iç kanat grupları (dünya dönüşümü attach ile korunur).
    const parts = gliderRig.breakParts;
    const flexParts = parts.filter((p) => p.name === 'flexLeft' || p.name === 'flexRight');
    const wingParts = parts.filter((p) => p.name === 'wingInnerLeft' || p.name === 'wingInnerRight');
    const restParts = parts.filter((p) => !flexParts.includes(p) && !wingParts.includes(p));
    debrisPieces = [];
    for (const part of [...flexParts, ...wingParts, ...restParts]) {
      scene.attach(part.obj);
      new THREE.Box3().setFromObject(part.obj).getCenter(debrisTmpCenter);
      debrisTmpRadial.copy(debrisTmpCenter).sub(center);
      if (debrisTmpRadial.length() < 0.35) debrisTmpRadial.set(0, 1, 0);
      else debrisTmpRadial.normalize();
      const massFactor = part.mass;
      // İleri hız parçanın lightness'ına göre ayrılır: ağır/küçük parçalar geride kalır.
      const forwardFactor = THREE.MathUtils.clamp(1.05 - part.mass * 0.45, 0.3, 0.95);
      const radialSpeed = (2 + 5 * severity) * (0.7 + part.mass * 0.8) * (0.6 + rng() * 0.4);
      const vel = baseVel
        .clone()
        .multiplyScalar(forwardFactor)
        .addScaledVector(debrisTmpRadial, radialSpeed);
      vel.y += (0.8 + 1.8 * severity) * (0.7 + part.mass * 0.5);
      // Boyuna rasgele bileşen: parçalar uçuş yönünde ileri/geri kayarak ayrılır.
      vel.addScaledVector(forwardDir, (rng() * 2 - 1) * (0.5 + 2 * severity));
      const axis = new THREE.Vector3(rng() * 2 - 1, rng() * 2 - 1, rng() * 2 - 1);
      if (axis.lengthSq() < 1e-6) axis.set(1, 0, 0);
      else axis.normalize();
      const isFlex = part.name === 'flexLeft' || part.name === 'flexRight';
      const angVel = (2 + 5 * severity * rng()) * massFactor * (isFlex ? 1.8 : 1);
      debrisPieces.push({ part, vel, axis, angVel, settled: false });
    }
    // Listede olmayan detaylar eski grupta asılı kalmasın diye grup gizlenir (parçalar sahnede).
    gliderRig.group.visible = false;
    spawnDust(14, center.x, center.y, center.z, rng);
  }

  function integrateDebris(rawDt: number): void {
    const dt = Number.isFinite(rawDt) && rawDt > 0 ? Math.min(rawDt, 0.05) : 0;
    if (dt <= 0) return;
    for (const piece of debrisPieces) {
      if (piece.settled) continue;
      const { part, vel, axis } = piece;
      vel.y -= CONFIG.gravity * dt;
      vel.multiplyScalar(Math.exp(-part.drag * dt));
      part.obj.position.addScaledVector(vel, dt);
      if (piece.angVel !== 0) {
        debrisTmpQuat.setFromAxisAngle(axis, piece.angVel * dt);
        part.obj.quaternion.premultiply(debrisTmpQuat);
      }
      const pos = part.obj.position;
      const groundY = heightAt(pos.x, pos.z);
      if (pos.y - part.groundLift < groundY + 0.05) {
        pos.y = groundY + part.groundLift * 0.8;
        const falling = vel.y < 0;
        if (falling) vel.y *= -0.28;
        vel.x *= 0.55;
        vel.z *= 0.55;
        piece.angVel *= 0.45;
        if (part.name === 'fuselage' && falling && !fuselageBounced) {
          fuselageBounced = true;
          spawnDust(6, pos.x, pos.y, pos.z, debrisRng ?? mulberry32(20261218));
        }
        if (vel.length() < 0.8 && Math.abs(piece.angVel) < 1.5) piece.settled = true;
      }
    }
  }

  function restoreGlider(): void {
    for (const part of gliderRig.breakParts) scene.remove(part.obj);
    scene.remove(gliderRig.group);
    gliderRig = buildGlider();
    scene.add(gliderRig.group);
    flexLeft.angleDeg = 0;
    flexLeft.velocityDegS = 0;
    flexRight.angleDeg = 0;
    flexRight.velocityDegS = 0;
    debrisPieces = [];
    debrisActive = false;
    fuselageBounced = false;
    debrisRng = null;
    hideDustPool();
  }

  function syncGlider(state: FlightState, input: Input, dt: number): void {
    // Reset: flying'e dönüşte kırık rig yeni buildGlider ile değişir (R, main'de state'i sıfırlar).
    if (state.mode === 'flying' && debrisActive) restoreGlider();
    const wasFlying = prevMode === 'flying';
    prevMode = state.mode;

    if (!debrisActive) {
      gliderRig.group.position.set(state.pos.x, state.pos.y, state.pos.z);

      // Euler işaret tablosu PLAN.md §7 ile birebir (grup rotation.order 'YXZ').
      const headingRad = THREE.MathUtils.degToRad(state.headingDeg);
      const pitchRad = THREE.MathUtils.degToRad(state.pitchDeg);
      const rollRad = THREE.MathUtils.degToRad(state.rollDeg);
      gliderRig.group.rotation.y = -headingRad;
      gliderRig.group.rotation.x = pitchRad;
      gliderRig.group.rotation.z = -rollRad;

      // flying→crashed geçişinde tek kez kırılma başlat (grup dönüşümü önce güncellendi).
      if (wasFlying && state.mode === 'crashed') startBreakup(state);
    }

    // Dekoratif bulutlar çok yavaş sürüklenir (sonlu/pozitif dt dışında 0).
    cloudGroup.rotation.y += (Number.isFinite(dt) && dt > 0 ? dt : 0) * 0.002;
    updateThermalVisuals(dt);

    // Toz yaşamı her sync'te aynı dt ile azalır (debris dalına bağlı değil; takılı puff olmasın).
    updateDustPool(Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.05) : 0);

    // Kırılma aktifken grup/yüzey/flex atamaları atlanır: parçalar debris quaternion'uyla yaşar.
    if (debrisActive) {
      integrateDebris(dt);
      blobShadow.visible = false;
      return;
    }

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

    // Kanat esnekliği: yük faktörüyle simetrik bükülme + yatışla asimetrik fark (PLAN.md §7).
    // rotation.z = side * açı (pozitif açı = uç yukarı); aileronlar flex'in çocuğu, kendi rotation.x'i aynen.
    const flexDt = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.05) : 0;
    let flexRightTargetDeg = -2;
    let flexLeftTargetDeg = -2;
    if (state.mode === 'flying') {
      const clNominal = THREE.MathUtils.clamp(CONFIG.clPerAoaDeg * state.aoaDeg, CONFIG.clMin, CONFIG.clMax);
      const cl = state.stalled ? clNominal * CONFIG.stalledClFactor : clNominal;
      const loadFactor =
        (0.5 * CONFIG.airDensity * state.velocity * state.velocity * CONFIG.wingAreaM2 * cl) /
        (CONFIG.massKg * CONFIG.gravity);
      const symDeg =
        THREE.MathUtils.clamp((loadFactor - 1) * 7, -8, 16) + THREE.MathUtils.clamp(state.thermalLift, 0, 6) * 0.5;
      const asymDeg = smoothedRollRad * 20;
      flexRightTargetDeg = symDeg - asymDeg;
      flexLeftTargetDeg = symDeg + asymDeg;
    } // flying değilse: yerde -2° droop, asimetri 0
    stepWingFlex(flexRight, flexRightTargetDeg, flexDt);
    stepWingFlex(flexLeft, flexLeftTargetDeg, flexDt);
    gliderRig.flexRightPivot.rotation.z = THREE.MathUtils.degToRad(flexRight.angleDeg + 3);
    gliderRig.flexLeftPivot.rotation.z = -THREE.MathUtils.degToRad(flexLeft.angleDeg + 3);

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
