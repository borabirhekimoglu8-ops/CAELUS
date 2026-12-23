---
description: CAELUS repository-wide always-active engineering rules and verification gate.
---

# CAELUS — Proje Kök Kuralları (`AGENTS.md`)

Bu depoda çalışan her model ve ajan için `.agents/rules/caelus-mandatory-rules.md` kuralları **zorunlu ve bağlayıcıdır**.

## Özet Kırmızı Çizgiler
1. **Sıfır Taslak & Sıfır Statik Veri & Sıfır Etiket & Sıfır Fonksiyon/Kısım Silme:** Hiçbir modül, crate, ajan, endpoint, fonksiyon, buton, çekmece, sekme, form, dışa aktarma veya alt ekran silinemez ya da taslak bırakılamaz; mevcut her özellik eksiksiz şekilde yeni tasarıma adapte edilir. **Aşamalı gösterim serbesttir:** ikincil işlevler ilk ekrandan alınıp "Diğer" menüsüne, araç tepsisine, katlanır bölümlere veya Ctrl+K paletine taşınabilir; tek şart, her işlevin en fazla iki tıkla ya da Ctrl+K ile bulunabilmesidir (önce → sonra işlev listesi karşılaştırılır). **Hiçbir ekran veya metrik statik/hardcoded demo verisi içeremez** — her veri canlı web, resmi API/RSS/XML, AIS/NMEA ve yerel kaynak ajanlarından gerçek zamanlı akar (çevrimdışı modda yalnızca son gerçek canlı önbellek zaman damgasıyla gösterilir).
2. **6 Temel Teknoloji Tam Çalışır (Etiket Yasak):**
   - **Ada SPARK 2014:** `CAELUS_REQUIRE_NATIVE_SPARK=1`, gerçek GNAT + `gnatprove --level=2` (0 unproved VC, `c_fallback` yok).
   - **Lean 4:** `verification/lean4` (`lake build`, 0 `sorry`, temiz `AxiomAudit`) + `caelus_daemon` çalışma zamanı `KernelGate` doğrulaması.
   - **Ed25519 + ML-KEM-768:** `caelus_vault` `pq-hybrid` varsayılan etkin (`libcrux-ml-kem` FIPS 203 + X25519 + `libcrux-ed25519`) ve canlı kasa/CRDT/denetim mühürlemesi.
   - **MapLibre v5:** Gerçek `public/tiles/basemap.pmtiles`, `globe`/`mercator` geçişi, uydu/ECDIS katmanı ve canlı AIS hedefleri.
   - **OpenUSD:** Sahte `PXR-USDC` yok; standart `#usda 1.0` + 64-byte hizalı gerçek `.usdz` ve eksiksiz dokulu `.glb`.
   - **SBOM:** RFC 4122 UUID'li, npm + `cargo metadata` SPDX lisans + bağımlılık graflı, `Ed25519` imzalı CycloneDX 1.5 SBOM.
3. **`CAELUS Çekirdek` ("Asistan" Adı Yasak):** Gerçek LLM/SLM beynine bağlı merkezi orkestratör; kayıtlı uzman ajanları yönetir (bugün Deniz-Hava, Trafik, Mevzuat, Liman, Gemi Kimlik, Doğrulayıcı, Gözcü; liste `functions/api/v1/agents/registry.ts` içinde). Arayüz sabit bir ajan listesi göstermez; yalnızca gerçekten çalışmış ajanları gösterir, hiç çalışmamış olanlar katlanır bölümde kalır. Her ajan izole dar bağlam, katmanlı model yönlendirmesi, `SHA-256` önbellek ve sabit `max_steps`/maliyet tavanıyla çalışır.
4. **İnternet Araştırma Ajanı:** Geliştirmeler ve canlı denizcilik verileri için güncel, resmi ve en iyi kaynakları uyumlu yollarla çeker (CAPTCHA/WAF atlatılmaz; GPL/AGPL eklenmez).
5. **v6 Resmi Tasarım, Görsel Kanıt & Temiz Dil:** `0px` keskin geometri, Palantir/Anduril/SpaceX/NATO disiplini, gerçek kapsayıcı denizcilik fotoğrafları, sıfır yapay zeka dili. **Sadece CSS/token boyama yasaktır** (`.agents/rules/caelus-visual-proof-gate.md`). Her UI değişikliği `node .agents/skills/caelus-visual-audit/scripts/visual-proof-gate.mjs --url http://localhost:5173` kapısından (`exit 0`, 0 metin çakışması, 0 kesilen üst bar, 0 statik veri, gerçek fotoğraf kanıtı) geçip üretilen 3 PNG ekran görüntüsü bizzat gözle incelenmeden tamamlandı sayılamaz.
6. **Kilitli Doğrulayıcı — Test Geçmeden İş Bitmez:** Test eşikleri gevşetilmeden Rust, GNATprove, Lean 4 `lake build`, `cargo deny`, SBOM doğrulama, Vitest, build (`< 25 MiB`), `visual-proof-gate.mjs` ve canlı daemon bağlı Playwright E2E kapılarının tamamı geçmeden görev tamamlandı denilemez.

