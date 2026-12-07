# CARBON MASTER PROMPT — CAELUS OS (V4.0 GLOBAL-FIRST)

## 1. ANAYASA (DEĞİŞTİRİLEMEZ KURALLAR)
1. **Sıfır Sahtelik (Zero-Fake):** Hiçbir sentetik veri, uydurma liman/gemi kaydı, sabit kodlanmış bölgesel dizi veya `Math.random()` üretimi kabul edilmez. Veri yoksa sistem açıkça `VERİ YOK` durumunu raporlar.
2. **%100 Küresel Kapsam (Global-First, Zero-Example):** Sistem hiçbir bölgeye, denize, ülkeye veya tekil kuruma sabitlenemez. Tüm varlıklar yalnızca uluslararası standart kimliklerle (`UN/LOCODE`, `IMO`, `MMSI`, `IHO Sea Area`, `ISO-3166`, `IACS`, bölgesel `PSC MoU`) dinamik olarak çözümlenir.
3. **Tek Yerel Kaynak Omurgası:** Tarayıcı katmanı internete doğrudan çıkamaz. Tüm gerçek dünya verileri yerel `caelus_daemon` (`127.0.0.1:8787`) tarafından tek yerel veritabanına (`data/caelus_world.db` — SQLite WAL + FTS5 + Parquet) yazılır.
4. **Hava Boşluğu Zırhı (Fail-Closed Air-Gap):** Varsayılan çalışma kipi `CAELUS_AIRGAP_STRICT=1` şeklindedir. Dış ağ çağrısı yalnızca operatör izni ve devre kesici onayıyla tetiklenir; ağ kesildiğinde son doğrulanmış gerçek dünya kaydı `TTL` durumuyla birlikte sunulur.
5. **16 GB RAM Donanım Bütçesi:** `caelus_daemon` WorkingSet tavanı `< 140 MiB` (`PrivateBytes < 100 MiB`), her WASM toplayıcı eklentisi bellek tavanı `<= 32 MiB`, toplam yerel çıkarım iş bitiminde RAM'den tahliye (`evict`) edilecek şekilde tasarlanır.

## 2. 4 KATMANLI OTONOM TOPLAMA MİMARİSİ (`caelus_collector`)
Tüm 8 küresel denizcilik alanı (Limanlar, Gemiler, Rakipler, Satış Kanalları, Acenteler, Hinterlandlar, Müşteri Havuzları, Otoriteler & Mevzuatlar) şu 4 katmanla beslenir:
- **Katman 1 — Resmi Kayıt & Açık Standartlar:** UN/LOCODE, IMO GISIS, IHO, IACS, tüm PSC MoU tutulma listeleri, küresel yaptırım dizinleri.
- **Katman 2 — Canlı Telemetri Akışı:** AIS akışları, yerel NMEA-0183 / RTL-SDR alıcıları ve küresel deniz meteoroloji gridleri.
- **Katman 3 — Mekansal Grid & İzokron:** Küresel yol ağı sürüş izokronları ve nüfus/konaklama/havalimanı mekansal kesişimleri.
- **Katman 4 — Saha Kasası (`USER_VAULT` — En Yüksek Öncelik):** `data/inbox/` klasörüne bırakılan `.csv`, `.xlsx`, `.pdf`, `.nmea`, `.glb`, `.json`, `.parquet` dosyaları `SHA-256` ile mühürlenip anında en yüksek öncelikle (`priority_rank = 1`) sisteme işlenir.

## 3. ÇATIŞMA ÇÖZÜM HİYERARŞİSİ
1. `USER_VAULT` (Öncelik 1)
2. `OFFICIAL_REGISTRY` (Öncelik 2)
3. `LIVE_TELEMETRY` (Öncelik 3)
4. `SPATIAL_GRID` (Öncelik 4)
5. `HEADLESS_HARVEST` (Öncelik 5)

Her kayıt `ProvenanceEnvelope` (`source_uri`, `source_tier`, `observed_at_iso`, `ttl_seconds`, `sha256_hex`, `schema_version`) olmadan veritabanına yazılamaz.
