# Planör Simülatörü — Ürün Gereksinim Dokümanı (PRD)

- **Durum:** Onaylandı (rev. 2)
- **Tarih:** 2026-12-14
- **Repo:** `kaanyaren/planor` (private)
- **Teknik plan:** [PLAN.md](PLAN.md) — denklemler, sabitler, dosya mimarisi ve adım sırası oradadır.
  Bu doküman **ürünün neyi ve niçin** yaptığını tanımlar; çelişki çıkarsa önce bu doküman, sonra PLAN.md güncellenir.

---

## 1. Özet

Tarayıcıda hiç kurulum yapmadan açılan, tek oyunculu bir 3D süzülüş (planör) deneyimi.
Oyuncu motoru olmayan bir planörü bir vadide uçurur: hızını ve burun açısını yönetir, yükselen
hava kolonu (termal) bulup irtifa kazanır, uzağa süzülür ve düz bir ovaya yumuşak iniş yapmaya çalışır.

Ürünün vaadi: **"Aç, hemen uç; termali bul, yüksel, süzül, yumuşak in."**
Kurulum yok, hesap yok, indirme yok. Sayfa açılır, yardım kartı görünür, ilk tuşla uçuş başlar.

## 2. Problem ve fırsat

- Uçuş simülatörleri genelde ağırdır (büyük indirmeler, kurulum, hesap). Süzülüşün sakin, motorsuz
  hissini tarayıcıda anında sunan hafif bir deneyim yoktur.
- Planör ve termal kavramı merak uyandırır ancak öğrenme eşiği yüksektir. Oyunlaştırılmış,
  geri bildirimli (vario, süzülüş oranı, STALL uyarısı) güvenli bir alıştırma alanı değerlidir.

## 3. Hedefler ve başarı ölçütleri

Uygulama telemetri göndermez; başarı ölçütleri **5 kişilik kullanıcı denemesinde** gözlenir:

| # | Hedef | Ölçüt (deneme gözlemi) |
|---|---|---|
| G1 | İlk 10 saniyede anlama | Yardım kartını okuyan denek, yön tuşlarının etkisini yardımsız doğru tahmin eder |
| G2 | Eller serbest rahatlık | Çubuk bırakıldığında planörün dalışa girmediğini denek fark eder ("kendi kendine uçuyor") |
| G3 | Termal keşfi | Denek, spawn'ın kuzeyindeki ilk termali 60 saniye içinde bulur ve en az +100 m yükselir |
| G4 | İniş öğrenilebilirliği | İkinci denemede denek yumuşak iniş yapar veya sert iniş sebebini doğru söyler |
| G5 | Performans | Orta seviye laptop’ta 2 dakika kesintisiz uçuş; Chrome FPS metresinde ortalama ≥55 FPS ve gözle görülür takılma yok |

## 4. Hedef kullanıcılar

| Persona | Kim | Beklenti |
|---|---|---|
| Meraklı yeni başlayan | Hayatında hiç simülatör oynamamış | Yardımla 1 dakikada uçsun, korkmadan denesin |
| Havacılık meraklısı | Planör/süzülüş seven | Trim hissi, stall ve termal davranışı inandırıcı olsun |
| Öğrenci / öğretmen | Fizik, enerji dönüşümü anlatan | Lift/drag, süzülüş oranı gibi kavramlar HUD’da görünür olsun |

Ortak gereksinim: masaüstü klavye (dokunmatik uçuş kontrolü MVP dışı). Mobil ziyaretçiye dürüst bir
"klavye gerektirir" rozeti gösterilir.

## 5. Kullanıcı senaryoları

- **US-1 İlk uçuş:** Sayfayı açar, yardım kartını görür, `W/A/S/D` ile planörü kaldırır; çubuğu bırakınca
  planörün 90 km/h civarında kendi kendine süzüldüğünü görür.
- **US-2 Termal bulma:** Kuzeydeki ilk termale uçar; vario yeşile döner, "TERMAL" etiketi çıkar, irtifa artar.
  Termalden çıkınca süzülüş oranını görür ve hızını yönetir.
