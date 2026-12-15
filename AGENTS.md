# AGENTS.md — Bu Repoda Çalışan Kodlama Ajanları İçin Kurallar

Bu dosya, `planor` reposunda (tarayıcıda 3D planör simülatörü) çalışan her kodlama ajanı için geçerlidir.
Önce `PRD.md` (ürün) ve `PLAN.md` (teknik plan) dokunulan bölümü okunur; çelişki çıkarsa önce plan
güncellenir, sonra kod yazılır.

## Stack ve komutlar

- Vite + TypeScript (strict) + Three.js; Node ≥ 20 LTS, npm. `package-lock.json` commit edilir.
- `npm install` → `npm run dev` (geliştirme), `npm test` (Vitest), `npm run build`, `npm run preview`.
- `npm run bake:data` → Trabzon verisini (DEM + uydu dokuları + OSM bina chunk'ları) `public/data` + `public/sat` altına bake eder; veri yenilenecekse koşulur, elle veri düzenlenmez.
- Tarayıcı/görsel değişiklik sonrası mutlaka `npm run build` ve ilgili test koşulur; adım, build geçmeden "bitti" sayılmaz.

## Dosya haritası ve bağımlılık yönü

| Dosya | Sorumluluk |
|---|---|
| `src/flightModel.ts` | Saf uçuş fiziği. Three.js/DOM import etmek yasaktır. |
| `src/world.ts` | Three.js sahnesi: DEM yükleme, `terrainAt` örnekleyicisi, arazi chunk'ları (LOD+skirt, sat doku), OSM bina chunk'ları, planör modeli, termal görselleri, blob gölge. |
| `src/hud.ts` | DOM göstergeleri, loading overlay'i ve Türkçe kullanıcı metinleri. |
| `src/main.ts` | Boot (DEM+meta yükleme), döngü, kamera, girdi (klavye/pointer/wheel), mod bağlama. |
| `src/style.css` | HUD/overlay stilleri; sistem fontu, harici font yok. |
| `scripts/bake-trabzon.mjs` | Offline bake aracı (Node): DEM, uydu tile'ları ve OSM bina verisini `public/` altına üretir. Elle düzenlenmez, `npm run bake:data` ile koşulur. |
| `public/data/`, `public/sat/` | Üretilmiş statik veri (DEM `dem.bin` + `meta.json`, bina chunk JSON'ları, Sentinel-2 z14 tile'lar). Repoda tutulur, elle düzenlenmez; kaynak/attribution metinleri `meta.json`'dadır. |

Bağımlılık yönü: `world.ts` → `flightModel.ts` (tip/sabitler), `main.ts` ikisini bağlar. `Env`
(`terrainAt`, `thermals`) ile enjekte edilir; fizikte gizli/global durum yoktur.

## Asla bozulmaması gereken değişmezler

1. **Fizik saftır:** `flightModel.ts` içinde tarih/saat, `Math.random`, DOM, pencere ve ağ çağrısı kullanılmaz.
   Tohumlu rastgelelik gerekirse parametreyle girer. `stepFlight` durumu yerinde günceller; kare başına tahsis yapmaz.
2. **Sabitlerin tek kaynağı `CONFIG`:** kütle, alan, Cl eğimi, trim (+6°), stall eşikleri, temas/iniş eşikleri,
   dünya sınırı (30000 m; uyarı 27000 m) ve hız sınırları (`CONFIG`) içindedir. Kodun başka yerinde sihirli sayı bırakılmaz.
   Sabit değiştirilirse PLAN.md sabit tablosu ve ilgili test aralıkları aynı commit'te güncellenir.
3. **Hesap sırası PLAN.md bölüm 5'tir:** tutum (trim dahil) → stall bayrağı/histerezis → kuvvetler → γ → v → yön → termal → konum → istatistik → zemin.
   Stall etkileri (burun düşürme, kanat düşmesi) stall bayrağının hesabıyla aynı alt adımda uygulanır; adımlar yeniden sıralanmaz.
4. **İşaret sözleşmesi (PLAN.md bölüm 7):** fizikte `pitchDeg +` = burun yukarı, `rollDeg +` = sağa yatış,
   heading 0 = kuzey ve saat yönünde artar. Görsel Euler eşlemesi `YXZ` tablosundaki gibidir
   (`rotation.y = −headingRad`, `rotation.z = −rollRad`). `INVERT_PITCH` yalnızca `main.ts` girdi katmanındadır;
   fiziğe işaret çevirme girmez.
5. **Zemin tek kaynaktır (DEM ızgarası):** `terrainAt` bake edilmiş DEM ızgarasından bilinear örnekler
   (bölge dışında analitik yedek); arazi chunk mesh'leri de aynı ızgarayı aynı örnekleyiciyle örnekler —
   çarpışma zemini ile görünen zemin birebir aynı olmalıdır, LOD morfu yoktur. Skirt yalnız görsel kenar
   örtüsüdür, çarpışmaya dahil değildir. `Env` arayüzü değişmeden kalır (eğim hesabı örnekleyici içindedir;
   blob hizası `world.ts` içindeki gradyanla yapılır).
6. **HUD karar vermez:** temas sınıflandırması (`classifyTouchdown`) ve stall (`nextStalled`) fiziktedir;
   `hud.ts` yalnızca durumu ve Türkçe metni gösterir. Yeni kullanıcı metni `hud.ts` içinde tek yerde durur.
7. **Dış varlık yalnız lisanslı bake verisidir:** model, doku (uydu tile'ları dışında), ses ve font dosyası eklenmez.
   Tek istisna bake ile üretilen statik veridir: `public/data` (DEM, bina chunk'ları) ve `public/sat` (Sentinel-2
   dokuları). Attribution zorunludur — kaynak metinleri `meta.json`'da ve loading ekranındadır (Sentinel-2/EOX,
   OSM ODbL, DEM kaynağı). Runtime yalnızca kendi statik dosyalarını çeker; canlı dış tile servisi isteği ve
   telemetri yoktur. Bake aracı bağımlılığı (`pngjs`, yalnızca devDependency/bake) gerekçesi PLAN.md bölüm 3'tedir;
   yeni bağımlılık yalnızca PLAN.md güncellenerek ve gerekçe yazılarak eklenir.

## Kod kuralları

- Tanımlayıcılar İngilizce; kullanıcıya görünen tüm metinler Türkçe. Yorumlar kısa ve "neden" anlatır.
- TypeScript strict: açık `any` kullanılmaz; gerekirse önce tip tanımlanır. Yeni soyutlama ihtiyacı kanıtlanmadan
  sınıf/fabrika katmanı eklenmez; dosya sayısı PLAN.md mimarisindekiyle sınırlı tutulur.
- Fonksiyonlar küçük ve tek amaçlı; özellikle `flightModel.ts`, `world.ts`/`hud.ts`'ten bağımsız kalır.
- Klavye girdisinde `event.code` kullanılır (`event.key` kullanılmaz); `wheel` dinleyicisi `{ passive: false }` ile eklenir.
- Kamera her karede zemin + 1.5 m altına inemez. Fizik `dt` alt adımları ≤ 1/60 s'dir; bölmeyi `main.ts` yapar.

## Test ve doğrulama

- Fizik değişikliği ilgili Vitest testiyle gelir; `npm test` yeşil olmadan commit atılmaz.
  Testler deterministiktir: gerçek zaman, rastgelelik ve ağ kullanılmaz; stub `Env` ile koşulur.
- Girdi/kamera/HUD değişikliğinde PLAN.md bölüm 11 manuel listesinin ilgili maddeleri tarayıcıda ayrıca doğrulanır
  (işaret kontrolü, alçak geçiş, Alt+Tab sonrası takılı tuş kalmaması, klavye düzeni).
- Hızlı doğrulama sırası: dokunulan test dosyası → `npm run build` → gerekirse `npm run preview` duman testi.

## Bilinen tavanlar (bilinçli ödünleşimler)

- Nötr çubuk trimdedir; spin ve akrobasi simüle edilmez, stall + yatış spiral dalışa girebilir.
- Termal, α ve hıza etki etmez; yalnızca konuma eklenir. Yerden 10 m içinde ve 1800 m AGL üstünde kuvvet söner.
- Oynanabilir alan |x|, |z| ≤ 30000 m'dir; DEM kapsama (~67×58 km) dışı noktalarda `terrainAt` analitik
  yedeğe düşer ve konum 30000 m'de kırpılır (uyarı 27000 m).
- Arazi chunk'ları mesafeye göre LOD ile çizilir (128/48/24/12 segment, skirt'li); 30 km ötesi arazi ve
  14 km dışı bina chunk'ları çizilmez. LOD morfu yoktur; skirt yalnız görseldir.

## Git çalışma biçimi

- Dal adı `main`; commit önekleri: `feat:`, `fix:`, `docs:`. Küçük iş tek commit.
- `node_modules/` ve `dist/` repoya girmez; `package-lock.json` girer.
- Push yalnızca görevde açıkça istenirse yapılır.
