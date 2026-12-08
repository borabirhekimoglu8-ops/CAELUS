---
name: caelus-visual-audit
description: Mandatory visual proof, layout geometry collision detector, header clipping checker, real-photo verifier, anti-slop copy checker, and multi-viewport screenshot review skill for CAELUS. Run this skill before claiming ANY UI, CSS, layout, or design task is complete.
---

# CAELUS Görsel Kanıt ve Kalite Denetim Becerisi (`caelus-visual-audit`)

Bu beceri, arayüz geliştiren her ajan ve modelin **canlı tarayıcıda gerçek piksel ve DOM geometrisi doğrulaması** yapmasını zorunlu kılar.

## Ne Zaman Kullanılır?
- Herhangi bir React bileşeni, CSS, yerleşim, üst bar, harita, Filo Stüdyosu veya v6 tasarım değişikliğinden hemen sonra.
- Bir başka ajanın (ör. NEON) "tasarım bitti" iddiasını denetlerken (OPUS Orchestrator / Red-Team).

## Zorunlu 4 Adımlı Çalıştırma Protokolü

### Adım 1 — Canlı Uygulamanın Açık Olduğundan Emin Ol
Uygulama `http://localhost:5173` (veya `http://localhost:4173` preview) üzerinde çalışır durumda olmalıdır.

### Adım 2 — Kilitli Otomatik Geometri & Görsel Kapısını Çalıştır
```bash
node .agents/skills/caelus-visual-audit/scripts/visual-proof-gate.mjs --url http://localhost:5173
```
*(Daemon henüz kapalıysa yalnızca ağ denetimini ayırmak için `--allow-offline-daemon` eklenebilir; ancak yayın onayında bu bayrak kullanılamaz.)*

### Adım 3 — Üretilen Ekran Görüntülerini Bizzat Açıp Gözle Denetle
Kapı `audit-artifacts/visual-proof/` altına 3 çözünürlükte PNG kaydeder:
- `audit-artifacts/visual-proof/desktop-1440x900.png`
- `audit-artifacts/visual-proof/laptop-1024x768.png`
- `audit-artifacts/visual-proof/tablet-768x900.png`

**HER ÜÇ PNG'Yİ `read_file` İLE AÇIP İNCELE.** Yalnızca script çıktısına güvenme; insan gözüyle şunları doğrula:
1. Referans v6 kalitesi (Palantir × Anduril × SpaceX × NATO DIANA) gerçekten ekranda görünüyor mu? Yoksa sadece eski ekran siyaha mı boyanmış?
2. Üst bar tek satır, ferah ve kesilmeden okunuyor mu?
3. Gerçek denizcilik fotoğrafları net görünüyor mu (boş siyah boşluk veya bulanık kırpma yok)?
4. Hiçbir metin başka bir metnin, kenarlığın veya ikonun üstüne binmiyor mu?
5. Siyah operasyon yüzeyi ile beyaz kurumsal okuma yüzeyi arasında gerçek görsel hiyerarşi var mı?

### Adım 4 — Başarısızlıkta Kök Nedeni Düzelt ve Yeniden Koştur
Herhangi bir kontrol başarısız olursa (`exit code 1`) veya görsel incelemede kusur görünürse:
- **ASLA** `visual-proof-gate.mjs` eşiklerini gevşetme.
- **ASLA** mevcut fonksiyonları/butonları silerek ekranı boşaltma — düzenli hiyerarşi, responsive ızgara ve açılır çekmeceyle tüm işlevleri koruyarak çöz.
- Düzeltmeden sonra Adım 2 ve Adım 3'ü yeniden çalıştır; ancak `exit code 0` + temiz görsel kanıt alındığında görevi tamamlandı bildir.
