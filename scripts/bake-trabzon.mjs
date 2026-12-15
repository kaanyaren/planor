// Trabzon bake: DEM (Copernicus COG) + uydu (EOX S2 cloudless z14) + binalar (OSM/Overpass)
// Idempotent: dem.bin DEM_SOURCE_VERSION ile eşleşirse atlanır, mevcut sat/bina verisi atlanır.
import { decode as decodeTiff } from 'tiff';
import jpeg from 'jpeg-js';
import zlib from 'node:zlib';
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

// --- DEM (Copernicus GLO COG) ---
// Not: tiff.js Predictor=3'ü desteklemez (decode "invalid predictor" atar); etiket/georef `tiff` ile
// okunur (ignoreImageData), piksel verisi node:zlib ile inflate + FP-predictor tersi ile çözülür.
const DEM_SOURCE_VERSION = 'copernicus-worldDEM-10m-v9'; // v2: FP-predictor sürekli kümülatif; v3-7: Yomra void dolgusu; v8: 3x3 alan ortalamasi; v9: median3x3 + gaussian5x5 (DSM->DTM yumusatma)
const COG_BASE = 'https://copernicus-dem-30m.s3.amazonaws.com';
const DEM_SOURCE_TEXT_10 = 'Copernicus WorldDEM-10 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 (GLO-30, ESA Copernicus)';
const DEM_SOURCE_TEXT_30 = 'Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 (GLO-30, ESA Copernicus)';
function decodeCogTile(buf, expectSw, label) {
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  const im = decodeTiff(ab, { ignoreImageData: true })[0];
  const W = im.width, L = im.height;
  const scale = im.get('ModelPixelScaleTag'), tie = im.get('ModelTiepointTag'), trans = im.get('ModelTransformationTag');
  const predictor = im.get('Predictor'), compression = im.get('Compression');
  const tw = im.get('TileWidth'), tl = im.get('TileLength'), nodataRaw = im.get('GDAL_NODATA');
  log(`  COG ${label}: ${W}x${L} comp=${compression} pred=${predictor} bits=${im.get('BitsPerSample')} sf=${im.get('SampleFormat')} tile=${tw}x${tl} scale=${scale} tie=${tie} trans=${trans} nodata=${nodataRaw}`);
  let lon0, lat0, px, py;
  if (tie && scale) { lon0 = tie[3]; lat0 = tie[4]; px = scale[0]; py = scale[1]; }
  else if (trans) {
    if (trans[1] !== 0 || trans[4] !== 0) throw new Error('dönük ModelTransformation desteklenmiyor');
    lon0 = trans[3]; lat0 = trans[7]; px = trans[0]; py = -trans[5];
  } else throw new Error('coğrafi referans etiketi yok');
  const swLon = lon0, swLat = lat0 - L * py;
  const swOk = Math.abs(swLon - expectSw.lon) < 0.01 && Math.abs(swLat - expectSw.lat) < 0.01;
  log(`  COG ${label} SW köşe=(${swLon}, ${swLat.toFixed(4)}) beklenen (${expectSw.lon}, ${expectSw.lat}) ${swOk ? 'OK' : 'UYUMSUZ!'}`);
  if (!swOk) throw new Error(`COG ${label} isim-etiket uyumsuzluğu`);
  if (predictor !== 3 || im.get('BitsPerSample') !== 32 || im.get('SampleFormat') !== 3) throw new Error(`beklenmeyen COG formatı pred=${predictor} bits=${im.get('BitsPerSample')} sf=${im.get('SampleFormat')}`);
  const offsets = im.get('TileOffsets'), counts = im.get('TileByteCounts');
  const out = new Float32Array(W * L);
  const tilesPerRow = Math.ceil(W / tw), rowBytes = tw * 4;
  const tileBytes = new Uint8Array(tw * tl * 4), seg = new Uint8Array(rowBytes);
  for (let idx = 0; idx < offsets.length; idx++) {
    const raw0 = buf.subarray(offsets[idx], offsets[idx] + counts[idx]);
    const inflated = compression === 32946 ? zlib.inflateRawSync(raw0) : zlib.inflateSync(raw0);
    if (inflated.length < rowBytes * tl) throw new Error(`tile ${idx} kısa inflate ${inflated.length}`);
    // FP predictor tersi: satır plane-major (MSB ilk); kümülatif toplam TÜM satırda sürekli (plane sınırında reset YOK), sonra deinterleave → LE
    for (let r = 0; r < tl; r++) {
      const base = r * rowBytes;
      seg.set(inflated.subarray(base, base + rowBytes));
      let s = 0; for (let i = 0; i < rowBytes; i++) seg[i] = (s = (s + seg[i]) & 255);
      const tb = r * rowBytes;
      for (let j = 0; j < tw; j++) { const o = tb + j * 4; tileBytes[o] = seg[3 * tw + j]; tileBytes[o + 1] = seg[2 * tw + j]; tileBytes[o + 2] = seg[tw + j]; tileBytes[o + 3] = seg[j]; }
    }
    const floats = new Float32Array(tileBytes.buffer, tileBytes.byteOffset, tw * tl);
    const tx = (idx % tilesPerRow) * tw, ty = Math.floor(idx / tilesPerRow) * tl;
    const validW = Math.min(tw, W - tx), validH = Math.min(tl, L - ty);
    for (let r = 0; r < validH; r++) out.set(floats.subarray(r * tw, r * tw + validW), (ty + r) * W + tx);
  }
  return { data: out, W, L, lon0, lat0, px, py, nodata: nodataRaw !== undefined ? parseFloat(String(nodataRaw)) : -9999 };
}
async function bakeDem(report) {
  const file = path.join(ROOT, 'public/data/dem.bin');
  const expectBytes = DEM.w * DEM.h * 2;
  report.demVersion = DEM_SOURCE_VERSION;
  if (!FORCE) {
    try {
      const prev = JSON.parse(await fs.readFile(path.join(ROOT, 'public/data/bake-report.json'), 'utf8'));
      if (prev.demVersion === DEM_SOURCE_VERSION && (await fs.stat(file)).size === expectBytes) {
        report.demSourceText = prev.dem?.source || DEM_SOURCE_TEXT_10;
        log(`dem.bin mevcut (${DEM_SOURCE_VERSION}), atlandı`); return file;
      }
    } catch {}
  }
  const lonAt = x => ORIGIN.lon + x / MPD_LON, latAt = z => ORIGIN.lat - z / MPD_LAT;
  const latTiles = [], lonTiles = [];
  for (let la = Math.floor(latAt(DEM.zMax)); la <= Math.floor(latAt(DEM.zMin)); la++) latTiles.push(la);
  for (let lo = Math.floor(lonAt(DEM.xMin)); lo <= Math.floor(lonAt(DEM.xMax)); lo++) lonTiles.push(lo);
  // 30m varyantı probu (ilk tile HEAD); bulunamazsa 10m
  let variant = '10', tpl = 'Copernicus_DSM_COG_10_N{lat}_00_E{lon}_00_DEM/Copernicus_DSM_COG_10_N{lat}_00_E{lon}_00_DEM.tif';
  const tpl30 = 'Copernicus_DSM_COG_30_N{lat}_00_E{lon}_00_DEM/Copernicus_DSM_COG_30_N{lat}_00_E{lon}_00_DEM.tif';
  try {
    const probeUrl = `${COG_BASE}/${tpl30.replaceAll('{lat}', latTiles[0]).replaceAll('{lon}', String(lonTiles[0]).padStart(3, '0'))}`;
    const r = await fetch(probeUrl, { method: 'HEAD', headers: { 'User-Agent': 'planor-bake/1.0' } });
    log(`  COG 30m probu ${probeUrl} -> HTTP ${r.status}`);
    if (r.ok) { variant = '30'; tpl = tpl30; }
  } catch (e) { log(`  COG 30m probu hata: ${e.message}`); }
  report.demSourceText = variant === '30' ? DEM_SOURCE_TEXT_30 : DEM_SOURCE_TEXT_10;
  log(`DEM COG varyantı: ${variant}m, ${latTiles.length * lonTiles.length} tile (lat ${latTiles}, lon ${lonTiles})`);
  const grid = new Int16Array(DEM.w * DEM.h), filled = new Uint8Array(DEM.w * DEM.h), demTiles = [];
  for (const la of latTiles) for (const lo of lonTiles) {
    const rel = tpl.replaceAll('{lat}', la).replaceAll('{lon}', String(lo).padStart(3, '0'));
    const url = `${COG_BASE}/${rel}`;
    log(`DEM COG indiriliyor: ${url}`);
    let buf;
    try { buf = await fetchBuf(url); } catch (e) { report.demMissingTiles.push(`${la}/${lo}`); log(`  COG tile eksik: ${e.message}`); continue; }
    const cog = decodeCogTile(buf, { lon: lo, lat: la }, `${la}/${lo}`);
    demTiles.push({ key: `${la}/${lo}`, url, bytes: buf.length, w: cog.W, h: cog.L });
    const sampleCog = (fx, fy) => {
      const x0 = Math.floor(fx), y0 = Math.floor(fy), dx = fx - x0, dy = fy - y0;
      let s = 0, ws = 0;
      for (const [gx, gy, w] of [[x0, y0, (1 - dx) * (1 - dy)], [x0 + 1, y0, dx * (1 - dy)], [x0, y0 + 1, (1 - dx) * dy], [x0 + 1, y0 + 1, dx * dy]]) {
        if (gx < 0 || gy < 0 || gx >= cog.W || gy >= cog.L) continue;
        const v = cog.data[gy * cog.W + gx];
        if (!Number.isFinite(v) || v === cog.nodata || v <= -100) continue;
        s += v * w; ws += w;
      }
      return ws ? s / ws : null;
    };
    // 3x3 alan ortalamasi: +/-8 m ofsetlerde bilinear; gecerli alt-orneklerin agirliksiz ortalamasi.
    // Tek-nokta ornekleme 10m DSM bina/agac sivriliklerini 25m izgaraaya alias'liyordu (elmas desen).
    // Hepsi void ise null -> 0 (void-fill asamasi devralir).
    const ox = 8 / (MPD_LON * cog.px), oy = 8 / (MPD_LAT * cog.py);
    const sampleArea = (fx, fy) => {
      let s = 0, n = 0;
      for (const dy of [-oy, 0, oy]) for (const dx of [-ox, 0, ox]) {
        const v = sampleCog(fx + dx, fy + dy);
        if (v !== null) { s += v; n++; }
      }
      return n ? s / n : null;
    };
    const colOf = lon => ((lon - ORIGIN.lon) * MPD_LON - DEM.xMin) / DEM.spacing;
    const rowOf = lat => ((ORIGIN.lat - lat) * MPD_LAT - DEM.zMin) / DEM.spacing;
    const c0 = clamp(Math.floor(colOf(cog.lon0)) - 1, 0, DEM.w - 1), c1 = clamp(Math.ceil(colOf(cog.lon0 + cog.W * cog.px)) + 1, 0, DEM.w - 1);
    const r0 = clamp(Math.floor(rowOf(cog.lat0)) - 1, 0, DEM.h - 1), r1 = clamp(Math.ceil(rowOf(cog.lat0 - cog.L * cog.py)) + 1, 0, DEM.h - 1);
    for (let row = r0; row <= r1; row++) {
      const lat = latAt(DEM.zMin + row * DEM.spacing), fy = (cog.lat0 - lat) / cog.py - 0.5;
      for (let col = c0; col <= c1; col++) {
        const fx = (lonAt(DEM.xMin + col * DEM.spacing) - cog.lon0) / cog.px - 0.5;
        const sv = sampleArea(fx, fy);
        let v = sv === null ? 0 : Math.round(sv); if (v < 0) v = 0; if (v > 4500) v = 4500;
        const i = row * DEM.w + col; grid[i] = v; filled[i] = 1;
      }
    }
    log(`  COG ${la}/${lo} işlendi (${buf.length} bayt), ızgara aralığı col ${c0}..${c1} row ${r0}..${r1}`);
  }
  // Void dolgusu: Copernicus COG_10 N40E039'da Yomra/Pelitli çevresi stored-zero void (SRTM'de de void).
  // Kıyı çizgisinin güneyindeki sıfır pikseller, 6 km çevredeki kara (>0) çapalarının ortalamasıyla
  // doldurulur; değere denize (sabit sıfır) uzaklıkla taper uygulanır. Ölçüm değildir, yaklaşık arazi.
  {
    const lonOf = gc => ORIGIN.lon + (DEM.xMin + gc * DEM.spacing) / MPD_LON;
    const latOf = gr => ORIGIN.lat - (DEM.zMin + gr * DEM.spacing) / MPD_LAT;
    const coastLatOf = gc => 41.0 - (lonOf(gc) - 39.79) * 0.175;
    const c0 = clamp(Math.ceil(((39.79 - ORIGIN.lon) * MPD_LON - DEM.xMin) / DEM.spacing), 0, DEM.w - 1);
    const c1 = clamp(Math.floor(((39.985 - ORIGIN.lon) * MPD_LON - DEM.xMin) / DEM.spacing), 0, DEM.w - 1);
    const r0 = clamp(Math.ceil(((ORIGIN.lat - 40.992) * MPD_LAT - DEM.zMin) / DEM.spacing), 0, DEM.h - 1);
    const r1 = clamp(Math.floor(((ORIGIN.lat - 40.94) * MPD_LAT - DEM.zMin) / DEM.spacing), 0, DEM.h - 1);
    const isSeaFixed = (gc, gr) => grid[gr * DEM.w + gc] === 0 && latOf(gr) > coastLatOf(gc) - 0.002;
    const B = 40, buckets = new Map(), unknowns = [];
    for (let gr = r0; gr <= r1; gr++) for (let gc = c0; gc <= c1; gc++) {
      const v = grid[gr * DEM.w + gc];
      if (v > 0) {
        const k = `${Math.floor(gc / B)},${Math.floor(gr / B)}`;
        if (!buckets.has(k)) buckets.set(k, []);
        buckets.get(k).push(gc, gr, v);
      } else if (v === 0 && latOf(gr) <= coastLatOf(gc) + 0.004) unknowns.push(gc, gr);
    }
    let filledVoid = 0;
    for (let u = 0; u < unknowns.length; u += 2) {
      const gc = unknowns[u], gr = unknowns[u + 1];
      // 6 km yarıçaplı kara çapalarının tekdüze ortalaması (en yakın çapalar kıyı ~0-20m olduğu için
      // uzaklık-ağırlıklı IDW void'i 0'a çöker; düz ortalama güney tepelerini de hesaba katar)
      const R = 240, cand = [];
      for (let bx = Math.floor((gc - R) / B); bx <= Math.floor((gc + R) / B); bx++)
        for (let by = Math.floor((gr - R) / B); by <= Math.floor((gr + R) / B); by++) {
          const arr = buckets.get(`${bx},${by}`); if (!arr) continue;
          for (let i = 0; i < arr.length; i += 3) {
            const dx = (arr[i] - gc) * DEM.spacing, dy = (arr[i + 1] - gr) * DEM.spacing;
            if (dx * dx + dy * dy <= R * R * DEM.spacing * DEM.spacing) cand.push(arr[i + 2]);
          }
        }
      if (!cand.length) continue;
      let s = 0; for (const v of cand) s += v;
      const ws = cand.length;
      let distSea = 40;
      for (let d = 1; d <= 40 && gr - d >= 0; d++) if (isSeaFixed(gc, gr - d)) { distSea = d; break; }
      let v = Math.round((s / ws) * Math.min(1, distSea / 40));
      if (v < 0) v = 0; if (v > 4500) v = 4500;
      grid[gr * DEM.w + gc] = v; filledVoid++;
    }
    log(`VOID dolgusu: ${filledVoid} piksel kara ortalaması ile dolduruldu (alan lon 39.79-39.985, lat 40.94-40.992, kıyı güneyi)`);
    report.demVoidFill = { pixels: filledVoid, kind: 'land-mean 6km + coast taper (approx, not measured)', bbox: { lon: [39.79, 39.985], lat: [40.94, 40.992] } };
  }
  const gridStats = (g, label) => {
    let sum = 0, n = 0, spike = 0, cnt = 0;
    const diffs = [];
    for (let r = 0; r < DEM.h; r++) for (let c = 0; c < DEM.w; c++) {
      const v = g[r * DEM.w + c];
      if (c + 1 < DEM.w) { const d = Math.abs(v - g[r * DEM.w + c + 1]); if ((v > 0 || g[r * DEM.w + c + 1] > 0)) diffs.push(d); }
      if (r > 0 && c > 0 && r < DEM.h - 1 && c < DEM.w - 1) {
        const m = (g[(r - 1) * DEM.w + c] + g[(r + 1) * DEM.w + c] + g[r * DEM.w + c - 1] + g[r * DEM.w + c + 1]) / 4;
        if (Math.abs(v - m) > 6) spike++; cnt++;
      }
    }
    diffs.sort((a, b) => a - b);
    const med = diffs.length ? diffs[Math.floor(diffs.length / 2)] : 0;
    const p95 = diffs.length ? diffs[Math.floor(diffs.length * 0.95)] : 0;
    return { label, spikePct: +(spike / cnt * 100).toFixed(4), hMedLand: med, hP95Land: p95, spike, cnt };
  };
  const beforeSmooth = gridStats(grid, 'before-smooth(v8-sampled)');
  log(`SMOOTH öncesi: spike=%${beforeSmooth.spikePct} medyan=${beforeSmooth.hMedLand} p95=${beforeSmooth.hP95Land}`);
  // 1) 3x3 median (75 m) — bina/ağaç sivriliklerini budar
  const med = new Int16Array(grid.length);
  const win = new Int16Array(9);
  for (let r = 0; r < DEM.h; r++) for (let c = 0; c < DEM.w; c++) {
    let k = 0;
    for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
      const rr = clamp(r + dr, 0, DEM.h - 1), cc = clamp(c + dc, 0, DEM.w - 1);
      win[k++] = grid[rr * DEM.w + cc];
    }
    win.sort();
    med[r * DEM.w + c] = win[4];
  }
  // 2) Gaussian σ=1 hücre (25 m), 5x5, kenarlar clamp/renormalize
  const kw = [1, 4, 6, 4, 1];
  const gauss = new Int16Array(grid.length);
  for (let r = 0; r < DEM.h; r++) for (let c = 0; c < DEM.w; c++) {
    let s = 0, wsum = 0;
    for (let dr = -2; dr <= 2; dr++) for (let dc = -2; dc <= 2; dc++) {
      const rr = clamp(r + dr, 0, DEM.h - 1), cc = clamp(c + dc, 0, DEM.w - 1);
      const w = kw[dr + 2] * kw[dc + 2];
      s += med[rr * DEM.w + cc] * w; wsum += w;
    }
    gauss[r * DEM.w + c] = Math.round(s / wsum);
  }
  grid.set(gauss);
  const afterSmooth = gridStats(grid, 'after-smooth(v9)');
  log(`SMOOTH sonrası: spike=%${afterSmooth.spikePct} medyan=${afterSmooth.hMedLand} p95=${afterSmooth.hP95Land}`);
  report.demSmooth = { method: '3x3 median (75m) + gaussian sigma=1 cell 5x5 (25m), edges clamp/renormalize; after void-fill', before: beforeSmooth, after: afterSmooth };
  let min = Infinity, max = -Infinity, sea = 0, unfilled = 0;
  for (let i = 0; i < grid.length; i++) { const v = grid[i]; if (v < min) min = v; if (v > max) max = v; if (v === 0) sea++; if (!filled[i]) unfilled++; }
  const out = Buffer.alloc(expectBytes);
  for (let i = 0; i < grid.length; i++) out.writeInt16LE(grid[i], i * 2);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, out);
  // Doğrulama: transect A + nokta örnekleri + istatistik
  const at = (x, z) => grid[clamp(Math.round((z - DEM.zMin) / DEM.spacing), 0, DEM.h - 1) * DEM.w + clamp(Math.round((x - DEM.xMin) / DEM.spacing), 0, DEM.w - 1)];
  const transect = [], east = [];
  for (let x = -14000; x <= 28000; x += 2000) { const v = at(x, 0); transect.push([x, v]); if (x > 0) east.push([x, v]); }
  log(`TRANSECT A (z=0): ${transect.map(([x, v]) => `${x}:${v}`).join(' ')}`);
  log(`TRANSECT A doğu (x>0): ${east.map(([x, v]) => `${x}:${v}`).join(' ')} | doğu sıfır sayısı=${east.filter(([, v]) => v === 0).length}/${east.length} ${east.every(([, v]) => v > 0) ? 'PASS' : '(kıyı/deniz noktaları olabilir)'}`);
  const checks = [[8000, -1800, 15, 45, 'havalimanı'], [12000, 0, 50, 250, 'Yomra'], [3000, -800, 5, 80, ''], [0, 0, 10, 60, 'merkez'], [0, 8000, 500, 1500, 'güney']];
  const points = checks.map(([x, z, a, b, label]) => { const v = at(x, z); const ok = v >= a && v <= b; log(`NOKTA (${x},${z}) ${label} = ${v} m, beklenen [${a},${b}] ${ok ? 'PASS' : 'FAIL'}`); return { x, z, label, v, range: [a, b], ok }; });
  // v9 istenen kontrol noktaları (±%25 tolerans raporu)
  const tolPts = [[0, 0, 21, 'merkez'], [5646, 1105, 23, 'havalimanı'], [12000, 2200, 80, 'Yomra kasaba'], [0, 8000, 163, 'güney']];
  const tolChecks = tolPts.map(([x, z, ref, label]) => { const v = at(x, z); const ok = Math.abs(v - ref) <= ref * 0.25; log(`NOKTA-TOL (${x},${z}) ${label} = ${v} m, ref=${ref} ±%25 ${ok ? 'PASS' : 'FAIL'}`); return { x, z, label, v, ref, tolPct: 25, ok }; });
  const seaFrac = sea / grid.length;
  log(`DEM yazıldı: ${out.length} bayt, min=${min} max=${max} deniz(0) oranı=%${(seaFrac * 100).toFixed(2)} doldurulmamış=${unfilled}`);
  report.dem = { source: report.demSourceText, variant: `${variant}m`, template: tpl, tiles: demTiles, min, max, bytes: out.length, seaFraction: seaFrac, unfilled, transect, transectEast: east, points, tolChecks };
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
// JPEG SOF boyutunu tam decode etmeden oku (512 composite skip kontrolu icin) + EOI kontrolu
function jpegSize(buf) {
  if (buf.length < 4 || buf[buf.length - 2] !== 0xff || buf[buf.length - 1] !== 0xd9) return null;
  let i = 2;
  while (i + 9 < buf.length) {
    if (buf[i] !== 0xff) { i++; continue; }
    const m = buf[i + 1];
    if (m === 0xc0 || m === 0xc2) return { h: (buf[i + 5] << 8) | buf[i + 6], w: (buf[i + 7] << 8) | buf[i + 8] };
    if (m === 0xd9 || m === 0xda) break;
    i += 2 + ((buf[i + 2] << 8) | buf[i + 3]);
  }
  return null;
}
// Uydu: z14 yollarina 2x2 z15 composite (512px, 3.6 m/px) yazilir; dosya semasi ayni (motor sat/14 kullanir).
async function bakeSat(report) {
  const r = tileRange(SAT_Z);
  const sat = { z: SAT_Z, xMin: r.xMin, xMax: r.xMax, yMin: r.yMin, yMax: r.yMax, source: '', attribution: 'Sentinel-2 (ESA) / EOX', compositeNote: '512px: 2x2 z15 composite (3.6 m/px) written at z14 paths' };
  const [cx, cy] = [Math.floor(fracPx(ORIGIN.lon, ORIGIN.lat, SAT_Z)[0] / 256), Math.floor(fracPx(ORIGIN.lon, ORIGIN.lat, SAT_Z)[1] / 256)];
  let tpl = null, tpl15 = null;
  for (const c of SAT_CANDIDATES) {
    const c15 = c.replace('/14/', '/15/');
    try { if (isJpeg(await fetchBuf(c15.replace('{x}', 2 * cx).replace('{y}', 2 * cy), 1))) { tpl = c; tpl15 = c15; break; } } catch {}
    log(`  EOX adayı çalışmadı: ${c15}`);
  }
  if (!tpl) { log('UYARI: çalışan EOX endpoint bulunamadı, uydu adımı atlandı'); report.sat = { ...sat, missing: 'all (no endpoint)' }; return sat; }
  sat.source = tpl; report.satTemplate = tpl15;
  log(`Uydu endpoint (z15 composite): ${tpl15} (z14 x ${r.xMin}..${r.xMax}, y ${r.yMin}..${r.yMax})`);
  const tiles = [];
  for (let y = r.yMin; y <= r.yMax; y++) for (let x = r.xMin; x <= r.xMax; x++) tiles.push([x, y]);
  let ok = 0, skipped = 0, verified = false;
  const missing = report.satMissing;
  await pool(tiles, 6, async ([x, y]) => {
    const dir = path.join(ROOT, `public/sat/${SAT_Z}/${x}`);
    const file = path.join(dir, `${y}.jpg`);
    if (!FORCE) {
      try { const sz = jpegSize(await fs.readFile(file)); if (sz && sz.w === 512 && sz.h === 512) { skipped++; return; } } catch {}
    }
    try {
      const subs = [];
      for (const [sx, sy] of [[2 * x, 2 * y], [2 * x + 1, 2 * y], [2 * x, 2 * y + 1], [2 * x + 1, 2 * y + 1]]) {
        const b = await fetchBuf(tpl15.replace('{x}', sx).replace('{y}', sy), 2);
        if (!isJpeg(b)) throw new Error(`z15 ${sx}/${sy} JPEG değil`);
        subs.push(jpeg.decode(b, { useTArray: true }));
      }
      const W = 512, canvas = new Uint8Array(W * W * 4);
      subs.forEach((im, i) => {
        const ox = (i % 2) * 256, oy = Math.floor(i / 2) * 256;
        for (let row = 0; row < 256; row++) canvas.set(im.data.subarray(row * 1024, row * 1024 + 1024), ((oy + row) * W + ox) * 4);
      });
      const enc = jpeg.encode({ data: canvas, width: W, height: W }, 82);
      const outBuf = Buffer.isBuffer(enc.data) ? enc.data : Buffer.from(enc.data);
      if (!verified) {
        verified = true;
        const back = jpeg.decode(outBuf, { useTArray: true });
        let diff = 0, n = 0;
        for (let yy = 0; yy < 256; yy += 16) for (let xx = 0; xx < 256; xx += 16) {
          const o1 = (yy * 256 + xx) * 4, o2 = (yy * 512 + xx) * 4;
          diff += Math.abs(back.data[o2] - subs[0].data[o1]) + Math.abs(back.data[o2 + 1] - subs[0].data[o1 + 1]) + Math.abs(back.data[o2 + 2] - subs[0].data[o1 + 2]); n += 3;
        }
        log(`  composite doğrulama ilk tile ${x}/${y}: ${back.width}x${back.height}, KB çeyrek (z15 ${2 * x}/${2 * y}) ort. piksel farkı=${(diff / n).toFixed(2)} (jpeg q82 kaybi)`);
        report.satQuadrantCheck = { tile: `${x}/${y}`, w: back.width, h: back.height, nwMeanAbsDiff: +(diff / n).toFixed(2) };
      }
      await fs.mkdir(dir, { recursive: true }); await fs.writeFile(file, outBuf); ok++;
    } catch (e) { missing.push(`${x}/${y}: ${e.message}`); }
  });
  log(`Uydu bitti: composite ${ok}, atlanan ${skipped}, eksik ${missing.length}/${tiles.length}`);
  if (missing.length) log(`  eksik örnek: ${missing.slice(0, 10).join(', ')}${missing.length > 10 ? ' …' : ''}`);
  report.sat = { ...sat, downloaded: ok, skipped, missingCount: missing.length, composite: '2x2 z15 -> 512 q82' };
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
  const bDir = path.join(ROOT, 'public/data/buildings');
  if (!FORCE) {
    try {
      const files = (await fs.readdir(bDir)).filter(f => f.endsWith('.json'));
      if (files.length) { log(`binalar mevcut (${files.length} chunk), atlandı`); report.buildings = { chunks: files.length, skipped: true }; return; }
    } catch {}
  }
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
      dem: report.demSourceText || DEM_SOURCE_TEXT_10,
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
