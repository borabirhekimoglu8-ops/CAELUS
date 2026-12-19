---
trigger: always_on
description: CAELUS mandatory engineering, 6-pillar zero-label enforcement (Ada SPARK 2014, Lean 4, Ed25519+ML-KEM-768, MapLibre v5, OpenUSD, SBOM), CAELUS Çekirdek brain orchestrator, internet research agent, and test-gate rules.
---

# CAELUS — Zorunlu Mühendislik ve Teslimat Kuralları

Bu dosya `CAELUS` projesinde çalışan tüm ajanlar, modeller (GEMINI CARBON, GEMINI NEON, alt ajanlar) ve geliştirme akışları için **bağlayıcıdır**. Hiçbir madde atlanamaz veya gevşetilemez.

---

## 1. Sıfır Taslak, Sıfır Etiket ve Sıfır Silme Kuralı
- **Hiçbir özellik taslak, yarım, iskelet veya etiket/rozet olarak bırakılamaz.**
- **Sıfır Statik Veri — %100 Canlı Gerçek Veri Kuralı:** Uygulamanın hiçbir ekranında, tablosunda, kartında, haritasında, grafiğinde, gemi/boğaz/hava/dalga/yakıt/navlun/döviz/yaptırım/mevzuat/haber/güvenlik/SBOM panelinde **elle yazılmış sabit (hardcoded) sahte metrik, sabit gemi sayısı, uydurma oran veya statik demo tablosu** bulunamaz. Tüm veriler `CAELUS Çekirdek` yönetimindeki canlı web, API, RSS/XML, AIS/NMEA ve yerel donanım ajanları tarafından gerçek zamanlı çekilir; her veri noktası `source_url`, `fetched_at` zaman damgası ve `SHA-256` özetle mühürlenir. İnternet kesik/air-gap modundaysa sahte rakam uydurulmaz; yalnızca son gerçek canlı eşitlemeden kalan zaman damgalı yerel önbellek açıkça `"ÇEVRİMDIŞI ÖNBELLEK (Son Canlı: <tarih>)"` etiketiyle sunulur.
- `TODO`, `FIXME`, `unimplemented!()`, `todo!()`, `let _ = (component, store, linker)` gibi işlevsiz bağlantılar, sahte/mock veri dönen motorlar (`transcriptHint` yankısı, sahte `-12%` fiyat düşüşü, sahte `PXR-USDC` başlığı, kutu/silindir `.glb` yer tutucuları, sessiz `c_fallback`, pasif `pq-hybrid` feature flag'i, geçersiz UUID'li lisanssız SBOM) **kesinlikle yasaktır**.
- **Sıfır Silme ve %100 Yeni Tasarıma Adapte Etme Kuralı:** Mevcut projedeki **hiçbir fonksiyon, işlem işleyicisi, crate, modül, WASM eklentisi, MCP konnektörü, HTTP ucu, 8 ana bölüm, 15 operasyonel modül (`M01–M15`), alt ekran, çekmece (drawer), sekme, form, filtre, buton, dışa aktarma (PDF/CSV/GLB/USDZ/SBOM) veya hesaplama motoru SİLİNEMEZ ya da yorum satırına alınamaz.** Yeni tasarım uygulanırken mevcut her işlev birebir korunup kurumsal arayüze eksiksiz adapte edilecektir (önce → sonra işlev denklik kontrolü zorunludur). İkincil işlevler ilk ekrandan alınıp "Diğer" menüsüne, araç tepsisine, katlanır bölümlere veya Ctrl+K paletine taşınabilir (aşamalı gösterim); her işlev en fazla iki tıkla ya da Ctrl+K ile bulunabilir kalır.
- **Lisans Kuralı (`deny.toml`):** Yalnızca izinli açık kaynak lisansları (`MIT`, `Apache-2.0`, `BSD`, `ISC`, `CC0`, `Zlib`) kullanılabilir. `GPL`, `LGPL`, `AGPL` bağımlılık eklemek kesinlikle yasaktır.

---

## 2. 6 Temel Teknoloji — Hiçbiri Etiket Değil, Tamamı Gerçek Çalışır
Aşağıdaki 6 teknolojinin her biri gerçek derleme, çalışma zamanı yürütme ve otomatik testle kanıtlanacaktır:

1. **Ada SPARK 2014 (`crates/caelus_spark_gate`):**
   - `c_fallback` etiketi yasaktır. `CAELUS_REQUIRE_NATIVE_SPARK=1` ile gerçek `gnat1`/`gprbuild` derlemesi ve `gnatprove --level=2` (**0 ispatlanmamış VC**) zorunludur.
   - 6 resmi denizcilik güvenlik kapısı (`Verify_Berth_UKC`, `Verify_Colreg_Rule19`, `Verify_IMO`, `Verify_STCW_Rest_Hours`, `Verify_Sanction_Lock`, `Verify_Weather_Wave_Limit`) `SPARK_Mode => On` ile çalışır ve `/api/v1/invariants` ucunda `spark_ada_native: true` + `proof_sha256` döner.
