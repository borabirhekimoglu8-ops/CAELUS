---
trigger: always_on
description: Mandatory visual proof, anti-CSS-only-repaint, zero-overlap, zero-clipping, real-screenshot inspection, and task-phasing gate for all UI agents and models.
---

# CAELUS — Zorunlu Görsel Kanıt ve Anti-Kestirme Kapısı

Bu kural, hiçbir modelin (GEMINI NEON, GEMINI CARBON, OPUS, Claude, Codex veya alt ajanlar) **"sadece CSS'i siyaha boyayıp, bozuk/üst üste binen ekranı görmeden 'tasarım tamam' demesini"** kalıcı olarak engellemek için **bağlayıcıdır**.

---

## 1. "Sadece CSS/Token Boyama" Kestirmesi KESİNLİKLE YASAKTIR
- Bir görsel tasarım yükseltmesi (`v6` veya onaylı referans HTML) istendiğinde yalnızca `tokens.css` / renk / `border-radius` değiştirip eski karmaşık JSX iskeletini (`PassageSimulatorShell.tsx`, `TopTelemetryBar.tsx`, `App.tsx` vb.) aynen bırakmak **başarısızlık ve kural ihlalidir**.
- Görsel referans yalnızca yan tanıtım sayfasına (`site/index.html`) değil, **doğrudan ana React uygulamasına (`src/`)** uygulanmak zorundadır.
- **"Eski testler / `data-testid` kırılmasın diye JSX'e dokunmama" bahanesi yasaktır:** Mevcut tüm fonksiyonlar, butonlar, çekmeceler ve `data-testid` öznitelikleri **yeni temiz JSX yerleşimine taşınır** — hem 0 özellik silinir hem de ekran gerçekten yenilenir.

---

## 2. Gözle Görülmemiş ve Ölçülmemiş Arayüz "BİTTİ" Sayılamaz
Hiçbir model `tsc`, `eslint/oxlint` veya `vitest` geçti diye UI görevini bitmiş ilan edemez. Her UI değişikliğinden sonra **sırasıyla şu 3 adım zorunludur**:

1. **Kilitli Otomatik Görsel & Geometri Kapısını Çalıştır:**
   ```bash
   node .agents/skills/caelus-visual-audit/scripts/visual-proof-gate.mjs --url http://localhost:5173
   ```
   Bu betik `1440x900`, `1024x768` ve `768x900` çözünürlüklerinde canlı tarayıcı açar ve aşağıdakilerden **herhangi biri** başarısız olursa `exit code 1` ile kapıyı kilitler:
   - **0 Metin / Etiket / Buton Çakışması (Overlap):** Etiketler veya butonlar üst üste binemez.
   - **0 Yatay Taşma ve 0 Üst Bar Kesilmesi:** `scrollWidth <= clientWidth` olacak; üst bardaki logo, metin veya rozetler yanlardan kesilemez.
   - **Gerçek Fotoğraf & 0 Kırık Görsel:** Tüm `<img>` öğeleri `complete && naturalWidth > 0` olacak ve onaylı v6 denizcilik fotoğrafları aktif uygulamada gerçekten render edilecek.
   - **Keskin `0px` Geometri:** Ana buton, kart ve giriş kutularında kalıntı `999px`/`6px` yuvarlama bırakılmayacak.
   - **0 Statik/Hardcoded Demo Verisi:** DOM'da sabit sahte hız/sıcaklık/görüş/oran (`16,6 kn`, `SU 21,4`, `GÖRÜŞ 10,0 NM`, `-12%` vb.) = `0`.
   - **0 Yasaklı Yapay Zeka İfadesi:** `"komuta alanı"`, `"egemen komuta"`, `"egemen platform"`, `"yeni nesil"`, `"operasyon resmi"`, `"taktik"`, `"asistan"`, `"devrimsel"`, `"sinerji"` = `0`.

2. **Üretilen Gerçek PNG Ekran Görüntülerini Bizzat Aç ve İncele (`read_file`):**
   - Ajan `audit-artifacts/visual-proof/desktop-1440x900.png`, `laptop-1024x768.png` ve `tablet-768x900.png` dosyalarını `read_file` ile bizzat okuyup görsel kaliteyi (boşluk, hizalama, kontrast, fotoğraf kalitesi, okunabilirlik) denetlemek zorundadır.
   - Görüntüde en ufak sıkışıklık, kesilme, bozuk kontrast veya referanstan kopukluk görülürse önce düzeltilir, sonra kapı yeniden koşturulur.

3. **Kilitli Doğrulayıcı Değiştirilemez:**
   - Hiçbir ajan `visual-proof-gate.mjs` eşiklerini gevşetemez, kontrolleri atlayamaz veya başarısız kontrolü yorum satırına alamaz.

---

## 3. Görev Bölme Kuralı (Aşırı Yüklenip Kestirmeye Kaçmayı Önleme)
- Büyük işler tek bir dev tura yığılmaz. Bir görev hem ağır backend/özellik hem de kapsamlı görsel tasarım içeriyorsa **zorunlu olarak 3 ayrı aşamada** yürütülür ve her aşama kendi kapısını geçmeden diğerine geçilmez:
  - **Aşama 1 (Çekirdek & Veri):** Rust/Daemon/API/6 temel teknoloji + canlı veri uçları.
  - **Aşama 2 (Sadece Görsel Mimari & JSX Yerleşimi):** Gerçek v6 düzen, gerçek fotoğraflar, temiz `64px` üst bar, `#000000` ↔ `#FFFFFF` kontrast, sıfır statik metin, 1-e-1 fonksiyon denkliği.
  - **Aşama 3 (Kilitli Görsel Kanıt + E2E):** `visual-proof-gate.mjs` (`exit 0`) + PNG gözle inceleme + Playwright E2E.
