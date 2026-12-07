# CAELUS OS — Küresel Deterministik Denizcilik Komuta ve Fizibilite Platformu

**CAELUS OS**, standart kurumsal dizüstü bilgisayarlarda (Lenovo ThinkPad X1 Yoga / Intel Iris Xe) **%100 çevrimdışı (sıfır bulut, sıfır harici yapay zekâ API)** çalışacak şekilde tasarlanmış deterministik denizcilik rota, emniyet, finansal fizibilite, komuta ve ticari gelir yönetimi sistemidir.

## Temel Mimari İlkeler
- **Sıfır Halüsinasyon & Sıfır Bulut:** Tüm rota hesaplamaları, UKC/çökme emniyet ispatları, Monte Carlo kuyruk riski, bileşik kriz simülasyonları, oyun teorisi fiyat dengesi, Ed25519 seyir defteri imzalaması ve 4 dilli sesli asistan cihaz içinde yürür.
- **Tekil 3B Grafik Bütçesi (`WebGLRenderer === 1`):** Intel Iris Xe üzerinde 60+ FPS ve <%5 bellek sapması ile kararlı çalışma (`npm run audit:perf`).
- **4 Dil Desteği (`TR / EN / EL / FR`):** Tek tıkla tüm arayüz, sesli asistan ve PDF/HTML yönetici raporları çevrilir.
- **Yüksek Okunabilirlik (AAA >= 7:1):** Sıfır neon/cyberpunk efekt; tüm sayısal tablolarda `tabular-nums` hizalaması ve Köprüüstü ECDIS Gündüz / Alacakaranlık / Gece paletleri.

---

## ThinkPad Hızlı Kurulum ve Başlatma

### Windows (PowerShell)
```powershell
.\scripts\dev-bootstrap.ps1
```

### Linux / macOS
```bash
chmod +x scripts/dev-bootstrap.sh
./scripts/dev-bootstrap.sh
```

### Manuel Komutlar
```bash
npm install --legacy-peer-deps
npm run dev           # Geliştirme sunucusu (http://127.0.0.1:5173)
npm run build         # Tip denetimi + üretim paketi (dist/)
npm run test          # Tüm birim ve şema doğrulama testleri
npm run audit:video   # 1280x720 görsel regresyon + 0 çakışma + demo videosu
npm run audit:perf    # Intel Iris Xe FPS (>=45), RAM (<%5) ve WebGL (===1) bekçisi
```

---

## Klasör Yapısı Özeti
- `data/seeds/` — Küresel UN/LOCODE (12.677 liman), IACS (12 klas), Paris/Tokyo MoU (42 bayrak), IMO/AB mevzuatları, FAL 1–7 formları ve SOPEP/SAR/LOF acil durum şemaları.
- `data/geo/` — MedSECA, Kuzey Denizi/Baltık/ABD ECA poligonları, stratejik boğazlar ve denizaltı kablo/boru koridorları (`< 2 MB`).
- `data/templates/letters/` — 4 dilde resmi liman, gümrük, ikmal, kabotaj, acente ve AB 1177/2010 yolcu iade şablonları.
- `public/brand/` & `scripts/build-brand-assets.mjs` — CAELUS ambleminden otomatik favicon, PWA (192/512px), ECDIS Gündüz/Alacakaranlık/Gece varyantları ve rapor antetleri.
- `src/i18n/` — 4 dil sözlükleri ve CI eksik anahtar/jargon denetleyicisi.
- `src/ui/personalization/` — "Benim Masam" çalışma alanı ön ayarları, AAA white-label tema motoru ve kişisel karar isabet karnesi.
- `src/ui/marketing/` — Afiş/tarife üreticisi, B2B acente teklif kiti, kampanya zamanlama takvimi, yolcu temas haritası, güverte gelir ısı haritası, 4 persona fiyat simülatörü, boş koltuk kurtarma, 5 kartlık yönetici hikâyesi ve acente/yolcu kaçağı radarı.
- `docs/DATA_CONTRACTS.md` & `docs/templates/` — Veri şeması sözlüğü, tek A4 NATO DIANA Quad Chart ve 5-dk Lloyd's Lab sunum şablonu.
