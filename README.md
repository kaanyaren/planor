# Planör Simülatörü

Tarayıcıda çalışan 3D planör (süzülüş) simülatörü. **Aç, hemen uç; termali bul, yüksel, süzül, yumuşak in.**

## Çalıştırma

```bash
npm install      # bağımlılıklar (lockfile'dan)
npm run dev      # geliştirme sunucusu
npm test         # Vitest (uçuş modeli)
npm run build    # statik dağıtım çıktısı (dist/)
npm run preview  # build çıktısını yerelde sun (isteğe bağlı doğrulama)
```

## Kontroller

| Girdi | İşlev |
|---|---|
| `W` / `↑` | Burun aşağı |
| `S` / `↓` | Burun yukarı |
| `A` / `←` | Sola yatış |
| `D` / `→` | Sağa yatış |
| `Q` / `E` | İstikamet dümeni (sol/sağ) |
| `R` | Uçuşu sıfırla |
| `P` | Duraklat / devam |
| `C` | Kamera modu: takip ↔ serbest yörünge |
| `H` | Yardım overlay'i aç/kapat |
| `M` | Sesi aç/kapat |
| Fare sürükle | Bakış / kamera yörüngesi |
| Tekerlek | Kamera mesafesi |

## Nasıl oynanır

- Çubuğu bırakırsan planör trim'de kendi kendine süzülür; eller serbest uçabilirsin.
- Spawn'ın kuzeyinde ilk termal var: içine gir, vario yeşile dönsün ve yüksel. Termalden çıkınca süzülüş oranını görüp hızını yönet.
- İniş rehberi: 80–90 km/h, kanatlar düz, düz ovaya yaklaş. Çok sert iniş veya yatışla temas çarpma sayılır; `R` ile tekrar uç.

## Görsel dil

Tema: **C · Spor Kontrast** (antrasit panel + turuncu aksan). Her şey prosedürel üretilir; dış asset ve harici font yoktur, sistem fontu kullanılır.

## Mimari

- `src/flightModel.ts` — saf uçuş fiziği (Three.js/DOM yok)
- `src/world.ts` — Three.js sahnesi: arazi, planör modeli, termal görselleri
- `src/hud.ts` — DOM göstergeleri ve Türkçe kullanıcı metinleri
- `src/main.ts` — oyun döngüsü, kamera, girdi (klavye/pointer/wheel)
- `src/audio.ts` — prosedürel ses (Web Audio, dış ses dosyası yok)

Ayrıntılar: [PLAN.md](PLAN.md) · [PRD.md](PRD.md) · [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md)

## Dağıtım

`npm run build` çıktısı `dist/` klasörüne yazılır. Vite `base: './'` kullanır; çıktı herhangi bir alt yoldan veya GitHub Pages'dan açılabilir. `main` dalına push'ta GitHub Actions, `dist/` çıktısını GitHub Pages'a yayınlar.
