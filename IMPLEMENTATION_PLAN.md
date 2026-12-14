# Planör Simülatörü — Uygulama Planı (Implementation Plan)

- **Durum:** Kodlamaya hazır
- **Tarih:** 2026-12-14
- **Kaynak dokümanlar:** [PRD.md](PRD.md) (ürün), [PLAN.md](PLAN.md) (teknik plan), [AGENTS.md](AGENTS.md) (repo kuralları)
- **Görsel dil:** C · Spor Kontrast (PRD.md karar tablosu; maket: `design-proposals/index.html`)

Bu doküman, PLAN.md'yi kodlama işine çevirir: iş **wave** (dalga) adı verilen, paralel subagent'lara
dağıtılabilir birimlere bölünür. Her wave'in giriş koşulu, dosya sahipliği ve kabul ölçütü sabittir.
Fizik denklemleri, sabitler ve iş kuralları bu dokümanda tekrarlanmaz; PLAN.md ilgili bölümüne atıfla
uygulanır. Çelişki çıkarsa PLAN.md kazanır (önce plan güncellenir, sonra kod).

---

## 1. Paralel çalışma kuralları

1. **Wave sırası bozulmaz.** Bir wave'in birimleri, ancak önceki wave entegre edilip commit edildiyse başlar.
2. **Tek dosya, tek sahip.** Aynı dalgada iki birim aynı dosyayı düzenlemez. Dosya sahipliği tablosu bölüm 10'dadır.
3. **Dikiş önce, paralellik sonra.** Paylaşılan arayüzler (bölüm 3) Wave 0'da dondurulur; birimler bu arayüzlere
   karşı, birbirinin iç işleyişini beklemeden çalışır.
4. **Entegratör rolü ana ajandadır.** Her wave sonunda ana ajan: diff'leri okur, test + build koşar,
   dikiş uyumsuzluklarını düzeltir, wave'i tek commit olarak kapatır. Subagent'lar commit atmaz, pushlamaz.
5. **Bağımlılık kilidi.** `package.json` / `package-lock.json` yalnızca Wave 0'da değişir. Sonraki unit'ler
   yeni bağımlılık eklemez; gerekirse iş durdurulur, PLAN.md güncellenir, Wave 0'a dönülür.
6. **Test yükü.** Birim sahibi kendi test dosyasını koşabilir; `npm run build` ve tam test paketi yalnızca
   entegratör aşamasında koşulur (paralel build yarışını önlemek için).

## 2. Bağımlılık grafiği

```
Wave 0  Dikiş dondurma (tek) ──────────────┬───────────────────────────────┐
                                           │                               │
Wave 1  ┌─ 1A flightModel (saf fizik)      │                               │
        ├─ 1B world (sahne + zemin) ───────┤ (bağımsız dosyalar)            │
        └─ 1C HUD kabuğu + C stili         │                               │
                                           ▼                               │
Wave 2  ┌─ 2A flightModel tamamlama        │                               │
        ├─ 2B world yüzey animasyonu ──────┘                               │
        └─ 2C HUD gerçek duruma bağlı                                        │
                                           │                               │
Wave 3  ── Ana entegrasyon: main.ts (döngü + kamera + girdi) (tek)          │
                                           │                               │
Wave 4  ┌─ 4A ses (opsiyonel, yeni dosya)                                    │
        ├─ 4B dünya cilası: degrade gökyüzü + ağaçlar (opsiyonel)            │
        └─ 4C README + preview doğrulama                                    │
                                           │                               │
Wave 5  ── Sürüm kapısı + kullanıcı denemesi hazırlığı (tek) ───────────────┘
```

## 3. Wave 0 — Dikiş dondurma (tek birim, ana ajan)

**Amaç:** Paralel birimlerin birbirine dayanacağı tüm arayüzleri ve proje iskeletini kurmak.
Süre: ~30 dk.

### İşler

