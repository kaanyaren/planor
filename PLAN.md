# Planör Simülatörü — Uygulama Planı

- **Durum:** Plan onaylandı ve gözden geçirildi (rev. 4), uygulama başlamadı
- **Tarih:** 2026-12-14
- **Repo:** `kaanyaren/planor` (private)
- **Hedef:** Tarayıcıda çalışan, kurulum gerektirmeyen, tek oyunculu 3D planör (motoru olmayan, süzülerek uçan uçak) simülatörü

> Bu plan, uygulama için yeterli netliktedir: denklemler, işaret kuralları, başlangıç koşulları,
> durum geçişleri ve kabul ölçütleri sabittir. Kod ile plan çelişirse önce bu dosya güncellenir,
> sonra kod yazılır (bölüm 15).

---

## 1. Ürün tanımı

Oyuncu, bir planörü havada başlatır; motor gücü yoktur. Uçuş; yerçekimi, hız, irtifa yönetimi ve
termal (yükselen sıcak hava kolonu) kullanarak havada kalma becerisine dayanır. Amaç hissi:
"termali bul, yüksel, uzak hedefe süzül, yumuşak iniş yap."

İlk oynanabilir sürüm (MVP) gerçek Trabzon bölgesinde geçer: bake edilmiş DEM arazisi, Sentinel-2
uydu dokuları, OSM bina footprint'leri, birkaç termal kolonu, prosedürel planör modeli, takip
kamerası ve uçuş göstergeleri (HUD). Masaüstü klavyesi hedeflenir; mobil yalnızca uyarı gösterir
(bölüm 8).

## 2. Hedefler ve hedef dışı

### Hedefler

1. Tarayıcıda `npm run dev` ile açılabilen, dağıtımda statik dosya üreten uygulama.
2. Sezgisel kontroller: burun (pitch), kanat yatışı (roll), istikamet (yaw).
3. İnandırıcı süzülüş hissi: hız arttıkça alçalma hızı artar, yavaşlayınca stall olur, termalde tırmanılır.
   Eller serbest (nötr çubuk) planör en iyi süzülüşe yakın uçar; oyuncu yalnızca düzeltme yapar.
4. Yumuşak iniş ve çarpma ayrımı; uçuş istatistikleri (süre, yatay mesafe, azami irtifa MSL).
5. 60 FPS hedefi, orta seviye dizüstü donanımında.
6. Sunucu/telemetri yok; runtime yalnızca kendi statik verisini çeker (bake edilmiş DEM, uydu dokuları ve bina chunk'ları) ve veri göndermez; canlı dış tile servisi isteği yoktur.
7. Klavye düzeni fark etmeksizin (Türkçe Q/F, AZERTY) aynı fiziksel tuşlar aynı işi yapar.
8. Gerçek Trabzon bölgesi üzerinde uçuş: bake edilmiş DEM (25 m), Sentinel-2 uydu dokuları ve OSM bina footprint'leri (bölüm 6).

### Hedef dışı (MVP'de yok)

- Motorlu uçuş, pervane, yakıt.
- Çok oyunculu / ağ kodu.
- Gerçek CFD (hesaplamalı akışkanlar dinamiği), sertifikalı eğitim cihazı doğruluğu.
- Runtime'da canlı tile/harita servisi çekme (Cesium/Google tiles gibi dış servisler) — uydu ve arazi verisi offline bake edilir ve repoda statik dosya olarak sunulur; runtime yalnızca kendi statik verisini çeker (bölüm 6).
- Dış 3D model, ses ve font dosyaları — planör modeli prosedürel üretilir, zemin kaplaması bake edilmiş uydu dokularıdır (bölüm 6), font sistem fontudur.
- Rüzgâr alanı ve yamaç kaldırma (sonraki aşama, bölüm 14); ayar kaydırıcıları (sliders).
- Akrobasi (loop/takla), spin modeli. Stall + yatışta planör burun düşürerek spiral dalışa girebilir; bu davranış kabul edilir, gerçek spin simüle edilmez.
- Dokunmatik uçuş kontrolleri. (Kamera sürükleme pointer ile çalışır, bölüm 8.)
- Hesap/oturum, bulut kaydı. (İleride `localStorage` ile yerel rekorlar olabilir.)

## 3. Teknoloji seçimi

| Katman | Seçim | Gerekçe |
|---|---|---|
| Build / dev sunucu | **Vite** | Anında dev sunucu + HMR, statik build çıktısı, sıfır yapılandırma |
| Runtime | **Node ≥ 20 LTS + npm** | Vite'ın güncel sürümlerinin tabanı; `package-lock.json` commit edilir, kurulum tekrarlanabilir olur |
| Dil | **TypeScript (strict)** | Fizik sabitleri ve durum makinesi tip güvenli olur; `strict: true` zorunlu |
| UI çerçevesi | **Yok (vanilla)** | Ekranın %95'i canvas; HUD saf DOM/CSS ile yapılır. React bu iş için ölü ağırlıktır |
| 3D motor | **Three.js (WebGL)** | Tarayıcı standardı, su katılmamış WebGL kodundan çok daha hızlı geliştirme. `three` + `@types/three` eşleşen sürümlerle kurulur, `package-lock.json`'a sabitlenir |
| Fizik | **Özel uçuş modeli** | Rapier/cannon-es katı cisim motorları uçuşa uygun değildir; lift/drag hesabı saf fonksiyondur ve birim test edilebilir |
| Test | **Vitest** | Sadece uçuş modelinin saf fonksiyonları test edilir |
| Veri bake | **`scripts/bake-trabzon.mjs` (Node) + `pngjs` + `tiff` + `jpeg-js` (devDependency)** | DEM, uydu dokuları ve OSM bina verisi offline bake edilir (`npm run bake:data`); `tiff`/`jpeg-js` yalnızca bake aracıdır — gerekçe: Node'da GeoTIFF/JPEG decoder yoktur (`tiff` Copernicus COG decode'u, `jpeg-js` uydu JPEG composite decode/encode içindir; DEM artık terrarium değil COG kaynaklı olduğundan `pngjs` kullanılmıyor). Runtime bundle'ına girmez |
| Dağıtım | Statik dosyalar | Herhangi bir statik host; sunucu kodu yok. Bake verisi `public/data` + `public/sat` altında statik dosyalarla birlikte sunulur |

Tarayıcı tabanı: güncel evergreen (Chrome/Firefox/Safari/Edge son iki ana sürüm), ES modülleri ve WebGL şarttır.
Three.js lisansı MIT'dir; bağımlılık dosyaları lisans açısından ek engel çıkarmaz.

### Reddedilen alternatifler

| Alternatif | Red nedeni |
|---|---|
| React / Next.js | Canvas tabanlı simülatörde kazanımı yok; state senkronu maliyeti var (kural: aynı karede fizik + render) |
| Babylon.js | Three.js ile aynı işi yapar, ekosistemi ve örnek sayısı daha az |
| Unity WebGL export | Çıktı ~10 MB+, açılış yavaş, build ağır; bu ölçekte gerek yok |
| Rapier / cannon-es | Sürtünmeli katı cisim simüle eder; aerodinamik kuvvet modeli yine elle yazılır, motor ölü ağırlık kalır |
| Cesium / canlı gerçek arazi tile servisi | Runtime'da canlı tile çekme yok; gerçek veri offline bake edilir, runtime yalnızca kendi statik dosyalarını çeker. Cesium runtime ağırlığı gerekmez |
| Ses dosyaları | WebAudio ile prosedürel rüzgâr sesi yeterli ve lisanssız |

## 4. Mimari

Fizik, render'dan tamamen ayrıdır. `flightModel.ts` Three.js import etmez; saf TypeScript'tir.
Bağımlılık yönü tek taraflıdır: `world.ts` → `flightModel.ts` (tip ve sabitler), `main.ts` ikisini bağlar.
Arazi örnekleyicisi (`terrainAt`) `world.ts`'te üretilir ve `env` olarak fiziğe enjekte edilir.
`Input` ve `FlightState` tipleri `flightModel.ts`'te tanımlanır; `world.ts`/`hud.ts` okur, `main.ts` yazar.

```
index.html            Boş kabuk: #app canvas (aria-label) + HUD kökü; WebGL yoksa açıklama metni
src/
  main.ts             Boot (DEM+meta yükleme, progress'li loading overlay), oyun döngüsü (RAF), kamera, girdi, resize, görünürlük/blur yönetimi
  flightModel.ts      Saf uçuş fiziği: durum, adım fonksiyonu, durum geçişleri, termal alanı, env arayüzü
  world.ts            Three.js sahnesi: DEM örnekleyicisi (terrainAt), arazi chunk'ları (LOD+skirt, sat doku),
                      OSM bina chunk'ları, planör modeli, ışık, sis, termal görselleri, blob gölge
  hud.ts              DOM göstergeleri: hız, irtifa, vario, pusula, süzülüş oranı, uyarılar, overlay'ler, loading göstergesi
scripts/
  bake-trabzon.mjs    Offline bake aracı (Node): DEM + sat tile'ları + OSM bina chunk'larını üretir
public/
  data/               Bake çıktısı: dem.bin, meta.json, buildings/b_{cx}_{cz}.json (üretilmiş veri, elle düzenlenmez)
  sat/14/{x}/{y}.jpg  Bake çıktısı: Sentinel-2 z14 uydu tile'ları (üretilmiş veri)
  style.css           HUD ve overlay stilleri (sistem fontu, harici font yok)
  flightModel.test.ts Vitest birim testleri
vite.config.ts        base: './' — dist/ herhangi bir alt yoldan (GitHub Pages proje sitesi dahil) açılır
tsconfig.json         strict: true
package.json          ("name": "planor" — ASCII, klasör adındaki ö kullanılmaz)
```

Dosya sayısı bilinçli olarak azdır. Yeni dosya, ancak mevcut dosya taşıma kapasitesini aştığında eklenir.
Paket adı repo adıyla aynı ASCII biçimi kullanır (`planor`).

### Veri akışı (her kare)

1. Klavye/pointer girdisi → `Input` nesnesi (pitch/roll/yaw, -1..1). İşaret çevirme (`INVERT_PITCH`) burada, fizikte değil.
2. `stepFlight(state, input, dt, env)` → durumu yerinde günceller ve döndürür; varsa durum geçişi (`landed`/`crashed`)
   ve çarpma sebebi (`crashReason`) burada belirlenir.
3. `world.ts` planör grubunun konum/rotasyonunu durumdan (bölüm 7 işaret tablosu) ve kontrol yüzeylerini yazar;
   kamera ve blob gölge durumu izler.
