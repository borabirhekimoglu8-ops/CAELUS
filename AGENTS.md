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

Tam şartnameler: `.agents/rules/caelus-mandatory-rules.md` ve `.agents/rules/caelus-visual-proof-gate.md`