- [ ] Vite + TypeScript (strict, `base: './'`) iskeleti; `three` + `@types/three` eşleşen sürümler; lockfile commit'e hazır.
- [ ] `src/flightModel.ts`: **yalnızca tipler ve `CONFIG` iskeleti** (değerler PLAN.md tablosundan taranarak yazılır, gövdeler boş bırakılmaz — tipler tam, fonksiyon imzaları tam).
- [ ] `src/world.ts`: yalnızca `WorldHandle` tipi ve `createWorld` imzası (gövde geçici "not implemented" fırlatır; bu dalda derleme için).
- [ ] `src/hud.ts`: yalnızca `HudHandle` tipi ve `createHud` imzası.
- [ ] `index.html`: `#app` ve `#hud` kökleri, canvas `aria-label`, WebGL yoksa açıklama metni; dış kaynak yok.
- [ ] `src/style.css`: C · Spor Kontrast tokenları (`design-proposals/index.html` [data-theme="spor"] blokunda) CSS değişkenlerine dökülmüş iskelet; sayfa arka planı ve kök yerleşim.

### Dondurulan arayüzler

```ts
// flightModel.ts
export interface Thermal { x: number; z: number; radius: number; maxLift: number; topAgl: number }
export interface Env { terrainAt(x: number, z: number): { y: number; slopeDeg: number }; thermals: readonly Thermal[] }
export interface Input { pitch: number; roll: number; yaw: number }   // her alan [−1, 1]
export type Mode = 'flying' | 'paused' | 'landed' | 'crashed'
export interface FlightState { /* PLAN.md bölüm 5 durum tablosu; tüm alanlar aralıklarıyla */ }
export const CONFIG: { /* PLAN.md sabit tablosu */ }
export const THERMALS: readonly Thermal[]   // PLAN.md bölüm 6 tablosu (6 kolon)
export function createInitialState(env: Env): FlightState
export function stepFlight(state: FlightState, input: Input, dt: number, env: Env): FlightState
export function togglePause(state: FlightState): FlightState
export function nextStalled(stalled: boolean, aoaDeg: number, v: number): boolean
export function classifyTouchdown(state: FlightState, ground: { y: number; slopeDeg: number }): { mode: 'landed' } | { mode: 'crashed'; reason: string }
export function thermalLiftAt(pos: { x: number; y: number; z: number }, env: Env): number

// world.ts
export interface WorldHandle {
  renderer: THREE.WebGLRenderer; scene: THREE.Scene; camera: THREE.PerspectiveCamera
  terrainAt(x: number, z: number): { y: number; slopeDeg: number }
  syncGlider(state: FlightState, input: Input, dt: number): void   // konum + YXZ euler + yüzeyler + blob gölge
  setSize(width: number, height: number): void                      // renderer + kamera oranı + DPR kırpma
}
export function createWorld(container: HTMLElement): WorldHandle

// hud.ts
export interface HudHandle {
  update(state: FlightState): void        // vario yumuşatma, kartlar, kamera etiketi HUD içinde; değişmeyen metni yazmaz
  reset(): void                            // yumuşatma tamponları + kart durumları ilk hâle
  dismissHelpOnFlightInput(): void        // ilk uçuş girdisinde yardım kartını kapatır
}
export function createHud(root: HTMLElement): HudHandle
```

### Kabul ölçütü

