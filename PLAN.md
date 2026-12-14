# Planör Simülatörü — Uygulama Planı

- **Durum:** Plan onaylandı, uygulama başlamadı
- **Tarih:** 2026-12-14
- **Repo:** `kaanyaren/planor` (private)
- **Hedef:** Tarayıcıda çalışan, kurulum gerektirmeyen, tek oyuncülü 3D planör (süzülerek uçan yelken kanatlı uçak) simülatörü

---

## 1. Ürün tanımı

Oyuncu, bir planörü havada başlatır; motor gücü yoktur. Uçuş; yerçekimi, hız, irtifa yönetimi ve termal (yükselen sıcak hava kolonu) kullanarak havada kalma becerisine dayanır. Amaç hissi: "termali bul, yüksel, uzak hedefe süzül, yumuşak iniş yap."

İlk oynanabilir sürüm (MVP) tek vadide geçer: prosedürel arazi, birkaç termal kolonu, prosedürel planör modeli, chase kamera ve uçuş göstergeleri (HUD).

## 2. Hedefler ve hedef dışı

### Hedefler

1. Tarayıcıda `npm run dev` ile açılabilen, dağıtımda statik dosya üreten uygulama.
2. Sezgisel kontroller: burun (pitch), kanat yatışı (roll), istikamet (yaw).
3. İnandırıcı süzülüş hissi: hız arttıkça alçalma hızı artar, yavaşlayınca stall olur, termalde tırmanılır.
4. Yumuşak iniş ve çarpma ayrımı; uçuş istatistikleri (süre, mesafe, azami irtifa).
5. 60 FPS hedefi, orta seviye dizüstü donanımında.

### Hedef dışı (MVP'de yok)

- Motorlu uçuş, pervane, yakıt.
- Çok oyunculu / ağ kodu.
- Gerçek CFD (hesaplamalı akışkanlar dinamiği), sertifikalı eğitim cihazı doğruluğu.
- Gerçek uydu arazisi (Cesium/Google tiles), lisanslı harita verisi.
- Dış 3D model dosyaları (GLTF vb.) — model prosedürel üretilir.
- Hesap/oturum, bulut kaydı. (İleride `localStorage` ile yerel rekorlar olabilir.)

## 3. Teknoloji seçimi

| Katman | Seçim | Gerekçe |
|---|---|---|
| Build / dev sunucu | **Vite** | Anında dev sunucu + HMR, statik build çıktısı, sıfır yapılandırma |
| Dil | **TypeScript** | Fizik sabitleri ve durum makinesi tip güvenli olur |
| UI çerçevesi | **Yok (vanilla)** | Ekranın %95'i canvas; HUD saf DOM/CSS ile yapılır. React bu iş için ölü ağırlıktır |
| 3D motor | **Three.js (WebGL)** | Tarayıcı standardı, büyük addon ekosistemi, su katılmamış WebGL kodundan çok daha hızlı geliştirme |
| Fizik | **Özel uçuş modeli** | Rapier/cannon-es katı cisim motorları uçuşa uygun değildir; lift/drag hesabı ~150 satır saf fonksiyondur ve birim test edilebilir |
| Test | **Vitest** | Sadece uçuş modelinin saf fonksiyonları test edilir |
| Paket yöneticisi | **npm** | Ek araç yok |
| Dağıtım | Statik dosyalar | Herhangi bir statik host; sunucu kodu yok |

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

Fizik, render'dan tamamen ayrıdır. `flightModel.ts` Three.js import etmez; saf TypeScript fonksiyonudur. Bu sayede hem Vitest ile test edilir hem de render döngüsüne bağımlı olmadan sabit adımda koşturulur.