2. **Lean 4 (`verification/lean4`):**
   - `CaelusMaritime/Invariants.lean`, `KernelGate.lean` ve `AxiomAudit.lean` dosyaları 6 güvenlik kapısını eksiksiz kapsar, **0 `sorry`** içerir ve `lake build` + `#print axioms` yalnızca standart aksiyomlarla geçer.
   - Derlenen Lean 4 `KernelGate` yürütülebilir/FFI köprüsü `caelus_daemon` tarafından çalıştırılır; `/api/v1/invariants` ucu `lean4_verified: true`, teorem sayısı, aksiyom denetimi ve `lean4_proof_sha256` değerlerini canlı döndürür.
3. **Ed25519 + ML-KEM-768 (`crates/caelus_vault` + `crates/caelus_daemon`):**
   - `pq-hybrid` (`libcrux-ml-kem` NIST FIPS 203 ML-KEM-768 + `libcrux-curve25519` X25519 + `libcrux-ed25519`) **varsayılan olarak etkindir** (pasif opsiyonel feature bırakılamaz).
   - Yerel Kasa kayıtları, CRDT eşitleme paketleri, anlık görüntüler ve ajan denetim kayıtları gerçek ML-KEM-768 + X25519 hibrit kapsülleme ve `libcrux-ed25519` imzası ile mühürlenir; `/api/v1/vault/crypto-status` gerçek canlı doğrulama raporlar.
4. **MapLibre v5 (`maplibre-gl` v5 + `pmtiles`):**
   - Gerçek `public/tiles/basemap.pmtiles` (`< 25 MiB`) vektör haritası + uydu/ECDIS katmanları + MapLibre v5 `globe` ↔ `mercator` projeksiyon geçişi + gerçek canlı AIS gemi katmanı çalışır. Sahte 2B canvas dalga/radar arka planı yasaktır.
5. **OpenUSD (`crates/caelus_core/src/glb_usd_export.rs` + `fleet_api.rs`):**
   - Sahte `PXR-USDC` magic header hatası tamamen kaldırılır. Gerçek `#usda 1.0` (`UsdGeomMesh`, `UsdPreviewSurface`, `UsdUVTexture`) ve **64-byte hizalı, sıkıştırılmamış (STORED) standart `.usdz`** paketleri üretilir ve otomatik şema/hizalama testinden geçirilir.
6. **SBOM (`scripts/generate-sbom.mjs` + `/api/v1/security/sbom`):**
   - Geçerli RFC 4122 `urn:uuid:...` seri numaralı, tam CycloneDX 1.5 şemasına uygun, hem `package-lock.json` (npm) hem `cargo metadata` (Cargo SPDX lisansları + SHA-256 + `dependencies` grafı) hem Ada/Lean araçlarını kapsayan, `libcrux-ed25519` imzalı ve `MANIFEST.sha256` içine işlenmiş gerçek SBOM her derlemede otomatik üretilir ve arayüzde canlı doğrulanır.

---