- `npm run build` geçer; `npm test` koşacak test bulamasa bile hatasız biter.
- Arayüzler yukarıdaki imzalarla birebir aynıdır; birimler bu imzaları değiştiremez (değişiklik = Wave 0'a dönüş).

---

## 4. Wave 1 — Temeller (3 paralel birim)

Orkestratör, üç birimi **aynı mesajda** ayrı subagent çağrılarıyla başlatır. Önkoşul: Wave 0 commit'i.

### 1A — Saf uçuş modeli v1

- **Sahip:** `src/flightModel.ts`, `src/flightModel.test.ts`
- **Yasak:** diğer tüm dosyalar; Three.js/DOM import etmek.
- **İş:** PLAN.md bölüm 5 adımları A→J (trim, stall histerezisi ve aynı alt adımda düşürme etkileri,
  kuvvetler, γ, v, yön, termal çağrısı, konum, istatistik) + `nextStalled` + `thermalLiftAt`.
  Zemin geçişi bu birimde yalnızca stub zeminle sınanır (gerçek `classifyTouchdown` Wave 2A).
- **Kabul:** PLAN.md test 1–6, 11, 12 yeşil; `input` alanları [−1, 1] ve sonlu değilse savunma kırpma/`0`'a indirme davranışı testte sabit.

### 1B — Dünya ve zemin

- **Sahip:** `src/world.ts`
- **Yasak:** `flightModel.ts` (Wave 0 imzalarını kullanır; `THERMALS` verisini import eder, değiştirmez).
- **İş:** yükseklik alanı (seed 20261214, 4 oktav fBm, kenar halkası, iniş ovası düzleştirmesi),
  mesh ile aynı üçgen bölünmesiyle `terrainAt` (barycentric, ızgara dışı kenara kırpma, sonlu farkla eğim),
  köşe renkleri, ışık/sis/düz arka plan, termal silindir + tepe bulutu görselleri, blob gölge (eğim hizası
  iç gradyanla), prosedürel planör geometrisi ve pivot grupları (hareket bu dalgada yok; `syncGlider`
  yalnızca konumu yazar).
- **Kabul:** `terrainAt(0,0)` sonlu ve ova eğimi ≈ 0; mesh ve örnekleyici aynı köşegeni kullanır (kod incelemesi);
  spawn termali görseli (`THERMALS[0]`) sahnede konumuyla birebir.

### 1C — HUD kabuğu ve C stili

- **Sahip:** `src/hud.ts`, `src/style.css`, `index.html`
- **Yasak:** `flightModel.ts` gövdeleri (yalnızca tip import eder); `world.ts`.
- **İş:** HUD DOM iskeleti (hız, AGL/MSL, vario, pusula, süzülüş, istatistik, kamera etiketi, STALL/BÖLGE SINIRI,
  yardım/pause/sonuç kartları); `update` bu dalda sahte durum nesnesiyle beslenecek şekilde yazılır
  (Wave 2C gerçek duruma bağlar); `Intl.NumberFormat('tr-TR')` biçimleri (virgül/binlik/süre); yalnız değişen metni yazma;
  C tokenları ve yerleşimi (kenar panelleri, merkez boş), <640 px düzeni, `prefers-reduced-motion` (yanıp sönme kapalı),
  dokunmatik rozet kuralı. Yardım kartı ilk açılışta açık.
- **Kabul:** sahte durumla tüm kartlar görsel olarak denetlenebilir; merkez alan (ufuk/planör) boş kalır; konsol hatasız.

### Wave 1 entegrasyonu (ana ajan)

Üç diff okunur → test + build → dikiş uyumsuzlukları düzeltilir → tek commit `feat: wave 1 — flight model, world, HUD shell`.

---

## 5. Wave 2 — Tamamlama (3 paralel birim)

Önkoşul: Wave 1 commit'i. Her birim kendi Wave 1 dosyasını sürdürür (aynı sahip ilkesi dalgalar arası sürer).

### 2A — Zemin geçişleri ve yuvarlanma

- **Sahip:** `src/flightModel.ts`, `src/flightModel.test.ts`
- **İş:** `classifyTouchdown` (PLAN.md öncelik tablosu), temas anında `y = ground.y + 0.6` oturtma,
  `landed` yuvarlanması (üstel sönüm, varioAlanları 0'a yumuşatma, istatistik donması),
  `crashed` donması + `crashReason`, sınır kırpma (3900) ve `outOfBounds` alanı,
  `togglePause` kuralları.
- **Kabul:** PLAN.md test 7–11 yeşil; öncelik çakışması testte tek sebeple kapanır.

### 2B — Planör yüzeyleri ve sahne senkronu

- **Sahip:** `src/world.ts`
- **İş:** `syncGlider` tam sürüm: konum, `YXZ` Euler işaret tablosu (PLAN.md bölüm 7), kontrol yüzeyleri
  (elevator `input.pitch·20°`, kanatçıklar `∓input.roll·20°`, dümen `input.yaw·20°`, τ=0,08 lerp),
  blob gölgenin AGL ile ölçeği/opaklığı, kanat görsel hücum açısı trim uyumu.
- **Kabul:** işaret maddeleri manuel denetlenebilir metotta (Wave 3 sonrası tam kontrol);
  bu dalda: `rollDeg=+30°` durumunda sağ kanat alçakta, `heading=90°` durumunda burun doğuda (koda gömülü
  geçici test sahnesiyle gözle doğrulanır, test dosyası bu birimin değildir — gözlem entegratöre raporlanır).

### 2C — HUD gerçek duruma bağlama

- **Sahip:** `src/hud.ts`, `src/style.css`
- **İş:** `update(state)` gerçek `FlightState` ile; terminal modlarda (`landed`/`crashed`) gösterilen vario 0'a
  söner, STALL/TERMAL/süzülüş gizlenir; kamera etiketi; sonuç kartı sebebi `crashReason`'dan okur;
  pause kartı yalnızca `paused`'da; z-öncelik (sonuç > pause > yardım) ve kartların `pointer-events` ayrımı.
- **Kabul:** sahte durum kaldırılır (Wave 1C'deki besleme silinir); tüm kart geçişleri durum değişiklikleriyle tutarlı.

### Wave 2 entegrasyonu

Diff incelemesi → tam test + build → commit `feat: wave 2 — touchdown, surfaces, HUD wiring`.

---

## 6. Wave 3 — Ana entegrasyon: `main.ts` (tek birim)

- **Sahip:** `src/main.ts` (gerekirse `index.html` küçük ek). Bu dal **paralel değildir**; dikişlerin sahibi
  ana ajandır ya da tek `general` subagent çalıştırılır ve entegratör diff'i birebir inceler.
- **İş:**
  - Boot: WebGL bağlamı yoksa açıklama metni; `webglcontextlost` dinleyicisi (uyarı + "sayfayı yenileyin" ipucu) ve `webglcontextrestored`'da yeniden başlatma ipucu.
  - Döngü: RAF, `dt` 33 ms kırpma, ≤1/60 alt adımlar, `dt <= 0` atlama, duraklatmada `lastTime` sıfırlama.
  - Girdi: `event.code` eşlemesi, modifiersız tuşlar, auto-repeat yok sayma, yalnızca kullanılan kodlarda `preventDefault`;
    `INVERT_PITCH` burada; karşıt tuşlar toplamı; `blur`/`visibilitychange`'de tuş seti temizleme + `flying` ise otomatik pause.
  - Pointer: `setPointerCapture`, `pointerup`/`pointercancel`/`lostpointercapture` ile bitiş, çoklu işaretçide yalnızca ilk izlenir;
    tekerlek `{ passive: false }`, deltaMode normalizasyonu, olay başına en fazla 4 m.
  - Kamera: takip (τ 0,15; bakış hedefi = konum + yatay ileri × 12 m) ve serbest yörünge (`C` geçişinde mevcut konumdan
    küre koordinatlarına dönüşüm, yükseklik [−10°, 80°], mesafe aralıkları), ofset sönümü (τ 0,4), reset'te anında oturtma,
    her kare zemin + 1,5 m kırpma (hedef ve sonuç konumu).
  - Boyutlandırma: `resize` + `ResizeObserver`, DPR ≤ 2, `world.setSize` çağrısı; oran güncelleme.
  - HMR temizliği: `import.meta.hot.dispose` ile RAF iptali ve dinleyici kaldırma (geliştirmede çift döngü yok).
  - Ses yer tutucusu: Wave 4A'nın bağlanacağı iki küçük çağrı noktası (mod değişimi ve `M` tuşu), yapılandırma sabitiyle kapalı hazırlanır; ses bu dalda uygulanmaz.
- **Kabul:** PLAN.md bölüm 11 manuel listesinin tamamı (işaretler, eller serbest, klavye düzeni, alçak geçiş,
  Alt+Tab, rozet, resize) adım adım işaretlenir; konsol hatasız.

---

## 7. Wave 4 — Opsiyonel cilalar (2 paralel + 1 doğrulama, hepsi isteğe bağlı)

MVP sürüm kapısını bekletmez. Uygulanırsa PRD FR-H9/FR-E6 karşılanır.

### 4A — Ses

- **Sahip:** yeni `src/audio.ts`; dokunacağı tek dış dosya `main.ts`'te iki küçük çağrı noktasıdır — bu çağrıları
  entegratör ekler, birim sahibi `main.ts`'i düzenlemez (arayüz `AudioHandle` Wave 0'a sonradan eklenmez; çağrı noktaları Wave 3'te
  yer tutucu olarak hazırlanır ve yalnızca yapılandırma sabitiyle kapalıdır).
- **İş:** tembel `AudioContext` (yalnızca ilk girdide), rüzgâr gürültüsü (hıza bağlı gain), vario bip'i (stall'da öncelikli susturma),
  modlarda susturma (`paused`/`landed`/`crashed` gain 0), `M` sessize alma.
- **Kabul:** ilk girdiden önce ses yok; `M` ve mod susturması çalışır; bağlam `suspended` durumunda takılmaz (resume çağrısı girdide).

### 4B — Dünya cilası

- **Sahip:** `src/world.ts`
- **İş:** degrade gökyüzü kubbesi (fog rengiyle uyumlu), prosedürel ağaçlar (`InstancedMesh`; ova yarıçapı 550 m dışı,
  eğim ve termal merkezleri hariç, tohumlu yerleştirme). Yeşil sahneyle aynı tohum kullanılır; yerleşim her açılışta aynıdır.
- **Kabul:** FPS metriği cila öncesi değerin belirgin altına düşmez (Wave 5 ölçümü); ağaçlar iniş ovalarında ve termal merkezlerinde yoktur.

### 4C — README ve preview doğrulaması

- **Sahip:** `README.md`
- **İş:** komutlar, kontroller özeti, görsel dil notu; `npm run preview` ile build çıktısının alt yoldan açıldığı bilgisi.
- **Kabul:** README'deki her komut gerçekten çalışır; linkler ölü değildir.

Entegrasyon: 4A/4B/4C birbirinden bağımsız (4A'nın `main.ts` çağrı noktaları entegratörce eklenir);
sonra tek commit `feat: wave 4 — optional polish` (uygulanan alt birimler yazılır).

## 8. Wave 5 — Sürüm kapısı (tek birim + gözden geçirme)

- **Sahip:** ana ajan; `cavecrew-reviewer` (varsa) salt-okunur diff gözden geçirir.
- **İş:** PRD.md bölüm 10 kapısının 0–5 maddelerinin tek tek kanıtlanması:
  görsel dil kaydı (0), tam test paketi (1), manuel liste (2), build+preview duman testi (3),
  ses senkronu — uygulandıysa (4), README doğrulaması (5). Ayrıca G5 için 2 dk FPS ölçümü kayda geçirilir.
- **Kullanıcı denemesi hazırlığı:** deneme görevleri (G1–G5, PRD.md bölüm 3) tek sayfalık kontrol listesi olarak
  raporda toplanır; `INVERT_PITCH` ve `CONFIG` eşik kararları deneme sonucuna göre aynı turda güncellenir.
- **Kabul:** kapı maddelerinin kanıtı (test çıktısı özeti, FPS, manuel liste) commit mesajı dışında rapora yazılır;
  sonuç commit'i `docs: release gate evidence` (PLAN/PRD güncelleme gerekirse aynı commit).

---

## 9. Edge-case kaydı (küresel)

Her kenar durumu tek birimde karşılanır; buradan sahiplik ve doğrulama yöntemi görünür.

| Kenar durumu | Sahip | Koruma / davranış | Doğrulama |
|---|---|---|---|
| `dt = 0` veya negatif | 3 (döngü) | Kare atlanır | Kod + test 12 |
| Alt adım > 1/60 | 3 | `ceil(dt/(1/60))` bölme | Test 1–3 (sabit dt) |
| Girdi NaN/sonsuz/[-1,1] dışı | 1A | Kırpma + sonlu değilse 0 | Test 12 |
| v=0, γ uçları | 1A | Bölen kırpmaları (`max(v,5)`, `max(cosγ,0,3)`) | Test 12 |
| Stall eşikte titreme | 1A | Histerezis (`nextStalled`) | Test 3 doğrudan |
| Stall'da burun/kanat düşmesi | 1A | Aynı alt adımda uygulama | Test 3 |
| Termal üstte/yerde sönme | 1A | Zarf formülü (PLAN.md bölüm 6) | Test 6 |
| İkili ihlalde çarpma sebebi | 2A | Öncelik tablosu (`classifyTouchdown`) | Test 7 |
| İniş sonrası yuvarlanma zemini aşarsa | 2A | Sınır kırpma yuvarlanmada da uygulanır; `y` her adımda zemine oturtulur | Test 8, 9 |
| Dünya sınırı aşımı | 2A | 3900 m kırpma + `outOfBounds` | Test 9 |
| `terrainAt` ızgara dışı | 1B | Kenar hücresine kırpma, NaN yok | Kod + manuel sınır |
| Eğim hesabı hücre sınırında | 1B | Sonlu fark aynı örnekleyiciyi ±5 m kullanır | Kod incelemesi |
| Ters Euler işareti | 2B + 3 | YXZ tablosu; işaret kontrolü | Manuel işaret maddesi |
| Takılı tuş (blur/Alt+Tab) | 3 | Tuş seti temizlenir; `flying` ise oto-pause | Manuel Alt+Tab maddesi |
| Sekme gizlenince dt sıçraması | 3 | 33 ms kırpma + `lastTime` sıfırlama | Manuel madde |
| Auto-repeat tuş | 3 | Tekrar yok sayılır | Kod |
| Ctrl/Cmd combos | 3 | Modifiersız tuşlar işlenir | Kod |
| Wheel sayfayı kaydırır | 3 | `{ passive: false }` + normalize + ≤4 m/olay | Manuel tekerlek maddesi |
| Hayalet sürükleme (pointercancel) | 3 | Üç bitiş olayı da dinlenir; tek pointerId izlenir | Kod |
| Kamera zemine girer | 3 | Hedef ve sonuç konumuna +1,5 m kırpma | Manuel alçak geçiş |
| `C` geçişinde sıçrama | 3 | Küresel koordinatlar mevcut konumdan türetilir | Manuel `C` maddesi |
| Resize/DPR değişimi | 3 | `ResizeObserver` + `setSize` | Manuel resize maddesi |
| WebGL yok / bağlam kaybı | 0 + 3 | Açıklama metni; `contextlost` ipucu, `contextrestored` bildirimi | Kod; manuel (varsa) |
| HMR çift döngü (dev) | 3 | `hot.dispose` temizliği | Devde iki kayıtta tek döngü (gözlem) |
| Yardım kartı ilk girişte kapanmaz | 2C + 3 | `dismissHelpOnFlightInput` Wave 3'te ilk WASD/ok/QE'de çağrılır | Manuel liste |
| Terminal modda HUD yanıltması | 2C | Vario 0'a söner; STALL/TERMAL/süzülüş gizli; uyarı renkleri kapalı | Manuel iniş/çarpma maddeleri |
| Sayı biçimi zıplaması | 1C | `tabular-nums` + `Intl` tr-TR önbellekli biçimleyiciler | Görsel denetim |
| `prefers-reduced-motion` | 1C | Yanıp sönme sabit renge döner | Medya sorgusu + görsel |
| Dokunmatik (klavyesiz) | 1C + 3 | Rozet; sürükleme yine çalışır | Cihaz emülasyonu maddesi |
| Ses bağlamı askıda takılır | 4A | Girdi anında `resume()`; tembel kurulum | Manuel dinleme (varsa) |
| Ses pause'da sürer | 4A | Moda göre gain 0 | Manuel dinleme (varsa) |
| Ağaç iniş alanına düşer | 4B | Ova/termal/eğim dışlama + tohumlu yerleşim | Görsel denetim |
| Build alt yoldan açılmaz | 0 + 4C | `base: './'`; preview doğrulaması | Wave 5 kanıtı |

## 10. Dosya sahipliği matrisi

| Dosya | Wave 0 | Wave 1 | Wave 2 | Wave 3 | Wave 4 | Wave 5 |
|---|---|---|---|---|---|---|
| `index.html` | sahip | 1C | — | küçük ek (entegratör) | — | — |
| `src/flightModel.ts` | iskelet | 1A | 2A | — | — | — |
| `src/flightModel.test.ts` | — | 1A | 2A | — | — | koşar |
| `src/world.ts` | iskelet | 1B | 2B | — | 4B | — |
| `src/hud.ts` | iskelet | 1C | 2C | — | — | — |
| `src/style.css` | iskelet | 1C | 2C | — | — | — |
| `src/main.ts` | — | — | — | sahip | çağrı noktaları (entegratör) | — |
| `src/audio.ts` | — | — | — | yer tutucu çağrı (entegratör) | 4A | — |
| `README.md` | — | — | — | — | 4C | doğrulama |

Kural: bir hücredeki sahip dışında hiçbir birim o dosyaya yazmaz. Dikiş değişikliği gerekirse iş durur,
Wave 0 arayüzü güncellenir ve tüm aktif birimler bilgilendirilir.

## 11. Subagent görev şablonu (her birimde aynen doldurulur)

```
Birim: <1A|1B|1C|2A|2B|2C|4A|4B|4C>
Görev özeti: <tek cümle>
Önce oku: [PRD.md ilgili FR] [PLAN.md bölüm X] [AGENTS.md değişmezler]
Sahip olduğun dosyalar: <liste>  (bunların dışında hiçbir dosyayı değiştirme)
Bağımlılık kilidi: yeni bağımlılık ekleme; package.json'a dokunma.
Arayüzler: Wave 0'daki imzaları değiştirme. İhtiyaç duyarsan işi durdur ve entegratöre bildir.
Teslim: <iş listesi> — bitince yalnızca kendi test dosyana ait testi koş, sonucu raporla.
Rapor biçimi: değişen dosyalar, koşulan test ve çıktısı, bilinen eksikler.
```

Önerilen atamalar: 1A/2A/1B/2B → `general`; 1C/2C/4A/4C → `cavecrew-builder` (sınırlı dosya kapsamı);
Wave 3 → ana ajan ya da tek `general` + entegratör incelemesi; Wave 5 gözden geçirmesi → `cavecrew-reviewer`
salt-okunur. Paralel dalgalar aynı mesajda birden çok subagent çağrısıyla başlatılır; test koşulları
Wave 1/2'de birim sahiplerine, tam paket entegratöre aittir.

## 12. Riskler (paralel çalışma)

| Risk | Azaltma |
|---|---|
| Wave 0 arayüzleri erken dondurulur, birim gerçek ihtiyacı geç fark eder | İmzalar PLAN.md'ye sadıktır; değişiklik yalnız Wave 0 dönüşüyle ve tüm birimlere bildirimle |
| İki birim aynı dosyada sessizce çakışır | Sahiplik matrisi (bölüm 10); entegratör her wave'de diff okur |
| Birimler farklı `CONFIG`/sabit varsayar | Sabit değerleri kopyalamak yasak; her birim `CONFIG`/`THERMALS` import eder |
| Paralel test/build yarışı (`node_modules`, `dist`) | Tam paket yalnız entegratörde; birimler yalnız kendi testini koşar |
| Entegrasyon Wave 3'e yığılır | Her wave sonunda entegrasyon + commit; Wave 3 yalnız halihazırda kanıtlanmış parçaları bağlar |