```
index.html            Boş kabuk: #app canvas + HUD kökü
src/
  main.ts             Boot, oyun döngüsü (RAF), kamera, resize, input bağlama
  flightModel.ts      Saf uçuş fiziği: durum, adım fonksiyonu, termal alanı, arazi yüksekliği arayüzü
  world.ts            Three.js sahnesi: arazi mesh'i, planör modeli, ışık, sis, termal görselleri
  hud.ts              DOM göstergeleri: hız, irtifa, vario, pusula, uyarılar, overlay'ler
  flightModel.test.ts Vitest birim testleri
vite.config.ts
tsconfig.json
package.json
```

Dosya sayısı bilinçli olarak azdır. Yeni dosya, ancak mevcut dosya taşıma kapasitesini aştığında eklenir.

### Veri akışı (her kare)

1. Klavye/pointer girdisi → `Input` nesnesi (pitch/roll/yaw hedefleri, -1..1).
2. `stepFlight(state, input, dt, env)` → yeni uçuş durumu (konum, hız, tutum, vario bileşenleri).
3. `world.ts` planör grubunun konum/rotasyonunu durumdan yazar, kontrol yüzeylerini oynatır.
4. Kamera yeni konumu yumuşak takip eder.
5. `hud.ts` göstergeleri günceller (metinler ~10 Hz; animasyon/barda 60 Hz).

### Zaman adımı

- Render döngüsü `requestAnimationFrame`, `dt` 33 ms'de kırpılır (sekme değiştirince sıçramayı önler).
- Fizik aynı `dt` ile tek adım koşar; yan etki: 120 Hz monitörde fizik adımı da 120 Hz olur, bu kabul edilebilir ve basit tutulur.
- Fizik durumunda birikim (accumulator) yok — ponytail ödünleşimi: basit tut, gerekirse yükselt.

## 5. Uçuş modeli (detay)

### Durum değişkenleri

```
pos:         {x, y, irtifa, z}  metre, Three.js Y-up düzlemi (x: doğu, z: güney)
heading:     derece (0 = kuzey, -x yönü değil; bkz. bölüm 6 notu)
velocity:    m/s (hava hızı büyüklüğü)
pitchDeg:    burun açısı, + burun yukarı
rollDeg:     yatış açısı, + sağa yatış
vario:       m/s dikey hız (yer hızı bileşeni)
flightTime, distanceFlownM, maxAltitudeM  (istatistikler)
mode:        'flying' | 'landed' | 'crashed' | 'paused'
```

### Sabitler (başlangıç ayarı, ilk uçuş testinde ince ayar yapılır)

Bir planör tipinin (örn. tek kişilik eğitim planörü) tipik değerleri:

| Sabit | Değer | Not |
|---|---|---|
| Kütle | 500 kg | Pilot dahil |
| Kanat alanı S | 18 m² | |
| Hava yoğunluğu ρ | 1.225 kg/m³ | İrtifa düzeltmesi yok (MVP) |
| Sıfır kaldırma sürüklemesi Cd0 | 0.011 | |
| İndüklenmiş sürükleme k | 0.02 | D_i = k·Cl² |
| En iyi süzülüş hızı | ~90 km/h (25 m/s) | Hedef: L/D ≥ 25 |
| Stall hızı | ~65 km/h (18 m/s) | Altında kaldırma düşer |

### Hesap adımları (her fizik adımı)

1. **Hücum açısı (AoA):** `aoa = pitchDeg - flightPathAngleDeg`, [-10°, 20°] aralığına kırpılır.
   `flightPathAngleDeg = asin(vario / velocity)` (velocity > 0 ise).
2. **Kaldırma katsayısı:** `Cl = clamp(0.09 * aoaDeg, -0.8, 1.4)`.
   Stall bölgesi: `aoa > 15°` veya `velocity < 18 m/s` ise `Cl *= 0.5` ve burun aşağı tork eklenir
   (küçük `pitchRate -= 15°/s`), sink artar.
3. **Kuvvetler:** `q = 0.5 * ρ * v²`
   - `L = q * S * Cl`
   - `D = q * S * (Cd0 + k * Cl²)`
