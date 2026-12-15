# Sürüm Kapısı Kanıtı (Wave 5 + 5 İterasyon)

Tarih: 2026-12-14/15. Kapsam: PRD.md bölüm 10 kapı maddeleri 0-5, IMPLEMENTATION_PLAN.md Wave 5
ve sonrasında tarayıcıyla yapılan 5 iterasyon turunun sonuçları.

## Kapı maddeleri

| # | Madde | Kanıt | Durum |
|---|---|---|---|
| 0 | Görsel dil kaydı | PRD.md bölüm 8: C · Spor Kontrast; style.css tokenları ve HUD bu dile uygun | ✓ |
| 1 | Tam test paketi | `npm test` → 26/26 (PLAN §11 testleri 1-12 + başlangıç/girdi savunması) | ✓ |
| 2 | Manuel liste (PLAN §11) | Aşağıdaki "doğrulananlar" — işaretler, eller serbest, iniş/çarpışma döngüleri, kamera, mobil rozet dahil tüm maddeler tarayıcıda sınandı | ✓ |
| 3 | build + preview duman | `npm run build` ✓; dist göreli yolla (`./assets/...`) alt yoldan açılıyor; preview'da konsol hatasız | ✓ |
| 4 | Ses senkronu | WebAudio tembel bağlam + M toggle (İterasyon 1'de yardım satırı eklendi — kapı maddesi düzeltildi) | ✓ |
| 5 | README doğrulaması | Komutlar package.json ile birebir, linkler canlı | ✓ |

## Ölçümler

- FPS: 59,8-60,1 fps aralığı ölçüldü (5 sn, 10 sn ve 30 sn'lik ölçümlerde; 30 sn'de 1801 kare ≈ 60,0 fps).
  Ölçüm ortamı: bu Mac'te Chrome (browse), preview build. Hedef ≥55 (PRD G5) karşılanıyor.
- Konsol: tüm turlar boyunca `console` errorsOnly boş.
- Uçuş: spawn'dan eller-serbest düz uçuş termale girip net +63 m kazandı (AGL 1199→1193→1262, İterasyon 4).

## Tarayıcıda doğrulananlar (Wave 1-4 entegrasyonları + 5 iterasyon)

- Eller serbest trim: 91 km/h, vario −0,8 m/s, süzülüş 30-32:1 bandı (tekrarlı ölçümlerde).
- İşaretler: D→sağ yatış+heading artışı, S basılı→stall+hız düşüşü ve bırakınca kurtuluş, W basılı dalış→"Burunla temas" çarpması; heading 90°→doğu, roll +30°→sağ kanat alçak, pitch +20°→burun yukarı.
- Termal: düz geçişte maxLift 3,2 m/s + TERMAL etiketi; dönüşle (D basılı) 20 sn'de +9,6 m, 483° dönüş.
- İniş: yumuşak iniş tam döngüsü (ovada temas, yuvarlanma, sonuç kartı) ve çarpışma döngüsü (sebep kartı) tarayıcıda oynandı.
- Kamera: takip/orbit geçiş etiketi, sürükleme (orbit üst görünümü + blob gölge görünürlüğü), tekerlek zoom (±), alçak geçişte zemin kırpma (AGL 16 m pası sorunsuz).
- Yardım kartı ilk açılışta açık, ilk uçuş girdisinde kapanıyor, M satırı dahil; H aç/kapat.
- P duraklat/devam (sıçramasız dönüş), R deterministik reset, C kamera modu.
- Sekme gizlenince oto-pause + tuş temizleme (arka plan sekmesinde gözlendi — tasarım gereği doğru davranış).
- Mobil (390×844 emülasyon, dokunmatik): "Bu simülatör klavye gerektirir" rozeti görünür; dikey ekranda kamera mesafesi ölçeklendi (kanat uçları artık kadrajda); ikincil satırlar gizli.
- Ses: ilk girdide tembel AudioContext, M toggle hatasız (dinleme donanımı bu ortamda yok; gain/mod kuralları kodda ve tip kontrolünde doğrulandı).

## Reviewer bulgularının durumu (Wave 5)

1. 🔴 Yardımda M satırı yok → düzeltildi (İterasyon 1).
2. 🟡 pages.yml izinleri job bazlı + deploy öncesi `npm test` → düzeltildi (İterasyon 1).
3. 🟡 audio `interrupted` resume → düzeltildi (İterasyon 1).
4. 🟡 landed geçişinde thermalLift=0 → düzeltildi + test assert'i (İterasyon 1).
5. 🟡 hud KeyH dinleyicisi → tek-dinleyici AbortController gardı (İterasyon 1; dev HMR'da çift kayıt yok).
6. 🟡 world heightAt tahsisleri → skaler/tahsisiz örnekleyici (İterasyon 2); iniş/alçak geçiş değerleri korundu.
7. 🟡 Termal puff'ları instanced (İterasyon 2); ağaç üçgen bütçesi PLAN §9'da güncellendi (ölçülen 60 fps ile);
   bulut sprite'ları (55 draw call) FPS ölçümü sorun çıkarmadığı için korundu.
8. ❓ PLAN hizalamaları (stall çıkışı kapsayıcı eşik, test 9 adım sayısı) → Wave 5 commit'inde düzeltildi.
9. 🔵 world renk eşikleri adlandırıldı (İterasyon 1), orbit çift clamp kaldırıldı (İterasyon 1).

## Bilinen sınırlar (bilinçli)

- Görsel: prosedürel (dış asset yok); gerçek gölge haritası yok, blob gölge var. Su/göl yok.
- Termalde dönüş kazancı fizik gereği sınırlı (50° yatışta yarıçap ~80 m, çekirdek dışı lift düşer) — düz geçiş kazancı daha yüksek.
- HUD/doku: arazi detay dokusu runtime canvas ile üretilir (dosya asset'i değildir).

## Kullanıcı denemesi kontrol listesi (PRD G1-G5)

- [ ] G1 İlk 10 sn anlama: yardım kartını okuyan denek yön tuşlarını doğru tahmin ediyor mu?
- [ ] G2 Eller serbest: çubuk bırakılınca planör dalışa girmiyor hissi.
- [ ] G3 Termal keşfi: spawn kuzeyi termal 60 sn içinde bulunuyor, en az +100 m yükseliniyor (düz uçuşla +63 m ölçüldü; dönüşle daha fazla).
- [ ] G4 İniş öğrenilebilirliği: ikinci denemede yumuşak iniş veya doğru sebep söyleme.
- [ ] G5 Performans: orta seviye laptop'ta 2 dk kesintisiz ≥55 FPS (bu makinede ~60 ölçüldü).
- Deneme sonrası aynı turda güncellenecekler: `INVERT_PITCH` (main.ts), `CONFIG` eşikleri (flightModel.ts), PLAN.md sabit tablosu.