## Anayasa Ek Kuralları (Prompt 17)
Yukarıdaki kırmızı çizgilerle birlikte geçerlidir; çelişki görürsen işi durdur ve sahibine sor.
7. **Logo Kutsaldır:** CAELUS amblemi (`public/brand/caelus-logo.svg`, üç hilal, safir + altın) yeniden çizilmez, sadeleştirilmez, yeniden renklendirilmez. Işık, derinlik ve hareket yalnızca amblemin çevresinde ayrı katman olarak eklenir. **Onaylı İstisna (23 Aralık 2026 — Sahip Onayı):** Üst çubukta ve açılış sahnesinde amblemin üç hilali bayt-özdeş `public/brand/caelus-logo.svg` dosyasından çalışma anında okunarak pirinç lumboz çerçevesi, cam ardı gerçek saatli deniz ufku, üç boyutlu sırt ışığı ve su yansımasıyla gösterilir; `public/brand/caelus-logo.svg` dosyası bayt bayt değişmeden kalır, baskı/rapor/mühür çıktılarında özgün düz SVG kullanılır ve ECDIS gündüz/alacakaranlık/gece varyantları korunur. `tests/ui-pr5-ocean-intro.test.tsx` dosyanın bayt eşitliğini SHA-256 ile denetler.
8. **Önce Küresel:** Hiçbir özellik tek bir ülke için yapılmaz. Ülke kaynakları küresel bir listeye eklenti olarak girer; Türkiye bu listedeki bir kayıttır.
9. **Kırmızı Yok:** Her dal ve PR tüm denetimler yeşil olarak biter. Test atlanmaz, devre dışı bırakılmaz, eşiği gevşetilmez; kırmızı PR birleştirilmez.
10. **Yalnızca Batı Menşeli Modeller:** Yapay zekâ için yalnızca NVIDIA Nemotron, OpenAI gpt-oss, Google Gemma, Meta Llama, Mistral ve Microsoft modelleri kullanılır. Qwen, DeepSeek, GLM, Kimi, Yi, InternLM, Baichuan, MiniMax, BAAI ve diğer Çin menşeli modeller bulutta da yerelde de yasaktır. `tests/functions/core-western-models.test.ts` bu kuralı denetler.
11. **Ücretli Servis ve Anahtar Yok:** Sahibinin kart girmesini ya da hesap açıp anahtar almasını gerektiren servis eklenmez; yalnızca kartsız ücretsiz katmanlar ve anahtarsız açık kaynaklar kullanılır. Yeni bir dış servis gerekiyorsa önce sahibine sorulur.
12. **Sahte Veri Yok:** Bilinmeyen değer "bilinmiyor" olarak gösterilir; her sayının bir kaynağı vardır (1. kırmızı çizginin özeti).
13. **Küçük Diff, Tek PR, Kabul Kriteri:** Her iş tek konulu küçük bir PR'dır. PR gövdesi önce/sonra açıklaması ve işaretlenmiş kabul kriterleri listesi içerir. İlgisiz dosyaya dokunulmaz.

Tam şartnameler: `.agents/rules/caelus-mandatory-rules.md` ve `.agents/rules/caelus-visual-proof-gate.md`