4. **Hız dinamiği:** uçuş yolu boyunca
   `dv = (-D/m - g*sin(flightPathAngle)) * dt` (basitleştirmede L'nin dik bileşeni hıza etki etmez).
5. **Dikey hız:** tırmanış açısı burun/yol açısıyla; basitleştirme:
   `varioAero = v * sin(pathAngle)` - batma düzeltmesi olarak `L` eksikliği
   (`(m*g - L)/m` farkının dikey bileşeni). Uygulamada tek denklemde birleştirilir ve
   bölüm 12'deki test aralıklarına göre ayarlanır.
6. **Termal:** `varioTotal = varioAero + thermalLiftAt(pos)` (bölüm 7).
7. **Tutum kontrolü:** Girdi hedef açıyı belirler (`pitchTarget = input.pitch * 18°`,
   `rollTarget = input.roll * 45°`). Gerçek açı, açı hızı sınırlarıyla hedefe yaklaşır
   (pitch ≤ 60°/s, roll ≤ 90°/s), üstel yumuşatma ile.
8. **Yön (heading):** koordineli dönüş: `yawRate = g * tan(roll) / v` (rad/s).
   Rudder girdisi küçük ek sapma ekler (±5°/s) — görsel ve denge için, ana dönüş bankadan gelir.
9. **Konum entegrasyonu:** heading + pitch'ten yön vektörü kurulur, `pos += dir * v * dt`.
   Dikey bileşen `varioTotal` ile yazılır (termal dahil).

### Zemin teması ve iniş/çarpma

`groundY = terrainHeightAt(x, z)` tek kaynak fonksiyondur; mesh kurulumunda ve çarpışmada
aynı fonksiyon kullanılır (bölüm 6).

- `posY <= groundY + 0.6` ve `sink ≤ 1.5 m/s`, `|roll| ≤ 12°`, `pitch ≥ -8°` → **iniş** (`landed`).
  Overlay: uçuş süresi, mesafe, azami irtifa, "R ile tekrar uç".
- Aksi halde → **çarpma** (`crashed`). Overlay: sebep metni ("Çok dik iniş", "Yatışla çarptı"),
  "R ile tekrar uç".

### Başlangıç

`pos = (0, 1200 m yerden, 0)`, heading kuzey, hız 25 m/s, pitch 0. Reset (`R`) bu duruma döner ve istatistikleri sıfırlar.

## 6. Dünya: arazi, gökyüzü, termaller

### Arazi

- Boyut: 8 × 8 km düzlem, 256 × 256 segment (≈130k üçgen). Kamera/planör yakınında segment yoğunlaştırma yok (MVP).
- Yükseklik: tohumlu (seeded) değer gürültüsünden 4 oktavlı fBm. Vadide sırtlar + ortada düz bir vadi tabanı.
  Spawn ve iniş ovası çevresinde yarıçap ~400 m düzleştirme (iniş alanı hissi).
- Renk: köşe (vertex) renkleri — yüksekliğe ve eğime göre çimen / kaya / kar. Doku dosyası yok.
- `terrainHeightAt(x, z)`: mesh ile aynı fonksiyon; mesh kurulurken her köşe bu fonksiyondan yükseklik alır.

Not: koordinat yönü ilk implementasyonda sabitlenir (x doğu, z güney, heading 0 = −z kuzeyi).
Değiştirilmesi gerekirse sadece `world.ts`'teki yön dönüşümü değişir, fizik saf açılarla çalışır.

### Gökyüzü ve ışık

- `scene.fog`: mesafe sisi (örn. 1500–6000 m), ufuk yumuşatma.
- HemisphereLight (gökyüzü/yer) + tek DirectionalLight (güneş). Gölge ilk sürümde opsiyonel:
  gölge kamerası planörü takip eder; performans düşükse kapatılır (ayrıntı bölüm 9).
- Arka plan: degrade gökyüzü kubbesi ilk sürümde tek renk + sis; degrade shader sonradan ciladır.

### Termal kolonları

Alan tanımı `flightModel.ts` içindedir (fizik de görsel de aynı veriyi okur):

```
thermal = { x, z, radius: 90–160 m, maxLift: 2–4 m/s, topAlt: ~1600 m }
liftAt(pos):
  d = yatay uzaklık
  falloff = exp(-(d/radius)²)            // merkezde güçlü, kenarda söner
  yükseklik zarfı: yüzey ile topAlt arasında tam, üstte yumuşak kesim
  return maxLift * falloff * envelope
```

- Sayı: 6 kolon, vadinin güneşli yamaçları üstünde.
- Görsel: şeffaf silindir (düşük opaklık) + tepesinde düzleştirilmiş beyaz küme (bulut gölgesi hissi).
  Silindirler `world.ts`'te yarıçap/konumla kurulur; veri `flightModel`'den tek kaynaktan gelir.
- Oyuncu geri bildirimi: HUD vario yeşile döner ve "TERMAL" etiketi çıkar (bölüm 8).

## 7. Planör modeli (prosedürel)

Dış model dosyası yoktur. Three.js primitiflerinden, ~10 parçayla kurulur:

| Parça | Geometri | Not |
|---|---|---|
| Gövde | Uzun kapsül/koni bileşimi, burun sivri, kuyruğa incelir | Beyaz, metalikliği düşük |
| Ana kanat | İnce, uzun, hafif V (dihedral ~3°) | Uçlara doğru inceltir (BoxGeometry scale) |
| Kanatçıklar | Kanat uçlarına yakın iki parça | Roll girdisiyle ters yönlü (±) döner |
| Yatay stabilizer + irtifa dümeni | Kuyrukta küçük kanat | Pitch girdisiyle döner |
| Dikey stabilizer + istikamet dümeni | Kuyrukta yüzgeç | Yaw girdisiyle döner |
| Kanopi | Yarım küre, koyu yarı saydam | Kokpit hissi |
| İniş takımı | Küçük tekerlek (silindir), gövde altında | Yerdeyken görünür |

Kontrol yüzeyleri görsel olarak hareket eder (bölüm 5 adımı 7'deki açılar). Kamera genelde dışarıda
olduğu için bu ayrıntı ikincil plandadır ama ucuzdur; ilk sürüme dahildir.

Ölçek: gerçek planör yaklaşık 15 m kanat açıklığı, 6.8 m uzunluk. Sahne birimleri metredir.

## 8. Kontroller ve HUD

### Kontroller

| Girdi | İşlev |
|---|---|
| `W` / `↑` | Burun aşağı |
| `S` / `↓` | Burun yukarı (gerçek stick çekme hissi) |
| `A` / `←` | Sola yatış |
| `D` / `→` | Sağa yatış |
| `Q` / `E` | İstikamet dümeni (sol/sağ) |
| `R` | Uçuşu sıfırla |
| `P` | Duraklat / devam |
| `C` | Kamera modu: takip ↔ serbest yörünge |
| `H` | Yardım overlay'i aç/kapat |
| Fare sürükle | Takip kamerasında bakış ofseti |

Karar: pitch varsayılanı stick mantığındadır (çek = burun yukarı). Kodda tek sabit
(`INVERT_PITCH`) vardır; ilk oyun testinde kafa karıştırırsa değer çevrilir ve yardım metni güncellenir.

### HUD öğeleri (DOM, canvas üstü)

- Hız: km/h (büyük rakam).
- İrtifa: yerden yükseklik (AGL) metre; altında `MSL` küçük.
- Vario: m/s, renk kodlu (tirmsi: >,0 yeşil; <0 kırmızımsı). Termalde "TERMAL" etiketi.
- Pusula: heading derecesi + ana yön harfi (K/KD/D...).
- Uyarı: stall anında kırmızı "STALL" yanıp söner.
- Alt köşe: uçuş süresi, mesafe, azami irtifa (küçük).
- Ortada koşullu overlay: iniş / çarpma / duraklat / yardım metinleri.

Mobil dokunmatik kontrol ilk sürümde yoktur; sonraki aşama listesinde (bölüm 13).

## 9. Kamera ve performans bütçesi

- **Takip kamera (varsayılan):** planörün 12 m arkası, 3 m üstü; konum `lerp` ile yumuşatılır.
  Bakış, planörün burun yönüne kilitli değildir; yatışta ufuk seviyede kalır (oyuncu konforu).
- **Serbest yörünge:** fare ile etrafında dönme, mesafe tekerlek ile. Ayrı kütüphane yok,
  basit spherical koordinat hesabı `main.ts` içindedir.

Bütçe:

| Kalem | Hedef |
|---|---|
| FPS | 60 (orta seviye laptop) |
| Arazi üçgeni | ≤ 150k |
| Planör + termal görselleri | ≤ 5k üçgen |
| Pixel ratio | ≤ 2 ile kırpılır (`min(devicePixelRatio, 2)`) |
| Post-processing | Yok |

Gölge: ilk sürümde kapalı veya sadece planörün yere düşen gölgesi (ucuz blob).
Gerçek zamanlı gölge haritası, performans ölçümü sonrası eklenir.

## 10. Ses (opsiyonel, son cilada)

- WebAudio: beyaz gürültü buffer → bandpass filtre → gain ∝ hava hızı. Rüzgâr sesi budur.
- Vario bip'i: termalde tırmanışla hızlanan bip (isteğe bağlı, `M` ile sessiz).
- Tarayıcı ses politikası: ses ilk tuş/fare girdisinde başlatılır; otomatik başlatma denenmez.
- Ses dosyası,harici asset, ses motoru kütüphanesi yok.

## 11. Test stratejisi

### Otomatik (Vitest, sadece `flightModel.ts`)

1. Düz uçuş: 25 m/s'de batma hızı 0.4–1.2 m/s aralığında; L/D > 25.
2. Hız artırma: burun aşağıda (pitch −10°) hız 25→35 m/s üstüne çıkar.
3. Stall: hız 15 m/s'ye indirildiğinde kaldırma yarıya düşer, vario belirgin negatifleşir.
4. Yön: 30° sağ yatışta heading saat yönünde artar.
5. Termal: kolon merkezinde `thermalLiftAt` > kolon kenarının 2 katı; merkezde vario toplamı pozitife döner.
6. Zemin: düz ovada alçalış `landed` durumuna, yüksek sink ile `crashed` durumuna yol açar.

### Manuel (tarayıcı kontrol listesi)

- Dev sunucuda açılış, konsol hatasız.
- Tüm kontroller tablodaki gibi çalışıyor; pitch yönü kafa karıştırmıyor.
- İniş ovasına yumuşak iniş ve sert çarpma iki ayrı overlay'i gösteriyor.
- Termal kolonunda belli süre yükselinip vario yeşili ve etiketi görülüyor.
- 2 dakika kesintisiz uçuşta kare düşüşü yok (performans sekmesi kabaca).

## 12. Uygulama adımları (sıra ve kabul ölçütleri)

| # | Adım | Tahmini süre | Kabul ölçütü |
|---|---|---|---|
| 1 | Repo + iskelet: `npm create vite` (TS), three kur, boş sahne, tam ekran canvas | 15 dk | `npm run dev` boş sahneyi açar, konsol temiz |
| 2 | `flightModel.ts`: durum, sabitler, 5. bölümdeki hesap adımları, termal alanı arayüzü (arazi şimdilik düz `terrainHeightAt = 0`) | 60 dk | Birim testleri 1–5 geçer |
| 3 | `world.ts`: arazi mesh'i + gerçek `terrainHeightAt`, ışık/sis, prosedürel planör | 45 dk | Arazi görülür, planör mesh'i doğru orantıda |
| 4 | Kamera + girdi + ana döngü bağlantısı; kontrol yüzey animasyonu | 30 dk | Klavye ile pitch/roll/yaw; yüzeyler kıpırdar |
| 5 | Zemin teması: iniş/çarpma durumları, overlay'ler, `R` reset | 20 dk | İniş ve çarpma ayrı metinlerle biter, reset çalışır |
| 6 | Termal görselleri + HUD (hız/irtifa/vario/pusula/uyarılar) | 40 dk | Termalde yükselme + HUD geri bildirimi |
| 7 | Testler tamamla, manuel kontrol listesi (bölüm 11) | 20 dk | Test 6 geçer, liste işaretli |
| 8 | Cilalar: yardım overlay'i, ses (bölüm 10), degrade gökyüzü tercihe bağlı | 30–60 dk | `M`/`H` çalışır, ilk girişte ses başlar |
| 9 | `README.md` çalıştırma komutlarıyla, `npm run build` doğrulaması | 10 dk | Build çıktısı statik sunucuda açılır |

Toplam ilk oynanabilir sürüm: yaklaşık 3 saat (adım 8 hariç).

Her adım bitince: `npm run build` + ilgili testler koşulur; hata varsa adım kapanmış sayılmaz.

## 13. Riskler ve azaltma

| Risk | Etki | Azaltma |
|---|---|---|
| Pitch yönü ("çek = yukarı") oyuncuyu karıştırır | Öğrenme sürtünmesi | Tek sabit ile çevrilir; yardım metni yönü açık yazar; ilk testte karar |
| Fizik sabitleri "ucak gibi değil" hissettirir | Eğlence kaybı | Bölüm 11 test aralıkları sayısal hedef verir (batma, L/D, stall); sabitler tablodan tek yerden ayarlanır |
| Arazi 256×256 segment yavaş açılır / FPS düşer | Kötü ilk izlenim | Üretim tek seferlik ~65k köşe çağrısı; bütçe bölüm 9'da; gerekirse 192 |
| Stall modeli ya çok affedici ya çok sert | Termal/iniş kaderi | Test 3 aralığı sayısal; katsayı tek satırdan ayarlanır |
| WebGL kullanılamayan tarayıcı | Beyaz ekran | `main.ts` WebGL bağlamı yoksa tek cümlelik açıklama gösterir |
| Sekme arka plana alınınca dt sıçraması | Fizik patlaması | `dt` 33 ms kırpma (bölüm 4) |

## 14. Sonraki aşama (MVP sonrası, sırasız)

- Görev modu: hedef kapılara (gate) süreyle ulaşma, skor tablosu `localStorage`'da.
- Dokunmatik sanal joystick (mobil).
- Gamepad API girdisi (joystick kolu olan kullanıcılar).
- Bulut blokları: her termalin üstünde kümülüs hissi veren küme görselleri.
- Hava freni (airbrake) girdisi ve sürükleme çarpanı.
- Uçuş kaydı/tekrar oynatma (durum dizisini `localStorage`'a yaz).
- İkinci biyom (deniz kıyısı) ve rüzgâr alanı (yamaç kaldırma hattı).
- Kokpit kamerası.

Bu maddeler MVP'ye alınmaz; her biri ayrı plan adımıyla eklenir.

## 15. Repo kuralları

- Ana dal: `main`. Küçük işler tek commit ile: `feat:`, `fix:`, `docs:` önekleri.
- Her fizik değişikliği ilgili birim testiyle birlikte gelir; test kırmadan fizik sabiti değiştirilmez.
- `node_modules/`, `dist/` git'e girmez (`.gitignore`).
- Plan değişikliği gerekirse bu dosya güncellenir; kod ile plan çelişirse önce plan güncellenip sonra kod yazılır.

## 16. Komutlar (uygulama sonrası)

```bash
npm install      # bağımlılıklar
npm run dev      # geliştirme sunucusu
npm test         # Vitest (uçuş modeli)
npm run build    # statik dağıtım çıktısı (dist/)
```
