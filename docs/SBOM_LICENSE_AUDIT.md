# CAELUS OS v25 — Yazılım Malzeme Listesi (SBOM) ve Lisans Denetim Raporu (Dalga 2)

**Belge Durumu:** Doğrulanmış Üretim Envanteri (`package.json`, `node_modules/*/package.json`, `Cargo.toml`, `deny.toml`)  
**Denetim Tarihi:** 2026-12-01  
**Politika:** Sıfır Copyleft Bulaşması (GPL / AGPL / LGPL / SSPL yasaklı; yalnızca izin verici MIT, Apache-2.0, BSD, ISC, Zlib, CC0/Unicode lisansları)

---

## 1. Yönetici Özeti

1. **Kuantum-Sonrası Kriptografi (Dalga 2 Eklemesi):** NIST FIPS 203 (`ML-KEM-768`) ve FIPS 204 (`ML-DSA-65`) ilkelleri için yalnızca bağımsız denetimli, sıfır yerel ikili (pure-JS/TS) `@noble/post-quantum@0.7.1` (`MIT`) ve alt paketleri (`@noble/ciphers@2.4.0`, `@noble/curves@2.4.0`, `@noble/hashes@2.4.0` — tamamı `MIT`) eklenmiştir. Simetrik şifreleme (`AES-256-GCM`), anahtar türetme (`HKDF-SHA-256`, `PBKDF2-SHA-256`) ve özetleme (`SHA-256`) doğrudan çalışma zamanı yerleşik **W3C WebCrypto API** (`crypto.subtle`) üzerinden yürütülür.
2. **Çözücü ve WASM Çekirdekleri:** Çoklu gemi filo MILP ataması `highs@1.16.0` (`MIT`, `highs.wasm` — 3.985.864 bayt) üzerinde koşar. Monte Carlo (10.000 senaryo), Nash Oyun Teorisi, Bileşik Şok, AIS Kinematik Spoofing, Yaptırım/Sözleşme Taraması, Laytime/Demurrage, Aktüeryal Puanlama, CII 2026–2035, δ-CRDT ve IEC 61162 NMEA 0183/2000 motorları sıfır üçüncü parti çalışma zamanı bağımlılığıyla saf TypeScript olarak inşa edilmiştir.
3. **Çift Lisans Seçimi (`jszip`):** `jszip@3.10.2` paketi `(MIT OR GPL-3.0-or-later)` çift lisanslıdır; CAELUS dağıtımında açıkça **MIT** lisansı seçilmiştir.
4. **Rust Çalışma Alanı Kapısı (`deny.toml`):** `cargo-deny` politikası yalnızca `MIT`, `Apache-2.0`, `Apache-2.0 WITH LLVM-exception`, `BSD-2-Clause`, `BSD-3-Clause`, `0BSD`, `BSL-1.0`, `bzip2-1.0.6`, `CC0-1.0`, `CDLA-Permissive-2.0`, `ISC`, `MPL-2.0`, `Unicode-3.0`, `Unlicense` ve `Zlib` lisanslarına izin verir; bilinmeyen kayıt defterleri ve git bağımlılıkları `deny` durumundadır.

### 1.5 CycloneDX 1.5 SBOM, `cargo-deny` ve `pq-hybrid` Doğrulaması (KARBON K6 / C5)

