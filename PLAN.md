# Planör Simülatörü — Uygulama Planı

- **Durum:** Plan onaylandı ve gözden geçirildi (rev. 2), uygulama başlamadı
- **Tarih:** 2026-12-14
- **Repo:** `kaanyaren/planor` (private)
- **Hedef:** Tarayıcıda çalışan, kurulum gerektirmeyen, tek oyunculu 3D planör (süzülerek uçan yelken kanatlı uçak) simülatörü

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
4. Yumuşak iniş ve çarpma ayrımı; uçuş istatistikleri (süre, yatay mesafe, azami irtifa MSL).
5. 60 FPS hedefi, orta seviye dizüstü donanımında.
6. Ağ isteği, hesap ve telemetri yok; uygulama çevrimdışı çalışır, hiçbir veri göndermez.

### Hedef dışı (MVP'de yok)

- Motorlu uçuş, pervane, yakıt.
- Çok oyunculu / ağ kodu.
- Gerçek CFD (hesaplamalı akışkanlar dinamiği), sertifikalı eğitim cihazı doğruluğu.
- Gerçek uydu arazisi (Cesium/Google tiles), lisanslı harita verisi.
- Dış 3D model, doku, ses ve font dosyaları — her şey prosedürel üretilir, font sistem fontudur.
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
| 3D motor | **Three.js (WebGL)** | Tarayıcı standardı, su katılmamış WebGL kodundan çok daha hızlı geliştirme |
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

```
index.html            Boş kabuk: #app canvas + HUD kökü
src/
  main.ts             Boot, oyun döngüsü (RAF), kamera, girdi, resize, görünürlük/blur yönetimi
  flightModel.ts      Saf uçuş fiziği: durum, adım fonksiyonu, durum geçişleri, termal alanı, env arayüzü
  world.ts            Three.js sahnesi: yükseklik alanı + arazi mesh'i, planör modeli, ışık, sis,
                      termal görselleri, blob gölge, terrainAt örnekleyicisi
  hud.ts              DOM göstergeleri: hız, irtifa, vario, pusula, süzülüş oranı, uyarılar, overlay'ler
  style.css           HUD ve overlay stilleri (sistem fontu, harici font yok)
  flightModel.test.ts Vitest birim testleri
vite.config.ts
tsconfig.json
package.json          ("name": "planor" — ASCII, klasör adındaki ö kullanılmaz)
```

Dosya sayısı bilinçli olarak azdır. Yeni dosya, ancak mevcut dosya taşıma kapasitesini aştığında eklenir.
Paket adı repo adıyla aynı ASCII biçimi kullanır (`planor`).

### Veri akışı (her kare)

1. Klavye/pointer girdisi → `Input` nesnesi (pitch/roll/yaw, -1..1). İşaret çevirme (`INVERT_PITCH`) burada, fizikte değil.
2. `stepFlight(state, input, dt, env)` → yeni uçuş durumu, varsa durum geçişi (`landed`/`crashed`).
3. `world.ts` planör grubunun konum/rotasyonunu durumdan (bölüm 7 işaret tablosu) ve kontrol yüzeylerini yazar;
   kamera ve blob gölge durumu izler.
