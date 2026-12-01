# CARBON DATA & OSINT ENGINE — MÜHENDİSLİK ŞARTNAMESİ (V4.0)

## 1. MİMARİ TOPOLOJİ
- **Tek Yerel Omurga:** `PGLite`, `Kuzu-WASM` ve `Orama` projeden tamamen ayıklanır. Tüm ilişkisel, tam metin (`FTS5`), graf kenarları (`entity_edges` + recursive CTE) ve denetim kayıtları tek bir `caelus_world.db` (SQLite WAL) dosyasında tutulur; büyük analitik bloklar sıkıştırılmış `Parquet` üzerinden `DuckDB-WASM` ile okunur.
- **Yerel Sunucu:** `crates/caelus_daemon` (`127.0.0.1:8787`, Rust + Axum + Tokio).
  - `GET  /api/health` — Sistem, hava boşluğu ve kayıt sayısı telemetrisi.
  - `POST /api/airgap` — Hava boşluğu devre kesici anahtarı.
  - `POST /api/vault/ingest` — `SHA-256` mühürlü kayıt alımı.
  - `GET  /api/search?q=...` — Öncelik sıralı FTS5 hibrit araması.
  - `GET  /api/stream` — Canlı WebSocket olay akışı.
  - `POST /mcp` — Standart MCP JSON-RPC 2.0 sunucusu.

## 2. WASM COMPONENT MODEL (WIT) KORUMALI EKLENTİ SANDBOX
- Arayüz: `wit/caelus-collector.wit` (`package caelus:collector@0.4.0`).
- Çalışma zamanı: `wasmtime` (`component-model`, `consume_fuel`, `StoreLimits`).
- Eklentiler doğrudan soket açamaz, saat okuyamaz ve dosya sistemine erişemez; tüm dış istekler `host-policy::proxied-get` ve `host-policy::get-airgap-state` kapısından geçer.

## 3. MCP SUNUCUSU VE ÇALIŞTIRILABİLİR SKİLLER
- Kayıt defteri: `mcp/caelus_skills_registry.json` (7 doğrulanmış beceri).
- Nöro-Sembolik Yerel Yapay Zekâ Hattı:
  - Yerel belge çıkarımı ve gömme (`ort`, `llama-cpp-2` GBNF gramer kısıtlı JSON, `fastembed-rs`, `sqlite-vec`, `whisper-rs`).
  - Sayısal/operasyonel kararların hiçbiri LLM çıktısıyla kabul edilmez; her öneri `Z3` (kısıt/emniyet doğrulaması) ve `HiGHS` (optimizasyon) üzerinden sembolik olarak kanıtlanır.
  - 16 GB RAM koruması: Çıkarım modeli görev bitiminde belleği derhal serbest bırakır (`evict`).

## 4. SIFIR-ŞİŞKİNLİK (ZERO-BLOAT PURGE) PROTOKOLÜ
- `scripts/purge-bloat.ts` aşağıdaki ihlalleri otomatik yakalar ve CI/Preflight kapısını durdurur:
  1. Yasaklı çift veritabanı/sahte veri paketleri (`@electric-sql/pglite`, `kuzu-wasm`, `@orama/*`, `faker`).
  2. Tarayıcı içinden `127.0.0.1` dışı doğrudan `fetch()` çağrıları.
  3. `Math.random()` tabanlı sentetik veri ve `THREE.BoxGeometry` ilkel gemi kalıntıları.
  4. Birden fazla `THREE.WebGLRenderer` örneği.
