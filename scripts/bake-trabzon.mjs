// Trabzon bake: DEM (terrarium z12) + uydu (EOX S2 cloudless z14) + binalar (OSM/Overpass)
// Idempotent: dem.bin doğru boyutta ise atlanır, mevcut sat tile'ları atlanır.
import { PNG } from 'pngjs';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FORCE = process.argv.includes('--force');
const t0 = Date.now();
const log = (...a) => console.log(`[bake ${((Date.now() - t0) / 1000).toFixed(1)}s]`, ...a);
const sleep = ms => new Promise(r => setTimeout(r, ms));

// --- Dondurulmuş sabitler ---
const ORIGIN = { lon: 39.7225, lat: 41.0050 };
const BBOX = { lonMin: 39.34, lonMax: 40.14, latMin: 40.74, latMax: 41.26 };
const MPD_LAT = 110540;
const MPD_LON = 111320 * Math.cos(ORIGIN.lat * Math.PI / 180);
const DEM = { xMin: -32000, xMax: 35000, zMin: -28500, zMax: 29500, spacing: 25 };
DEM.w = (DEM.xMax - DEM.xMin) / DEM.spacing + 1;
DEM.h = (DEM.zMax - DEM.zMin) / DEM.spacing + 1;
const SAT_Z = 14;
const RADIUS = 14000;

// Slippy kesirli piksel konumu (z'de global piksel)
function fracPx(lon, lat, z) {
  const n = 2 ** z;
  const lr = lat * Math.PI / 180;
  return [(lon + 180) / 360 * n * 256, (1 - Math.log(Math.tan(lr) + 1 / Math.cos(lr)) / Math.PI) / 2 * n * 256];
}
function tileRange(z) {
  const [x1, y1] = fracPx(BBOX.lonMin, BBOX.latMax, z);
  const [x2, y2] = fracPx(BBOX.lonMax, BBOX.latMin, z);
  return { xMin: Math.floor(x1 / 256), xMax: Math.floor(x2 / 256), yMin: Math.floor(y1 / 256), yMax: Math.floor(y2 / 256) };
}
async function fetchBuf(url, tries = 3) {
  let err;
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(url, { headers: { 'User-Agent': 'planor-bake/1.0' } });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return Buffer.from(await r.arrayBuffer());
    } catch (e) { err = e; if (i < tries - 1) await sleep(600 * 2 ** i); }
  }
  throw err;
}
async function pool(items, limit, fn) {
  let i = 0; const out = new Array(items.length);
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) { const k = i++; out[k] = await fn(items[k], k); }
  }));
  return out;
}
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const round1 = v => Math.round(v * 10) / 10;