4. `hud.ts` göstergeleri günceller; durum değişiminde overlay gösterir. Metinler değiştiğinde yazılır (~10 Hz'e doğal olarak iner).

### Zaman adımı

- Render döngüsü `requestAnimationFrame`; `dt` 33 ms'de kırpılır. Sonuç: sekme geri planda kaldığında oyun
  gerçek zamana göre yavaşlar (slow-motion) ama fizik patlaması olmaz. Kabul edilen ödünleşim budur.
- Fizik, en fazla 1/60 s'lik alt adımlarla koşar (`ceil(dt / (1/60))` adım). 120 Hz ekranda fizik de 120 Hz olur;
  alt adım sınırı düşük FPS'de kararlılık ve zemin tünellemesi (bölüm 5) için vardır. Biriktirici (accumulator) yoktur.
  `dt ≤ 0` ise kare atlanır.
- Duraklatmada (`mode: 'paused'`) fizik adımı atılmaz ve dönüşte `lastTime` sıfırlanır; sıçrama olmaz.
- Sekme `visibilitychange` ile gizlendiğinde uçuşta ise oyun otomatik duraklatılır (bölüm 8).

## 5. Uçuş modeli (detay)

Bu bölümdeki sıra ve formüller, uygulama kodundaki hesap sırasının kendisidir. Sabitler tek tablodan
(`flightModel.ts` üstündeki `CONFIG` nesnesi) okunur; kodun başka yerinde sihirli sayı kullanılmaz.

### Arayüz

```ts
interface Thermal { x: number; z: number; radius: number; maxLift: number; topAgl: number }
interface Env {
  terrainAt(x: number, z: number): { y: number; slopeDeg: number }
  thermals: readonly Thermal[]
}
type Mode = 'flying' | 'paused' | 'landed' | 'crashed'
stepFlight(state: FlightState, input: Input, dt: number, env: Env): FlightState
togglePause(state: FlightState): FlightState      // yalnızca flying ↔ paused; diğer modlarda değiştirmez
createInitialState(env: Env): FlightState
nextStalled(stalled: boolean, aoaDeg: number, v: number): boolean   // histerezis kuralı, saf fonksiyon
```

- `stepFlight` durumu **yerinde** günceller ve aynı nesneyi döndürür; kare başına ayırma (allocation) yoktur.
  Testler önce `structuredClone` ile klonlar. `FlightState` yalnızca veri içerir (fonksiyon, gizli durum yok).
- `stepFlight`'e verilen `dt` bir alt adım süresidir (≤ 1/60 s); bölme işini `main.ts` döngüsü yapar (bölüm 4).
- `nextStalled` ayrı saf fonksiyondur; histerezis eşikleri doğrudan test edilir (bölüm 11 test 3).
- `Input` = `{ pitch: number; roll: number; yaw: number }`, her alan [−1, 1] aralığında kırpılır (yazan `main.ts` kırpar, savunma fiziğe aittir).
- `classifyTouchdown(state, ground) → { landed } | { crashed, reason }` saf yardımcıdır; `stepFlight` çağırır, testler doğrudan sınar.

### Koordinat ve işaret kuralları

- Three.js Y-up düzlem: `x` doğu, `y` yukarı, `z` güney. Heading: 0° = kuzey (−z), saat yönünde artar (90° = doğu, +x).
- Yön birim vektörü yatayda: `dirX = sin(headingRad)`, `dirZ = -cos(headingRad)`.
- `pitchDeg` + burun yukarı, `rollDeg` + sağa yatış (sağ kanat aşağı). Girdi: `input.pitch = +1` burun yukarı (çekme),
  `input.roll = +1` sağa yatış, `input.yaw = +1` sağa sapma.
- Tüm açılar derece saklanır, trigonometride radyan'a çevrilir. Heading her adımda [0, 360)'a sarılır.

### Durum değişkenleri

```
pos:          { x, y, z }   metre (y = MSL irtifa; yerden yükseklik = y - groundY)
headingDeg:   [0, 360)
velocity:     m/s, [0, 75]          hava hızı büyüklüğü (uçuş yolu boyunca)
gammaDeg:     uçuş yolu açısı, [−70°, +45°] (tırmanış +); varioAero = velocity * sin(gamma)
pitchDeg:     burun tutumu, [−35°, +25°]
rollDeg:      yatış tutumu, [−70°, +70°]
aoaDeg:       hücum açısı, kırpılmış [−12°, +25°] (test/HUD için; landed/crashed'de donar)
stalled:      bool
varioAero:    m/s          termalsiz dikey hız; landed yuvarlanmasında 0'a yumuşatılır
thermalLift:  m/s          o anki termal katkısı; landed/crashed'de 0
varioTotal:   m/s          varioAero + thermalLift (konumda kullanılan ham değer)
groundY:      m            son alt adımdaki zemin yüksekliği (AGL hesabı için)
flightTimeS, distanceM (yatay), maxAltM (MSL)   istatistikler; yalnızca 'flying' modunda artar, temas anında donar
mode:         'flying' | 'paused' | 'landed' | 'crashed'
crashReason:  string | null   yalnızca 'crashed' modunda dolu (bölüm 5 zemin tablosu)
```

### Sabitler ve türetilmiş hedefler

| Sabit | Değer | Not |
|---|---|---|
| Kütle m | 500 kg | Pilot dahil; ağırlık m·g ≈ 4905 N |
| Kanat alanı S | 18 m² | |
| Hava yoğunluğu ρ | 1.225 kg/m³ | İrtifa düzeltmesi yok (MVP) |
| Cd0 | 0.011 | Sıfır kaldırma sürüklemesi |
| k | 0.02 | İndüklenmiş sürükleme: Cd += k·Cl² |
| Ground effect | `groundEffectHeightM` 12 m, `groundEffectDragMin` 0.45 | `kEff = k·(0.45 + 0.55·clamp01(AGL/12))`; yalnızca indüklenmiş sürükleme ölçeklenir, Cl/L etkilenmez |
| Cl eğimi | α başına 0.09 | Cl = clamp(0.09·α, −0.8, 1.4) |
| **Trim açısı** | **+6°** | Nötr çubukta pitch hedefi; eller serbest süzülüş |
| Pitch hedefi | `clamp(6° + input.pitch · 22°, −16°, +25°)` | Tam ileri −16°, tam geri +25° |
| Roll hedefi | `input.roll · 50°` | |
| Tutum hızları | pitch 45°/s, roll 90°/s | Hız sınırlı yaklaşım; ayrı yumuşatma yok |
| Tutum sınırları | pitch [−35°, +25°], roll [−70°, +70°] | Akrobasi bilinçli olarak yok |
| Stall girişi | α > 15° **veya** v < 17.8 m/s | Türetilmiş stall hızı ≈ 64 km/h: √(2mg / (ρ·S·Clmax)) |
| Stall çıkışı | α ≤ 12° **ve** v ≥ 19.5 m/s | Histerezis; eşikte kare kare açılıp kapanmayı önler (sınırlar kapsayıcı — test 3 bu sınırı kilitler) |
| Stall etkileri | Cl ×0.5, pitch hızına −25°/s, kanat düşmesi ±12°/s | Kanat düşmesi işareti mevcut roll işaretine göre (roll = 0 → +) |
| Uçuş yolu açısı γ | [−70°, +45°] | |
| Hız v | [0, 75] m/s | Üstünde kırpılır; sürükleme normal dalışta dengeyi çok altında kurar |
| Hava freni `speedbrakeCd` | 0.05 | Ek sürükleme katsayısı; drag'e `speedbrakeCd · brake` terimiyle eklenir (brake girdisi [0, 1], alan yoksa 0), Cl etkilenmez |
| Overspeed kademeleri | Uyarı ≥ 60 m/s, kritik ≥ 70 m/s; çıkışlar 56 / 66 m/s | Histerezisli kademe `nextOverspeedLevel` saf fonksiyonundan; 1 = uyarı, 2 = kritik |
| İniş eşikleri | sink ≤ 2.0 m/s, \|roll\| ≤ 12°, pitch ≥ −8°, eğim ≤ 15° | Sink = −varioTotal |
| Dünya sınırı | `worldLimitM` 30000 m; `worldWarnLimitM` 27000 m | \|x\|, \|z\| ≤ 30000 m konum kırpma; 27000 m üstünde HUD uyarısı. İlgili test aralıkları (test 9) aynı değişiklikte test dosyasıyla birlikte güncellenir |
| Termal tavanı | 1800 m AGL; toplam katkı ≤ 6 m/s | Üst zarf 1400–1800 m arasında söner; yatay falloff süper-gauss `exp(-(d/r)^4)` (bölüm 6) |
| Yer yuvarlanması sönümü | τ = 0.7 s, v < 0.1 → 0 | Üstel sönüm; ~25 m'de durur |
| Yuvarlanma freni | `rolloutBrakeTauS` 0.25 s | Pitch girdisi ≥ 0.5 ise τ = 0.25 s, değilse τ = 0.7 s (S/↓ çekmek = fren) |
| Yuvarlanma yönlendirme | `rolloutSteerDegS` 25°/s, `rolloutYawDegS` 12°/s | `heading += (roll·25 + yaw·12)·clamp01(v/15)·dt`; [0, 360)'a sarılır |
| Açısal sınırlar | pitch [−35°, +25°], roll [−70°, +70°], γ [−70°, +45°], α [−12°, +25°] (yalnızca Cl için) | Durum alanları her alt adımda kırpılır |

Tüm bu değerler `CONFIG` nesnesindedir; ayar değişikliği tek yerden yapılır ve test aralıkları bölüm 11'dedir.

### Beklenen denge değerleri (ayar ve test kaynağı)

| Durum | Denge / sonuç |
|---|---|
| Nötr çubuk, düz süzülüş | v ≈ 25,3 m/s (91 km/h), γ ≈ −1,7°, sink ≈ 0,75 m/s, α ≈ 7,7°, L/D ≈ 33 |
| 50° yatışta dönüş | v ≈ 29 m/s, sink ≈ 1,6 m/s, yaw ≈ 21°/s, yarıçap ≈ 80 m |
| Tam burun aşağı (hedef −16°) | γ ≈ −22°, 4 s içinde v > 32 m/s, denge ≈ 33 m/s |
| Tam burun yukarı (hedef +25°) | α > 15° → stall; çubuk geri çekili kaldıkça hız düşer, kurtuluş için çubuk ileri itilir |
| Spawn termali merkezi (4,8 m/s) + nötr süzülüş | varioTotal ≈ +4,0 m/s |
| Spawn termalinde ~25° yatışla daire (R ≈ 140 m, 60 s) | İrtifa kazancı ≥ 100 m (test 6; plato falloff sayesinde daire ortalaması merkezinkine yakındır) |
| Tam fren + nötr çubuk (brake = 1) | v ≈ 21,4 m/s, sink ≈ 1,76 m/s (γ ≈ −4,7°) |

Bu değerler bölüm 5'teki denklemlerden analitik olarak türetildi; kod bunlardan belirgin saparsa hata denklemlerdedir.

### Hesap adımları (her fizik alt adımı, bu sırayla)

Her adım önceki adımın güncellediği değerleri okur (açık Euler; dt ≤ 1/60 s olduğu için kararlıdır).
`mode` `flying` değilse hava adımları atlanır: `paused`/`crashed` hiçbir şeyi değiştirmez, `landed` yalnızca
yuvarlanmayı işler (aşağıda).

1. **Tutum (A):** girdiler önce [−1, 1]'e kırpılır. `pitchTarget = clamp(6° + input.pitch · 22°, −16°, +25°)`,
   `rollTarget = input.roll · 50°`. Hız sınırlı yaklaşım:
   `pitchDeg += clamp(pitchTarget − pitchDeg, −45°/s·dt, +45°/s·dt)`; roll için aynısı 90°/s ile.
   Sonra durum sınırları uygulanır: pitch ∈ [−35°, +25°], roll ∈ [−70°, +70°].
   Nötr çubukta hedef trim açısıdır (+6°): planör eller serbest en iyi süzülüşe yakın uçar.
2. **Hücum açısı ve stall (B):** `aoa = clamp(pitchDeg − gammaDeg, −12°, +25°)`; `aoaDeg` alanına yazılır.
   `stalled = nextStalled(stalled, aoa, v)`: giriş `aoa > 15° veya v < 17.8`, çıkış `aoa ≤ 12° ve v ≥ 19.5`.
   Girişte ilk alt adımda bayrak `true` olur ve burun düşürme aynı alt adımda adım sıralaması hiç değişmeden uygulanır:
   bu adımda `pitchDeg −= 25°/s·dt` ve kanat düşmesi `rollDeg += (rollDeg ≥ 0 ? +1 : −1) · 12°/s·dt`
   uygulanır (rastgelelik yok; testler deterministik), ardından durum sınırları bir kez daha kırpılır.
   Stall çıktıktan sonra düşürme etkisi de kesilir.
3. **Kuvvetler (C):** `ClNom = clamp(0.09 · aoa, −0.8, 1.4)`; kaldırma katsayısı `Cl = stalled ? 0.5·ClNom : ClNom`.
   Sürükleme nominal (stall öncesi) `ClNom`'dan hesaplanır — yarı Cl ile hesaplanan sürükleme test 2 eşiğini ıskalar (24,54 m/s, eşik 24,5).
   `q = 0.5 · ρ · v²`, `L = q·S·Cl`, `D = q·S·(Cd0 + k·ClNom² + speedbrakeCd·brake)`; hava freni girdisi [0, 1] (alan yoksa 0),
   `speedbrake` bayrağı (`brake > 0.5`) bu adımda yazılır; fren terimi Cl'i etkilemez.
   Yer etkisi bu adımın içinde bir çarpandır (sıra değişmez): kuvvetlerden önce `AGL = y − terrainAt(x, z).y`
   (tek çağrı) ile `kEff = k·(groundEffectDragMin + (1 − groundEffectDragMin)·clamp01(AGL/groundEffectHeightM))`
   hesaplanır ve `D`'de `k` yerine `kEff` kullanılır (AGL = 0'da çarpan 0.45, ≥ 12 m'de 1); `Cl` ve kaldırma etkilenmez.
4. **Uçuş yolu açısı (D):** `γ += (L·cos(roll) − m·g·cos γ) / (m · max(v, 5)) · dt` (radyan); γ ∈ [−70°, +45°] kırpılır.
   Yatışta kaldırmanın dikey bileşeni azaldığı için dönüşte batma kendiliğinden artar; ayrı terim yoktur.
5. **Hız (E):** `v += (−D/m − g·sin γ) · dt`; v ∈ [0, 75] m/s kırpılır; kırpmadan hemen sonra `overspeedLevel = nextOverspeedLevel(overspeedLevel, v)` güncellenir (histerezisli kademe; landed yuvarlanmasında da hız sönümü sonrası aynı şekilde güncellenir).
6. **Yön (F):** `ψ += (L·sin(roll) / (m · max(v,5) · max(cos γ, 0.3)) + input.yaw · 6°/s) · dt`; [0, 360)'a sarılır.
   Dümen yalnızca küçük katkıdır; ana dönüş yatıştan gelir.
7. **Dikey hız ve termal (G):** `varioAero = v·sin γ`; `thermalLift = thermalLiftAt(pos, env)` (bölüm 6);
   `varioTotal = varioAero + thermalLift`. Termal hava kütlesini yükselttiği için konuma eklenir; α ve v'ye
   etkisi MVP'de yoktur (bilinçli basitleştirme).
8. **Konum (H):** `vh = v·cos γ`; `x += sin(ψ)·vh·dt`; `z += −cos(ψ)·vh·dt`; `y += varioTotal·dt`.
   Sonra sınır kırpma: `x, z ∈ [−30000, 30000]` (`CONFIG.worldLimitM`).
9. **İstatistik (I):** `flightTimeS += dt`; `distanceM += vh·dt`; `maxAltM = max(maxAltM, y)`.
10. **Zemin (J):** `ground = env.terrainAt(x, z)`; `groundY = ground.y` yazılır; `y ≤ ground.y + 0.6` ise `classifyTouchdown` çalışır, sonuç aşağıda.

### Zemin teması, iniş yuvarlanması, çarpma

`env.terrainAt(x, z)` → `{ y, slopeDeg }` (bölüm 6). Temas: `y ≤ ground.y + 0.6` (iniş takımı payı, sabit `CONFIG.contactOffset = 0.6`).
Temas anında, o alt adımdaki değerlere göre tek karar fonksiyonu (`classifyTouchdown`):

| Öncelik | Koşul | Sonuç |
|---|---|---|
| — | Dördü de sağlanıyor: eğim ≤ 15°, \|roll\| ≤ 12°, pitch ≥ −8°, varioTotal ≥ −2.0 m/s | `landed` (yumuşak iniş) |
| 1 | eğim > 15° | `crashed`: "Eğimli zemine iniş" |
| 2 | \|roll\| > 12° | `crashed`: "Yatışla temas" |
| 3 | pitch < −8° | `crashed`: "Burunla temas" |
| 4 | varioTotal ≤ −3.0 m/s | `crashed`: "Çok sert iniş" |
| 5 | kalan: −3.0 < varioTotal < −2.0 m/s | `crashed`: "Sert iniş" |

Öncelik sırası, birden çok koşul aynı anda ihlal edilirse hangi metnin yazılacağını belirler;
`crashReason` durumda saklanır, HUD yalnızca okur. Temas alt adımında konum zemine oturtulur (`y = ground.y + 0.6`).

- **İniş yuvarlanması** (`landed`): sonraki alt adımlarda hava kuvvetleri hesaplanmaz. `v *= exp(−dt/τ)`
  (v < 0.1 → 0); τ, pitch girdisi ≥ 0.5 ise `rolloutBrakeTauS` (0.25 s), değilse 0.7 s (S/↓ çekmek fren).
  Yönlendirme: `heading += (roll·rolloutSteerDegS + yaw·rolloutYawDegS)·clamp01(v/15)·dt`, [0, 360)'a sarılır;
  konum heading yönünde ilerler (`vh = v`), `y = terrainAt(x, z).y + 0.6`, pitch/roll 30°/s ile 0'a döner
  (girdiler pitch/roll sıfırlamayı etkilemez). Her yuvarlanma alt adımında `varioAero` ve `varioTotal` 0'a yumuşatılır,
  `thermalLift` 0 yazılır. İstatistikler temas anında donar. Yuvarlanma zemindeki eğimi takip etmez
  (görsel olarak düz kalır); en fazla ~25 m sürer, sınır kırpma yine uygulanır. HUD'da `landed`/`crashed` sonrası
  STALL, TERMAL ve süzülüş oranı gizlenir; yumuşatılmış vario 0'a söner.
- **Çarpma** (`crashed`): yalnızca `crashReason` yazılır; konum, hız ve tüm alanlar donar; `R` gerekir.
  Çarpma alt adımında `varioAero`/`varioTotal` o anki değeriyle donar (mevcut davranış); HUD `crashed`'de
  bu değerleri göstermez, yalnızca sebep ve istatistikleri gösterir.
- **Mod geçişleri:** `paused` yalnızca `flying`'den girilir; `landed`/`crashed` sırasında `P` yoksayılır;
  `R` hangi modda olunursa olsun `flying` başlangıç durumuna döner.

### Dünya sınırı

Oynanabilir alan |x|, |z| ≤ 30000 m (`CONFIG.worldLimitM = 30000`). Konum her adımda bu aralıkta kırpılır
(kayma gibi davranır ve heading'i değiştirmez); |x| > 27000 veya |z| > 27000 (`CONFIG.worldWarnLimitM = 27000`)
ise durum alanlarına `outOfBounds = true` yazılır, HUD "BÖLGE SINIRI — geri dön" gösterir. DEM kapsama dışı
noktalarda `terrainAt` analitik yedek yüksekliği döner (bölüm 6). Sonsuz dünya yoktur; bu MVP tavanıdır.

### Başlangıç koşulu (deterministik)

| Alan | Değer |
|---|---|
| Konum | (0, `terrainAt(0,0).y + 1200`, 0) — yani 1200 m AGL |
| heading / pitch / roll | 0° (kuzey) / +6° (= trim, çubuk nötr) / 0° |
| gamma | −2° (α = 8°) — dengeye yakın başlar; pitch trim ile aynı olduğu için eller serbest düz süzülüşe oturur |
| velocity | 25 m/s |
| İstatistikler | 0; `maxAltM` başlangıç irtifası |
| mode | `flying`, `crashReason: null`, `stalled: false`, `outOfBounds: false`, `aoaDeg: 8`, `varioAero: −0.87`, `thermalLift: 0`, `groundY: terrainAt(0,0).y` |

Reset (`R`) `createInitialState(env)` durumunu birebir kurar, modu `flying` yapar, kamerayı anında konumlandırır
(kaydırma yok; bakış ofseti ve mesafe varsayılan değere döner), HUD yumuşatma tamponlarını sıfırlar.
Basılı tuşlar canlı kalır (takılı tuşlar zaten `blur`/`visibilitychange` ile temizlenir). İki reset arası durum
bit-bit aynı olmalıdır (test 10).

## 6. Dünya: arazi, termaller, gökyüzü

### Bölge ve koordinat sistemi

- Bölge: lon 39.34..40.14, lat 40.74..41.26 (yaklaşık 67×58 km). Origin (0,0) = lon 39.7225,
  lat 41.0050 (Trabzon merkez). Yerel metre dönüşümü: `x = (lon - lon0) * metersPerDegLon`,
  `z = -(lat - lat0) * metersPerDegLat` (katsayı değerleri `meta.json`'dan okunur; kuzey −z'dir).
- Oynanabilir alan sınırı |x|, |z| ≤ 30000 m (`CONFIG.worldLimitM`, bölüm 5); DEM kapsama alanı
  bunun kuzey/güney kenarlarında hafifçe gerisinde kalır (aşağıdaki bölge dışı yedek).

### DEM: tek kaynak ve `terrainAt`

- DEM ızgarası bake edilir: AWS terrarium (SRTM tabanlı) z12 tile'larından üretilmiş `int16`
  ızgara, 25 m aralık, `public/data/dem.bin` + `meta.json` (row-major, satır 0 kuzey), ~12 MB.
  Bake aracı `scripts/bake-trabzon.mjs`'dir (`npm run bake:data`, bölüm 3).
- `terrainAt(x, z)` DEM içinde aynı ızgaradan **bilinear** örnekler: yükseklik + sonlu farklarla
  (`±5 m`, aynı örnekleyiciyle) eğim `slopeDeg`. Fizik yalnızca bu arayüzü görür.
- **Bölge dışı yedek:** DEM ızgara dışı koordinatlarda (özellikle z sınırları ötesi ve köşeler)
  `terrainAt` analitik yedek yüksekliği döner (eski prosedürel fonksiyon). NaN yoktur; görsel
  chunk'lar DEM/sat kapsamasıyla sınırlıdır, fizik her yerde tanımlıdır.
- **Zemin tek kaynağı:** arazi chunk mesh'leri de aynı DEM ızgarasını örnekler; çarpışma zemini
  ile görünen zemin aynı yüzeydir. LOD morfu yoktur: her LOD seviyesi (aşağıda) aynı ızgaradan
  örnekler, segment farkı yalnızca çözünürlüktür. Skirt (chunk kenarlarında aşağı uzayan görsel
  etek) yalnızca LOD farkı çatlaklarını örten görsel kenar örtüsüdür; çarpışmaya dahil değildir,
  `terrainAt` skirt'i görmez.
- Spawn (0,0) Trabzon merkez kotudur: başlangıç `(0, terrainAt(0,0).y + 1200, 0)` (bölüm 5).

### Arazi chunk'ları ve uydu dokusu

- Uydu dokusu: Sentinel-2 cloudless (EOX WMTS) z14 slippy tile'lar, `public/sat/14/{x}/{y}.jpg`
  (~7,2 m/px; lisans ve attribution bölüm sonunda). Terrain chunk'ları = sat tile ayak izleri ve
  her chunk kendi tile dokusuyla çizilir. Ayrı deniz düzlemi ve prosedürel zemin dokusu yoktur;
  kıyı ve Karadeniz sat dokusunda gerçek haliyle görünür, köşe/biyom vertex boyaması yoktur.
- Streaming + LOD: chunk'lar mesafeye göre yüklenir; segment sayısı mesafeyle 128/48/24/12
  kademelerinde seçilir, her chunk skirt'lidir. 30 km ötesi çizilmez. Bütçe bölüm 9'dadır,
  streaming kontrolleri bölüm 11 manuel listesindedir.

### Binalar (OSM)

- Kaynak: OSM footprint'leri (Overpass), merkezden 14 km yarıçap. Veri 2 km chunk JSON'larıdır:
  `public/data/buildings/b_{cx}_{cz}.json` (footprint noktaları yerel metre + yükseklik tahmini;
  tahmin `building:levels` × 3,2 m, yoksa deterministik hash ile varsayılan kat). Toplam ~5 MB.
- Geometri chunk başına merged geometry'dir: duvarlar cephe karosu dokusuyla (world-scale UV;
  pencere boyutu metre cinsinden sabittir), çatılar vertex renkli top yüzleridir.
  Prosedürel şehir, archetype'lar ve prosedürel havalimanı kaldırıldı; landmark'lar OSM/sat
  gerçekliğine bırakılır.
- Streaming: bina chunk'ları yalnızca merkezden 14 km içinde ve mesafeye göre yüklenir.
- **Bilinen tavan:** binalar görseldir, bina çarpışması yoktur — alçakta bina içinden geçme
  görseli kabul edilir; fizik yalnızca `terrainAt`'tedir (bölüm 11).

### Loading ve attribution

- Açılışta DEM + meta yüklenirken progress bar'lı loading overlay gösterilir; yükleme bitmeden
  uçuş başlamaz. Chunk streaming'i uçuş sırasında sürer (bölüm 11 manuel maddeleri).
- Kaynak/attribution metinleri loading ekranında ve `meta.json`'da yer alır; attribution zorunludur:
  Sentinel-2 cloudless (ESA ücretsiz kullanımı + EOX attribution; kaynak metni bake sırasında
  doğrulanıp `meta.json`'a girer), OSM verisi (© OpenStreetMap contributors, ODbL) ve DEM kaynağı
  (AWS terrarium / SRTM tabanlı; metin bake sırasında doğrulanır ve `meta.json`'a girer).
- Runtime yalnızca kendi statik dosyalarını çeker (`public/data` + `public/sat`); canlı dış tile
  servisine istek ve telemetri yoktur (bölüm 2 hedef 6).

### Termal kolonları

Veri `flightModel.ts` içindedir (fizik de görsel de aynı listeyi okur); toplam 6 kolon:

| Merkez (x, z) | yarıçap | maxLift | Not |
|---|---|---|---|
| (0, −700) | 240 m | 4.8 m/s | Spawn'ın 700 m kuzeyi; belirgin güçlü ilk termal öğreticisi |
| (−1400, −1200) | 180 m | 3.6 m/s | |
| (1500, −900) | 210 m | 4.3 m/s | |
| (−1800, 900) | 240 m | 5.0 m/s | |
| (1200, 1400) | 195 m | 3.8 m/s | |
| (300, −1900) | 165 m | 3.2 m/s | |

```
thermalLiftAt(pos, env):                       // her kolonun topAgl = 1800
  groundY = env.terrainAt(pos.x, pos.z).y
  agl = max(0, pos.y - groundY)
  toplam = 0
  for each t in env.thermals:
    d = hypot(pos.x - t.x, pos.z - t.z)
    falloff = exp(-(d / t.radius)^4)   // süper-gauss plato: d=0,5r'de %94, d=r'de %37 (CONFIG.thermalFalloffPower)
    ustZarf = clamp((t.topAgl - agl) / 400, 0, 1)   // 1400 m AGL'ye kadar tam, 1800 m'de sıfır
    altZarf = clamp(agl / 10, 0, 1)                  // yerden 10 m içinde söner (zeminde asılı kalmayı önler)
    toplam += t.maxLift * falloff * ustZarf * altZarf
  return min(toplam, 6)                              // üst üste binen kolonlar süper asansör yapmaz
```

Görsel: her kolon için açık silindir (`CylinderGeometry`, yarıçap = kolon yarıçapı; tabanı kolon yarıçapı içindeki
en düşük zemin kotunun 5 m altı, üstü merkez zemini + 1800 m; sıcak tonlu, opaklık 0.10, `depthWrite: false`, çift yüz,
`renderOrder` saydamların arkasında) + kolon kenar halkaları (tepede ve 600 m AGL'de `TorusGeometry`, opaklık 0.38)
+ tam kolon üstünde düzleştirilmiş beyaz kümülüs demeti (9 puff, termal tepesi bulut tabanı hissi, opaklık ~0.92)
+ kolon içinde spiral yükselen instanced puff dizisi (termal başına 14 puff, 22 s'lik döngüde 3 tur dönerken
tabandan tepeye tırmanır). Tüm işaret malzemeleri sisi kapatır (`fog: false`); böylece termal spawn'dan ve
2–3 km'den seçilir. Spiral animasyonu `world.ts` içindeki akümülatörle `syncGlider(dt)`'de tahsissiz güncellenir;
fiziğe zaman/rastgele girmez. Silindir verisi `THERMALS` listesinden okunur; veri tek kaynaktan gelir.

### Gökyüzü, ışık, gölge

- `scene.fog`: 6000–24000 m (6–24 km). Kamera `far = 40000` (sis 24 km'de bittiği ve chunk'lar 30 km
  ötesinde çizilmediği için yeterli); `near` her karede dinamik: `clamp(min(AGL×0.08, kamera mesafesi×0.2), 0.5, 100)`
  — sabit küçük near, uzak yüzeylerde deniz/arazi z-fighting'i (çapraz titreme bantları) yapıyordu.
- Arka plan MVP'de düz renk + sis; degrade gökyüzü kubbesi isteğe bağlı cilada (adım 10) — kubbe
  `syncGlider`'da planör konumunu izler (origin-merkezli kubbe 9 km yarıçapında kamerayı dışarıda bırakıyordu).
- HemisphereLight + tek DirectionalLight. **Gerçek zamanlı gölge haritası MVP'de yoktur** (karar: kapalı, opsiyonel değil).
- **Blob gölge (dahil):** planörün yere düşen koyu lekesi — yarıçap ve opaklık AGL ile ölçeklenir
  (250 m üstünde görünmez), zemine +0,4 m, `depthWrite: false`, `renderOrder` arazi üstünde termal silindirlerin altında.
  Eğimli zeminde düzlem `world.ts` içindeki DEM gradyanıyla hizalanır (`Env` arayüzüne ek alan eklenmez).
  İniş derinlik algısının ana yardımcısıdır.
- Prosedürel orman/şehir yerleşimi yoktur; bitki örtüsü ve yerleşim sat dokusunda gerçek haliyle görünür.

## 7. Planör modeli (prosedürel) ve yön işaretleri

Dış model dosyası yoktur. Model **burnu −Z'ye bakacak** şekilde kurulur (Three.js alışılageldik ileri yönü).
Dışarıdan gelen her parça bir pivot `Group` içindedir; yüzeyler menteşe yaklaşık merkezinden döner.

### Euler işaret tablosu (kritik)

Grup rotasyon sırası `YXZ` sabitlenir. Fizik açılarıyla dönüşüm:

| Eksen | Atama | Gerekçe |
|---|---|---|
| `rotation.y` | `−headingRad` | heading saat yönünde artar; Three'de +Y dönüşü (yukarıdan bakışta) ters yöndür. −Z burun +X'e (doğu) heading 90°'de döner |
| `rotation.x` | `+pitchRad` | −Z burun için +X dönüşü burnu yukarı kaldırır |
| `rotation.z` | `−rollRad` | +X sağ kanat; sağa yatışta sağ kanat aşağı inmeli, bu dönüş için işaret negatiftir |

Bu işaretler ters çıkarsa belirtiler ölçülebilir: `D` tuşu sağa yatış yerine sola yatış üretir.
Test 4/5 ve manuel "işaret kontrolü" bunu yakalar; tablo değişirse testler güncellenir.

### Parçalar

| Parça | Geometri | Not |
|---|---|---|
| Gövde | `LatheGeometry` profil (15 nokta, 20 segment, `rotateX(π/2)` ile eksen Z): burun z=-3,4, kokpit r~0,41, kuyruk z~+3,5; grup `scale.x=0,80` ile oval kesit (gen ~0,66 m / yük ~0,82 m), z>0,8'de smoothstep upsweep (+0,12 m) | Beyaz, metalikliği düşük |
| Kanopi | Yarım sfer kubbe (r=0,58, scale 0,58×0,50×1,60; boy ~1,86 m, yarı-genişlik ~0,34 m), merkez (0, +0,40 üstü, -1,60) ara grupta `rotation.x=-6°` (ön -Z aşağı, burun hattı), gövde üstünden ~0,2 m taşar; iki çerçeve halkası (±0,55 dz, yarıçap 0,58·0,58·factor, scaleY 0,50/0,58) + koyu başlık bloğu (genişlik 0,24) aynı grupta | Koyu yarı saydam |
| İç kanat | NACA airfoil loft (istasyonlar span 0→2,8 m): kiriş 0,98→0,80, kalınlık %13→11, leZ -0,45→-0,30; kök grubunda incidence +6° ve dihedral 3° | Firarda mini-loft flap, sabit ~8° droop |
| Dış kanat | x=side·2,8 m'deki flex pivotunun çocuğu; loft 2,8→7,62 m: kiriş 0,80→0,62 (4,6 m)→0,47 (6,2 m)→0,38 (7,5 m)→0,16 (7,62 m, leZ +0,16 yuvarlak uç), kalınlık %11→8, hilal leZ -0,30→+0,05, uçta washout -2° | Turuncu uç 6,6→7,62 m ayrı loft parça (yuvarlak uç istasyonu dahil); blended winglet (yükseklik 0,47 m, 12° dışa cant, kök filleti, turuncu uç şeridi, fin bandı aynen) |
| Kanatçıklar | Flap iç kanatta, aileron flex pivotunun çocuğu; ikisi de mini-loft (flap kiriş 0,30→0,26 %8, aileron 0,32→0,24 %7), firarları kanat firarıyla hizalı; flap/aileron/elevator/rudder gövdeden ayrı tonda (0xdfe3e6, aynı roughness/metalness) | Roll girdisiyle ters yönlü ±20° döner; kendi `rotation.x` deseni aynen |
| T-kuyruk | Fin düşey loft (yükseklik 1,25 m, kiriş 0,95→0,62, leZ geriye 0,30 m süpürme) + tabanında basık sfer fin filesi (r=0,35, scale 0,30×0,50×1,70, merkez +0,25 üstü/z=2,65, önü dorsal hatta gömülü) + tepede stabilizatör loft (span 2,3 m, kök 0,40→uç 0,24, %9), turuncu fin bandı, fin ön kenarında düşey TE probu (r=0,015, boy 0,3 m) | Elevator mini-loft pivot z=2,90 (firar 3,22 ile hizalı), rudder mini-loft pivot z=2,90 (firar ~3,26 ile hizalı); ikisi de ±20°, ayrı tonda |
| İniş takımı | Ana tekerlek: torus lastik Ø0,35 (r=0,13, tüp 0,045) + hub; üstünde kapak plakası (0,30×0,02×0,55); küçük kuyruk tekerleği (r=0,07, tüp 0,03) z~3,15 | Ana tekerlek alt kenarı tam -0,60 m (merkez y=-0,425); temas payının görsel karşılığı |
| Detay | Burun pitotu (ince silindir), kuyruk gövdesinde turuncu halka (torus r=0,185, z=2,1, scale.x 0,8; yarıçap + upsweep ofsetine oturur), inceltilmiş anten (0,025×0,20×0,12), küçültülmüş basık sfer kanat kökü kaportası (1,6×0,28×0,95) | Toplam planör ~3,8k üçgen (bkz. bölüm 9 hesabı) |

Kontrol yüzeyi açıları çubuk sapmasından sürülür (kare başına `lerp(x, y, 1 − exp(−dt/0.08))` ile yumuşatılır):
elevator `input.pitch · 20°`, kanatçıklar ters yönlü `∓input.roll · 20°`, dümen `input.yaw · 20°`.
Nötr çubukta yüzey sapması sıfırdır; kanat görsel hücum açısı, trim (+6°) ile uyumlu sabit bir eğimle kurulur.

**Kanat esnekliği (yalnızca görsel, `syncGlider`):** flex pivotları yük faktörüne göre yay-sönümle bükülür;
fiziğe etki etmez. `clNom = clamp(CONFIG.clPerAoaDeg·aoaDeg, CONFIG.clMin, CONFIG.clMax)`;
`cl = stalled ? clNom·CONFIG.stalledClFactor : clNom`; `n = 0,5·ρ·v²·S·cl/(m·g)` (sabitler `CONFIG`).
Hedef: `sym = clamp((n−1)·7, −8, 16) + clamp(thermalLift, 0, 6)·0,5`, `asym = smoothedRollRad·20`,
sağ hedef `sym − asym`, sol hedef `sym + asym`; `mode ≠ 'flying'` ise hedefler −2° (yerde droop, asimetri 0).
Yay: yarı örtük Euler, `ω = 2π·1,1`, `ζ = 0,18`; `dt` sonlu/pozitif değilse 0, `dt ≤ 0,05` kırpılır;
bükülme açısı [−10°, +18°] kırpılır. Atama sağda `deg(flexRight + 3°)`, solda `−deg(flexLeft + 3°)` (taban dış dihedral +3°; yay hedefleri aynı, toplam uç dihedral ~6,5°);
kanatçık pivotları flex'in çocuğudur, kendi `rotation.x` atamaları aynen kalır.

**Çarpışma kırılması (yalnızca görsel, `syncGlider`):** `flying→crashed` geçişinde tek kez tetiklenir; kopma kararı
`flightModel.ts` içindeki `classifyTouchdown`'dadır, kırılma fiziği değiştirmez. Kırılabilir parçalar `buildGlider` dönüşündeki
`breakParts` listesidir (gövde grubu, kanopi ara grubu, iç kanat grupları L/R, flex pivotları L/R — dış kanat+winglet+aileron
alt ağaçlarıyla —, fin, stabilizatör, elevator/rudder pivotları, tekerlek grubu, kuyruk halkası, kök kaportası); her parçanın
`radius` alanı build-time bir kez `Box3` küresinden ölçülür (iç kanatlarda flex eklenmeden önce), zemin teması yerleşiminde
`groundLift` kullanılır (kanat/fin/stab/elevator/rudder 0,15; kanopi 0,25; gövde 0,32; tekerlek 0,18; halka/kaporta 0,2),
`mass` saçılma faktörü ve `drag` sürükleme katsayısıdır. Şiddet `severity = clamp(0,5 + |varioTotal|·0,25 + velocity·0,008, 0,6, 1,8)`; temel hız
heading/gamma/velocity'den (0° kuzey, x=sin, z=−cos) kurulur. Parçalar önce flex pivotları, sonra kanat grupları sırasıyla
`scene.attach` ile sahneye taşınır; başlangıç hızı
`temelHız·forwardFactor + radyal·(2+5·severity)·(0,7+mass·0,8)·rng(0,6–1,0) + yukarı·(0,8+1,8·severity)·(0,7+mass·0,5)`;
burada `forwardFactor = clamp(1,05 − mass·0,45, 0,3, 0,95)` (ağır/küçük parçalar geride kalır), açısal hız tohumlu
`mulberry32(20261218)` ile rasgele eksenlidir. Entegrasyon her karede: yerçekimi, `exp(−drag·dt)` sönümü,
eksen etrafı küçük dönüş; zeminde sekiş (düşey ×−0,28, yatay ×0,55, açısal ×0,45) ve yavaşlayınca `settled`. Kırılmada merkezde
ve gövdenin ilk sekişinde 6 puff toz bulutu çıkar (çarpışmada 14 puff; 20 kapasiteli sprite havuzu, canvas radyal gradyan
doku, başlangıç ölçeği 2–4 m → ömür boyu 5–7 m, ömür 1,2–1,8 s, opaklık ilk %60 ~0,32 sonra 0'a iner). Kırılma aktifken grup/yüzey/flex atamaları atlanır, eski
grup ve blob gölge gizlenir. `flying`'e dönüşte eski parçalar sahneden kaldırılır, yeni `buildGlider()`
rig kurulur, flex yay durumu ve toz havuzu sıfırlanır. Çarpma sonuç kartı çarpışmadan 2,2 s sonra görünür (iniş kartı anında).

Ölçek: gerçek planör yaklaşık 15 m kanat açıklığı (yarı kanat 7,5 m), gövde burun-kuyruk ~6,9 m. Sahne birimleri metredir.

## 8. Kontroller, girdi kenar durumları ve HUD

### Kontroller

| Girdi | İşlev |
|---|---|
| `W` / `↑` | Burun aşağı |
| `S` / `↓` | Burun yukarı (gerçek stick çekme hissi) |
| `A` / `←` | Sola yatış |
| `D` / `→` | Sağa yatış |
| `Q` / `E` | İstikamet dümeni (sol/sağ) |
| `R` | Uçuşu sıfırla (her modda çalışır) |
| `P` | Duraklat / devam (yalnızca `flying` ↔ `paused`) |
| `C` | Kamera modu: takip ↔ serbest yörünge ↔ kokpit |
| `B` | Hava freni aç/kapa |
| `H` | Yardım overlay'i aç/kapat |
| `M` | Sesi aç/kapat — **yalnızca adım 10 (ses) uygulanırsa**; uygulanmazsa bu satır yardım metninden de silinir |
| `Enter` / `Boşluk` | Giriş menüsünde uçuşu başlat (menü açıkken diğer tüm tuşlar yoksayılır) |
| Fare sürükle | Takipte geçici bakış ofseti (bırakınca sönümlenir); serbest modda yörünge döndürme |
| Tekerlek | Kamera mesafesi: takipte 8–25 m, serbest modda 5–60 m; sayfa kaydırmaz |

Karar: pitch varsayılanı stick mantığındadır (çek = burun yukarı), nötr çubuk trim açısını (+6°) tutar.
Çevirme tek sabitle (`INVERT_PITCH`, `main.ts` girdi katmanında) yapılır; fizik işareti her zaman "+ = yukarı"dır.
İlk oyun testinde kafa karıştırırsa değer çevrilir ve yardım metni güncellenir.

### Girdi kenar durumları

- Tuş eşlemesi `event.code` ile yapılır (`KeyW`, `ArrowUp`...): fiziksel tuşa bakar; Türkçe Q/F veya AZERTY gibi
  düzen farklarında aynı konumdaki tuş aynı işi yapar. `event.key` kullanılmaz (harf eşlemesi düzen değişince kayar).
- `Ctrl`/`Meta`/`Alt` ile gelen kombinasyonlara karışılmaz (tarayıcı kısayolları korunur); yalnızca modifiersız tuşlar işlenir
  ve yalnızca oyunun kullandığı kodlar için `preventDefault` çağrılır (ok tuşları sayfayı kaydırmaz).
- `keydown` tekrarları (auto-repeat) yoksayılır; tuşlar bir `Set`'te tutulur.
- Kilitlenme güvenliği: pencere `blur` olunca ve sekme gizlenince tuş seti **tamamıyla** temizlenir; sürükleme
  `pointerup`/`pointercancel`/`lostpointercapture` ile biter (takılı kalan tuş veya hayalet sürükleme olmaz).
- Karşıt tuşlar (örn. `A`+`D`) toplamı sıfırlanır; girdiler [−1, 1]'e kırpılır. İki olay tek karede çelişkili sonuç üretmez.
- Sekme gizlenirse (`visibilitychange`) mod `flying` ise otomatik `paused` olur; `paused`/`landed`/`crashed` değişmez.
  Dönüşte `lastTime` sıfırlanır, kullanıcı `P` ile devam eder.
- Pointer Events kullanılır (`setPointerCapture`); canvas `touch-action: none`'dur. Sürükleme yalnızca canvas üzerinde başlar;
  overlay kartları `pointer-events: auto` olduğu için kart üzerindeki tıklama kamerayı oynatmaz.
- Tekerlek dinleyicisi `{ passive: false }` ile eklenir ve `preventDefault` edilir (sayfa kaymaz, tarayıcı yakınlaştırmaz).
  `deltaMode` satır/sayfa birimlerinden piksele normalize edilir; tek olayda mesafe değişimi en fazla 4 m'dir.
- Salt dokunmatik cihazda (`(pointer: coarse)` doğru ve `(any-pointer: fine)` yanlışsa) HUD'da "Bu simülatör klavye gerektirir"
  rozeti çıkar. Uçuş dokunmatik kontrolü yoktur; kamera sürükleme yine çalışır — rozet dürüst ve yeterlidir.

### HUD öğeleri (DOM, canvas üstü, `pointer-events: none`)

- **Hız** km/h (tam sayı): normal beyaz; <75 km/h kehribar ("yaklaşma için yavaş"), `stalled` bayrağı aktifken kırmızı.
- **İrtifa:** AGL metre büyük; altında MSL küçük.
- **Vario:** m/s, işaret oku (▲/▼) ile — yalnızca renge güvenilmez. Renk: >0 yeşilimsi, <0 kırmızımsı.
  Gösterilen değer HUD'a özel τ = 0.25 s ile yumuşatılmıştır (fizikteki `varioTotal` ham kalır); reset'te sıfırlanır.
  `landed`/`crashed` durumunda gösterilen değer 0'a söner ve hız/irtifa/varioda kırmızı uyarı renkleri uygulanmaz.
  `thermalLift > 0.3 m/s` iken "TERMAL" etiketi çıkar.
- **Süzülüş oranı:** yalnızca `thermalLift < 0.3 m/s` ve `varioAero < −0.1 m/s` iken gösterilir; değer `vh / |varioAero|`,
  tam sayı + ":1" (99 üstü "99+:1"). Termal hariç gerçek süzülüşü öğretir.
- **Pusula:** derece + 8 yön harfi (K, KD, D, GD, G, GB, B, KB; `index = floor(((heading+22.5) mod 360)/45)`).
- **En yakın termal göstergesi:** pusulanın altında küçük chip; ok `↑` nispi kerterizle döner
  (`termale kerteriz − heading`, CSS `rotate`), yanında mesafe (m / km). En yakın termalin yarıçapı içindeyken
  ve `thermalLift > 0,3 m/s` ise mesafe yerine "Termalde +X,X m/s" yazar. Yalnızca `flying` modunda görünür;
  ekran merkezi boş kalır. HUD yalnızca gösterir, fizik kararı vermez (veri `THERMALS`'ten okunur).
- **Meydan yaklaşma chip'i:** termal chip'inin altında; merkeze (0, 0) yatay mesafe + enerji durumu
  (YÜKSEK / TAM / ALÇAK) gösterir. Yalnızca `flying` modunda görünür; HUD kararı fizikte değildir.
  Erişim `reach = AGL × (vh / |varioAero|)`; oran `reach / mesafe`: > 1,25 YÜKSEK, < 0,8 ALÇAK, arası TAM.
- **Uyarılar:** stall'da kırmızı "STALL" (yanıp sönme `prefers-reduced-motion` altında sabit),
  27000 m üstünde "BÖLGE SINIRI — geri dön" (`worldWarnLimitM`).
- **Kamera göstergesi:** mod geçişinde kısa süreli etiket ("Kamera: Takip" / "Kamera: Serbest") ve HUD köşesinde
  güncel modun küçük etiketi.
- **Alt köşe (küçük):** uçuş süresi (dk:sn), yatay mesafe (km), azami irtifa (MSL).
- **Overlay katmanları (z-öncelik):** ortadaki sonuç kartı (iniş/çarpma) > duraklatma kartı > sol kenardaki yarı saydam
  yardım kartı. Sonuç ve duraklatma kartları `pointer-events: auto`; diğer her şey tıklamayı canvas'a geçirir.
  Sonuç kartı ile duraklatma kartı aynı anda görünmez: duraklatma yalnızca `flying`'den girilir, `landed`/`crashed` sırasında
  `P` yoksayılır. Sonuç kartı: başlık (Yumuşak iniş / Çarpma + sebep), süre, mesafe, azami irtifa, "R ile tekrar uç".
- **Yardım kartı:** ilk açılışta açık gelir (kontroller keşfedilebilir); ilk uçuş girdisinde (`W/A/S/D`, oklar, `Q/E`)
  veya `H` ile kapanır, `H` her zaman açar/kapatır. Oyunu duraklatmaz. İçerik `hud.ts`'te tek sabittir ve kontrol
  tablosuyla aynı anda güncellenir.
- **Giriş menüsü:** yükleme bitince inline SVG planör logosu + "PLANÖR" başlığı + kısaltma satırı + "Uçuşa Başla"
  butonu + 3 kontrol ipucu çipi + (varsa) attribution satırı görünür (`hud.ts` `showMenu`/`hideMenu`, menü metinleri
  `TEXT` içindedir). Uçuş başlamaz: fizik adımları atlanır, HUD/ses güncellenmez, kamera serbest yörüngede yavaş
  attract turu yapar (mesafe 26 m, yükseklik açısı 0,16 rad). Buton tıklaması veya `Enter`/`Boşluk` başlatır
  (idempotent): menü geçişle kapanır, kamera takip moduna anında oturur, `paused` ise uçuş sürer.
- Rakamlar `font-variant-numeric: tabular-nums` ile sabit genişlikte yazılır (değer değişince HUD zıplamaz).
  Türkçe biçim: süre `dk:sn` (60 dk üstü `sa:dk:sn`), mesafe bir ondalıklı km (`5,4 km`), irtifa binlik noktalı tam sayı m
  (`1.250 m`), hız tam sayı km/h, vario işaretli tek ondalık virgüllü (`+2,5`, `−0,8`). Ondalık/binklik biçimi `Intl.NumberFormat('tr-TR')` ile üretilir.
- Görsel geri bildirim `hud.ts` içinde durum karşılaştırmasıyla yapılır: yalnızca değişen metin/renk DOM'a yazılır.
- Küçük ekran (<640 px): yazılar küçülür, ikincil satırlar gizlenir. Canvas her zaman tam ekran.

Yaklaşma rehberi yardım metninde yazar: hedef hız 80–90 km/h, sink < 1.5 m/s, kanatlar düz, iniş eğimi uygun düz zeminde.

## 9. Kamera ve performans bütçesi

- **Takip kamera (varsayılan):** planörün arkasında, 3 m üstünde; mesafe tekerlekle 8–25 m.
  Konum üstel yumuşatma ile izler (τ ≈ 0.15 s); yatışta ufuk seviyede kalır. Bakış hedefi planör konumu +
  yatay ileri yön × 12 m'dir (hedefin yüksekliği planörunkiyle aynıdır); burun açısı bakışı etkilemez.
  Sürükleyerek verilen bakış ofseti bırakılınca τ ≈ 0.4 s ile sıfıra döner. Reset'te kamera anında yerine oturur
  (bakış ofseti ve mesafe varsayılan). **Zemin kırpması:** hedef konum (lerp öncesi) ve sonuç konum her karede
  `terrainAt(x, z).y + 1.5` altına inemez; `terrainAt` DEM dışında analitik yedek döndürdüğü için
  kırpma bölge dışında da güvenlidir.
- **Serbest yörünge:** `C` ile geçişte küre koordinatları (azimut, yükseklik, mesafe) o anki kamera konumundan
  hesaplanır — mod geçişinde kamera sıçramaz. Yükseklik açısı [−10°, 80°], mesafe 5–60 m; aynı zemin kırpması uygulanır.
  Kütüphane yok, hesap `main.ts` içindedir.
- **Kokpit:** `C` döngüsü takip → serbest yörünge → kokpit → takip…; kokpite geçiş anidir. Kamera pilot baş
  konumundadır (glider-lokal `(0, 0.70, −1.15)`), tutumu planör tutumuyla aynı YXZ eşlemesini izler (§7);
  kanopi gizlidir, burun ve kanatlar görünür. Fare sürükleme bakışı oynatır, bırakılınca bakış τ ≈ 0.4 s ile
  öne döner; zemin +1.5 m kırpması kokpitte de geçerlidir.
- **Duraklatma ve sonuç durumlarında** kamera fareyle döndürülebilir (fizik donmuş, kamera serbest); overlay kartı
  üzerindeki sürükleme kamerayı oynatmaz.
- İnişte/çarpmada kamera son konumu yumuşakça izlemeyi sürdürür; overlay üstte belirir.
- Pencere boyutu değişince (`resize` ve `ResizeObserver`) kamera oranı ve renderer boyutu güncellenir; DPR kırpması
  her seferinde yeniden uygulanır.

| Kalem | Hedef |
|---|---|
| FPS | 60 (orta seviye laptop); hedef korunur — çözünürlük sat dokusu ve mesafe LOD'lu chunk geometrisinde üretilir |
| Arazi üçgeni | Chunk LOD'a bağlı (segment 128/48/24/12, skirt'li; 30 km ötesi çizilmez); **görünür tavan ~800k üçgen** |
| Planör (~3,8k üçgen) + termal silindirleri/halkaları + instanced puff'lar (kümülüs + spiral) | ≤ 9k üçgen |
| Binalar | OSM merged geometry chunk'ları (14 km içi; duvar cephe dokusu world-scale UV + vertex renkli çatılar); ~800k görünür tavanı içinde |
| Toplam üçgen | ≤ ~800k görünür (LOD tavanı; arazi + binalar + planör/termal ≤9k) |
| Draw call | < 400 toplam (arazi chunk'ları + bina chunk'ları + planör/termal) |
| Dekoratif bulutlar | sprite (her biri 2 üçgen, ~25 draw call; termal başına sprite yok, termali kümülüs + spiral işaretler) |
| Uydu dokusu | Sentinel-2 z14 (`public/sat/14/{x}/{y}.jpg`, ~7,2 m/px); chunk başına kendi tile dokusu |
| Statik veri boyutu | DEM ~12 MB + sat ~35 MB + bina chunk'ları ~5 MB ≈ 52 MB (`public/data` + `public/sat`) |
| Açılış | DEM + meta progress bar'lı loading overlay ile yüklenir; uçuş yükleme bitmeden başlamaz (bölüm 6) |
| Pixel ratio | ≤ 2 (`min(devicePixelRatio, 2)`), anti-aliasing açık |
| Gölge haritası / post-processing | Yok (blob gölge var) |
| Build yolu | `base: './'` — `dist/` herhangi bir alt dizinden sunulabilir |
| WebGL bağlamı yoksa | Canvas yerine tek cümlelik açıklama metni (beyaz ekran yok) |

Planör üçgen hesabı (yaklaşık, sayarak): gövde lathe 14 aralık × 20 segment × 2 = 560; airfoil loft halkası 17 nokta (LE tek + 7 üst + TE üst/alt ayrı + 7 alt) → istasyon aralığı başına 34 üçgen, iki uç kapağı 34 üçgen: iç kanat 2×(2 aralık+kapak)=204, dış kanat 2×136=272, turuncu uç 2×102=204, flap 2×68=136, aileron 2×68=136, winglet 2×68=136, fin 68, rudder 68, stabilizatör ve elevator (3 istasyon) 102'şer; sfer/torus/silindir/kutu detaylar (kanopi 342, çerçeveler 320, kök kaportası 168, fin filesi 168, tekerlekler, halkalar, kutular) ~1,8k. Toplam ~3,8k üçgen.

## 10. Ses (opsiyonel cila — adım 10; atlanırsa MVP yine tamdır)

- WebAudio: beyaz gürültü → bandpass filtre → gain, hava hızına göre (15 m/s altında sessiz, 60 m/s'de ~0.15).
- Vario bip'i: varioTotal > 0.5 m/s iken yükselme hızıyla orantılı bip. Stall uyarısı çıkarsa bip'in yerini alır (öncelik).
- İlk tuş/fare girdisinde `AudioContext` başlatılır/continue edilir; otomatik başlatma denenmez.
  `paused`/`landed`/`crashed` modunda rüzgâr gain'i ve vario bip'i susturulur; devam tuşu (`P`) veya tıklama bağlamı sürdürür. `M` her modda çalışır.
- `M` tuşu yalnızca bu adım uygulanırsa eklenir (bölüm 8 tablosuyla senkron).
- Ses dosyası, harici asset ve ses motoru kütüphanesi yoktur.

## 11. Test stratejisi

### Otomatik (Vitest, sadece `flightModel.ts`)

1. **Nötr çubuk dengesi (trim):** başlangıç durumundan, `input = {0,0,0}`, `dt=1/60`, 600 adım (10 s).
   Beklenti: varioTotal ∈ [−1.2, −0.4] m/s, hız ∈ [22, 28] m/s, L/D (= vh/|varioAero|) > 25, `stalled === false`.
   (Nötrde pitch 0°'ye düşseydi test kırmızı olurdu; trim davranışını kilitler.)
2. **Enerji:** `input.pitch=−1` ile 4 s içinde hız > 32 m/s; `input.pitch=+1` ile 2 s içinde `stalled === true` ve hız 25'ten düşer (v < 24.5).
3. **Stall ve kurtuluş:** durum elle kurulur (v=15 m/s, pitch=+20°, γ=0°, stall bayrağı `false`); 1 s içinde `stalled === true`; `input.pitch=+1` ile stall sürer;
   ardından `input.pitch=−1` ile 8 s içinde `stalled === false`, aoa < 12° ve v > 19.5 m/s.
   Histerezis ayrıca `nextStalled` üzerinden doğrudan test edilir: `true` iken aoa 13° ve v 19 m/s → hâlâ `true`;
   aoa 12° ve v 19.5 → `false`; `false` iken aoa 14.9° ve v 20 → `false`.
4. **Yön işareti:** `input.roll=0.6` (hedef +30°) ile heading zamanla artar (saat yönü, sağ dönüş); `input.roll=−0.6` ile azalır.
   50° yatış (`input.roll=1`) yerleşmiş durumda dönüş hızı ~21°/s ve batma, düz süzülüşünkinden (0,75 m/s) belirgin büyüktür (~1,6 m/s).
5. **Tutum işareti regresyonu:** `input.pitch=+1` → 10 adımda pitchDeg artar; `input.roll=+1` → rollDeg artar.
   (Bölüm 7'deki görsel işaretlerle birlikte manuel işaret kontrolünü besler.)
6. **Termal:** kolon merkezinde `thermalLiftAt` > yarıçap uzaklıktakinin 2 katı; yarıçapın yarısında merkezinkinin
   %85'inden büyük kalır (süper-gauss plato); merkezde varioTotal > 0; toplam katkı 6 m/s'yi geçmez;
   AGL 10 m altında söner; `topAgl` üstünde sıfırdır. Ayrıca spawn termali çevresinde R = 140 m dairede
   (~25° bank hedefli roll girdisiyle, merkezleme oynayarak) 60 s'lik deterministik simülasyon ≥ 100 m kazanır.
7. **Zemin geçişleri:** düz zeminde sink 1.0 m/s + düz kanat → `landed`; sink 1.8 → `landed`; sink 2.2 → `crashed` + "Sert iniş";
   sink 3.5 → "Çok sert iniş"; roll 20° → "Yatışla temas"; pitch −12° → "Burunla temas"; eğim 20° → "Eğimli zemine iniş".
   İki ihlal birlikteyken (örn. yatış + eğim) öncelik tablosuna göre tek sebep döner.
8. **İniş yuvarlanması:** `landed` sonrası hız söner (pitch ≥ 0.5 fren: τ = 0.25 s; değilse τ = 0.7 s), roll/yaw girdisi hıza bağlı olarak heading'i değiştirir, istatistikler artmaz, pitch/roll sıfıra döner, uçak zemin + 0.6 m'de kalır.
9. **Sınır:** durum `x=29990`, heading doğu ile kısa sürede `x === 30000` (`worldLimitM`) ve `outOfBounds === true`; heading batıya çevrilip batıya hareketin sürdüğü, devam adımlarıyla `x < 27000` (`worldWarnLimitM`) ve `outOfBounds === false` olduğu sınanır; aynı sınır z için de sınanır. (Test dosyası bu aralıklarla motor ajanıyla aynı değişiklikte güncellenir.)
10. **Deterministik reset:** tohumlu LCG ile üretilmiş 300 adımlık girdi dizisi sonrası reset, `createInitialState(env)` ile bit-bit aynıdır;
    aynı girdi dizisi iki ayrı taze durumda aynı sonucu verir.
11. **Duraklatma:** `paused` modunda `stepFlight` durumu hiç değiştirmez; `togglePause` yalnızca `flying` ↔ `paused` geçirir,
    `landed`/`crashed` sırasında durumu değiştirmez.
12. **NaN güvenliği:** v=0, γ=±70°, pitch ±35° uç koşullarında tüm alanlar sonlu sayı (kırpma bölenleri bu yüzden vardır).
13. **Hava freni ve overspeed:** tam burun aşağıda (`pitch=−1`, 4 s) `brake=1` hızı frensizden 3 m/s'den belirgin düşük;
    nötr çubukta 10 s sonunda frenli batış frensizden belirgin daha negatif. `brake` alanı olmayan girdi `brake:0` ile aynı hızı verir;
    `brake: NaN` frensiz gibi davranır. `nextOverspeedLevel` sınırları: 0→59 = 0, 0→60 = 1, 1→59 = 1 (histerezis), 1→55 = 0,
    1→70 = 2, 2→67 = 2, 2→65 = 1, 2→56 = 1, 2→55 = 0.

Çalışma notları: test ortamı (`env`) düz zemin stub'ıdır (`terrainAt = () => ({ y: 0, slopeDeg: 0 })`);
termal testleri gerçek `THERMALS` listesiyle yapılır; eğimli zemin testleri sabit eğim döndüren stub ile.
Testler `node` ortamında koşar (jsdom gerekmez), süreler adımla sabitlenir, gerçek zaman kullanılmaz.

### Manuel (tarayıcı kontrol listesi)

- Dev sunucuda açılış; konsol hatasız; ilk açılışta yardım kartı açık, ilk uçuş tuşunda kapanıyor; `H` aç/kapat yapıyor.
- **Giriş menüsü:** yükleme bitince logo + başlık + "Uçuşa Başla" görünür ve uçuş başlamaz (kamera yavaş attract
  turunda; `W/A/S/D` vb. tuşlar uçağı oynatmaz); buton tıklaması ve `Enter`/`Boşluk` ile uçuş başlar, menü kapanır,
  kamera takip moduna geçer, çift tetikleme (buton odağı + tuş) ikinci başlangıç yapmaz; ipucu çipleri ve attribution
  satırı okunur.
- Loading: açılışta DEM+meta yüklenirken progress bar'lı overlay görünür, yükleme bitmeden uçuş başlamaz; overlay'de attribution metinleri (Sentinel-2/EOX, OSM ODbL, DEM kaynağı) okunur.
- Attribution: loading ekranındaki ve `meta.json`'daki kaynak metinleri eksiksiz ve günceldir (bölüm 6).
- **Eller serbest:** hiçbir tuşa basmadan 10 s → hız ~90 km/h civarında kalır, batma ~0.75 m/s; planör dalışa girmiyor.
- **İşaret kontrolü:** `D` → sağa yatış + sağa dönüş; `S` → burun yukarı; `A`/`W` tersleri. Yüzeyler doğru yönde kıpırdar.
- **Hava freni:** `B` ile fren aç/kapa → hız düşer, batış artar, panel (hava freni) kalkar; hız 70 m/s üstünde "AŞIRI HIZ" banner'ı görünür.
- **Klavye düzeni:** Türkçe F düzeninde de `W/A/S/D` fiziksel konumları aynı işi yapıyor (sistem düzeni değiştirilerek denenir).
- Düz ve eğimi uygun zemine yumuşak iniş: yuvarlanma + istatistik overlay'i; sert iniş, çok sert iniş, yatışlı temas: doğru sebep metni.
- Çarpışma kırılması: dağa/yamaç zemine çarpışta planör parçalara ayrılıp saçılır, toz bulutu çıkar, parçalar sekip yere oturur;
  sonuç kartı ~2,2 s sonra görünür; `R` ile yeni uçuşta model bütün ve sapasağlam geri gelir.
- Spawn termalinde ((0, −700) kuzeyi) yükselme; vario oku/yeşili ve "TERMAL" etiketi; süzülüş oranı termalde gizlenir.
  Spawn'dan kümülüs + spiral kolon + silindir halkaları seçilir; HUD termal oku spawn termalini (kuzey, ~0,7 km) gösterir.
- Alçak geçişte kamera zemine girmez; blob gölge alçaldıkça büyüyüp koyulaşır.
- Kıyı transepti: spawn'dan kuzeye gidince gerçek sahil şeridi ve Karadeniz sat dokusunda seçilir; güneye gidildikçe DEM yükselir. `terrainAt` değerleri HUD irtifası ve DEM ile uyumludur; DEM dışında (kuzey/güney kenarlarında) analitik yedek devreye girer, NaN/boşluk oluşmaz.
- Tekerlek sayfayı kaydırmaz; sürükleme bırakılınca bakış merkeze döner; `C` ile kamera modu geçişinde sıçrama olmaz.
- **Kokpit:** `C` ile kokpite geçiş anidir; burun ve kanatlar görünür, kanopi yoktur. Kokpitte sürükle-bakış çalışır,
  bırakılınca bakış öne döner; kokpit → takip dönüşü yumuşaktır (sıçrama yok). Menüdeki attract kamerası kokpitten etkilenmez.
- **Kokpit alçak geçiş/flare:** kamera zemin +1.5 m altına inmez.
- **Kokpitte çarpışma:** kanopi, kokpitte gizlenmiş olsa da enkaz parçası olarak görünür.
- Alt+Tab / sekme değişimi: tuş takılı kalmaz, oyun duraklatılır; dönüşte sıçrama olmaz; `landed`/`crashed` sırasında `P` bir şey yapmaz.
- Pencere boyutu değişimi ve mobil görünümde "klavye gerektirir" rozeti (cihaz emülasyonu ile).
- 2 dakika kesintisiz uçuşta kare düşüşü yok (performans sekmesi kabaca).
- Gerçek Trabzon: sahil bulvarından alçak geçişte sat dokusunda yollar/çakılı alanlar keskin seçilir; doğu kıyısında havalimanı pisti, kuzeydoğuda liman ve Meydan çevresi sat/OSM gerçekliğiyle ayırt edilir.
- Streaming: uçarken arazi chunk'ları mesafeyle yüklenip boşaltılır (LOD geçişleri ve skirt çatlakları görünür kusur bırakmaz); 30 km ötesi arazi çizilmez, bina chunk'ları 14 km içinde belirir.
- Bina bilinen tavan: binalar görseldir, bina çarpışması yok — alçakta bina içinden geçme görseli kabul edilir; fizik `terrainAt`'tedir (DEM).
- Bina gerçekçilik: alçak geçişte OSM footprint'li binaların cepheleri/katları ve çatıları ayırt edilir; binalar yol kenarlarına dizili görünür (ızgara saçılımı yok).
- Bölge sınırı: 27000 m üstünde "BÖLGE SINIRI — geri dön" uyarısı; 30000 m'de konum kırpılır, DEM dışı uçuşta boşluk/NaN oluşmaz.

## 12. Uygulama adımları (sıra ve kabul ölçütleri)

| # | Adım | Süre | Kabul ölçütü |
|---|---|---|---|
| 1 | İskelet: Vite+TS(strict, `base: './'`), three + @types/three, `package-lock.json`, tam ekran canvas, `style.css` kabuğu, WebGL yoksa açıklama metni | 15 dk | `npm run dev` boş sahneyi açar; konsol temiz |
| 2 | `flightModel.ts`: durum, `CONFIG`, arayüz tipleri, bölüm 5 sırasıyla hesaplar (trim, histerezis, `classifyTouchdown`), `THERMALS`, stub zemin | 45 dk | Testler 1–6, 11, 12 geçer |
| 3 | `world.ts`: DEM yükleme + `terrainAt` (bilinear, bölge dışı analitik yedek), arazi chunk'ları (LOD+skirt, sat doku), OSM bina chunk'ları, planör modeli (bölüm 7 işaretleri), termal görselleri, blob gölge, ışık/sis | 60 dk | Arazi ve işaretleri doğru model; termal silindirleri görünür; `terrainAt(0,0)` spawn'ı besler |
| 4 | `main.ts`: ana döngü (alt adımlar), kamera (zemin kırpmalı, ofset sönümlü), `event.code` girdisi (blur/visibility/repeat/wheel), otomatik duraklatma | 35 dk | İşaret kontrolü manuel listede geçer; tekerlek sayfayı kaydırmaz; alçak geçişte kamera zemine girmez |
| 5 | Zemin/sınır geçişleri: iniş yuvarlanması, çarpma sebepleri (öncelik tablosu), reset | 25 dk | Testler 7–10 geçer; tüm sebep metinleri doğru çıkar |
| 6 | `hud.ts`: hız/irtifa/vario/süzülüş/pusula/uyarılar/istatistikler, sonuç ve duraklatma kartları | 40 dk | Kullanıcının seçtiği görsel dil (PRD.md karar tablosu); termalde vario + etiket; stall'da uyarı; sayılar fizikle tutarlı |
| 7 | Testleri tamamla (manuel liste), eksikleri kapat | 20 dk | Bölüm 11 listesi işaretli |
| 8 | Yardım kartı (ilk açılışta açık), küçük ekran düzeni, dokunmatik rozet | 15 dk | `H` çalışır; ilk girdide kapanır; kontroller yardım metniyle birebir aynı |
| 9 | `README.md` çalıştırma komutlarıyla, `npm run build` + `npm run preview` duman testi (yalnızca preview'da; dist alt yoldan açılır) | 10 dk | Testlerin tamamı ve preview'da 1 dakikalık kesintisiz uçuş |
| 10 | **Opsiyonel:** ses (bölüm 10), degrade gökyüzü | 30–60 dk | Atlanabilir; uygulanırsa `M` ve yardım senkron güncellenir |

Toplam MVP (adım 1–9): yaklaşık 4,5 saat. Adım 10 MVP tamlığını etkilemez.

Her adım bitince: `npm run build` + ilgili testler koşulur; hata varsa adım kapanmış sayılmaz.

## 13. Riskler ve azaltma

| Risk | Etki | Azaltma |
|---|---|---|
| Nötr çubukta planör dalışa girer, eller serbest hızlanır | Kontrol şaşkınlığı | Trim açısı (+6°) nötr pitch hedefidir; test 1 beklentisi ve manuel "eller serbest" maddesi davranışı kilitler |
| Türkçe Q/F veya AZERTY klavyede harf eşlemesi kayar | Kontrol kaybı | `event.code` ile fiziksel tuş eşlemesi; `event.key` kullanılmaz; manuel klavye düzeni maddesi |
| Stall bayrağı eşikte her karede açılıp kapanır | Titrek uyarı, dengesiz tutum | Histerezis (giriş 15°/17.8, çıkış 12°/19.5) + saf `nextStalled` fonksiyonu test 3'te doğrudan sınanır |
| Tekerlek sayfayı kaydırır / tarayıcı yakınlaştırır | Kontrol dışı sayfa hareketi | `wheel` dinleyicisi `{ passive: false }` + `preventDefault`, deltaMode normalizasyonu |
| Pitch yönü ("çek = yukarı") karıştırır | Öğrenme sürtünmesi | Tek sabit ile çevrilir; yardım metni yönü açık yazar; ilk testte karar |
| Fizik sabitleri "uçak gibi değil" hissettirir | Eğlence kaybı | Bölüm 11 test 1–3 sayısal hedef verir; sabitler `CONFIG` tablosundan tek yerden ayarlanır |
| Görsel zemin ile çarpışma zemini farklı çıkar | Planör zeminde yüzer/gömülür görünür | Tek kaynak DEM ızgarası: chunk mesh'leri ve `terrainAt` aynı örnekleyici (bilinear); LOD morfu yok, skirt yalnız görsel; 0.6 m iniş takımı payı; alt adım |
| Chunk LOD geçişinde çatlak / pop-in, streaming gecikmesi | Görsel kusur, geç beliren arazi/bina | Skirt'li chunk'lar, mesafe bantlarına göre segment seçimi (128/48/24/12); bütçe bölüm 9 (~800k görünür tavan, <400 draw call); manuel streaming maddesi |
| Stall ya çok affedici ya çok sert | İniş/termal kaderi | Test 3 aralığı sayısal; katsayılar tek satırdan ayarlanır |
| Termal, planörü zemine yakın asılı tutar | İniş imkânsızlaşır | Alt zarf: AGL < 10 m'de katkı söner (test 6) |
| Kamera zemine girer | Görüntü bozulur | Her karede zemin +1.5 m kırpma; manuel listede alçak geçiş |
| Takılı kalan tuşlar (blur) | Kontrol kaybı | Blur/visibility'de tuş seti temizlenir; otomatik duraklatma |
| Euler işaretleri ters çıkar | Kontroller ters hisseder | Bölüm 7 tablosu + test 4/5 + manuel işaret kontrolü |
| Sekme arka plana alınınca dt sıçraması | Fizik patlaması | 33 ms kırpma + alt adımlar + otomatik duraklatma (bölüm 4) |
| Hızlı dalışta zemin tünellemesi | Görsel/ mantık hatası | 1/60 alt adımla adım başına ≤ ~1.2 m düşey yol; ince sırtlarda kabul edilen MVP tavanı |
| Dünya sınırı ötesi boşluk hissi | Görsel kusur | DEM dışı analitik yedek yükseklik + 30000 m konum kırpma + 27000 m HUD uyarısı |
| Statik veri boyutu (~52 MB: DEM ~12 MB + sat ~35 MB + bina ~5 MB) ilk yüklemeyi yavaşlatır | Kötü ilk izlenim | Açılışta progress bar'lı loading overlay; bina chunk'ları uçuşta streaming ile yüklenir. Karar: GitHub Pages/browser boyut sınırlarına takılmadan ayrıntı önceliği |
| Lisans / attribution eksik kalır (Sentinel-2 EOX, OSM ODbL, DEM kaynağı) | Hukuki risk, dağıtım engeli | Kaynak metinleri bake sırasında doğrulanır, `meta.json`'a girer ve loading ekranında gösterilir; attribution'sız dağıtım yapılmaz |

## 14. Sonraki aşama (MVP sonrası, sırasız)

- Görev modu: hedef kapılara (gate) süreyle ulaşma, skor tablosu `localStorage`'da.
- Rüzgâr alanı ve yamaç kaldırma hattı (bölüm 6 termalinin yanına ikinci hava alanı).
- Ayar kaydırıcıları (termal gücü, yumuşaklık) — yalnızca gerçek ihtiyaç çıkarsa.
- Dokunmatik sanal joystick (mobil), Gamepad API girdisi.
- Bulut blokları: termal tepesi kümelerinin gerçek kümülüs hissine genişletilmesi.
- Hava freni (airbrake) girdisi ve sürükleme çarpanı.
- Uçuş kaydı/tekrar oynatma (durum dizisini `localStorage`'a yaz).
- İkinci biyom (deniz kıyısı).

Bu maddeler MVP'ye alınmaz; her biri ayrı plan adımıyla eklenir.

## 15. Repo kuralları

- Ana dal: `main`. Küçük işler tek commit ile: `feat:`, `fix:`, `docs:` önekleri.
- Her fizik değişikliği ilgili birim testiyle birlikte gelir; test kırmadan fizik sabiti değiştirilmez.
- `node_modules/`, `dist/` git'e girmez (`.gitignore`); `package-lock.json` commit edilir.
- Harici model/font/ses dosyası eklenmez; sistem fontu kullanılır. Tek istisna lisanslı bake verisidir: `public/data` + `public/sat` altındaki üretilmiş statik veri attribution ile repoda tutulur (bölüm 6).
- Kod tanımlayıcıları İngilizce, kullanıcıya görünen tüm metinler (HUD, overlay, hata açıklaması) Türkçe ve `hud.ts`/`main.ts` içinde tek yerde tutulur.
- Tohum (seed) ve termal konumları davranışsal konumları etkiler — değiştirilince manuel rota
  notları (spawn termali vb.) birlikte güncellenir.
- Ürün kapsamı, kullanıcı senaryoları ve sürüm kapısı `PRD.md`dedir; teknik nasıl bu plandadır.
  İkisi çelişirse önce `PRD.md`, sonra bu plan güncellenir.
- Bu repo ile çalışırken izlenecek kurallar `AGENTS.md` dosyasında tanımlıdır.
- Plan değişikliği gerekirse bu dosya güncellenir; kod ile plan çelişirse önce plan güncellenip sonra kod yazılır.

## 16. Komutlar (uygulama sonrası)

```bash
npm install      # bağımlılıklar (lockfile'dan)
npm run dev      # geliştirme sunucusu
npm test         # Vitest (uçuş modeli)
npm run build    # statik dağıtım çıktısı (dist/)
npm run preview  # build çıktısını yerelde sun (isteğe bağlı doğrulama)
npm run bake:data  # Trabzon verisini (DEM + sat + OSM binalar) public/ altına yeniden bake et
```