- **CycloneDX 1.5 Üretimi (`npm run sbom`):** `public/generated/sbom.cdx.json` ve `site/generated/sbom.cdx.json` birebir eşitlenmiş, geçerli RFC 4122 `urn:uuid:...` seri numarası, tam npm + Cargo + biçimsel doğrulama bileşen envanteri, bağımlılık grafı ve **0 GPL/LGPL/AGPL** bileşenle üretilmiştir.
- **Kriptografik İmza ve `pq-hybrid` Varsayılanı:** `crates/caelus_vault/Cargo.toml` içinde `default = ["core-bridge", "pq-hybrid"]` varsayılan etkindir (`libcrux-ml-kem` NIST FIPS 203 ML-KEM-768 + `libcrux-curve25519` X25519 + `libcrux-ed25519`). `caelus_vault` test paketi (`8/8` — PQ-hibrit döngü + RFC 8032 / FIPS 203 / Wycheproof KAT'ları) geçmiştir; SBOM `caelus_sbom_signer` (`libcrux-ed25519`) ile imzalanmış ve Node OpenSSL RFC 8032 ile çapraz doğrulanmıştır.
- **`MANIFEST.sha256` Bütünlüğü:** `scripts/generate-sbom.mjs` metin dosyalarını Linux CI (`sha256sum -c MANIFEST.sha256`) ile birebir uyumlu olacak şekilde LF-normalize baytlar üzerinden özetleyerek `MANIFEST.sha256` dosyasını yeniler.

---

## 2. Çalışma Zamanı (Runtime) NPM Bağımlılıkları

| Paket | Kurulu Sürüm | SPDX Lisansı | Dalga / Rol |
| :--- | :--- | :--- | :--- |
| `@deck.gl/aggregation-layers` | `9.4.2` | `MIT` | 3B Deniz Haritası Katmanları |
| `@deck.gl/core` | `9.4.2` | `MIT` | WebGL Görselleştirme Çekirdeği |
| `@deck.gl/extensions` | `9.4.2` | `MIT` | GPU Katman Uzantıları |
| `@deck.gl/geo-layers` | `9.4.2` | `MIT` | Coğrafi İz/Rota Katmanları |
| `@deck.gl/layers` | `9.4.2` | `MIT` | Temel Vektör/İkon Katmanları |
| `@deck.gl/mapbox` | `9.4.2` | `MIT` | MapLibre Köprüsü |
| `@deck.gl/mesh-layers` | `9.4.2` | `MIT` | 3B Gemi GLB Mesh Katmanı |
| `@duckdb/duckdb-wasm` | `1.32.0` | `MIT` | Dalga 1 Analitik OLAP WASM |
| `@dvt3d/maplibre-three-plugin` | `1.7.1` | `Apache-2.0` | MapLibre–Three.js Sahne Senkronu |
| `@electric-sql/pglite` | `0.2.17` | `Apache-2.0` | Yerel Gömülü PostgreSQL WASM |
| `@gltf-transform/core` | `4.5.1` | `MIT` | 3B GLB Varlık İşleme |
| `@gltf-transform/extensions` | `4.5.1` | `MIT` | Khronos GLTF Uzantıları |
| `@gltf-transform/functions` | `4.5.1` | `MIT` | Mesh Sıkıştırma / Optimizasyon |
| `@noble/post-quantum` | `0.7.1` | `MIT` | **Dalga 2** NIST FIPS 203 ML-KEM-768 & FIPS 204 ML-DSA-65 |
| `↳ @noble/ciphers` | `2.4.0` | `MIT` | `@noble/post-quantum` geçişli alt paket |
| `↳ @noble/curves` | `2.4.0` | `MIT` | `@noble/post-quantum` geçişli alt paket |
| `↳ @noble/hashes` | `2.4.0` | `MIT` | `@noble/post-quantum` SHA-3 / SHAKE256 alt paketi |
| `@orama/orama` | `3.1.18` | `Apache-2.0` | Dalga 1 Yerel Bilgi Defteri Hibrit Arama |
| `@pdf-lib/fontkit` | `1.1.1` | `MIT` | Türkçe Unicode PDF Font Gömme |
| `cesium` | `1.147.0` | `Apache-2.0` | Küresel 3B Jeouzamsal Motor |
| `dejavu-fonts-ttf` | `2.37.3` | `Bitstream-Vera / Public-Domain` | Çevrimdışı Türkçe PDF Yazı Tipi |
| `exceljs` | `4.4.0` | `MIT` | Kurumsal XLSX Üretimi |
| `gltfpack` | `1.3.0` | `MIT` | GLB Paketleme |
| `highs` | `1.16.0` | `MIT` | **Dalga 1 & 2** LP / MILP Filo Atama WASM Çözücüsü |
| `idb-keyval` | `6.3.0` | `Apache-2.0` | Tarayıcı IndexedDB Anahtar Kasası |
| `jszip` | `3.10.2` | `MIT` *(MIT OR GPL-3.0 çift lisanstan MIT seçildi)* | Arşiv / Paket Dışa Aktarma |
| `lucide-react` | `0.475.0` | `ISC` | İkon Seti |
| `mammoth` | `1.13.0` | `BSD-2-Clause` | Yerel DOCX Sözleşme Metin Çıkarımı |
| `maplibre-gl` | `5.24.1` | `BSD-3-Clause` | Vektör Harita Motoru |
| `meshoptimizer` | `1.3.0` | `MIT` | 3B Geometri Sıkıştırma |
| `pdf-lib` | `1.17.1` | `MIT` | Yerel PDF Rapor/Fatura Üretimi |
| `react` | `19.3.1` | `MIT` | Arayüz Çekirdeği |
| `react-dom` | `19.3.1` | `MIT` | DOM İşleyici |
| `searoute-ts` | `2.3.1` | `MIT` | Deniz Yolu Graf Yönlendirme |
| `three` | `0.174.0` | `MIT` | 3B WebGL Sahne Motoru |
| `turndown` | `7.2.5` | `MIT` | HTML → Markdown Dönüştürücü |
| `xlsx` | `0.18.5` | `Apache-2.0` | Tablo İçe Aktarma |
| `z3-solver` | `5.5.0` | `MIT` | Tarayıcı/Node Gerçek Biçimsel Emniyet SMT WASM Çözücüsü (Fail-Closed) |

### 2.1 Rust Tarafında Gerçek Çözücü ve Graf Motorları (`Cargo.lock`)

`kuzu-wasm` paketi `package.json` içinde **yoktur**; karşılığı Rust tarafındaki gömülü RyuGraph motorudur. Tarayıcıda `z3-solver@5.5.0`, Rust çekirdeğinde ise SHA-256 doğrulamalı `z3@0.25.0` (`Z3 5.4.1`) çalışır:

| Crate | Sürüm | SPDX Lisansı | Rol | Durum |
|---|---|---|---|---|
| `z3` | `0.25.0` | `MIT` | Gerçek Z3 SMT çözücüsü (`crates/caelus_core/src/z3_formal.rs`, `z3_route_feasibility.rs`, `z3_real.rs`) | **Varsayılan** (`real-z3`); tüm teklif ve rota fizibilitesi kararları Z3 ile hesaplanır ve bağımsız `z3_real` tam-sayı çapraz doğrulamasıyla mühürlenir |
| `z3-sys` | `0.14.2` | `MIT` | Z3 C API bağlayıcısı (`gh-release`, CI'da Z3 5.4.1 SHA-256 doğrulamalı statik `libz3.a`) | `z3` ile birlikte (`RUSTSEC-2026-0295` kapalı) |
| `ryugraph` | `25.9.2` | `MIT` | Gömülü graf veritabanı (Kuzu'nun bakımı süren çatalı) (`crates/caelus_hybrid_db/src/ryu_real.rs`) | **İsteğe bağlı** (`real-graph`); çok adımlı UBO sorgusu saf Rust ontolojisiyle çapraz doğrulandı |

> **Denetim Notu:** `cargo deny check licenses advisories bans sources` CI'da tam çevrimiçi olarak koşar; `wasmtime 48.0.11`, `rusqlite 0.41.1` (`libsqlite3-sys 0.39.1`), `h2 0.4.21`, `serde_json 1.0.157`, `url 2.5.9` ve `z3 0.25.0` ile tüm açık zafiyetler kapatılmıştır.

---

## 3. Geliştirme ve Doğrulama (Dev / QA) Bağımlılıkları

| Paket | Kurulu Sürüm | SPDX Lisansı | Amaç |
| :--- | :--- | :--- | :--- |
| `typescript` | `5.9.3` | `Apache-2.0` | Statik Tip Denetimi (`strict: true`) |
| `vite` | `6.4.6` | `MIT` | Paketleyici & Yerel `/api/*` Köprüsü |
| `vitest` | `3.2.7` | `MIT` | Deterministik Birim / Performans / Kapı Testleri |
| `jsdom` | `26.1.0` | `MIT` | İzole DOM & WebCrypto Test Ortamı |
| `@testing-library/react` | `16.3.3` | `MIT` | Bileşen Doğrulama |
| `@testing-library/dom` | `10.4.2` | `MIT` | DOM Sorgu Yardımcıları |
| `@testing-library/jest-dom` | `6.9.1` | `MIT` | Eşleştiriciler |
| `fast-formula-parser` | `1.0.19` | `MIT` | XLSX Formül Yeniden Hesaplama Denetçisi |
| `pdfjs-dist` | `6.5.438` | `Apache-2.0` | PDF Metin İçe Aktarma / Doğrulama |
| `playwright-core` | `1.65.1` | `Apache-2.0` | Tarayıcı Uçtan Uca Denetimi |
| `puppeteer-core` | `25.19.0` | `Apache-2.0` | Başsız Tarayıcı Otomasyonu |

---

## 4. Çevrimdışı Veri Setleri ve Standart Referanslarının Fikri Mülkiyet Durumu

| Varlık / Veri Kaynağı | Konum / Kullanım | Lisans / Uyum Durumu |
| :--- | :--- | :--- |
| **OpenSanctions Maritime CSV** | `data/offline_cache/opensanctions_maritime.csv` (23.878 satır; OFAC SDN, AB, BM 1718, UK FCDO, Paris/Tokyo/Black Sea/Abuja MoU) | Kamu yaptırım listeleri açık devlet verisidir; derleme veri seti için OpenSanctions veri lisans koşulları geçerlidir. |
| **Natural Earth 1:110m / 1:50m Kara & Kıyı** | `data/offline_cache/geo/ne_110m_land.geojson`, `ne_50m_coastline.geojson` | **Public Domain (CC0)** — kısıtsız çevrimdışı kullanım. |
| **UN/LOCODE Deniz Limanları** | `data/offline_cache/un-locode.csv` | UNECE açık referans verisi. |
| **BIMCO / FONASBA Sözleşme Taraması** | `src/domain/compliance/contract-clause-diff.ts` | **Telif korumalı form şablonları gömülmemiştir.** Yalnızca sektörel terim kalıpları (`SHINC`, `SHEX EIU/UU`, `WIBON`, `CONWARTIME`, vb.) üzerinde kural tabanlı regex ve LCS kelime farkı çalışır. |
| **IMO CII Parametreleri** | `src/domain/regulations/cii-trajectory-2035.ts` | Resmi IMO MEPC.353(78), MEPC.354(78), MEPC.364(79) ve MEPC.400(83) kararlarındaki matematiksel katsayılar. |
| **IEC 61162 / ITU-R M.1371-5** | `src/domain/sync/nmea-iec61162-adapter.ts` | Birlikte çalışabilirlik çerçeve/bit alanı ayrıştırıcısı; tescilli üretici PGN veritabanı içermez. |