// --- DEM ---
async function bakeDem(report) {
  const file = path.join(ROOT, 'public/data/dem.bin');
  const expectBytes = DEM.w * DEM.h * 2;
  if (!FORCE) {
    try { if ((await fs.stat(file)).size === expectBytes) { log('dem.bin mevcut, atlandı'); return file; } } catch {}
  }
  const Z = 12, r = tileRange(Z);
  const tiles = [];
  for (let y = r.yMin; y <= r.yMax; y++) for (let x = r.xMin; x <= r.xMax; x++) tiles.push([x, y]);
  log(`DEM: ${tiles.length} terrarium z${Z} tile indiriliyor (x ${r.xMin}..${r.xMax}, y ${r.yMin}..${r.yMax})`);
  const cache = new Map();
  await pool(tiles, 6, async ([x, y]) => {
    try {
      const png = PNG.sync.read(await fetchBuf(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${Z}/${x}/${y}.png`));
      cache.set(`${x},${y}`, png.data);
    } catch (e) { report.demMissingTiles.push(`${x}/${y}`); log(`  DEM tile eksik ${x}/${y}: ${e.message}`); }
  });
  const pxH = (gx, gy) => {
    const tx = Math.floor(gx / 256), ty = Math.floor(gy / 256);
    const d = cache.get(`${tx},${ty}`); if (!d) return null;
    const i = ((gy - ty * 256) * 256 + (gx - tx * 256)) * 4;
    return d[i] * 256 + d[i + 1] + d[i + 2] / 256 - 32768;
  };
  const sample = (fx, fy) => {
    const x0 = Math.floor(fx), y0 = Math.floor(fy), dx = fx - x0, dy = fy - y0;
    let s = 0, wsum = 0;
    for (const [gx, gy, w] of [[x0, y0, (1 - dx) * (1 - dy)], [x0 + 1, y0, dx * (1 - dy)], [x0, y0 + 1, (1 - dx) * dy], [x0 + 1, y0 + 1, dx * dy]]) {
      const v = pxH(gx, gy); if (v === null) continue; s += v * w; wsum += w;
    }
    return wsum ? s / wsum : 0;
  };
  log(`DEM ızgara örnekleniyor: ${DEM.w}x${DEM.h}`);
  const out = Buffer.alloc(expectBytes);
  let min = Infinity, max = -Infinity;
  for (let row = 0; row < DEM.h; row++) {
    const z = DEM.zMin + row * DEM.spacing;
    const lat = ORIGIN.lat - z / MPD_LAT;
    for (let col = 0; col < DEM.w; col++) {
      const lon = ORIGIN.lon + (DEM.xMin + col * DEM.spacing) / MPD_LON;
      const [fx, fy] = fracPx(lon, lat, Z);
      const v = clamp(Math.round(sample(fx, fy)), -500, 4500);
      out.writeInt16LE(v, (row * DEM.w + col) * 2);
      if (v < min) min = v; if (v > max) max = v;
    }
  }
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, out);
  report.dem = { min, max, bytes: out.length };
  log(`DEM yazıldı: ${out.length} bayt, min ${min} max ${max}`);
  return file;
}

// --- Uydu ---
const SAT_CANDIDATES = [
  'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2020_3857/default/GoogleMapsCompatible/14/{y}/{x}.jpg',
  'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/GoogleMapsCompatible/14/{y}/{x}.jpg',
  'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2025_3857/default/GoogleMapsCompatible/14/{y}/{x}.jpg',
  'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2020/default/GoogleMapsCompatible/14/{y}/{x}.jpg',
];
const isJpeg = b => b.length > 500 && b[0] === 0xff && b[1] === 0xd8;
async function bakeSat(report) {
  const r = tileRange(SAT_Z);
  const sat = { z: SAT_Z, xMin: r.xMin, xMax: r.xMax, yMin: r.yMin, yMax: r.yMax, source: '', attribution: 'Sentinel-2 (ESA) / EOX' };
  const [cx, cy] = [Math.floor(fracPx(ORIGIN.lon, ORIGIN.lat, SAT_Z)[0] / 256), Math.floor(fracPx(ORIGIN.lon, ORIGIN.lat, SAT_Z)[1] / 256)];
  let tpl = null;
  for (const c of SAT_CANDIDATES) {
    try { if (isJpeg(await fetchBuf(c.replace('{x}', cx).replace('{y}', cy), 1))) { tpl = c; break; } } catch {}
    log(`  EOX adayı çalışmadı: ${c}`);
  }
  if (!tpl) { log('UYARI: çalışan EOX endpoint bulunamadı, uydu adımı atlandı'); report.sat = { ...sat, missing: 'all (no endpoint)' }; return sat; }
  sat.source = tpl; report.satTemplate = tpl;
  log(`Uydu endpoint: ${tpl} (x ${r.xMin}..${r.xMax}, y ${r.yMin}..${r.yMax})`);
  const tiles = [];
  for (let y = r.yMin; y <= r.yMax; y++) for (let x = r.xMin; x <= r.xMax; x++) tiles.push([x, y]);
  let ok = 0, skipped = 0;
  const missing = report.satMissing;
  await pool(tiles, 6, async ([x, y]) => {
    const dir = path.join(ROOT, `public/sat/${SAT_Z}/${x}`);
    const file = path.join(dir, `${y}.jpg`);
    if (!FORCE) { try { if ((await fs.stat(file)).size > 0) { skipped++; return; } } catch {} }
    try {
      const buf = await fetchBuf(tpl.replace('{x}', x).replace('{y}', y), 2);
      if (!isJpeg(buf)) throw new Error('JPEG değil (hata tile?)');
      await fs.mkdir(dir, { recursive: true }); await fs.writeFile(file, buf); ok++;
    } catch (e) { missing.push(`${x}/${y}`); }
  });
  log(`Uydu bitti: indirilen ${ok}, atlanan ${skipped}, eksik ${missing.length}/${tiles.length}`);
  if (missing.length) log(`  eksik örnek: ${missing.slice(0, 10).join(', ')}${missing.length > 10 ? ' …' : ''}`);
  report.sat = { ...sat, downloaded: ok, skipped, missingCount: missing.length };
  return sat;
}

// --- Binalar (OSM/Overpass) ---
function fnv(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
function simplify(pts) {
  // ardışık collinear noktaları at (dik uzaklık < 0.3 m), 12+ ise her 2.de birini al
  let p = pts.filter((_, i) => {
    const a = pts[(i - 1 + pts.length) % pts.length], b = pts[i], c = pts[(i + 1) % pts.length];
    const dx = c[0] - a[0], dz = c[1] - a[1], len = Math.hypot(dx, dz) || 1;
    return Math.abs((b[0] - a[0]) * dz - (b[1] - a[1]) * dx) / len >= 0.3;
  });
  while (p.length > 12) { const q = p.filter((_, i) => i % 2 === 0); if (q.length < 3 || q.length === p.length) break; p = q; }
  return p;
}
function ringLocal(geom) {
  return geom.map(g => [round1((g.lon - ORIGIN.lon) * MPD_LON), round1(-(g.lat - ORIGIN.lat) * MPD_LAT)]);
}
function elementRing(el) {
  if (el.type === 'way') return ringLocal(el.geometry || []);
  // relation: outer member way'lerin geometrisini birleştir (ponytail: tam halka zincirleme yok, nadir multipolygon)
  const mem = (el.members || []).filter(m => m.geometry && (m.role === 'outer' || !m.role));
  const parts = mem.length ? mem : (el.members || []).filter(m => m.geometry);
  const out = [];
  for (const m of parts) for (const p of ringLocal(m.geometry)) {
    if (!out.length || out[out.length - 1][0] !== p[0] || out[out.length - 1][1] !== p[1]) out.push(p);
  }
  return out;
}
async function bakeBuildings(report) {
  const dLon = RADIUS / MPD_LON, dLat = RADIUS / MPD_LAT;
  const bb = `${ORIGIN.lat - dLat},${ORIGIN.lon - dLon},${ORIGIN.lat + dLat},${ORIGIN.lon + dLon}`;
  const ql = `[out:json][timeout:300];(way["building"](${bb});relation["building"](${bb}););out geom;`;
  const eps = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter', 'https://overpass-api.de/api/interpreter'];
  let data = null, usedEp = null;
  for (let i = 0; i < eps.length && !data; i++) {
    if (i) await sleep(i * 10000);
    log(`Overpass deneme ${i + 1}/3: ${eps[i]}`);
    const ctl = new AbortController(); const to = setTimeout(() => ctl.abort(), 320000);
    try {
      const r = await fetch(eps[i], { method: 'POST', signal: ctl.signal, headers: { 'User-Agent': 'planor-bake/1.0', 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ data: ql }) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const j = await r.json();
      if (!Array.isArray(j.elements)) throw new Error('elements yok');
      data = j; usedEp = eps[i];
    } catch (e) { log(`  başarısız: ${e.message}`); }
    finally { clearTimeout(to); }
  }
  if (!data) { log('UYARI: Overpass başarısız, binalar adımı atlandı'); report.buildings = 'skipped (Overpass failed)'; return; }
  report.overpassEndpoint = usedEp;
  const chunks = new Map();
  let total = 0;
  for (const el of data.elements) {
    let pts = elementRing(el);
    if (pts.length > 1 && pts[0][0] === pts[pts.length - 1][0] && pts[0][1] === pts[pts.length - 1][1]) pts = pts.slice(0, -1);
    if (pts.length < 3) continue;
    const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length, cz = pts.reduce((s, p) => s + p[1], 0) / pts.length;
    const d = Math.hypot(cx, cz);
    if (d > RADIUS) continue;
    pts = simplify(pts);
    if (pts.length < 3) continue;
    const tags = el.tags || {};
    const seed = fnv(`${cx.toFixed(1)},${cz.toFixed(1)}`);
    let h = NaN;
    const hm = String(tags.height || '').replace(',', '.').match(/[\d.]+/);
    if (hm) h = parseFloat(hm[0]);
    if (!(h > 0)) { const lv = parseFloat(tags['building:levels']); if (lv > 0) h = lv * 3.2; }
    if (!(h > 0)) h = d < 3000 ? 6 + (seed % 120) / 10 : d < 7000 ? 4.5 + (seed % 75) / 10 : 3 + (seed % 45) / 10;
    const key = `${Math.floor(cx / 2000)},${Math.floor(cz / 2000)}`;
    if (!chunks.has(key)) chunks.set(key, []);
    chunks.get(key).push({ p: pts.flat(), h: round1(h), s: seed });
    total++;
  }
  const dir = path.join(ROOT, 'public/data/buildings');
  await fs.rm(dir, { recursive: true, force: true });
  await fs.mkdir(dir, { recursive: true });
  for (const [key, arr] of chunks) await fs.writeFile(path.join(dir, `b_${key.replace(',', '_')}.json`), JSON.stringify(arr));
  report.buildings = { chunks: chunks.size, count: total, endpoint: usedEp };
  log(`Binalar yazıldı: ${total} bina, ${chunks.size} chunk (${usedEp})`);
}

async function main() {
  const report = { startedAt: new Date().toISOString(), demMissingTiles: [], satMissing: [] };
  await bakeDem(report);
  const sat = await bakeSat(report);
  await bakeBuildings(report);
  const meta = {
    originLon: ORIGIN.lon, originLat: ORIGIN.lat,
    metersPerDegLon: MPD_LON, metersPerDegLat: MPD_LAT,
    xMin: DEM.xMin, xMax: DEM.xMax, zMin: DEM.zMin, zMax: DEM.zMax,
    dem: { spacingM: DEM.spacing, w: DEM.w, h: DEM.h, file: 'dem.bin' },
    sat,
    sources: {
      dem: 'SRTM/AWS Terrain Tiles (SRTM public domain; Mapzen attribution)',
      sat: 'Sentinel-2 (ESA) via EOX WMTS s2cloudless',
      osm: '© OpenStreetMap contributors (ODbL)',
    },
    buildingRadiusM: RADIUS,
  };
  await fs.mkdir(path.join(ROOT, 'public/data'), { recursive: true });
  await fs.writeFile(path.join(ROOT, 'public/data/meta.json'), JSON.stringify(meta, null, 2));
  // Sanity: origin kotu + min/max (dem.bin'den oku — atlanan durumda da çalışır)
  const buf = await fs.readFile(path.join(ROOT, 'public/data/dem.bin'));
  let mn = Infinity, mx = -Infinity;
  for (let i = 0; i < buf.length / 2; i++) { const v = buf.readInt16LE(i * 2); if (v < mn) mn = v; if (v > mx) mx = v; }
  const oc = Math.round((0 - DEM.xMin) / DEM.spacing), orow = Math.round((0 - DEM.zMin) / DEM.spacing);
  const originElev = buf.readInt16LE((orow * DEM.w + oc) * 2);
  report.sanity = { originLonLat: [ORIGIN.lon, ORIGIN.lat], originElevM: originElev, demMinM: mn, demMaxM: mx, demBytes: buf.length, expectedBytes: DEM.w * DEM.h * 2 };
  report.durationSec = (Date.now() - t0) / 1000;
  await fs.writeFile(path.join(ROOT, 'public/data/bake-report.json'), JSON.stringify(report, null, 2));
  log(`SANITY origin(${ORIGIN.lon},${ORIGIN.lat}) kot=${originElev} m | DEM min=${mn} max=${mx} | dem.bin=${buf.length} bayt (beklenen ${DEM.w * DEM.h * 2})`);
  log(`ÖZET demMissing=${report.demMissingTiles.length} satMissing=${report.satMissing.length} buildings=${JSON.stringify(report.buildings)} süre=${report.durationSec.toFixed(1)}s`);
}
main().catch(e => { console.error('BAKE HATA:', e); process.exit(1); });
