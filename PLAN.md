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

İlk oynanabilir sürüm (MVP) tek vadide geçer: prosedürel arazi, birkaç termal kolonu, prosedürel
planör modeli, takip kamerası ve uçuş göstergeleri (HUD). Masaüstü klavyesi hedeflenir; mobil
yalnızca uyarı gösterir (bölüm 8).

## 2. Hedefler ve hedef dışı

### Hedefler

1. Tarayıcıda `npm run dev` ile açılabilen, dağıtımda statik dosya üreten uygulama.
2. Sezgisel kontroller: burun (pitch), kanat yatışı (roll), istikamet (yaw).
3. İnandırıcı süzülüş hissi: hız arttıkça alçalma hızı artar, yavaşlayınca stall olur, termalde tırmanılır.
   Eller serbest (nötr çubuk) planör en iyi süzülüşe yakın uçar; oyuncu yalnızca düzeltme yapar.
4. Yumuşak iniş ve çarpma ayrımı; uçuş istatistikleri (süre, yatay mesafe, azami irtifa MSL).
5. 60 FPS hedefi, orta seviye dizüstü donanımında.
6. Sunucu/telemetri yok; uygulama yalnızca kendi statik dosyalarını ister, oyun sırasında ağ isteği yapmaz ve veri göndermez.
7. Klavye düzeni fark etmeksizin (Türkçe Q/F, AZERTY) aynı fiziksel tuşlar aynı işi yapar.
8. Trabzon morfolojisini taklit eden prosedürel şehir (binalar, yollar, landmark'lar, tek 2048×2048 zemin dokusu) — gerçek uydu/harita verisi kullanılmadan (bölüm 6).

### Hedef dışı (MVP'de yok)

- Motorlu uçuş, pervane, yakıt.
- Çok oyunculu / ağ kodu.
- Gerçek CFD (hesaplamalı akışkanlar dinamiği), sertifikalı eğitim cihazı doğruluğu.
- Gerçek uydu/tile/harita verisi (Cesium/Google tiles, lisanslı harita verisi) ve gerçek Trabzon haritasının kopyalanması — Trabzon morfolojisi yalnızca prosedürel taklit edilir; dış asset ve ağ isteği yoktur (bölüm 6).
- Dış 3D model, doku, ses ve font dosyaları — her şey prosedürel üretilir (zemin dokusu runtime canvas'tır, bölüm 6), font sistem fontudur.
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
| Dağıtım | Statik dosyalar | Herhangi bir statik host; sunucu kodu yok |

Tarayıcı tabanı: güncel evergreen (Chrome/Firefox/Safari/Edge son iki ana sürüm), ES modülleri ve WebGL şarttır.
Three.js lisansı MIT'dir; bağımlılık dosyaları lisans açısından ek engel çıkarmaz.

### Reddedilen alternatifler

| Alternatif | Red nedeni |
|---|---|
| React / Next.js | Canvas tabanlı simülatörde kazanımı yok; state senkronu maliyeti var (kural: aynı karede fizik + render) |
| Babylon.js | Three.js ile aynı işi yapar, ekosistemi ve örnek sayısı daha az |
| Unity WebGL export | Çıktı ~10 MB+, açılış yavaş, build ağır; bu ölçekte gerek yok |
| Rapier / cannon-es | Sürtünmeli katı cisim simüle eder; aerodinamik kuvvet modeli yine elle yazılır, motor ölü ağırlık kalır |
| Cesium / gerçek arazi | Ağ verisi + lisans + performans maliyeti; prosedürel arazi MVP için yeter |
| Ses dosyaları | WebAudio ile prosedürel rüzgâr sesi yeterli ve lisanssız |

## 4. Mimari

Fizik, render'dan tamamen ayrıdır. `flightModel.ts` Three.js import etmez; saf TypeScript'tir.
Bağımlılık yönü tek taraflıdır: `world.ts` → `flightModel.ts` (tip ve sabitler), `main.ts` ikisini bağlar.
Arazi örnekleyicisi (`terrainAt`) `world.ts`'te üretilir ve `env` olarak fiziğe enjekte edilir.
`Input` ve `FlightState` tipleri `flightModel.ts`'te tanımlanır; `world.ts`/`hud.ts` okur, `main.ts` yazar.

```
index.html            Boş kabuk: #app canvas (aria-label) + HUD kökü; WebGL yoksa açıklama metni
src/
  main.ts             Boot, oyun döngüsü (RAF), kamera, girdi, resize, görünürlük/blur yönetimi
  flightModel.ts      Saf uçuş fiziği: durum, adım fonksiyonu, durum geçişleri, termal alanı, env arayüzü
  world.ts            Three.js sahnesi: yükseklik alanı + arazi mesh'i, planör modeli, ışık, sis,
                      termal görselleri, blob gölge, terrainAt örnekleyicisi
  hud.ts              DOM göstergeleri: hız, irtifa, vario, pusula, süzülüş oranı, uyarılar, overlay'ler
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
| İniş eşikleri | sink ≤ 2.0 m/s, \|roll\| ≤ 12°, pitch ≥ −8°, eğim ≤ 15° | Sink = −varioTotal |
| Dünya sınırı | \|x\|, \|z\| ≤ 3900 m | 3600 m üstünde HUD uyarısı |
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
   `q = 0.5 · ρ · v²`, `L = q·S·Cl`, `D = q·S·(Cd0 + k·ClNom²)`.
   Yer etkisi bu adımın içinde bir çarpandır (sıra değişmez): kuvvetlerden önce `AGL = y − terrainAt(x, z).y`
   (tek çağrı) ile `kEff = k·(groundEffectDragMin + (1 − groundEffectDragMin)·clamp01(AGL/groundEffectHeightM))`
   hesaplanır ve `D`'de `k` yerine `kEff` kullanılır (AGL = 0'da çarpan 0.45, ≥ 12 m'de 1); `Cl` ve kaldırma etkilenmez.
4. **Uçuş yolu açısı (D):** `γ += (L·cos(roll) − m·g·cos γ) / (m · max(v, 5)) · dt` (radyan); γ ∈ [−70°, +45°] kırpılır.
   Yatışta kaldırmanın dikey bileşeni azaldığı için dönüşte batma kendiliğinden artar; ayrı terim yoktur.
5. **Hız (E):** `v += (−D/m − g·sin γ) · dt`; v ∈ [0, 75] m/s kırpılır.
6. **Yön (F):** `ψ += (L·sin(roll) / (m · max(v,5) · max(cos γ, 0.3)) + input.yaw · 6°/s) · dt`; [0, 360)'a sarılır.
   Dümen yalnızca küçük katkıdır; ana dönüş yatıştan gelir.
7. **Dikey hız ve termal (G):** `varioAero = v·sin γ`; `thermalLift = thermalLiftAt(pos, env)` (bölüm 6);
   `varioTotal = varioAero + thermalLift`. Termal hava kütlesini yükselttiği için konuma eklenir; α ve v'ye
   etkisi MVP'de yoktur (bilinçli basitleştirme).
8. **Konum (H):** `vh = v·cos γ`; `x += sin(ψ)·vh·dt`; `z += −cos(ψ)·vh·dt`; `y += varioTotal·dt`.
   Sonra sınır kırpma: `x, z ∈ [−3900, 3900]`.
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

Oynanabilir alan |x|, |z| ≤ 3900 m. Konum her adımda bu aralıkta kırpılır (kayma gibi davranır ve heading'i değiştirmez);
|`x| > 3600` veya `|z| > 3600` ise durum alanlarına `outOfBounds = true` yazılır, HUD "BÖLGE SINIRI — geri dön" gösterir.
Sınırda arazi fonksiyonu yükselen kenar dağları ürettiği için (bölüm 6) görsel uçurum oluşmaz. Sonsuz dünya yoktur; bu MVP tavanıdır.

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

### Yükseklik alanı (tek kaynak)

- Izgara: 8 × 8 km, 256×256 segment → 257×257 köşe, `Float32Array` yükseklik alanı `world.ts`'te bir kez üretilir.
  Segment sayısı tek sabit (`GRID_N = 256` kalır; şehir dokusu/binaları bu ızgarayı ve `terrainAt` üçgen bölünmesini değiştirmez, fizik aynıdır); FPS gerekçesiyle 192'ye düşmek alanı, mesh'i ve örnekleyiciyi birlikte
  yeniden üretir (üçü de aynı sabitten türer), fizik eşikleri ve koordinatlar değişmez; his/zihinle daha kaba zemin ödünleşimi kabul edilir.
  Arazi mesh'i bu alanın köşelerinden kurulur. `terrainAt` aynı ızgarada mesh ile **aynı üçgen bölünmesini** kullanır:
  her hücre aynı köşegenden iki üçgene ayrılır, örnek noktanın üçgeni seçilip barycentric interpolasyon yapılır.
  Hücreyi üçgenlere bölen yardımcı işlev hem mesh kurulumunda hem `terrainAt`'te kullanılır; böylece görünen zemin ile
  çarpışma zemini birebir aynı yüzeydir (çift doğrusal örnekleme köşegen boyunca görsel zeminden sapardı).
- Gürültü ve yükseklik iskeleti (Trabzon/Pontic: kuzey = −Z = Karadeniz): tohumlu (seed `20261214`) değer
  gürültüsünden 4 oktav fBm (`valueNoiseAniso`: mevcut `valueNoise`'un x/z frekansları ayrılmış hâli),
  x'te sık / z'de seyrek hücre (frekanslar `[2,4,8,16] × [1,2,4,8]`) ve z'ye bağlı meander kayması
  (`mx = x + 280·sin(0,0009z+2) + 120·sin(0,0027z+0,5)`). Son oktav (16) ince detayı korur; fBm mevcut
  normalize toplamdır. Yükseklik: `u = clamp01((z+2800)/6300)`, `base = 5 + 1750u³`,
  `ridgeAmp = 60 + 550u²`, `h = base + (fBm−0,5)·ridgeAmp` — kuzeyde kıyı düzlüğü, güneye (z ~ +3000'de
  ~1500–2000 m sırtlar) yükselen relief. **Vadi oyması (~280 m):** ayrı K-G gürültüsü (fx 10 × fz 2,2,
  oktav 77, aynı meander ile) maske üretir; oyma `z = −2200..−1000`'de açılır, pre-oyma kot 1200 m
  üstünde baş duvarında söner, derinlik `base/350` ile ölçeklenir (tavan 280 m). **Deniz platosu:**
  `h = max(h,0)·smoothstep((z+3000)/700)` ile `z ≤ −3000`'de `h = 0`.
- **Kenar halkası:** yarıçap > 3000 m'de +650 m'ye kadar çıkar (sınır duvarı hissi, bölüm 5); güney ve
  yanlarda korunur, kuzeyde (denizde) `smoothstep((z+3400)/900)` çarpanıyla söner.
- **İniş ovası:** merkez (0,0) çevresinde yarıçap 150 m tam düz, 150–500 m arasında yumuşak geçiş.
  Düz değer, düzleştirme öncesi merkez yüksekliğidir. Ovanın köşe rengi açık kuru çimdir (iniş alanı görsel işareti).
- **İniş hedefi görseli:** düz ovanın üstünde +0,25 m'de yalnızca görsel hedef (`terrainAt` ve fizik değişmez, fizik görmez):
  iki beyaz halka (dış 130/148 m, iç 52/62 m), merkezde turuncu disk (r = 7 m) ve z = ±95 m'de iki eşik barı (26×0,15×3,5 m).
- `terrainAt(x, z)`: ızgara dışı koordinat en yakın kenar hücresine kırpılır (NaN yok); üçgen interpolasyonlu yükseklik +
  sonlu farklarla (`±5 m`, aynı örnekleyiciyle) eğim `slopeDeg`. Fizik yalnızca bu arayüzü görür.
- **Deniz:** ayrı `PlaneGeometry` (16×8 km, `rotateX(−π/2)`), merkez (0, 0,5, −7500): güney kenarı
  z = −3500'den kuzeye ufka uzanır; koyu yeşil-mavi (0x1d4e4a) `MeshStandardMaterial`, roughness 0,3.
  Denizde `terrainAt` platosu 0 döndürür; fizik değişmez (temas yine `y ≤ ground.y + 0,6`).
  Kıyı köpüğü şeridi: `heightAt`'in h = 0,5 m konturu boyunca (x −3900..3900, 100 m adım; her x'te
  z = −3000'den güneye ilk h > 0,5 noktası) ~35 m genişlikte, y = 0,55'te yarı saydam beyaz şerit;
  noktası olmayan x'te şerit kopar.
- Renk (köşe başına, sıra çimen→nemli orman yeşili→çay→kaya→kar→plaj→şehir zemini→ova): ana orman yeşili koyu
  (0x3a6b35) + hash çimen varyasyonu + nem alanı (`valueNoise(x,z,5,30)`) ile koyu/açık yeşil yamaları;
  çay: h < 320 m, eğim < 20°, kuzeye bakan yamaçta (`dhdz > 0`) 220 m parsel hash'iyle iki açık yeşil mozaik;
  kaya `ROCK_HEIGHT_M = 1500` / `ROCK_SLOPE_DEG = 38` (bantlarıyla), kar `SNOW_LINE_M = 1900` (bant 250);
  plaj: `z < −2400 && h < 2,5` kum rengi; şehir alanında vertex rengi açık gri-bej şehir zeminine çekilir; ovanın özel kuru-çim rengi sonda uygulanır. Doku dosyası yok.
- Mesh: köşe konumları yükseklik alanından yazılır (`PlaneGeometry` döndürülüp yüksekliği alanla doldurulur).
  UV: tek prosedürel 2048×2048 zemin dokusu 8×8 km alanı kaplar (3,9 m/px), tekrar yoktur; `CanvasTexture`
  `flipY=false`, `px=(x+4000)/8000*2048`, `py=(z+4000)/8000*2048` (`x` doğu, `z` güney). Doku runtime
  canvas'ta üretilir, dış dosya yoktur; tekrarlı detay dokusu bununla değişir. Doku çarpan katmanıdır:
  şehir dışında beyaza yakındır (vertex biyom renkleri görünür), şehir içinde blok dokusu, asfalt yollar,
  parklar ve pist boyanır. Kamera yakınında yoğunlaştırma (LOD) yoktur; çözünürlük hissi artan geometri/LOD
  yerine tek dokuda üretilir (bölüm 9).
- Orman: küme yerleşimi, ~180 merkez (nem > 0,45; 30 < h < 1600; eğim < 32°; ova r > 550, termal 1,3r,
  plaj/deniz ve çay parseli dışı; şehir çekirdeği bbox'ı dışı: `x -3300..3300`, `z -2400..750`, `h<200`),
  küme başına 8–18 ağaç (±180 m üçgen dağılım, her aday aynı maskeden geçer), ladin yüksekte / yapraklı
  alçakta (600 m üstü tamamen ladin), ölçek 1,2–2,0, tohumlu `mulberry32`. Parklar için istisna yapılmaz
  (basitleştirme); ağaç bütçesi binalara kayar, toplam bütçe bölüm 9'dadır.

### Şehir: Trabzon morfolojisi (prosedürel taklit)

- **Yerleşim:** kuzeyde Karadeniz; doğu-batı uzanan kıyı şeridi şehri (`z -2400..+750`, `x -3300..+3300`).
  Sahil bulvarı `z≈-2250`; Meydan çekirdeği `(0,-1400)` civarı; Maraş Caddesi GD diyagonal; Tanjant güney
  kuşak yolu; Değirmendere vadisi GB yolu; kuzey-güney bağlantıları ~700 m aralıkla. Zağnos/Değirmendere
  vadi yeşil hatları; eski şehir iki vadi arası üçgen plato + güneyde kale hissi.
- **Landmark ve özel alanlar:** liman kuzeydoğu daraltılmış (`x 600..1250`, `z -2550..-2250`; pist uzatması
  limanla çakışmasın diye batıya kaydırıldı); havalimanı doğu kıyısında doğu-batı, gerçek TZX oranına
  yaklaştırılmış pist 2000×60 m (`x 1400..3400`, merkez `z=-2520`, oran 33:1; gerçek 2640×45 m'nin
  bu dokudaki ölçeklendirilmiş karşılığı — 45 m dokuda işaretleri eritir, 60 m koridor okunabilir kalır) + omuzlar yan başına
  7,5 m + iki uçta 60 m SWY; yükseklik alanında tüm havalimanı kompleksi tek dikdörtgen 3 m kotlu
  düz plato + 500 m yumuşak geçiş (mesh ve `terrainAt` birlikte düzleşir); Şenol Güneş Stadyumu batı
  kıyısı `(-2350,-1950)`; Ayasofya batı `(-1150,-1850)`; Atatürk Köşkü GD tepesi `(1150,950)`;
  Boztepe güney tepesi seyir/çay bahçesi. İniş ovası merkezi `r<220` m plaza/park olarak açık kalır;
  spawn/iniş davranışı ve arazi düzleştirme yarıçapı değişmez.
- **Havalimanı işaretleme (ICAO Annex 14 / FAA, doku ölçeğine uyarlanmış):** pist asfaltı 2000×60 m +
  kenar çizgileri 3 m; merkez çizgisi stripe 36 m / boşluk 24 m / genişlik 3 m; eşik çizgileri iki uçta
  8 adet × 4 m genişlik + 4 m aralık, boy 45 m, eşiğe 6 m kala; aiming point barları 45×9 m, iç
  aralık 22 m, eşikten 300 m; TDZ barları 22,5×4 m, 150 m adımlarla 1-2-3 grupları; pist numaraları
  "11" (batı eşiği) / "29" (doğu eşiği) ~30 m yükseklikte canvas metni. Paralel taksiyolu C pist
  merkezinden 165 m güneyde (`z≈-2355`), genişlik 23 m, sarı merkez çizgisi; bağlantılar A/B/D/E
  90°, 23 m; apron taksiyolu güneyinde ~950×120 m açık beton, terminal apron güney kenarında.
  Taksi yolu/apron/pist dokuda boyanır, plato üstünde üçgen maliyeti sıfırdır.
- **Binalar (archetype seti):** tek kutu yerine üç gövde archetype'ı, her biri ayrı `InstancedMesh`
  (toplam 3 draw call): A1 azkatlı (1-3 kat, nominal footprint 12 m), A2 orta apartman (4-6 kat,
  nominal 18 m), A3 yüksek (7-10 kat, nominal 24 m, geri çekmeli üst kütle — iç içe iki kutu, ~24
  üçgen). Cephe canvas karosu runtime üretilir (1 aks × 1 kat, 3×3 m: koyu pencere + çerçeve + kat
  bandı gölgesi + balkon korkuluk çizgisi); archetype geometrisinde UV yan yüzlerde aks/kat sayısıyla
  bake edilir, instance ölçeği nominalden ±%25'i geçmez (pencere gerilmesi ≤%25). Üç karo tonu: açık
  sıva, bej sıva, gri beton; ton instanceColor ile çarpılır. Çatılar ayrı iki `InstancedMesh`:
  beşik prizma (6 üçgen, sırt footprint derinliği yönünde, +0,6 m saçak) ve düz çatı quad'ı (2 üçgen,
  gövde üstüne +0,12 m). Eğimli çatı oranı: A1 ~%70, A2 ~%25, A3 %0. Çatı renkleri instanceColor:
  kiremit tonları + antrasit + gri. Hedef ~2400 gövde (cap 3000), ~56k şehir üçgeni, şehir draw call'ı
  6 (3 gövde + 2 çatı + konteyner). Bina tabanı `heightAt`'e ~2,5 m gömülür. Konteynerler ayrı
  `InstancedMesh` olarak daraltılmış liman rect'ine girer.
- **Yerleşim (streetfront + dolgu):** binalar yoldan türetilir — her `ROAD_LINES` segmenti parsel
  cephesi boyunda (mahalleye göre 10-24 m) örneklenir; merkez = nokta ± normal × (yarı genişlik +
  kaldırım ~2 m + ön bahçe + derinlik/2), rotasyon = segment açısı; cephe adımı bina genişliği +
  boşluktur, doluluk kapısı bölge yoğunluğunun 2,2 katıdır (adım zaten boşluk içerir). Mevcut lot
  ızgarası (38 m) ikincil dolgu olarak kalır (olasılık bölge yoğunluğu × çekirdek düşüşü, yol
  koridoru dışı adaylar; ada içi ikinci sıra çakışma kapısıyla oluşur). Çakışma kapısı: uzamsal hash
  ile merkez uzaklığı `(max(w,d)·0,48 toplamı) + 2` altındaysa reddet.
  Vadi şeritleri (`VALLEY_LINES` ±60 m) bina dışı yeşil koridordur. Dışarıda bırakılır: deniz/plaj
  (kıyı çizgisi kuzeyi + `h<1`), eğim ≥14°, `h>200` m, havalimanı kompleksi rect'i +60 m pay, liman, stadyum, plaza
  `r<240` m, Ayasofya/Köşk açıklıkları. Mahalle lejyonu (`zoneAt`): çekirdek (Meydan r<700 m)
  4-7 kat, doluluk 0,95; kale platosu (x −700..700, z −300..650) 2-4 kat, 0,35; sahil bandı
  (sahil yolu güneyi ilk sıra) 5-9 kat; Çömlekçi (x 800..1600) 3-5 kat geniş blok; Sanayi/
  Değirmendere koridoru 2-6 kat geniş parsel; doğu KTÜ-Pelitli (x 1600..2600) 4-8 kat; Yomra
  (x>2600) sahilde 6-12 kat rezidans, iç kesim 3-5; batı (x<−1500) 3-6 kat, kırsalda 1-3; güney
  yamaç 2-5 kat. Kat × 3 m = yükseklik; archetype kata göre seçilir.
- **Zemin detay katmanı:** arazi malzemesine `onBeforeCompile` ile ikinci doku çarpımı — 256²
  tohumlu value-noise gren tile'ı (`MirroredRepeatWrapping`, ~44 m tile), `vMapUv * 180` ile
  örneklenir, 150→500 m mesafede soldurulur (`vViewPosition` uzunluğu). Üçgen/draw call değişmez,
  fragment başına +1 sample. Yol boyamasında kademe: kaldırım açık bandı (asfalt altına +8 m açık
  çizgi) → asfalt `#43454B` → merkez çizgisi. Bina tabanlarına instanced AO quad'ı (radyal sprite,
  footprint + gölge yönü kayması ≈ yükseklik × 0,2, eğim gradyanına hizalı, eğim ≥8°'de atlanır):
  2 üçgen/bina, +1 draw call.
- **Landmark'lar:** yerinde prosedürel basit geometri (≤~2k üçgen, ~10 draw call): Ayasofya (kutu + yarım
  küre kubbe + ince silindir minare), Atatürk Köşkü (beyaz kutu + çatı), stadyum (elips silindir gövde +
  yeşil saha kutusu), havalimanı terminali (apron güney kenarında uzun beyaz kutu), Boztepe küçük
  pavilyon/terası. Liman konteynerleri ayrı `InstancedMesh`'tedir.
- **Bilinen tavan:** şehir görseldir, bina çarpışması yok — alçakta bina içinden geçme görseli kabul
  edilir; fizik yalnızca `terrainAt`'tedir (bölüm 11). Cephe karosu ±%25 gerilir; L-taban ve çatı
  kalabalığı (baca/depo) ikinci aşamadır.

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

- `scene.fog`: 1800–6500 m. Kamera `near = 0.5`, `far = 15000`.
- Arka plan MVP'de düz renk + sis; degrade gökyüzü kubbesi isteğe bağlı cilada (adım 10).
- HemisphereLight + tek DirectionalLight. **Gerçek zamanlı gölge haritası MVP'de yoktur** (karar: kapalı, opsiyonel değil).
- **Blob gölge (dahil):** planörün yere düşen koyu lekesi — yarıçap ve opaklık AGL ile ölçeklenir
  (250 m üstünde görünmez), zemine +0.4 m, `depthWrite: false`, `renderOrder` arazi üstünde termal silindirlerin altında.
  Eğimli zeminde düzlem `world.ts` içindeki yükseklik alanı gradyanıyla hizalanır (`Env` arayüzüne ek alan eklenmez).
  İniş derinlik algısının ana yardımcısıdır.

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
| `C` | Kamera modu: takip ↔ serbest yörünge |
| `H` | Yardım overlay'i aç/kapat |
| `M` | Sesi aç/kapat — **yalnızca adım 10 (ses) uygulanırsa**; uygulanmazsa bu satır yardım metninden de silinir |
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
  3600 m üstünde "BÖLGE SINIRI — geri dön".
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
- Rakamlar `font-variant-numeric: tabular-nums` ile sabit genişlikte yazılır (değer değişince HUD zıplamaz).
  Türkçe biçim: süre `dk:sn` (60 dk üstü `sa:dk:sn`), mesafe bir ondalıklı km (`5,4 km`), irtifa binlik noktalı tam sayı m
  (`1.250 m`), hız tam sayı km/h, vario işaretli tek ondalık virgüllü (`+2,5`, `−0,8`). Ondalık/binklik biçimi `Intl.NumberFormat('tr-TR')` ile üretilir.
- Görsel geri bildirim `hud.ts` içinde durum karşılaştırmasıyla yapılır: yalnızca değişen metin/renk DOM'a yazılır.
- Küçük ekran (<640 px): yazılar küçülür, ikincil satırlar gizlenir. Canvas her zaman tam ekran.

Yaklaşma rehberi yardım metninde yazar: hedef hız 80–90 km/h, sink < 1.5 m/s, kanatlar düz, iniş ovada.

## 9. Kamera ve performans bütçesi

- **Takip kamera (varsayılan):** planörün arkasında, 3 m üstünde; mesafe tekerlekle 8–25 m.
  Konum üstel yumuşatma ile izler (τ ≈ 0.15 s); yatışta ufuk seviyede kalır. Bakış hedefi planör konumu +
  yatay ileri yön × 12 m'dir (hedefin yüksekliği planörunkiyle aynıdır); burun açısı bakışı etkilemez.
  Sürükleyerek verilen bakış ofseti bırakılınca τ ≈ 0.4 s ile sıfıra döner. Reset'te kamera anında yerine oturur
  (bakış ofseti ve mesafe varsayılan). **Zemin kırpması:** hedef konum (lerp öncesi) ve sonuç konum her karede
  `terrainAt(x, z).y + 1.5` altına inemez; `terrainAt` ızgara dışını kenara kırptığı için sınırda da güvenlidir.
- **Serbest yörünge:** `C` ile geçişte küre koordinatları (azimut, yükseklik, mesafe) o anki kamera konumundan
  hesaplanır — mod geçişinde kamera sıçramaz. Yükseklik açısı [−10°, 80°], mesafe 5–60 m; aynı zemin kırpması uygulanır.
  Kütüphane yok, hesap `main.ts` içindedir.
- **Duraklatma ve sonuç durumlarında** kamera fareyle döndürülebilir (fizik donmuş, kamera serbest); overlay kartı
  üzerindeki sürükleme kamerayı oynatmaz.
- İnişte/çarpmada kamera son konumu yumuşakça izlemeyi sürdürür; overlay üstte belirir.
- Pencere boyutu değişince (`resize` ve `ResizeObserver`) kamera oranı ve renderer boyutu güncellenir; DPR kırpması
  her seferinde yeniden uygulanır.

| Kalem | Hedef |
|---|---|
| FPS | 60 (orta seviye laptop) (ölçüldü: 60,1 fps preview build); hedef korunur — çözünürlük geometri yerine tek dokuda + instancing ile üretilir |
| Arazi üçgeni | ≤ 150k (256×256 = 131k) |
| Planör (~3,8k üçgen) + termal silindirleri/halkaları + instanced puff'lar (kümülüs + spiral) | ≤ 9k üçgen |
| Binalar | 3 gövde archetype'ı + 2 çatı `InstancedMesh`'i + konteyner + AO quad'ı, ~2400 bina (cap 3000), ~56k üçgen, 7 draw call (tohumlu `mulberry32`); cephe canvas karosu, UV bake |
| Ağaçlar | 3 draw call (gövde + ladin + yapraklı `InstancedMesh`), ~2300 ağaç, ~≤45k üçgen (azalır; açık silindir gövde 5 seg, açık koni ladin 6 seg, icosahedron yapraklı; ~180 küme, tohumlu yerleşim, ovada/termalde/eğimde/plajda/çayda ve şehir çekirdeği bbox'ında yok; bütçe binalara kayar) |
| Landmark'lar | ≤~2k üçgen, ~10 draw call (Ayasofya, Atatürk Köşkü, stadyum, havalimanı terminali, Boztepe pavilyonu) |
| Dekoratif bulutlar | sprite (her biri 2 üçgen, ~25 draw call; termal başına sprite yok, termali kümülüs + spiral işaretler) |
| Toplam üçgen | ≈ ≤235k (arazi 131k + şehir ~56k + ağaç ~≤45k + landmark ≤2k + planör/termal ≤9k) |
| Draw call artışı | ~+17 (şehir 7 + landmark'lar ~10) |
| Zemin dokusu | Tek 2048² (2048×2048) prosedürel canvas doku; 8 km alanı kaplar, 3,9 m/px, tekrar yok; + 256² tekrarlı detail gren tile'ı `onBeforeCompile` ile çarpılır (mesafe solmalı) |
| Pixel ratio | ≤ 2 (`min(devicePixelRatio, 2)`), anti-aliasing açık |
| Gölge haritası / post-processing | Yok (blob gölge var) |
| Arazi üretim süresi | < 500 ms (65k köşe × 4 oktav; açılışta tek seferlik) |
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
9. **Sınır:** durum `x=3890`, heading doğu ile 60 adımda `x === 3900` ve `outOfBounds === true`; heading batıya çevrilip 120 adımda batıya hareketin sürdüğü, devam adımlarıyla (toplam ~900 adımda) `x < 3600` ve `outOfBounds === false` olduğu sınanır (120 adım ≈ 50 m yol alır, 300 m gerileme için yetmez); aynı sınır z için de sınanır.
10. **Deterministik reset:** tohumlu LCG ile üretilmiş 300 adımlık girdi dizisi sonrası reset, `createInitialState(env)` ile bit-bit aynıdır;
    aynı girdi dizisi iki ayrı taze durumda aynı sonucu verir.
11. **Duraklatma:** `paused` modunda `stepFlight` durumu hiç değiştirmez; `togglePause` yalnızca `flying` ↔ `paused` geçirir,
    `landed`/`crashed` sırasında durumu değiştirmez.
12. **NaN güvenliği:** v=0, γ=±70°, pitch ±35° uç koşullarında tüm alanlar sonlu sayı (kırpma bölenleri bu yüzden vardır).

Çalışma notları: test ortamı (`env`) düz zemin stub'ıdır (`terrainAt = () => ({ y: 0, slopeDeg: 0 })`);
termal testleri gerçek `THERMALS` listesiyle yapılır; eğimli zemin testleri sabit eğim döndüren stub ile.
Testler `node` ortamında koşar (jsdom gerekmez), süreler adımla sabitlenir, gerçek zaman kullanılmaz.

### Manuel (tarayıcı kontrol listesi)

- Dev sunucuda açılış; konsol hatasız; ilk açılışta yardım kartı açık, ilk uçuş tuşunda kapanıyor; `H` aç/kapat yapıyor.
- **Eller serbest:** hiçbir tuşa basmadan 10 s → hız ~90 km/h civarında kalır, batma ~0.75 m/s; planör dalışa girmiyor.
- **İşaret kontrolü:** `D` → sağa yatış + sağa dönüş; `S` → burun yukarı; `A`/`W` tersleri. Yüzeyler doğru yönde kıpırdar.
- **Klavye düzeni:** Türkçe F düzeninde de `W/A/S/D` fiziksel konumları aynı işi yapıyor (sistem düzeni değiştirilerek denenir).
- Yumuşak iniş ovasında iniş: yuvarlanma + istatistik overlay'i; sert iniş, çok sert iniş, yatışlı temas: doğru sebep metni.
- Çarpışma kırılması: dağa/yamaç zemine çarpışta planör parçalara ayrılıp saçılır, toz bulutu çıkar, parçalar sekip yere oturur;
  sonuç kartı ~2,2 s sonra görünür; `R` ile yeni uçuşta model bütün ve sapasağlam geri gelir.
- Spawn termalinde ((0, −700) kuzeyi) yükselme; vario oku/yeşili ve "TERMAL" etiketi; süzülüş oranı termalde gizlenir.
  Spawn'dan kümülüs + spiral kolon + silindir halkaları seçilir; HUD termal oku spawn termalini (kuzey, ~0,7 km) gösterir.
- Alçak geçişte kamera zemine girmez; blob gölge alçaldıkça büyüyüp koyulaşır.
- Kıyı transepti: spawn'dan kuzeye gidince kıyı düzlüğü ve plaj, `z ≤ −3000`'de deniz platosu (`terrainAt` y = 0) ve deniz düzlemi görülür, kuzey kenarında yükselti duvarı yoktur; güney sırtlarında kaya (1500 m) ve kar (1900 m) kuşakları seçilir. `?debug=1` ile `__planor.terrainAt(x,z)` transept değerleri doğrulanır.
- Tekerlek sayfayı kaydırmaz; sürükleme bırakılınca bakış merkeze döner; `C` ile kamera modu geçişinde sıçrama olmaz.
- Alt+Tab / sekme değişimi: tuş takılı kalmaz, oyun duraklatılır; dönüşte sıçrama olmaz; `landed`/`crashed` sırasında `P` bir şey yapmaz.
- Pencere boyutu değişimi ve mobil görünümde "klavye gerektirir" rozeti (cihaz emülasyonu ile).
- 2 dakika kesintisiz uçuşta kare düşüşü yok (performans sekmesi kabaca).
- Şehir: sahil bulvarından alçak geçişte asfalt yol/bloklar keskin seçilir; doğu kıyısında havalimanı pisti, kuzeydoğuda liman ve batı kıyısında stadyum işaretleri ayırt edilir.
- Şehir: Meydan çekirdeği ve iniş ovası `r<220` m plaza/park açık kalır; spawn/iniş ovada değişmeden çalışır.
- Şehir bilinen tavan: şehir görseldir, bina çarpışması yok — alçakta bina içinden geçme görseli kabul edilir; fizik `terrainAt`'tedir.
- Şehir gerçekçilik: alçak geçişte cephe pencereleri/kat bantları seçilir, eğimli çatılı binalar siluette ayrılır, binalar yol kenarına dizili görünür (ıgara saçılımı yok); pist ince uzun şerit olarak okunur, merkez çizgisi/eşik işaretleri <300 m'de netleşir, taksiyolu + apron ayrılır.

## 12. Uygulama adımları (sıra ve kabul ölçütleri)

| # | Adım | Süre | Kabul ölçütü |
|---|---|---|---|
| 1 | İskelet: Vite+TS(strict, `base: './'`), three + @types/three, `package-lock.json`, tam ekran canvas, `style.css` kabuğu, WebGL yoksa açıklama metni | 15 dk | `npm run dev` boş sahneyi açar; konsol temiz |
| 2 | `flightModel.ts`: durum, `CONFIG`, arayüz tipleri, bölüm 5 sırasıyla hesaplar (trim, histerezis, `classifyTouchdown`), `THERMALS`, stub zemin | 45 dk | Testler 1–6, 11, 12 geçer |
| 3 | `world.ts`: yükseklik alanı + `terrainAt` (mesh ile aynı üçgen bölünmesi), arazi mesh/köşe renkleri, planör modeli (bölüm 7 işaretleri), termal görselleri, blob gölge, ışık/sis | 60 dk | Arazi ve işaretleri doğru model; termal silindirleri görünür; `terrainAt(0,0)` spawn'ı besler |
| 4 | `main.ts`: ana döngü (alt adımlar), kamera (zemin kırpmalı, ofset sönümlü), `event.code` girdisi (blur/visibility/repeat/wheel), otomatik duraklatma | 35 dk | İşaret kontrolü manuel listede geçer; tekerlek sayfayı kaydırmaz; alçak geçişte kamera zemine girmez |
| 5 | Zemin/sınır geçişleri: iniş yuvarlanması, çarpma sebepleri (öncelik tablosu), reset | 25 dk | Testler 7–10 geçer; tüm sebep metinleri doğru çıkar |
| 6 | `hud.ts`: hız/irtifa/vario/süzülüş/pusula/uyarılar/istatistikler, sonuç ve duraklatma kartları | 40 dk | Kullanıcının seçtiği görsel dil (PRD.md karar tablosu); termalde vario + etiket; stall'da uyarı; sayılar fizikle tutarlı |
| 7 | Testleri tamamla (manuel liste), eksikleri kapat | 20 dk | Bölüm 11 listesi işaretli |
| 8 | Yardım kartı (ilk açılışta açık), küçük ekran düzeni, dokunmatik rozet | 15 dk | `H` çalışır; ilk girdide kapanır; kontroller yardım metniyle birebir aynı |
| 9 | `README.md` çalıştırma komutlarıyla, `npm run build` + `npm run preview` duman testi (yalnızca preview'da; dist alt yoldan açılır) | 10 dk | Testlerin tamamı ve preview'da 1 dakikalık kesintisiz uçuş |
| 10 | **Opsiyonel:** ses (bölüm 10), degrade gökyüzü, prosedürel ağaçlar (`InstancedMesh`, ovada/termal merkezinde yok) | 30–60 dk | Atlanabilir; uygulanırsa `M` ve yardım senkron güncellenir |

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
| Görsel zemin ile çarpışma zemini farklı çıkar | Planör zeminde yüzer/gömülür görünür | Ortak ızgara + aynı üçgen bölünmesiyle barycentric örnekleme (tek yardımcı işlev); 0.6 m iniş takımı payı; alt adım |
| Arazi 256 segment yavaş açılır / FPS düşer | Kötü ilk izlenim | Bütçe bölüm 9; gerekirse 192 segmente düş (test/manuel rotaları etkilenmez) |
| Stall ya çok affedici ya çok sert | İniş/termal kaderi | Test 3 aralığı sayısal; katsayılar tek satırdan ayarlanır |
| Termal, planörü zemine yakın asılı tutar | İniş imkânsızlaşır | Alt zarf: AGL < 10 m'de katkı söner (test 6) |
| Kamera zemine girer | Görüntü bozulur | Her karede zemin +1.5 m kırpma; manuel listede alçak geçiş |
| Takılı kalan tuşlar (blur) | Kontrol kaybı | Blur/visibility'de tuş seti temizlenir; otomatik duraklatma |
| Euler işaretleri ters çıkar | Kontroller ters hisseder | Bölüm 7 tablosu + test 4/5 + manuel işaret kontrolü |
| Sekme arka plana alınınca dt sıçraması | Fizik patlaması | 33 ms kırpma + alt adımlar + otomatik duraklatma (bölüm 4) |
| Hızlı dalışta zemin tünellemesi | Görsel/ mantık hatası | 1/60 alt adımla adım başına ≤ ~1.2 m düşey yol; ince sırtlarda kabul edilen MVP tavanı |
| Dünya sınırı ötesi boşluk hissi | Görsel kusur | Kenar halkası dağları + 3900 m konum kırpma + HUD uyarısı |

## 14. Sonraki aşama (MVP sonrası, sırasız)

- Görev modu: hedef kapılara (gate) süreyle ulaşma, skor tablosu `localStorage`'da.
- Rüzgâr alanı ve yamaç kaldırma hattı (bölüm 6 termalinin yanına ikinci hava alanı).
- Ayar kaydırıcıları (termal gücü, yumuşaklık) — yalnızca gerçek ihtiyaç çıkarsa.
- Dokunmatik sanal joystick (mobil), Gamepad API girdisi.
- Bulut blokları: termal tepesi kümelerinin gerçek kümülüs hissine genişletilmesi.
- Hava freni (airbrake) girdisi ve sürükleme çarpanı.
- Uçuş kaydı/tekrar oynatma (durum dizisini `localStorage`'a yaz).
- İkinci biyom (deniz kıyısı), kokpit kamerası.

Bu maddeler MVP'ye alınmaz; her biri ayrı plan adımıyla eklenir.

## 15. Repo kuralları

- Ana dal: `main`. Küçük işler tek commit ile: `feat:`, `fix:`, `docs:` önekleri.
- Her fizik değişikliği ilgili birim testiyle birlikte gelir; test kırmadan fizik sabiti değiştirilmez.
- `node_modules/`, `dist/` git'e girmez (`.gitignore`); `package-lock.json` commit edilir.
- Harici asset/font/ses dosyası eklenmez; sistem fontu kullanılır.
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
```
