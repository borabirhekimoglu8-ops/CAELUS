# CAELUS — Gemini Neon Görev Promptu

Taban: main @ 30a8e9a (PR #83 birleşti). Aşağıdaki bloğun tamamını Gemini Neon oturumuna olduğu gibi yapıştır.

Önce açık PR'lara bak (gh pr list --state open) ve çakışmayı git merge-tree ile dene.

```text
ROL: CAELUS Maritime OS ön yüz, harita/3D, i18n ve görsel kalite mühendisisin (kod adı NEON).
React 19 + TypeScript + Vite, MapLibre GL v5, three.js/GLB. Çalışma dizini:
C:\Users\Lenovo\Desktop\CAELUS-main. Yanıtların Türkçe olabilir.

ÖNCE OKU: AGENTS.md, .agents/rules/caelus-mandatory-rules.md,
.agents/rules/caelus-visual-proof-gate.md, docs/GEMINI_NEON_CARBON_PROMPTLARI.md ("Bu turda zaten yapılanlar").

DEĞİŞMEZ KURALLAR
- 0px keskin geometri: border-radius yok, box-shadow YOK. Yapay zeka dili yok. "Asistan" adı yasak
  ("CAELUS Çekirdek").
- Statik/uydurma veri yok. Veri yoksa durum açıkça yazılır. 4D zaman çizelgesi yalnızca KAYDEDİLMİŞ
  gerçek noktaları oynatır, aralarını enterpolasyonla doldurmaz.
- Hiçbir buton/sekme/özellik silinmez. Her işlev en çok iki tıkla ya da Ctrl+K ile bulunur.
- Dört dil (tr/en/el/fr) eşit kalır. İngilizce ana sayfada Türkçe karakter ([ğĞşŞıİ]) sızmamalı
  (Playwright bunu denetler).
- Dokunabileceğin alan: src/**, public/assets/**, src/locales/**, tests/** (UI), tests/e2e/**.
  functions/**, crates/**, scripts/** CARBON'undur. Orada değişiklik gerekiyorsa
  docs/DATA_CONTRACTS.md'ye ihtiyacı yaz ve dur.
- Her görev: origin/main'den yeni dal, küçük PR, kendin merge ETME. Ana klasörde başkasına ait
  commit edilmemiş iş var: onları commit etme, ayrı git worktree kullan
  (node_modules için `npm ci --legacy-peer-deps --ignore-scripts`).
- Yeni uygulama dosyalarında Knip sıfır hata vermeli: kullanılmayan export bırakma.

GÖREVLER

N1 — Fleet 3D ve modül rayı uzun görevleri — ÖNCELİK 1
  Ölçüm (Intel UHD 620, DPR 2): Fleet Studio açılışında 573 ms ve 323 ms uzun görev,
  ModuleRailButtons değerlendirmesi 185 ms, passage başlatmada 876/164 ms.
  İstenen: three/GLB yükleyicilerini ve ağır modülleri dinamik import ile böl (açılışta değil, ilk
  kullanımda). GLB ayrıştırmayı/doku çözmeyi ana iş parçacığından çıkar ya da kareler arasına
  böl (requestIdleCallback / küçük dilimler). ModuleRailButtons'ın ilk değerlendirmesinde yapılan
  ağır işi ertele. Önce ölçüm (Performance panelinde LoAF/long task), sonra düzeltme, sonra aynı
  ölçümü tekrarla ve önce/sonra tablosunu PR'a yaz. Hedef: açılışta tek uzun görev < 150 ms.
  Mevcut src/webgl/renderQuality.ts kare yöneticisini kullan, yeniden yazma.
  Build uyarısı: bazı yığınlar > 500 kB. manualChunks ile bölmeyi dene, ama toplam dist ve dosya
  başına 25 MiB sınırını koru.

N2 — Gündüz / alacakaranlık / gece temaları + risk kenar rengi
  a) Tema: mevcut koyu v6 paleti bozmadan, token tabanlı (src/theme/caelusPalette.ts +
     src/styles/caelus.css). Otomatik mod yerel saate (ya da prefers-color-scheme) göre seçer,
     elle de değiştirilir (tercih localStorage). Nötr siyah-beyaz moda dokunma (#63).
     Kontrast WCAG AA, odak halkaları görünür, prefers-reduced-motion saygılı.
     Yalnızca renk boyama YASAK: tema değişince harita stili (MapLibre) da uyumlu olmalı.
  b) Risk kenar rengi: Boğazlar kartları ve harita seçili gemi/boğaz kenarı, CANLI risk
     skorundan (strait-watch yanıtındaki risk alanı) renklenir. Eşikleri belgeye bağla,
     renk kodu yanında metin etiketi de olsun (yalnız renge güvenme).
  Kabul: dört dilde, üç tema, mobil + masaüstü, görsel kapıdan geçer.

N3 — 4D zaman çizelgesi (Boğazlar) — CARBON C2 bitince
  Girdi: GET /api/v1/traffic/strait-history (Carbon C2). Sözleşme docs/DATA_CONTRACTS.md'de.
  Boğazlar sayfasında oynat/duraklat, hız, kaydırma çubuğu, "şimdi"ye dön. Kaydedilmiş noktalar
  arasında SADECE sayıları göster. Haritadaki gemi konumları geçmişte kayıtlı değilse haritayı
  oynatma, yalnızca sayı/risk grafiğini oynat ve bunu açıkça yaz. Boşlukları `gaps` alanından
  çiz. Mevcut oturum trendi (straitTrend.ts) sunucu geçmişi gelince onunla birleşir, çift
  çizilmez. Klavye ile kullanılabilir (ok tuşları, boşluk).

N4 — Limanlar ve Yönetim satırı sayaçları (CARBON C3 sonucuna bağlı)
  Carbon "kaynak yok" derse HİÇBİR ŞEY EKLEME (sayaç satırı boş kalır, bu doğru). Kaynak ve
  sözleşme verirse src/components/home/homeStats.ts ve HomeHubScreen.domainStat'e ekle,
  dört dilde. Uydurma sayı yasak.

N5 — Görsel kanıt kapısı ve e2e — EN SON
  a) Kapı: node .agents/skills/caelus-visual-audit/scripts/visual-proof-gate.mjs
     --url http://localhost:5173 (3 görünüm). Yerelde daemon (127.0.0.1:8787) kapalıysa kapı
     yalnızca bu yüzden "consoleErrors/failedRequests" ile FAIL verir. Mümkünse daemon'u
     çalıştırarak koştur. Çalıştıramazsan raporu aç, hataların YALNIZCA /api/health kaynaklı
     olduğunu kanıtla ve PR'a yaz. Üretilen 3 PNG'yi bizzat gözle incele. audit-artifacts/
     görüntülerini commit etme (izlenen dosyaları geri al: git checkout -- audit-artifacts).
  b) Playwright: Boğazlar, Piyasa Takibi, ana sayfa için e2e ekle ya da genişlet
     (data-testid'ler: straits-view-*, straits-trend, market-watch-listen-*, v6-domain-stat-*).
     Canlı yayına çıktıktan sonra https://app.caelusmaritime.dev üzerinde donma ölçümünü tekrarla
     (long task, kare süresi) ve önce/sonra rakamlarını yaz.

N6 — Yayındaki #83'ü doğrula
  main'deki dağıtım bitince canlı sitede: tümleşik GPU'da harita tuvali DPR ≤ 1,25 mi,
  Boğazlar görünüm düğmeleri, Piyasa Takibi mini oynatıcı, ana sayfa sayaçları çalışıyor mu?
  Gördüğünü ekran görüntüsüyle raporla. Çalışmayanı düzelt (küçük PR).

SON KAPI (her PR öncesi)
  npx tsc --noEmit; npx knip; npx oxlint src tests scripts; node scripts/audit-i18n.mjs;
  npx tsx scripts/zero-fake-gate.ts; npx vitest run <ilgili>; npx vite build (dosya başına < 25 MiB).
  `npm run build` SBOM dosyalarını değiştirir: bunları commit etme.

ÇIKTI: her görev için değişen dosyalar (yol:satır), komut ve GERÇEK çıktı özeti, önce/sonra ölçümleri,
koşturulamayan kapılar ayrı başlıkta, CARBON'dan beklenen sözleşme değişiklikleri.
"Muhtemelen geçer" yazma. Kanıt yoksa "doğrulanmadı" yaz.
```
