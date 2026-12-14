# Planör Simülatörü

Tarayıcıda çalışan 3D planör (süzülüş) simülatörü. **Durum: plan aşaması** — uygulama kodu henüz yazılmadı.

- Ayrıntılı plan, mimari ve uçuş modeli: [PLAN.md](PLAN.md)
- Seçilen teknolojiler: Vite + TypeScript + Three.js (WebGL), fizik tarafı özel/yaprak testli model

Plan onaylandıktan sonra şu komutlar çalışacak:

```bash
npm install
npm run dev    # geliştirme sunucusu
npm test       # uçuş modeli birim testleri
npm run build  # statik çıktı
```
