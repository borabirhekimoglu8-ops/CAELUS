---
name: caelus-design-system
description: CAELUS arayüz tasarım kuralları (renk, yazı tipi, yerleşim, bileşenler, harita, 3D, grafik, dil). Herhangi bir React bileşeni, CSS, ekran, rapor, tablo, harita katmanı, 3D sahne ya da görsel değiştirmeden önce kullan. Yeni bir ekran tasarlanacaksa önce caelus-design-inspiration becerisini çalıştır.
---

# CAELUS Kurumsal Tasarım Sistemi

## Kaynaklar (sırayla bağlayıcı)

1. `.agents/rules/caelus-visual-proof-gate.md` ve `.agents/skills/caelus-visual-audit` (görsel kanıt kapısı)
2. `design/design_tokens.json` (renk, yazı tipi, bellek bütçesi)
3. `src/styles/tokens.css`, `src/theme/caelusPalette.ts`, `src/theme/ecdisPalettes.ts` (koddaki karşılıkları)
4. `public/brand/brand_manifest.json` ve gündüz / alacakaranlık / gece logoları

Renk ya da ölçü uydurma. Bir değer bu dosyalarda yoksa ekleme önerisini kullanıcıya getir.

## Genel görünüm

- Sade, açık, kurumsal. Varsayılan açık tema: beyaz yüzey, ince `1px` kenarlık, koyu lacivert metin, tek kurumsal vurgu rengi, durum renkleri yalnızca durum için (güvenli, uyarı, kritik).
- Gece kullanımı için koyu tema yalnızca açıkça istenirse ve `ecdisPalettes.ts` içindeki gece paletiyle; parlama, ışıma yok.
- Yazı tipi: Inter, yerel paketlenmiş (Latin + Türkçe alt kümesi). Dışarıdan font yükleme yok.
- Sayılar: `font-variant-numeric: tabular-nums`, birim her zaman sayının yanında (kn, NM, m, t, €).
- Boşluk ızgarası: `8px / 16px / 24px`. Gölge yok.

## Bileşen kalıpları

- **Alt kartlar:** Üst menü yok. Ana gezinme kaydırılabilir alt kartlarla. Her kartta tek başlık, tek ana sayı ya da durum, en fazla bir eylem.
- **Gösterge kutusu (KPI):** Etiket üstte küçük, değer büyük ve `tabular-nums`, altında kaynak ve zaman damgası ("Open-Meteo, 14:05 UTC").
- **Tablo:** Sayı sütunları sağa hizalı, satır yüksekliği sabit, zebra yok, ince ayırıcı çizgi.
- **Kanıt çekmecesi:** Her hesaplanan sonuçta "Neden?" bağlantısı; kaynak, zaman damgası, SHA-256 ve doğrulama sonucu burada görünür.
- **Boş ve çevrimdışı durum:** Uydurma değer yok. "Veri yok" ya da "ÇEVRİMDIŞI ÖNBELLEK (Son Canlı: <tarih>)".

## Harita

- MapLibre v5 + yerel PMTiles. Deniz ve kara renkleri `design_tokens.json` içindeki `sea_shallow` / `sea_deep` değerlerinden.
- Gündüz / alacakaranlık / gece görünümü `ecdisPalettes.ts` ile; deniz haritası sembolleri ve renkleri için IHO S-52 sunum kurallarını örnek al.
- Rotalar karadan geçmez (searoute / Marnet). Gemi hedefleri gerçek AIS konumundan.

## 3D ve görseller

- Gemi: gerçek `.glb` modeli ya da gerçek fotoğraf. Kodla çizilmiş kutu ya da silindir gemi yasak.
- Fotoğraflar: kaynağı ve lisansı belli (ör. Wikimedia Commons), atıf kanıt çekmecesinde.
- Tek `WebGLRenderer`; `design_tokens.json` içindeki VRAM bütçesini ve `dpr_cap` değerini aşma. Geliştirme bilgisayarı Intel Iris Xe tümleşik grafikli.

## Grafikler

Çizgi, sütun ve alan grafiklerinde tek vurgu rengi, gri yardımcı çizgiler, eksende birim. Pasta ve 3D grafik yok. Renk körlüğüne dayanıklı durum renkleri.

## Yasaklar

- Neon, parlayan camgöbeği/macenta/mor kenarlıklar, mor-mavi yapay zeka gradyanları
- Bilimkurgu HUD köşeleri, tarama çizgileri, hacker terminali efekti, yüzen cam lekeleri
- Butonlarda, tablolarda, gösterge başlıklarında emoji
- "SYSTEM ONLINE // TACTICAL" gibi sahte rozetler, yapay zeka filigranları
- Canvas ile çizilmiş sahte dalga ya da radar arka planı
- Yasaklı ifadeler: "komuta alanı", "egemen komuta", "yeni nesil", "operasyon resmi", "taktik", "asistan", "devrimsel", "sinerji"
- Yalnızca renk/token boyayıp eski yerleşimi bırakmak (görsel kanıt kapısı bunu yasaklar)

## Dil

Arayüz metni sade Türkçe, teknik kısaltma yok; kısaltma gerekiyorsa ilk geçtiği yerde açık yazılır. Diğer diller `src/i18n` üzerinden, eksik çeviri `npm run audit:i18n` ile yakalanır.

## Silme yok

Hiçbir işlev, buton, sekme, çekmece, `data-testid` ya da dışa aktarma tasarım değişikliği sırasında silinmez; yeni yerleşime taşınır. Önce ve sonra işlev listesini karşılaştır.

## Kontrol

1. `npm run audit:i18n`
2. `npm run dev` açıkken `node .agents/skills/caelus-visual-audit/scripts/visual-proof-gate.mjs --url http://localhost:5173`
3. `audit-artifacts/visual-proof/` altındaki 3 PNG'yi açıp gözle incele.

## Çelişki notu

`AGENTS.md` içindeki v6 kuralı (`#000000` / `#FFFFFF` geçişi, `0px` köşe) ile `design/design_tokens.json` (açık tema, `#0369A1` vurgu) tam örtüşmüyor. Bir ekranda hangisinin geçerli olduğundan emin değilsen kodu değiştirmeden önce kullanıcıya sor.