- **US-3 Yumuşak iniş:** Ovaya 80–90 km/h, kanatlar düz yaklaşır; yuvarlanma ile durur, istatistik kartı
  (süre, mesafe, azami irtifa) görünür; `R` ile yeniden uçar.
- **US-4 Çarpma ve öğrenme:** Sert iniş veya yatışla temas → sebep metni ("Çok sert iniş", "Yatışla temas");
  denek hatayı anlar, `R` ile tekrar dener.
- **US-5 Mola ve bakış:** `P` ile durdurur, farenin etrafında döndürür; sekmeden ayrılınca oyun kendi
  duraklatır — dönüşte sıçrama yaşamaz.

## 6. Fonksiyonel gereksinimler

Öncelik: **M** = MVP şartı (olmazsa sürüm çıkmaz), **S** = olmalı (MVP cilası), **C** = olabilir (sonraki aşama).

### Uçuş ve fizik hissi

| ID | Gereksinim | Öncelik | Kabul ölçütü |
|---|---|---|---|
| FR-F1 | Pitch/roll/yaw girdisi doğru işaretle ve gözle görülür gecikme olmadan tutuma yansır | M | PLAN.md test 4, 5 ve manuel işaret kontrolü |
| FR-F2 | Nötr çubukta trim süzülüşü (±2 m/s hız bandı, ~0,75 m/s batma) | M | PLAN.md test 1 (10 s, 600 adım) |
| FR-F3 | Burun aşağı hızlandırır, yukarı yavaşlatır; aşırı çekişte stall olur | M | Test 2, 3 |
| FR-F4 | Stall’dan kurtuluş çubuğu itmekle olur; histerezis titremeyi önler | M | Test 3 |
| FR-F5 | Yatış dönüş üretir ve dönüş batmayı artırır | M | Test 4 |
| FR-F6 | Temasta tek doğru sonuç: yumuşak iniş veya öncelikli tek çarpma sebebi | M | Test 7 + PLAN.md zemin tablosu |
| FR-F7 | İniş sonrası kısa yuvarlanma ve donmuş istatistikler | M | Test 8 |
| FR-F8 | Motor, yakıt ve akrobasi yoktur | M | Kapsam dışı (bölüm 9) |

### Dünya

| ID | Gereksinim | Öncelik | Kabul ölçütü |
|---|---|---|---|
| FR-E1 | 8×8 km prosedürel vadi, merkezde düz iniş ovası | M | Gözle; `terrainAt(0,0)` spawn'ı besler |
| FR-E2 | 6 termal kolonu; spawn'ın kuzeyinde öğretici ilk termal; termal görseli spawn'dan (700 m) sis içinde seçilebilir | M | Test 6; manuel spawn termali maddesi; görsel dil önerilerinde görünürlük |
| FR-E3 | Dünya sınırı 3900 m; aşılırsa uyarı ve kayan kırpma | M | Test 9 |
| FR-E4 | Görünen zemin ile çarpışma zemini aynı yüzeydir | M | Ortak üçgen bölünmesi (PLAN.md bölüm 6) |
| FR-E5 | Blob gölge ile iniş derinlik algısı | M | Alçak geçişte büyüyen/koyulaşan leke |
| FR-E6 | Prosedürel ağaçlar, degrade gökyüzü | C | Adım 10; atlanırsa MVP eksilmez |

### Geri bildirim (HUD)

