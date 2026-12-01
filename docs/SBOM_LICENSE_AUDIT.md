# CAELUS OS v25 — Yazılım Malzeme Listesi (SBOM) ve Lisans Denetim Raporu (Dalga 2)

**Belge Durumu:** Doğrulanmış Üretim Envanteri (`package.json`, `node_modules/*/package.json`, `Cargo.toml`, `deny.toml`)  
**Denetim Tarihi:** 2026-12-01  
**Politika:** Sıfır Copyleft Bulaşması (GPL / AGPL / LGPL / SSPL yasaklı; yalnızca izin verici MIT, Apache-2.0, BSD, ISC, Zlib, CC0/Unicode lisansları)

---

## 1. Yönetici Özeti

1. **Kuantum-Sonrası Kriptografi (Dalga 2 Eklemesi):** NIST FIPS 203 (`ML-KEM-768`) ve FIPS 204 (`ML-DSA-65`) ilkelleri için yalnızca bağımsız denetimli, sıfır yerel ikili (pure-JS/TS) `@noble/post-quantum@0.7.1` (`MIT`) ve alt paketleri (`@noble/ciphers@2.4.0`, `@noble/curves@2.4.0`, `@noble/hashes@2.4.0` — tamamı `MIT`) eklenmiştir. Simetrik şifreleme (`AES-256-GCM`), anahtar türetme (`HKDF-SHA-256`, `PBKDF2-SHA-256`) ve özetleme (`SHA-256`) doğrudan çalışma zamanı yerleşik **W3C WebCrypto API** (`crypto.subtle`) üzerinden yürütülür.
2. **Çözücü ve WASM Çekirdekleri:** Çoklu gemi filo MILP ataması `highs@1.16.0` (`MIT`, `highs.wasm` — 3.985.864 bayt) üzerinde koşar. Monte Carlo (10.000 senaryo), Nash Oyun Teorisi, Bileşik Şok, AIS Kinematik Spoofing, Yaptırım/Sözleşme Taraması, Laytime/Demurrage, Aktüeryal Puanlama, CII 2026–2035, δ-CRDT ve IEC 61162 NMEA 0183/2000 motorları sıfır üçüncü parti çalışma zamanı bağımlılığıyla saf TypeScript olarak inşa edilmiştir.
3. **Çift Lisans Seçimi (`jszip`):** `jszip@3.10.2` paketi `(MIT OR GPL-3.0-or-later)` çift lisanslıdır; CAELUS dağıtımında açıkça **MIT** lisansı seçilmiştir.
4. **Rust Çalışma Alanı Kapısı (`deny.toml`):** `cargo-deny` politikası yalnızca `MIT`, `Apache-2.0`, `Apache-2.0 WITH LLVM-exception`, `BSD-2-Clause`, `BSD-3-Clause`, `0BSD`, `BSL-1.0`, `CC0-1.0`, `ISC`, `Unicode-3.0`, `Unlicense` ve `Zlib` lisanslarına izin verir; bilinmeyen kayıt defterleri ve git bağımlılıkları `deny` durumundadır.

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
| `kuzu-wasm` | `0.11.3` | `MIT` | Dalga 1 Denizcilik Ontoloji Çizge WASM |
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
| `z3-solver` | `4.16.0` | `MIT` | Dalga 1 Biçimsel Emniyet SMT Çözücüsü |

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
