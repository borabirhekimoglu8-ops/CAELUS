# CARBON DATA & OSINT ENGINE — MÜHENDİSLİK ŞARTNAMESİ (V4.0)

## 1. MİMARİ TOPOLOJİ
- **Birleşik Yerel Veri Omurgası:** `PGLite`, `Kuzu-WASM` ve `Orama` projeden tamamen ayıklanmıştır. İlişkisel kayıtlar, tam metin (`FTS5`), graf kenarları (`entity_edges` + recursive CTE) ve denetim kayıtları `caelus_world.db` (SQLite WAL) dosyasında; analitik telemetri blokları sıkıştırılmış `Parquet` + gömülü `DuckDB` (`caelus_core.duckdb`) üzerinde; denizcilik ontolojisi ise `schemas/kuzu_ontology.cypher` şemasına birebir doğrulanan saf Rust bellek-içi mülkiyet grafı (`kuzu_ontology.rs`, atomik JSON anlık görüntüsü `caelus_kuzu_ontology.json`) üzerinde tutulur.
- **Yerel Sunucu:** `crates/caelus_daemon` (`127.0.0.1:8787`, Rust + Axum + Tokio; `state.rs`, `auth.rs`, `cors.rs`, `routes.rs` alt modülleri, oturum `Bearer` token koruması).
  - `GET  /api/health` — Sistem, hava boşluğu, bellek kapısı ve kayıt sayısı telemetrisi.
  - `POST /api/airgap` — SSRF korumalı hava boşluğu devre kesici anahtarı.
  - `POST /api/vault/ingest` — `SHA-256` mühürlü kayıt alımı.
  - `GET  /api/search?q=...` — FTS5 özel operatör kaçışlı, modül kapsamlı hibrit arama.
  - `GET  /api/stream` — Canlı WebSocket olay akışı.
  - `POST /mcp` — Standart MCP JSON-RPC 2.0 sunucusu.

## 2. WASM COMPONENT MODEL (WIT) KORUMALI BİLEŞEN DOĞRULAYICI VE SANDBOX
- Arayüz: `wit/caelus-collector.wit` (`package caelus:collector@0.4.0`) ve `wit/caelus_ingest.wit`.
- Çalışma zamanı (`crates/caelus_daemon/src/wasm_host.rs`): `wasmtime` (`component-model`, `consume_fuel`, `StoreLimits`) ile tembel (`OnceLock<Engine>`) başlatma; boşta sıfır Cranelift JIT bellek tüketimi.
- İkili boyut kapısı (`<= 32 MiB`), WASI 0.2 bileşen JIT derleme doğrulaması (`Component::from_file`) ve bellek/yakıt sınırlı (`<= 32 MiB` doğrusal bellek, `50,000,000` yakıt) `Store` + `Linker` oturum doğrulaması (`airgap_strict` atomik bayrağı varsayılan `true`).

## 3. MCP SUNUCUSU, DETERMINİSTİK DOĞRULAMA VE 3B ÇIKTI HATTI
- Kayıt defteri: `mcp/caelus_skills_registry.json` (7 doğrulanmış beceri).
- Deterministik Yerel Karar ve Doğrulama Hattı:
  - Yerel belge, OCR manifesto ve sesli komut ayrıştırması saf Rust deterministik şablon/kurallarıyla (`crates/caelus_assistant`) cihaz üzerinde yürütülür; hiçbir harici bulut LLM çağrısı yapılmaz.
  - Operasyonel öneriler saf Rust deterministik SMT-LIB2 doğrusal kısıt çözücüsü (`crates/caelus_core/src/z3_formal.rs`, 250 ms fail-closed zaman aşımı, `SAT` / `UNSAT` / `UNKNOWN_REJECTED`) ve **gerçek Z3** (`z3` 0.20, `vendored` `libz3`; `crates/caelus_core/src/z3_real.rs`, `real-z3` özelliği varsayılan) ile çift doğrulanır; iki karar uyuşmazsa teklif reddedilir. İsteğe bağlı `real-graph` özelliği, ontoloji çizgesi için RyuGraph (Kuzu çatalı) arka ucunu ve saf Rust ontolojisiyle çapraz UBO doğrulamasını açar ve `Clarabel` / `good_lp` / `HiGHS-WASM` optimizasyon motorlarıyla doğrulanır.
  - 3B gemi üretimi (`crates/caelus_glb_forge`) saf Rust CPU-yerel INT8 silüet/lofting hattıyla `< 250 KB` su geçirmez `.glb`, ASCII `.usda` sahnesi ve `PXR-USDC` çerçeveli zlib-sıkıştırmalı `CAELUS_USDA` akış kapsayıcısı üretir.

## 4. SIFIR-ŞİŞKİNLİK (ZERO-BLOAT PURGE) PROTOKOLÜ
- `scripts/purge-bloat.ts` aşağıdaki ihlalleri otomatik yakalar ve CI/Preflight kapısını durdurur:
  1. Yasaklı çift veritabanı/sahte veri paketleri (`@electric-sql/pglite`, `kuzu-wasm`, `@orama/*`, `faker`).
  2. Tarayıcı içinden `127.0.0.1` dışı doğrudan `fetch()` çağrıları.
  3. `Math.random()` tabanlı sentetik veri ve `THREE.BoxGeometry` ilkel gemi kalıntıları.
  4. Birden fazla `THREE.WebGLRenderer` örneği.