| ID | Gereksinim | Öncelik | Kabul ölçütü |
|---|---|---|---|
| FR-H1 | Hız (km/h), AGL + MSL irtifa, vario (ok + renk), pusula; Türkçe sayı biçimi (ondalık virgül, binlik nokta, süre `dk:sn`, 60 dk üstü `sa:dk:sn`) | M | PLAN.md bölüm 8 biçimleri |
| FR-H2 | Süzülüş oranı termal dışında doğru gösterilir | M | Nötr süzülüşte ~33:1 bandı |
| FR-H3 | STALL ve BÖLGE SINIRI uyarıları | M | Stall'da kırmızı; 3600 m üstünde uyarı |
| FR-H4 | İniş/çarpma kartı: sebep + süre/mesafe/azami irtifa | M | Tüm sebep metinleri (PLAN.md tablosu) |
| FR-H5 | Yardım kartı ilk açılışta açık; ilk uçuş girdisinde veya `H` ile kapanır | M | Manuel liste |
| FR-H6 | Yaklaşma rehberi yardım metninde (hız, sink, kanat düz) | M | Yardım içeriği |
| FR-H7 | Duraklatma kartı (`P` ve otomatik duraklatmada) | M | Manuel Alt+Tab maddesi |
| FR-H8 | HUD yerleşimi: göstergeler kenarlara, merkez (ufuk ve planör) boş; paneller gökyüzü/zemin üzerinde yarı saydam zeminle ≥4,5:1 kontrast | M | Seçilen görsel dilde ve HUD adımında görsel denetim |
| FR-H9 | Rüzgâr ve vario sesi, `M` ile sessiz | C | Adım 10; uygulanmazsa `M` yardımda da yoktur |

### Kamera ve oturum

| ID | Gereksinim | Öncelik | Kabul ölçütü |
|---|---|---|---|
| FR-C1 | Takip kamera ufku düz tutar; sürükleme geçici ofset, tekerlek mesafe | M | Manuel liste |
| FR-C2 | Serbest yörünge (`C`) sıçramadan geçer | M | Manuel liste |
| FR-C3 | Kamera hiçbir durumda zemine girmez | M | Alçak geçiş maddesi |
| FR-C4 | Kamera modu göstergesi: geçişte kısa süreli etiket, HUD'da güncel mod | M | Manuel `C` maddesi |
| FR-S1 | `R` her modda deterministik başlangıca döner | M | Test 10 |
| FR-S2 | `P` yalnızca uçuş↔duraklatma; sekme gizlenince otomatik duraklatma | M | Test 11; manuel Alt+Tab maddesi |
| FR-S3 | Tuş düzeni (Q/F, AZERTY) fiziksel tuş konumuyla çalışır (`event.code`) | M | Manuel klavye düzeni maddesi |
| FR-S4 | Dokunmatik cihazda "klavye gerektirir" rozeti | M | Cihaz emülasyonu maddesi |
| FR-S5 | WebGL yoksa beyaz ekran yerine açıklama metni | M | Adım 1 kabul ölçütü |

## 7. İşlevsel olmayan gereksinimler

- **Performans:** 60 FPS hedefi; arazi ≤ 150k üçgen; pixel-ratio ≤ 2; post-processing ve gölge haritası yok.
- **Tarayıcı:** güncel evergreen tarayıcıların son iki ana sürümü; ES modülleri + WebGL şart.
- **Gizlilik/ağ:** sunucu yok, telemetri yok, harici font/asset isteği yok; uygulama yalnızca kendi statik
  dosyalarını ister, oyun sırasında ağ isteği yapmaz.
- **Erişilebilirlik:** vario oku renkle birlikte; `prefers-reduced-motion` altında yanıp sönme kapalı;
  `tabular-nums` ile rakamlar zıplamaz; metin dili Türkçe. Kamera sürükleme opsiyoneldir (çekirdek oyun
  sürükleme gerektirmez); HUD metni DOM'dadır, canvas `aria-label` ve metin açıklamasıyla tanımlanır.
- **Dağıtım:** `vite build` statik çıktısı her alt yoldan açılır (`base: './'`).

## 8. Temel ürün kararları