4. `hud.ts` göstergeleri günceller; durum değişiminde overlay gösterir. Metinler değiştiğinde yazılır (~10 Hz'e doğal olarak iner).

### Zaman adımı

- Render döngüsü `requestAnimationFrame`; `dt` 33 ms'de kırpılır. Sonuç: sekme geri planda kaldığında oyun
  gerçek zamana göre yavaşlar (slow-motion) ama fizik patlaması olmaz. Kabul edilen ödünleşim budur.
- Fizik, en fazla 1/60 s'lik alt adımlarla koşar (`ceil(dt / (1/60))` adım). 120 Hz ekranda fizik de 120 Hz olur;
  alt adım sınırı düşük FPS'de kararlılık ve zemin tünellemesi (alt bölüm 5) için vardır. Biriktirici (accumulator) yoktur.
- Duraklatmada (`mode: 'paused'`) fizik adımı atılmaz ve dönüşte `lastTime` sıfırlanır; sıçrama olmaz.
- Sekme `visibilitychange` ile gizlendiğinde uçuşta ise oyun otomatik duraklatılır (bölüm 8).

## 5. Uçuş modeli (detay)

Bu bölümdeki sıra ve formüller, uygulama kodundaki hesap sırasının kendisidir. Sabitler tek tablodan
(`flightModel.ts` üstündeki `CONFIG` nesnesi) okunur; kodun başka yerinde sihirli sayı kullanılmaz.

### Koordinat ve işaret kuralları

- Three.js Y-up düzlem: `x` doğu, `y` yukarı, `z` güney. Heading: 0° = kuzey (−z), saat yönünde artar (90° = doğu, +x).
- Yön birim vektörü yatayda: `dirX = sin(headingRad)`, `dirZ = -cos(headingRad)`.
- `pitchDeg` + burun yukarı, `rollDeg` + sağa yatış (sağ kanat aşağı). Girdi: `input.pitch = +1` burun yukarı (çekme),
  `input.roll = +1` sağa yatış, `input.yaw = +1` sağa sapma.
- Tüm açılar derece saklanır, trigonometride radyan'a çevrilir. Heading her adımda [0, 360)'a sarılır.

### Durum değişkenleri

```
pos:          { x, y, z }   metre (y = MSL irtifa; yerden yükseklik = y - groundY)
headingDeg:   0..360
velocity:     m/s          hava hızı büyüklüğü (uçuş yolu boyunca)
gammaDeg:     uçuş yolu açısı (tırmanış +); varioAero = velocity * sin(gamma)
pitchDeg:     burun tutumu
rollDeg:      yatış tutumu
aoaDeg:       son hesaplanan hücum açısı (test/HUD için saklanır)
stalled:      bool
varioAero:    m/s          termalsiz dikey hız
thermalLift:  m/s          o anki termal katkısı
varioTotal:   m/s          varioAero + thermalLift (görüntülenen ve konumda kullanılan)
flightTimeS, distanceM (yatay), maxAltM (MSL)   istatistikler; yalnızca 'flying' modunda artar
mode:         'flying' | 'paused' | 'landed' | 'crashed'
```

### Sabitler ve türetilmiş hedefler

| Sabit | Değer | Not |
|---|---|---|
| Kütle m | 500 kg | Pilot dahil; ağırlık m·g ≈ 4905 N |
| Kanat alanı S | 18 m² | |
| Hava yoğunluğu ρ | 1.225 kg/m³ | İrtifa düzeltmesi yok (MVP) |
| Cd0 | 0.011 | Sıfır kaldırma sürüklemesi |
| k | 0.02 | İndüklenmiş sürükleme: Cd += k·Cl² |
| Cl eğimi | α başına 0.09 | Cl = clamp(0.09·α, −0.8, 1.4) |
| Stall açısı | α > 15° | Altında Cl ×0.5 ve burun düşürme (aşağıda) |
| En iyi süzülüş | ~90 km/h (25 m/s) | Hedef L/D > 25, beklenen batma ~0.7 m/s |
| Stall hızı (türetilmiş) | ~64 km/h (17.8 m/s) | v = √(2mg / (ρ·S·Clmax)); UI'da 18 m/s altı "stall bölgesi" sayılır |
| Hız sınırı | 75 m/s (270 km/h) | Üstünde kırpılır; normal dalışlarda sürükleme dengeyi çok altında kurar |

Denge kontrolü (25 m/s, düz süzülüş): L ≈ mg için Cl ≈ 0.71 (α ≈ 8°), D ≈ 146 N,
sin γ ≈ −D/mg → vario ≈ −0.74 m/s, L/D ≈ 33. Bu değerler bölüm 11 test 1'in aralık kaynağıdır.

### Hesap adımları (her fizik alt adımı, bu sırayla)

`mode` `landed`/`crashed`/`paused` ise adımın hava kısmı atlanır (zemin yuvarlanması aşağıda ayrıdır);
adım yalnızca `flying` modunda aşağıdaki sırayla işler:

1. **Tutum hedefleri:** `pitchTarget = clamp(input.pitch · 20°, −30°, +20°)`,
   `rollTarget = input.roll · 50°`. Açılar hedefe **hız sınırlı** yaklaşır
   (pitch ≤ 60°/s, roll ≤ 90°/s): ek üstel yumuşatma yoktur, gecikme hissi tek kaynaktan gelir.
   Durum sınırları: pitch ∈ [−35°, +25°], roll ∈ [−70°, +70°] (akrobasi bilinçli olarak yoktur).
2. **Hücum açısı:** `aoa = pitchDeg − gammaDeg`, Cl hesabı için [−12°, +25°] aralığına kırpılır.
3. **Kaldırma katsayısı:** `Cl = clamp(0.09 · aoa, −0.8, 1.4)`.
   Stall koşulu (`aoa > 15°` veya `v < 17.8 m/s`): `Cl *= 0.5`, `stalled = true`,
   burun düşürme: bu adımda `pitchTarget -= 20°` uygulanır (etki adım 1'e ikinci geçişle değil,
   pitch hızına doğrudan `−25°/s` ek hız olarak yansır) ve deterministik kanat düşmesi:
   `rollDeg += (rollDeg ≥ 0 ? +1 : −1) · 12°/s · dt` (rastgele yoktur; testler deterministiktir).
4. **Kuvvetler:** `q = 0.5 · ρ · v²`, `L = q·S·Cl`, `D = q·S·(Cd0 + k·Cl²)`.
5. **Uçuş yolu açısı:** `dγ/dt = (L·cos(roll) − m·g·cos(γ)) / (m · max(v, 5))` (rad/s).
   γ ∈ [−70°, +45°] kırpılır. Yatışta kaldırmanın dikey bileşeni azaldığı için dönüşte batma artar; ayrı "dönüş batması" terimine gerek yoktur.
6. **Hız:** `dv/dt = −D/m − g·sin(γ)`; `v ∈ [0, 75]` kırpılır.
7. **Yön:** `dψ/dt = L·sin(roll) / (m · max(v,5) · max(cos γ, 0.3))` + `input.yaw · 6°/s`.
   Rudder yalnızca küçük katkı ve görseldir; ana dönüş yatıştan gelir.
8. **Dikey hız:** `varioAero = v·sin(γ)`, `thermalLift = thermalLiftAt(...)` (bölüm 6),
   `varioTotal = varioAero + thermalLift`. Termal, hava kütlesini yukarı taşıdığı için konuma eklenir;
   α ve v'ye etkisi MVP'de yoktur (bilinçli basitleştirme).
9. **Konum:** yatay hız `vh = v·cos(γ)`; `x += sin(ψ)·vh·dt`, `z += −cos(ψ)·vh·dt`, `y += varioTotal·dt`.
10. **İstatistik:** `flightTimeS += dt`; `distanceM += vh·dt`; `maxAltM = max(maxAltM, y)`.
11. **Zemin ve sınır:** adım 12–13'teki kontroller.

### Zemin teması, iniş yuvarlanması, çarpma

`env.terrainAt(x, z)` → `{ y, slopeDeg }` (bölüm 6). Temas: `y ≤ groundY + 0.6`.

- **Yumuşak iniş** (`landed`): temas anında `varioTotal ≥ −1.5 m/s`, `|roll| ≤ 12°`, `pitch ≥ −8°`, `slopeDeg ≤ 15°`.
  Sonrasında **yer yuvarlanması**: `v` üstel söner (`v *= exp(−dt/0.7)`, 0.1 altında 0), konum heading boyunca
  zeminde ilerler, pitch/roll 30°/s ile sıfıra döner, girdiler yoksayılır. İstatistikler temas anında donar
  (yuvarlanma mesafesi/süresi istatistiğe girmez).
- **Çarpma** (`crashed`): temas anındaki ilk ihlal sebebi overlay'de gösterilir; öncelik sırası:
  `slopeDeg > 15°` → "Eğimli zemine iniş", `varioTotal < −3 m/s` → "Çok sert iniş",
  `|roll| > 12°` → "Yatışla temas", `pitch < −8°` → "Burunla temas", diğer → "Çarptı".
  (1.5 ile 3 m/s arası sink yumuşak iniş sayılmaz ama "çok sert" de değildir; bu aralıkta temas
  `crashed` olur ve sebep metni "Sert iniş" olarak gösterilir. Mükemmel aralık testle ayarlanır; eşikler `CONFIG`'tedir.)
- `crashed` durumunda konum ve hız donar; kamera planörü izlemeye devam eder.

### Dünya sınırı

Oynanabilir alan |x|, |z| ≤ 3900 m. Konum her adımda bu aralıkta kırpılır (kayma gibi davranır);
3600 m geçilince HUD "BÖLGE SINIRI — geri dön" uyarısı gösterir. Sınırda arazi fonksiyonu yükselen
kenar dağları ürettiği için (bölüm 6) görsel uçurum oluşmaz. Sonsuz dünya yoktur; bu MVP tavanıdır.

### Başlangıç koşulu (deterministik)

| Alan | Değer |
|---|---|
| Konum | (0, `terrainAt(0,0).y + 1200`, 0) — yani 1200 m AGL |
| heading / pitch / roll | 0° (kuzey) / +6° / 0° |
| gamma | −2° (α = 8°) — dengeye yakın başlar, ilk saniyede dalış oluşmaz |
| velocity | 25 m/s |
| İstatistikler | 0; `maxAltM` başlangıç irtifası |

Reset (`R`) bu durumu birebir kurar, kamera anında konumlanır (kaydırma yok), bekleyen tuşlar temizlenir,
HUD yumuşatılmış vario göstergesi sıfırlanır. İki reset arası durum bit-bit aynı olmalıdır (test 10).

## 6. Dünya: arazi, termaller, gökyüzü

### Yükseklik alanı (tek kaynak)

- Izgara: 8 × 8 km, 256×256 segment → 257×257 köşe, `Float32Array` yükseklik alanı `world.ts`'te bir kez üretilir.
  Arazi mesh'i bu alanın köşelerinden kurulur; çarpışma örnekleyicisi aynı alan üzerinde **çift doğrusal** örnekleme yapar.
  (İki kaynak arasındaki köşe-üçgen farkı en fazla birkaç metre mertebesindedir; 0.6 m temas payı ve alt adımlar bunu tolere eder — bölüm 13.)
- Gürültü: tohumlu (seed `20261214`) değer gürültüsünden 4 oktav fBm. Taban vadi ~100 m, sırtlar ~+450 m mertebesinde.
- **Kenar halkası:** yarıçap > 3000 m'de yükseklik yumuşakça +650 m'ye kadar çıkar (sınır duvarı hissi, bölüm 5).
- **İniş ovası:** merkez (0,0) çevresinde yarıçap 150 m tam düz, 150–500 m arasında yumuşak geçiş.
  Düz değer, düzleştirme öncesi merkez yüksekliğidir. Ovanın köşe rengi açık kuru çimdir (iniş alanı görsel işareti).
- `terrainAt(x, z)`: çift doğrusal yükseklik + sonlu farklarla (`±5 m`) eğim `slopeDeg`. Fizik yalnızca bu arayüzü görür.
- Renk: köşe renkleri — yükseklik ve eğime göre çimen / kaya / kar; ovanın özel rengi. Doku dosyası yok.
- Mesh: köşe konumları yükseklik alanından yazılır (`PlaneGeometry` döndürülüp yüksekliği alanla doldurulur).
  Kamera yakınında yoğunlaştırma (LOD) yoktur.

### Termal kolonları

Veri `flightModel.ts` içindedir (fizik de görsel de aynı listeyi okur); toplam 6 kolon:

| Merkez (x, z) | yarıçap | maxLift | Not |
|---|---|---|---|
| (0, −700) | 140 m | 3.2 m/s | Spawn'ın 700 m kuzeyi; ilk termal öğreticisi |
| (−1400, −1200) | 110 m | 2.4 m/s | |
| (1500, −900) | 130 m | 3.0 m/s | |
| (−1800, 900) | 150 m | 3.6 m/s | |
| (1200, 1400) | 120 m | 2.6 m/s | |
| (300, −1900) | 100 m | 2.2 m/s | |

```
thermalLiftAt(pos, groundY, thermals):
  toplam = 0
  for each t:
    d = yatay uzaklık; falloff = exp(-(d/t.radius)²)
    agl = pos.y - groundY
    üst zarf:   agl < top-400 ise 1; top-400..top arasında doğrusal 0'a iner (top = 1800 m AGL)
    alt zarf:   agl < 10 m ise agl/10'a ölçeklenir (zeminde havada asılı kalmayı önler)
    toplam += t.maxLift * falloff * üst * alt
  return min(toplam, 6 m/s)     // üst üste binen kolonlar süper asansör yapmaz
```

Görsel: her kolon için açık silindir (`CylinderGeometry`, yarıçap = kolon yarıçapı, yükseklik = top − merkez zemini;
opaklık 0.07, `depthWrite: false`, çift yüz) + üstünde düzleştirilmiş beyaz küme demeti (termal tepesi bulutu hissi,
opaklık ~0.85). Silindir merkez zemini `terrainAt` ile bulunur; veri tek kaynaktan gelir.

### Gökyüzü, ışık, gölge

- `scene.fog`: 1800–6500 m. Kamera `near = 0.5`, `far = 15000`.
- Arka plan MVP'de düz renk + sis; degrade gökü kubbesi isteğe bağlı cilada (adım 10).
- HemisphereLight + tek DirectionalLight. **Gerçek zamanlı gölge haritası MVP'de yoktur** (karar: kapalı, opsiyonel değil).
- **Blob gölge (dahil):** planörün yere düşen koyu lekesi — yarıçap ve opaklık AGL ile ölçeklenir
  (250 m üstünde görünmez), zemine +0.4 m, `depthWrite: false`. İniş derinlik algısının ana yardımcısıdır.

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
| Gövde | Uzun kapsül/koni bileşimi, burun sivri, kuyruğa incelir | Beyaz, metalikliği düşük |
| Ana kanat | İnce, uzun, hafif V (dihedral ~3°) | Uçlara doğru incelir |
| Kanatçıklar | Kanat uçlarına yakın iki parça | Roll girdisiyle ters yönlü ±20° döner |
| Yatay stabilizer + irtifa dümeni | Kuyrukta küçük kanat | Pitch girdisiyle ±20° döner |
| Dikey stabilizer + istikamet dümeni | Kuyrukta yüzgeç | Yaw girdisiyle ±20° döner |
| Kanopi | Yarım küre, koyu yarı saydam | Kokpit hissi |
| İniş takımı | Küçük tekerlek (silindir) | Zemin temasında görsel dayanak; 0.6 m temas payı bunun karşılığıdır |

Ölçek: gerçek planör yaklaşık 15 m kanat açıklığı, 6.8 m uzunluk. Sahne birimleri metredir.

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
| Fare sürükle / tekerlek | Takipte bakış ofseti ve kamera mesafesi (8–25 m); serbest modda yörünge ve yakınlaştırma (5–60 m) |

Karar: pitch varsayılanı stick mantığındadır (çek = burun yukarı). Çevirme tek sabitle (`INVERT_PITCH`, `main.ts` girdi katmanında) yapılır;
fizik işareti her zaman "+ = yukarı"dır. İlk oyun testinde kafa karıştırırsa değer çevrilir ve yardım metni güncellenir.

### Girdi kenar durumları

- Tuşlar bir `Set`'te tutulur; pencere `blur` olunca ve sekme gizlenince **tamamı temizlenir** (takılı kalma yok).
- Ok tuşları ve `Space` için `preventDefault` (sayfa kayması yok). `keydown` tekrarları (auto-repeat) yoksayılır.
- Karşıt tuşlar (örn. `A`+`D`) toplamı sıfırlanır; girdiler [−1, 1]'e kırpılır. İki olay tek karede çelişkili sonuç üretmez.
- Sekme gizlenirse (visibilitychange) uçuşta ise otomatik `paused`; dönünce kullanıcı `P` ile devam eder.
- Fare/dokunma için Pointer Events kullanılır; canvas `touch-action: none`'dur (sürükleme sayfayı kaydırmaz).
- Salt dokunmatik cihazda (`matchMedia('(pointer: coarse)')` ve ince işaretçi yoksa) HUD'da "Bu simülatör klavye gerektirir"
  rozeti çıkar. Uçuş dokunmatik kontrolü yoktur — rozet yeterli ve dürüsttür.

### HUD öğeleri (DOM, canvas üstü, `pointer-events: none`)

- **Hız** km/h: normal beyaz; <75 km/h kehribar ("yaklaşma için yavaş"), stall bölgesinde kırmızı.
- **İrtifa:** AGL metre büyük; altında MSL küçük.
- **Vario:** m/s, işaret oku (▲/▼) ile birlikte — yalnızca renge güvenilmez. Renk: >0 yeşilimsi, <0 kırmızımsı.
  Gösterilen değer τ ≈ 0.25 s ile yumuşatılmıştır; reset'te sıfırlanır. Termalde kaldığı sürece "TERMAL" etiketi.
- **Süzülüş oranı (varioAero < −0.1 m/s iken):** `vh / |varioAero|` tam sayı + ":1". Termal hariç gerçek süzülüşü öğretir.
- **Pusula:** derece + 8 yön harfi (K, KD, D, GD, G, GB, B, KB; `index = floor(((heading+22.5) mod 360)/45)`).
- **Uyarılar:** stall'da kırmızı "STALL" (yanıp sönme `prefers-reduced-motion` altında kapalı),
  sınırda "BÖLGE SINIRI" (bölüm 5).
- **Alt köşe (küçük):** uçuş süresi, yatay mesafe, azami irtifa (MSL).
- **Overlay'ler (ortada):** iniş (istatistiklerle), çarpma (sebeple), duraklatma, yardım.
  Yardım metni `hud.ts`'te tek sabittir ve kontrol tablosuyla aynı anda güncellenir.
- Küçük ekran (<640 px): yazılar küçülür, ikincil satırlar gizlenir. Canvas her zaman tam ekran.

Yaklaşma rehberi yardım metninde yazar: hedef hız 80–90 km/h, sink < 1.5 m/s, kanatlar düz, iniş ovada.

## 9. Kamera ve performans bütçesi

- **Takip kamera (varsayılan):** planörün arkasında, 3 m üstünde; mesafe tekerlekle 8–25 m.
  Konum üstel yumuşatma ile izler; yatışta ufuk seviyede kalır (bakış buruna değil yatay ileri yöne).
  Reset'te anında yerine oturur. **Zemin kırpması:** kamera konumu her karede `terrainAt` zeminine +1.5 m altına inemez.
- **Serbest yörünge:** planör etrafında küre koordinatında dolanır; yükseklik açısı [−10°, 80°] ile sınırlı,
  mesafe 5–60 m, aynı zemin kırpması uygulanır. Kütüphane yok, hesap `main.ts` içindedir.
- İnişte/çarpmada kamera son konumu yumuşakça izlemeyi sürdürür; overlay üstte belirir.

| Kalem | Hedef |
|---|---|
| FPS | 60 (orta seviye laptop) |
| Arazi üçgeni | ≤ 150k (256×256 = 131k) |
| Planör + termaller + ağaçlar (varsa) | ≤ 5k üçgen, ağaçlar tek `InstancedMesh` draw-call |
| Pixel ratio | ≤ 2 (`min(devicePixelRatio, 2)`) |
| Gölge haritası / post-processing | Yok (blob gölge var) |
| Arazi üretim süresi | < 500 ms (65k köşe × 4 oktav; açılışta tek seferlik) |
| WebGL bağlamı yoksa | Canvas yerine tek cümlelik açıklama metni (beyaz ekran yok) |

## 10. Ses (opsiyonel cila — adım 10; atlanırsa MVP yine tamdır)

- WebAudio: beyaz gürültü → bandpass filtre → gain, hava hızına göre (15 m/s altında sessiz, 60 m/s'de ~0.15).
- Vario bip'i: varioTotal > 0.5 m/s iken yükselme hızıyla orantılı bip. Stall uyarısı çıkarsa bip'in yerini alır (öncelik).
- İlk tuş/fare girdisinde `AudioContext` başlatılır/continue edilir; otomatik başlatma denenmez.
- `M` tuşu yalnızca bu adım uygulanırsa eklenir (bölüm 8 tablosuyla senkron).
- Ses dosyası, harici asset ve ses motoru kütüphanesi yoktur.

## 11. Test stratejisi

### Otomatik (Vitest, sadece `flightModel.ts`)

1. **Düz süzülüş dengesi:** başlangıç durumundan, `dt=1/60` ile 600 adım; `input.pitch=0.3` (hedef +6°).
   Beklenti: varioTotal ∈ [−1.2, −0.4] m/s, hız ∈ [22, 28] m/s, L/D > 25.
2. **Enerji:** burun aşağı girdide (`input.pitch=−0.5`) 5 s içinde hız > 35 m/s; burun yukarıda hız düşer.
3. **Stall ve kurtuluş:** v=15 m/s, pitch=+20° koşulunda 1 s içinde `stalled` doğru ve varioAero belirgin negatif;
   ardından `input.pitch=−0.5` ile α < 15°'ye dönüş ve stall kalkması.
4. **Yön işareti:** roll=+30° sabitken heading zamanla artar (saat yönü, sağ dönüş); roll=−30°'de azalır.
5. **Tutum işareti regresyonu:** `input.pitch=+1` → pitchDeg artar; `input.roll=+1` → rollDeg artar.
   (Bölüm 7'deki görsel işaretlerle birlikte manuel işaret kontrolünü besler.)
6. **Termal:** kolon merkezinde `thermalLiftAt` > yarıçap uzaklıktakinin 2 katı; merkez + düşük hızda
   varioTotal > 0 olabilir; toplam katkı 6 m/s'yi geçmez; AGL < 10 m'de katkı alt zarfla söner.
7. **Zemin geçişleri:** düz zeminde düşük sink + düz kanat → `landed`; yüksek sink → `crashed` ("Çok sert iniş");
   yatışlı temas → `crashed` ("Yatışla temas"); eğim > 15° temas → `crashed` ("Eğimli zemine iniş").
8. **İniş yuvarlanması:** `landed` sonrası hız söner, girdiler konumu değiştirmez, istatistikler artmaz.
9. **Sınır:** ±3900 m dışında konum kırpılır, durum değişmez.
10. **Deterministik reset:** rastgele girdi dizisi sonrası reset, `createInitialState(env)` ile bit-bit aynıdır.
11. **Duraklatma:** `paused` modunda `stepFlight` durumu hiç değiştirmez.
12. **NaN güvenliği:** v=0, γ=±70° uç koşullarda tüm alanlar sonlu sayı (kırpma bölenleri bu yüzden vardır).

Çalışma notları: test ortamı (`env`) düz zemin stub'ıdır (`terrainAt = () => ({y:0, slopeDeg:0})`);
termal testleri gerçek `THERMALS` listesiyle yapılır. Test süreleri adımla sabitlenir, gerçek zaman kullanılmaz.

### Manuel (tarayıcı kontrol listesi)

- Dev sunucuda açılış; konsol hatasız; WebGL'siz koşulda açıklama metni (varsa) görünür.
- **İşaret kontrolü:** `D` → sağa yatış + sağa dönüş; `S` → burun yukarı; `A`/`W` tersleri. Yüzeyler doğru yönde kıpırdar.
- Yumuşak iniş ovasında iniş: yuvarlanma + istatistik overlay'i; sert iniş ve yatışlı temas: doğru sebep metni.
- Spawn termalinde ((0, −700) kuzeyi) yükselme; vario oku/yeşili ve "TERMAL" etiketi; süzülüş oranı termalde gizlenir.
- Alçak geçişte kamera zemine girmez; blob gölge alçaldıkça büyüyüp koyulaşır.
- Alt+Tab / sekme değişimi: tuş takılı kalmaz, oyun duraklatılır; dönüşte sıçrama olmaz.
- Pencere boyutu değişimi ve mobil görünümde "klavye gerektirir" rozeti (cihaz emülasyonu ile).
- 2 dakika kesintisiz uçuşta kare düşüşü yok (performans sekmesi kabaca).

## 12. Uygulama adımları (sıra ve kabul ölçütleri)

| # | Adım | Süre | Kabul ölçütü |
|---|---|---|---|
| 1 | İskelet: Vite+TS(strict), three, `package-lock.json`, tam ekran canvas, `style.css` kabuğu, WebGL yoksa açıklama metni | 15 dk | `npm run dev` boş sahneyi açar; konsol temiz |
| 2 | `flightModel.ts`: durum, `CONFIG`, bölüm 5 sırasıyla hesaplar, `THERMALS`, `env` arayüzü (stub zemin) | 45 dk | Testler 1–6, 11, 12 geçer |
| 3 | `world.ts`: yükseklik alanı + `terrainAt`, arazi mesh/köşe renkleri, planör modeli (bölüm 7 işaretleri), termal görselleri, blob gölge, ışık/sis | 60 dk | Arazi ve işaretleri doğru model; termal silindirleri görünür; `terrainAt(0,0)` spawn'ı besler |
| 4 | `main.ts`: ana döngü (alt adımlar), kamera (zemin kırpmalı), girdi kenar durumları (blur/visibility/repeat), otomatik duraklatma | 35 dk | İşaret kontrolü manuel listede geçer; alçak geçişte kamera zemine girmez |
| 5 | Zemin/sınır geçişleri: iniş yuvarlanması, çarpma sebepleri, reset | 25 dk | Testler 7–10 geçer; iki overlay de doğru metinlerle çıkar |
| 6 | `hud.ts`: hız/irtifa/vario/süzülüş/pusula/uyarılar/istatistikler, iniş-çarpma overlay'leri | 40 dk | Termalde vario + etiket; stall'da uyarı; sayılar fizikle tutarlı |
| 7 | Testleri tamamla (manuel liste), eksikleri kapat | 20 dk | Bölüm 11 listesi işaretli |
| 8 | Yardım overlay'i, küçük ekran düzeni, dokunmatik rozet | 15 dk | `H` çalışır; kontroller yardım metniyle birebir aynı |
| 9 | `README.md` çalıştırma komutlarıyla, `npm run build` doğrulaması | 10 dk | Build çıktısı statik sunucuda açılır |
| 10 | **Opsiyonel:** ses (bölüm 10), degrade gökyüzü, prosedürel ağaçlar (`InstancedMesh`, ovada/termal merkezinde yok) | 30–60 dk | Atlanabilir; uygulanırsa `M` ve yardım senkron güncellenir |

Toplam MVP (adım 1–9): yaklaşık 4,5 saat. Adım 10 MVP tamlığını etkilemez.

Her adım bitince: `npm run build` + ilgili testler koşulur; hata varsa adım kapanmış sayılmaz.

## 13. Riskler ve azaltma

| Risk | Etki | Azaltma |
|---|---|---|
| Pitch yönü ("çek = yukarı") karıştırır | Öğrenme sürtünmesi | Tek sabit ile çevrilir; yardım metni yönü açık yazar; ilk testte karar |
| Fizik sabitleri "uçak gibi değil" hissettirir | Eğlence kaybı | Bölüm 11 test 1–3 sayısal hedef verir; sabitler `CONFIG` tablosundan tek yerden ayarlanır |
| Mesh üçgeni ile çarpışma ızgarası küçük uyumsuzluk | Planör zeminde yüzer/gömülür görünür | Aynı yükseklik alanı + çift doğrusal örnekleme; 0.6 m pay; alt adım |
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
- HUD'da en yakın termale yön oku (yardımcı, istenirse kapatılabilir).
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
- Tohum (seed) ve termal konumları davranışsal konumları etkiler — değiştirilince manuel rota
  notları (spawn termali vb.) birlikte güncellenir.
- Plan değişikliği gerekirse bu dosya güncellenir; kod ile plan çelişirse önce plan güncellenip sonra kod yazılır.

## 16. Komutlar (uygulama sonrası)

```bash
npm install      # bağımlılıklar (lockfile'dan)
npm run dev      # geliştirme sunucusu
npm test         # Vitest (uçuş modeli)
npm run build    # statik dağıtım çıktısı (dist/)
npm run preview  # build çıktısını yerelde sun (isteğe bağlı doğrulama)
```