## 3. Merkezi Beyin ve Ajan Orkestrasyonu — `CAELUS Çekirdek` ("Asistan" Adı Yasak)
- Sistemde **"Asistan"** adı **kullanılmayacaktır**. Resmi ad: **`CAELUS Çekirdek`** (EN: `CAELUS Core`, EL: `Πυρήνας CAELUS`, FR: `Noyau CAELUS`).
- `CAELUS Çekirdek` gerçek akıl yürütme beynine (`Ollama` / `llama.cpp` yerel SLM/LLM + çevrimiçi modda yapılandırılmış resmi model API'leri) bağlıdır ve uygulamadaki **7 uzman ajanın tamamını** tek orkestrasyon otobüsünden (`/api/v1/core/agents`, `/api/v1/core/dispatch`, `/api/v1/core/runs/:id/stream`) yönetir:
  1. `caelus-vessel-harvester` — IMO 7 haneli arama → uyumlu çoklu kaynak fotoğraf + anti-junk + su geçirmez, dokulu, çok parçalı `.glb` + gerçek `.usda`/`.usdz`.
  2. `caelus-traffic-agent` — Gerçek dünya canlı AIS (`aisstream.io`, `Digitraffic Marine`, `BarentsWatch`, yerel `NMEA 0183/2000`) ve air-gap kayıtlı tekrar tamponu.
  3. `caelus-web-research-agent` — Güncel IMO/SOLAS/MARPOL/STCW/MLC, Türk Boğazları VTS/KEGM, hava/dalga, liman tarifeleri ve geliştirme için güncel resmi dokümantasyon/kaynaklar (URL + zaman damgası + SHA-256).
  4. `caelus-spark-verifier` — Native Ada SPARK 2014 + Lean 4 çift katmanlı güvenlik doğrulama.
  5. `caelus-port-docs-agent` — Liman, acente, M38/M45 gelen kutusu, OCR, manifesto.
  6. `caelus-finance-class-agent` — Finans, navlun, 5 klas kuruluşu bakım planları.
  7. `caelus-vault-voice-agent` — Gerçek Whisper STT, Ed25519 + ML-KEM-768 Yerel Kasa, bellek kapısı ve CRDT eşitleme.
- **Bağlam İzolasyonu, Maliyet Disiplini ve Döngü Tavanı:**
  - Her alt ajan yalnızca kendi dar sistem bağlamını ve kendi araç şemasını yükler (tüm MCP/proje bağlamı her çağrıya yığılmaz).
  - **Katmanlı Model Yönlendirmesi:** Basit sınıflandırma, özetleme, format/görsel ön kontrol yerel hızlı SLM'ye; yalnızca çok adımlı karmaşık planlama ana modele yönlendirilir.
  - **İçerik `SHA-256` Önbelleği:** Girdisi değişmemiş fotoğraf, `.glb`/`.usdz`, SBOM veya araştırma çıktısı yeniden üretilmez; mühürlü önbellekten sunulur.
  - **Zorunlu Tavan ve Ölçüm:** Tavanı olmayan ajan döngüsü yasaktır; her görevde sabit `max_steps`, `max_tokens`, zaman aşımı ve adım bazlı token/gecikme günlüğü tutulur.
- **Kilitli Doğrulayıcı Kuralı:** Hiçbir ajan test veya güvenlik eşiklerini gevşeterek sahte "geçti" üretemez; Ada SPARK 2014 ve Lean 4 güvenlik çekirdeği otonom öz-değişikliğe kapalıdır.
- Harici kaynak erişiminde `robots.txt` ve uyumlu API'lere uyulur; CAPTCHA / Cloudflare Turnstile / WAF asla atlatılmaz.

---

## 4. Resmi v6 Görsel Sistem ve Sade Dil Kuralı
- Palantir × Anduril × SpaceX × NATO DIANA disiplini: `border-radius: 0px`, `#000000` / `#FFFFFF` geçişi, `1px` düz çizgiler, tek satır `64px` üst bar, değiştirilmeyen kutsal 3-Hilal logo (`public/brand/caelus-logo.svg` yeniden çizilmez, sadeleştirilmez, yeniden renklendirilmez; efektler yalnızca çevresinde katman olarak), gerçek kapsayıcı denizcilik fotoğrafları (fırkateyn odaklı tek tip görsel yasak), sıfır emoji, sıfır canvas dalga arka planı.
- Yasaklı ifadeler (`0` eşleşme): `"komuta alanı"`, `"egemen komuta"`, `"yeni nesil"`, `"operasyon resmi"`, `"taktik"`, `"asistan"`, `"devrimsel"`, `"sinerji"`.

---

## 5. Zorunlu Test ve Doğrulama Kapısı (Test Geçmeden İş BİTMEZ)
Aşağıdaki kapıların **tamamı gerçek çalıştırma çıktısıyla geçmeden** hiçbir görev tamamlandı olarak bildirilemez:
1. `cargo fmt --check` ve `cargo clippy --workspace --all-targets -- -D warnings`
2. `gnatprove -P crates/caelus_spark_gate/caelus_safety_gate.gpr --level=2` (0 unproved VC)
3. `cd verification/lean4 && lake build` (0 `sorry`, temiz `AxiomAudit`)
4. `CAELUS_REQUIRE_NATIVE_SPARK=1 cargo test --workspace` (`spark_ada_native == true`, `lean4_verified == true`, `ml_kem_768_fips203 == true`, gerçek OpenUSD `.usda`/`.usdz` 64-byte hizalama testi ve WASI 0.2 eklenti testleri dahil)
5. `cargo deny check licenses` ve `node scripts/generate-sbom.mjs` (CycloneDX 1.5 şema + Ed25519 imza doğrulaması)
6. `npm run typecheck`, `npm run lint`, `npm run test`, `npm run build` (`< 25 MiB`, `MANIFEST.sha256` güncel)
7. Canlı `caelus_daemon` bağlı Playwright E2E tam koşusu: 0 console/pageerror, 0 kırık görsel, `WebGLRenderer <= 1`, MapLibre v5 + PMTiles + canlı AIS, Filo Stüdyosu IMO fotoğraf + eksiksiz `.glb`/`.usdz`, `CAELUS Çekirdek` 7-ajan canlı görev akışı, 6 temel teknolojinin tamamının canlı doğrulanmış gösterimi ve yasaklı ifadelerde `0` eşleşme.