| Karar | Değer | Gerekçe |
|---|---|---|
| Pitch varsayılanı | Çek = burun yukarı (stick mantığı), tek sabit `INVERT_PITCH` ile çevrilebilir | Gerçek planör hissi; ilk kullanıcı denemesinde karıştırırsa çevrilir (PLAN.md bölüm 8) |
| Nötr çubuk | Trim açısı (+6°): eller serbest en iyi süzülüş | Yeni başlayan dalışla cezalandırılmaz; hedef G2 |
| İlk termal | Spawn'ın 700 m kuzeyi, en güçlülerden (3,2 m/s) | Keşif 60 saniye içinde olmalı (G3) |
| Ses | MVP dışı, adım 10'da opsiyonel cila | Görsel geri bildirim yeterli; ses MVP'yi geciktirmez |
| Gölge | Gölge haritası yok; blob gölge var | Performans + iniş algısı dengesi |
| Görsel dil | C · Spor Kontrast (kullanıcı seçimi, 2026-12-14): antrasit panel + turuncu (`#ff6b1a`) aksan, kalın italik rakamlar, köşeli paneller. Öneri maketi: `design-proposals/index.html` | HUD adımında (PLAN.md adım 6) palet/tipografi tokenları `style.css` değişkenlerine dökülür; sahne maketteki düz SVG değil, Three.js ile gerçek zamanlı 3D arazi ve planör modelidir |

## 9. Kapsam

**MVP'de var:** Tek vadi, 6 termal, prosedürel planör, trim'li süzülüş modeli, stall, HUD (hız/irtifa/vario/
süzülüş/pusula/uyarılar/istatistikler), yardım kartı, takip + serbest kamera, iniş/çarpma/yeniden başlatma.

**MVP'de yok:** Motorlu uçuş, çok oyunculu, ağ/servis kodu, gerçek arazi verisi, dış 3D/ses/font dosyaları,
rüzgâr ve yamaç kaldırma, akrobasi/spin, dokunmatik uçuş kontrolü, hesaplar ve ayar ekranları.

## 10. Sürüm kapısı (MVP "bitti" demeden önce)

0. Görsel dil seçilmiş ve yukarıdaki tabloda kayıtlı; HUD işi (PLAN.md adım 6) bu seçimden önce başlamaz.
1. PLAN.md bölüm 11'deki 12 otomatik testin tamamı yeşil.
2. Manuel kontrol listesinin tüm maddeleri işaretli (işaretler, eller serbest, klavye düzeni, alçak geçiş, `C`/`P`/`R`).
3. `npm run build` + `npm run preview` duman testi (1 dk kesintisiz uçuş, konsol hatasız).
4. Adım 10 (ses/gökyüzü/ağaç) uygulanmışsa `M` tuşu ve yardım metni senkron güncellenmiş.
5. `README.md`'deki komutlar gerçek durumla birebir aynı.

Kullanıcı denemesi kapısı: yukarıdaki maddeler sağlanırsa kullanıcı denemesi (bölüm 3) yapılır; G1–G5 ölçümlerine göre
`INVERT_PITCH`, termal güçleri ve iniş eşikleri PLAN.md `CONFIG` tablosundan ayarlanır — kod yapısı değişmez.

## 11. Riskler ve varsayımlar

| Risk / varsayım | Etki | Azaltma |
|---|---|---|
| Varsayım: kullanıcı masaüstü klavyesine sahip | Mobilde oynanamaz | Dürüst rozet (FR-S4); dokunmatik kontrol sonraki aşamada |
| Pitch yönü yeni başlayanı karıştırır | G1 başarısız | `INVERT_PITCH` tek sabit; denemede karar |
| Stall modeli fazla sert/affedici | G3/G4 zorlaşır | Test 3 sayısal aralıkları; eşikler `CONFIG`'te |
| Varsayım: WebGL'li güncel tarayıcı | Eski cihazda beyaz ekran | FR-S5 açıklama metni; destek tabanı bölüm 7 |
| Arazi yoğunluğu FPS'i düşürür | G5 başarısız | `GRID_N` 192'ye düşürülebilir (PLAN.md bölüm 6) |

## 12. Sonraki sürüm adayları (MVP sonrası)

Sıra PLAN.md bölüm 14'te aynen korunur: görev modu ve yerel skor, en yakın termale yön oku,
rüzgâr/yamaç kaldırma, dokunmatik joystick ve gamepad, hava freni, uçuş tekrarı, ikinci biyom, kokpit kamerası.
Her madde kendi plan adımıyla gelir; hiçbiri MVP sürüm kapısını bekletmez.
