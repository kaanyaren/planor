# Sürüm Kapısı Kanıtı (Wave 5)

Tarih: 2026-12-14. Kapsam: PRD.md bölüm 10 kapı maddeleri 0-5 + IMPLEMENTATION_PLAN.md Wave 5.
Bu dosya Wave 5'te oluşturuldu; sonrasında yapılacak 5 tarayıcı iterasyonu bulguları eklendikçe güncellenir.

## Kapı maddeleri

| # | Madde | Kanıt | Durum |
|---|---|---|---|
| 0 | Görsel dil kaydı | PRD.md bölüm 8 karar tablosu: C · Spor Kontrast seçildi (madde README + style.css tokenlarıyla uyumlu) | ✓ |
| 1 | Tam test paketi | `npm test` → 26/26 geçti (PLAN.md bölüm 11 testleri 1-12 + başlangıç/girdi savunması) | ✓ |
| 2 | Manuel liste (PLAN §11) | Aşağıdaki "doğrulananlar" + "iterasyonda doğrulanacaklar" | kısmen |
| 3 | build + preview duman | `npm run build` ✓; `dist/index.html` göreli yol (`./assets/...`) ile alt yoldan açılıyor; preview 200 + konsol hatasız | ✓ |
| 4 | Ses senkronu | AudioContext ilk girdide kuruluyor, M toggle hatasız (konsol temiz). **Bilinen eksik:** yardım kartında M satırı yok (reviewer 🔴) — İterasyon 1'de düzeltilecek | kısmen |
| 5 | README doğrulaması | Komutlar package.json ile birebir, linkler canlı (PLAN/PRD/IMPLEMENTATION_PLAN) | ✓ |

## Ölçümler

- FPS: 60,1 fps (5 sn, 301 kare, preview build, tarayıcı sekmesi görünür durumda ölçüm; 2 dk ölçüm iterasyonlarda tekrarlanacak). Hedef ≥55 (PRD G5).
- Açılış: konsol hatasız (Wave 3-4 tarayıcı kontrollerinde `console` errorsOnly boş).

## Tarayıcıda doğrulananlar (Wave 1-4 entegrasyonları)

- Eller serbest trim: 5 sn'de hız 91 km/h, vario −0,8 m/s, süzülüş 31:1, irtifa kaybı yalnız ~3 m.
- İşaretler: D → sağa yatış + heading artışı (pusula 003°→); S basılı → hız düşüşü (86 km/h), STALL uyarısı, bırakınca kurtuluş; A/W/Q/E aynı sözleşmeyle (fizik testleri 4-5 + Euler tablosu).
- Heading 90° → burun doğu; roll +30° → sağ kanat alçak; pitch +20° → burun yukarı (Wave 2 harness görüntüleri).
- Yardım kartı ilk açılışta açık; ilk uçuş girdisinde kapanma hud reset/dismiss akışında; H aç/kapat (hud dinleyicisi).
- P duraklat/devam, R deterministik reset (00:00 istatistik), C serbest kamera + "Kamera: Serbest" etiketi.
- Sekme gizlenince/blurdа oto-pause + tuş temizleme (arka plan sekmesinde gözlendi; dönüşte lastTime sıfırlandığı için sıçrama yok).
- Spawn termali (0,−700) silindiri + tepe bulutu spawn'dan seçilebiliyor; TERMAL etiketi ve vario davranışı fizik testiyle (test 6).
- M tuşu: ses bağlamı tembel kuruluyor, konsol hatası yok.

## İterasyonlarda doğrulanacaklar (5 tur, tarayıcıyla)

- Yumuşak/sert inişin tam uçuş döngüsüyle tarayıcıda oynanması (sonuç kartı + yuvarlanma görseli).
- Alçak geçişte kamera zemin kırpması + blob gölge büyümesi.
- Tekerlek mesafe, sürükleme bakış ofseti sönümü, C geçişinde sıçramasızlık.
- Pencere resize/DPR, <640px düzeni, dokunmatik rozet (emülasyon).
- Türkçe F klavye düzeninde event.code davranışının gözle teyidi (kod incelemesi + mümkünse emülasyon).
- 2 dk kesintisiz uçuşta FPS ortalaması.

## Reviewer bulguları (cavecrew-reviewer, Wave 5)

1. 🔴 hud.ts: yardım kartında M satırı yok → İterasyon 1.
2. 🟡 pages.yml: izinleri deploy job'ına taşı + deploy öncesi `npm test` → İterasyon 1.
3. 🟡 audio.ts: `interrupted` durumunda da resume → İterasyon 1.
4. 🟡 flightModel: landed geçiş anında da thermalLift=0 → İterasyon 1.
5. 🟡 hud KeyH dinleyicisi kaldırılamıyor (dev HMR) → tek dinleyici gardı, İterasyon 1.
6. 🟡 world heightAt tahsisleri → İterasyon 2 (performans).
7. 🟡 Termal puff'ları 30 mesh → InstancedMesh; ağaç üçgen bütçesi (PLAN §9 güncellenecek); bulut sprite sayısı → İterasyon 2-3.
8. ❓ PLAN hizalamaları (stall çıkışı kapsayıcı, test 9 adım sayısı) → bu commit'te düzeltildi.
9. 🔵 world renk eşikleri sihirli sayılar; main orbit çift clamp → İterasyon 1-2 küçük düzeltmeler.

## Kullanıcı denemesi kontrol listesi (PRD G1-G5)

- [ ] G1 İlk 10 sn anlama: yardım kartını okuyan denek yön tuşlarını doğru tahmin ediyor mu?
- [ ] G2 Eller serbest: çubuk bırakılınca planör dalışa girmiyor (kendi kendine uçuyor hissi).
- [ ] G3 Termal keşfi: spawn kuzeyi termal 60 sn içinde bulunuyor, en az +100 m yükseliniyor.
- [ ] G4 İniş öğrenilebilirliği: ikinci denemede yumuşak iniş veya doğru sebep söyleme.
- [ ] G5 Performans: orta seviye laptop'ta 2 dk kesintisiz ≥55 FPS, gözle takılma yok.
- Deneme sonrası aynı turda güncellenecekler: `INVERT_PITCH` (main.ts), `CONFIG` eşikleri (flightModel.ts), PLAN.md sabit tablosu.
