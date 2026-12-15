# CAELUS OS — Veri Sözlüğü ve Şema Kontratları (`DATA_CONTRACTS.md`)

> **Sürüm:** 2026.1 • **Politika:** %100 Çevrimdışı, Deterministik, Kaynak Tarihli, Sıfır Sentetik Varsayılan

---

## 1. Küresel Referans Tohum Paketleri (`data/seeds/`)

| Dosya | Şema Kodu | Kayıt | Kaynak & Tarih | Amaç |
|---|---|---:|---|---|
| `data/seeds/ports_unlocode.json` | `caelus.seed.ports_unlocode.v1` | 12.677 | UNECE UN/LOCODE + SMDG (`2026-01-15`) | Küresel liman kodları, koordinatlar, kıta/ülke ve rıhtım limitleri |
| `data/seeds/iacs_classes.json` | `caelus.seed.iacs_classes.v1` | 12 | IACS Resmi Üye Sicili (`2026-01-15`) | Tüm 12 IACS klas kuruluşu, sörvey/havuz aralıkları ve ücret endeksleri |
| `data/seeds/flag_states_mou.json` | `caelus.seed.flag_states_mou.v1` | 42 | Paris MoU & Tokyo MoU (`2026-01-15`) | Bayrak devletleri White / Grey / Black List ve PSC tutulma riski |
| `data/seeds/imo_regulations.json` | `caelus.seed.imo_regulations.v1` | 20 | IMO + AB Denizcilik Paketi (`2026-01-15`) | SOLAS, MARPOL, STCW, HSC, EU ETS, FuelEU Maritime, MedSECA kuralları |
| `data/seeds/fal_forms.json` | `caelus.seed.fal_forms.v1` | 7 form / 10 ülke | IMO FAL Sözleşmesi & EMSWe (`2026-01-15`) | FAL 1–7 zorunlu alanları ve 24h/48h/72h/96h ülke ön bildirim kuralları |
| `data/seeds/emergency_playbooks.json` | `caelus.seed.emergency_playbooks.v1` | 5 senaryo | ISM Code, MARPOL SOPEP, IAMSAR, LOF 2024 (`2026-01-15`) | Çatma, yangın, SOPEP sızıntı, karaya oturma ve MEDEVAC kontrol listeleri |

---

## 2. Coğrafi Katmanlar (`data/geo/`, Toplam < 2 MB)

| Dosya | Özellik Tipi | İçerik |
|---|---|---|
| `data/geo/eca_seca_zones.geojson` | `Polygon` | MedSECA (2025+), Kuzey Denizi & Manş ECA, Baltık ECA, Kuzey Amerika Doğu/Batı ECA, Norveç Denizi ECA (2027) |
| `data/geo/chokepoints_straits.geojson` | `LineString` | İstanbul, Çanakkale, Dilek/Samos, Cebelitarık, Süveyş, Babülmendep, Hürmüz, Malakka, Panama, Dover boğazları |
| `data/geo/subsea_cables_pipelines.geojson` | `LineString` | MedNautilus, Doğu Ege Enterkonnektörü, SEA-ME-WE 5/6, TürkAkım, TAP Adriyatik, Kuzey Denizi HVDC koridorları (demirleme yasağı tamponlarıyla) |

---

## 3. Çok Dilli Sözlükler & Şablonlar (`src/i18n/`, `data/templates/letters/`)
- **Arayüz, Ses & Rapor Sözlükleri:** `src/i18n/{tr,en,el,fr}.json` — CI üzerinde `src/i18n/check-missing-keys.ts` ile %100 anahtar eşitliği, sıfır boş değer, yer tutucu (`{{var}}`) eşleşmesi ve sıfır teknik jargon denetimi zorunludur.
- **Resmi Yazışma Şablonları:** `data/templates/letters/official_letters.json` — Liman başkanlığı, gümrük, yakıt ikmal, kabotaj, acente atama ve AB 1177/2010 yolcu iade/mücbir sebep şablonları (TR/EN/EL/FR).

---

## 4. Test Fikstürleri (`tests/fixtures/`)
- `tests/fixtures/bridge_passage_and_spoofing.nmea` — Gerçekçi NMEA-0183 (`$GPGGA`, `$GPRMC`, `$GPVTG`, `$HCHDT`, `$MWV`, `!AIVDM`) normal seyir + ani 420 NM sıçramalı AIS/GNSS spoofing vakası.
- `tests/fixtures/seasonal_pax_vehicle_manifest.csv` — Sezonluk yolcu, araç ve bilet kanalı manifesto örneği.
- `tests/fixtures/bimco_agency_charter_sample.txt` — Örnek BIMCO yolcu gemisi acente ve çıplak kiralama kloz metni.

---

## 5. Kişiselleştirme ve Ticari Pazarlama Veri Sözleşmeleri
- `src/ui/personalization/WorkspacePresets.ts` — Yerel depolamalı (`caelus.workspace.presets.v1`) favori limanlar, gemiler, para birimi (`EUR`/`USD`/`TRY`), varsayılan rol ve 4 KPI seçimi.
- `src/ui/personalization/BrandThemeEngine.ts` — WCAG 2.1 **AAA (>= 7:1)** kontrast doğrulamalı kurumsal / white-label tema ve logo geçiş motoru.
- `src/ui/personalization/DecisionAccuracyCard.tsx` — Tahmin vs gerçekleşen isabet oranı ve iyimserlik/kötümserlik sapması takip karnesi.

---

## 6. Windows Test Eşitliği, Satır Sonu (`LF`) Determinizmi ve Yerel Daemon Ön Koşulları (CARBON C6)

Linux CI (`ubuntu-latest`) üzerinde yeşil geçen ancak Windows iş ağaçlarında (`core.autocrlf=true`, kısıtlı RAM/CPU) düşen testlerin kök nedenleri ve kalıcı kuralları aşağıdadır:

| Test / Dosya | Windows Kök Nedeni | Uygulanan Kalıcı Çözüm (Eşik Gevşetmeden) |
|---|---|---|
| `tests/functions/company-ecosystem.test.ts:37` | `db/d1/0001_company_ecosystem.sql` Windows'ta `CRLF` (`\r\n`) ile indirilirken `COMPANY_SCHEMA_SQL` JS şablon sabiti ECMA-262 gereği daima `LF` (`\n`) içerir. | `.gitattributes` içinde `* text=auto eol=lf` + `*.sql text eol=lf` zorunlu kılındı ve test okumasında `\r\n → \n` normalizasyonu eklendi. |
| `tests/neon-v6-verification.test.tsx` (#5 SBOM imza testi) | `public/generated/sbom.cdx.json` Windows checkout sırasında `CRLF`'e dönünce SHA-256 özeti (`f39a9589...` vs `832fb394...`) ve `libcrux-ed25519` imza baytları uyuşmaz. | `.gitattributes` içinde `*.json`, `*.sig`, `*.sha256` için `text eol=lf` zorunlu kılındı; `neon-v6-verification.test.tsx` doğrulaması kanonik `LF` baytları üzerinden SHA-256 + Ed25519 doğrular; `scripts/generate-sbom.mjs` metin dosyalarında `MANIFEST.sha256` özetini `LF` kanonik baytlarıyla hesaplar. |
| `tests/carbon/global-agencies-sof-v1.test.ts` | (1) `target/release/caelus_daemon.exe` derlenmeden çalıştırıldığında `spawn ENOENT` yakalanmamış istisna (Unhandled Error) fırlatıyordu; (2) ayrı `git worktree` + `CARGO_TARGET_DIR` yolunu, `target/release/duckdb.dll` konumunu ve `CAELUS_LEAN4_GATE_BIN` yolunu taramıyordu; (3) `stdio: 'ignore'` nedeniyle `FAIL_CLOSED_DUAL_KERNEL_BOOT_GATE` / `STATUS_DLL_NOT_FOUND` (`0xC0000135`) hataları yutulup 15 sn zaman aşımı görünüyordu; Windows'ta büyük/küçük harfli `Path` env anahtarı gölgeleniyordu. | Test **atlamaz** (fail-closed): `CARGO_TARGET_DIR`, `CAELUS_DAEMON_BIN` ve `CAELUS_LEAN4_GATE_BIN` çözümlenir; binary veya Windows'ta `duckdb.dll` eksikse derleme/kopyalama komutunu bildiren hata ile başarısız olur; `stderr` yakalanıp erken çıkış anında raporlanır ve Windows `Path` anahtarı harf duyarsız güncellenir. |
| `tests/boardPack.test.ts` & `tests/naval/digital-twin.test.ts` | (1) Ayrı `git worktree` içinde Windows dizin bağlantısı (`junction`) ile bağlanan `node_modules/dejavu-fonts-ttf/ttf/DejaVuSans.ttf?url`, Vite `server.fs.strict` tarafından `Denied ID` ile reddediliyordu; (2) paralel Vitest işçileri altında ağır ExcelJS/formula-parser ve GLB örgü sentezi (`wears the photo itself`: ~5,2 sn) varsayılan 5 sn zaman aşımını aşıyordu. | `vite.config.ts` `server.fs.allow` içine `realpath(node_modules)` eklendi ve hiçbir doğrulama eşiği/iddiası değiştirilmeden ağır sentez bloklarına açık `30000 ms` zaman aşımı eklendi. |

### Windows Yerel `caelus_daemon.exe` Ön Koşul Adımları
`tests/carbon/global-agencies-sof-v1.test.ts` çalıştırılmadan önce:
1. Daemon'u release profilinde derleyin: `cargo build --release -p caelus_daemon` (ayrı worktree kullanıyorsanız `CARGO_TARGET_DIR` veya `CAELUS_DAEMON_BIN` tanımlayın).
2. `target/release/build/libduckdb-sys-*/out/duckdb.dll` dosyasını `target/release/caelus_daemon.exe` yanına kopyalayın.
3. Lean 4 çift çekirdek kapısı için `cd verification/lean4 && lake build` çıktısının (`verification/lean4/.lake/build/bin/caelus_lean4_gate.exe`) mevcut olduğundan veya `CAELUS_LEAN4_GATE_BIN` ile gösterildiğinden emin olun (`lake` yerelde kurulu değilse bu ikili Linux CI'da derlenir ve test fail-closed olarak ön koşul eksikliğini bildirir).

---

## 7. Ana Sayfa Alan Satırları Canlı Sayaç Denetimi — Limanlar & Yönetim (CARBON C3)

`src/components/HomeHubScreen.tsx` (`domainStat`, satır 811–829) ana sayfadaki alan satırlarından yalnızca gerçek ve doğrulanabilir kaynağı olan üç satırda sayaç gösterir:
- `worldmonitor` (`D06`, Boğazlar): `/api/v1/traffic/strait-watch` kapsam içi boğazların canlı `in_transit` ve `queue_total` toplamı.
- `market_watch` (`D09`, Piyasa Takibi): `/api/v1/market/gazette` güncel kayıt sayısı (`counts` toplamı).
- `globe` (`D01`, Küresel Hat Planlama): seçili kalkış–varış UN/LOCODE limanları arasındaki büyük daire mesafesi (NM).

**Soru:** `ports_authorities` (`D03`, **"Liman, Acente ve Otoriteler" / Limanlar**) ve `executive_finance` (`D05`, **"Yönetici ve Finans" / Yönetim**) satırları için mevcut gerçek kaynaklardan türetilebilen doğrulanabilir bir canlı sayaç var mı?

### Karar: **KAYNAK YOK (`domainStat(...) === null` korunur)**

Sıfır statik/uydurma veri ilkesi gereği bu iki satır için yeni bir canlı sayaç uç noktası açılmamış ve sentetik/kısmi sayı üretilmemiştir. İncelenen aday kaynaklar ve red gerekçeleri aşağıdadır:

| Aday Kaynak | İncelenen Uç / Modül | Kapsam & Nitelik | Neden Genel Canlı Sayaç Olamaz? |
|---|---|---|---|
| **AIS — limana yakın gemi sayısı** | `functions/api/v1/_live_maritime_edge.ts`, `/api/v1/traffic/live`, `/api/v1/ais/aegean-marmara` | Ücretsiz/anahtarsız açık AIS yalnızca Ege–Marmara (`Open Waters`, `bbox=35.0,23.0,41.6,30.0`, ≤ 280 hedef) ve Baltık (`Fintraffic Digitraffic`, ≤ 140 hedef) bölgelerini kapsar; küresel `aisstream.io` yalnızca özel `AISSTREAM_API_KEY` varsa açılır. | 12.677 UN/LOCODE limanının büyük çoğunluğunda ücretsiz açık AIS kapsamı yoktur. Kapsamsız limanlarda `0` göstermek veya yalnızca iki bölgesel beslemeyi "Limanlar" genel sayacı diye sunmak yanıltıcıdır; Türk Boğazları AIS akışı ise zaten `worldmonitor` (`D06`) satırında gösterilmektedir (çift sayım). |
| **Liman otoritesi duyuruları & liman dizini** | `/api/ports`, `/api/v1/agencies`, `/api/v1/port-entry/requirements`, `/api/v1/regulations/country` | `/api/ports` statik UN/LOCODE tohumunu (12.677) döner. `/api/v1/agencies` tek bir seçili liman için OSM Overpass / Fransa INSEE / UK Companies House / GLEIF LEI firma rehberi sorgular. `/api/v1/port-entry/requirements` belirli bir `IMO + UN/LOCODE` ikilisi ister. `/api/v1/regulations/country` ülke bazlı mevzuat çerçevesi döner. | `12.677` statik referans tohumudur, canlı operasyon sayacı değildir. Küresel liman başkanlıklarının ortak, anahtarsız ve `robots.txt`/ToS uyumlu bir canlı duyuru akışı yoktur (HTML kazıma / WAF aşma yasaktır). Overpass/LEI sorguları tek liman için isteğe bağlı çalışır, ana sayfa açılışında genel sayaç olarak koşturulamaz. |
| **Gazete kayıtlarından liman / mevzuat sayısı** | `/api/v1/market/gazette` (`counts.mevzuat`, `fx`) | `counts.mevzuat` IMO/MEPC/EU ETS/FuelEU, ABD Sahil Güvenlik Federal Register ve TR Resmî Gazete/KEGM RSS eşleşmelerini sayar; `fx` ECB döviz referans kurudur. | `gazette.counts` toplamı zaten `market_watch` (`D09`) satırında ve ana sayfa gazete kartında (`mevzuat · piyasa · bogaz · sosyal`) gösterilmektedir. Aynı sayıyı "Limanlar" veya "Yönetim" satırına kopyalamak hem çift sayım yaratır hem de şirkete ait finans/yönetim veya liman operasyonu kaydı varmış izlenimi verir. |
| **Kurumsal yönetim / finans / kasa kayıtları** | `/api/v1/company/router.ts` (D1), yerel `caelus_daemon` | Şirket, gemi, sefer ve finans kayıtları kimlik doğrulaması (`company_id` oturumu) veya yerel masaüstü daemon gerektirir. | Oturumsuz / bulut başlangıç ekranında kamuya açık doğrulanabilir bir şirket finans veya yönetim sayacı yoktur. |

### NEON İçin Bağlayıcı Arayüz Sözleşmesi
1. `src/components/HomeHubScreen.tsx` içinde `domainStat('ports_authorities')` ve `domainStat('executive_finance')` anonim/genel modda **`null` dönmeye devam eder**; hiçbir statik tohum sayısı (örn. `12.677 liman`) veya gazete çift sayımı canlı sayaç rozeti olarak basılmaz.
2. İleride yalnızca **oturum açmış şirket hesabı** (`/api/v1/company/*` D1 yanıtı) veya kullanıcının yerel kayıtlı seferleri bağlanırsa, bu değerler açıkça `"Şirket kaydı"` / `"Yerel kayıt"` kapsam etiketi ve gerçek zaman damgasıyla gösterilebilir; kamusal canlı akış gibi etiketlenemez.

---

## 8. Canlı Gazete Uç Noktası (`GET /api/v1/market/gazette`) — Cache API SWR Sözleşmesi (CARBON C1)

- **Yönlendirme:** `deploy/cloudflare/worker-app.ts` Cloudflare Worker `ExecutionContext.waitUntil` bağlantısını `PagesContext.waitUntil` üzerinden `functions/api/v1/market/gazette.ts` işleyicisine aktarır.
- **Önbellek ve Tek-Uçuş Politikası:**
  - **Taze (`age_seconds <= 300`, ≤ 5 dk):** Cloudflare Cache API (`caches.default`) veya izole önbellekten anında döner (`stale: false`, `X-Caelus-Gazette-Cache: HIT`).
  - **Bayat (`300 < age_seconds <= 3600`, ≤ 60 dk):** Bayat gerçek kopya anında döner (`stale: true`, `last_live_cache: <generated_at>`, `X-Caelus-Gazette-Cache: STALE`); arka planda `ctx.waitUntil` ile tek-uçuş yenileme başlatılır.
  - **Soğuk (önbellek yok veya > 60 dk):** Eşzamanlı N istek tek bir paralel çekime birleştirilir (tek-uçuş); her kaynak bağımsız zaman tavanıyla (`deadlineMs = 2200 ms`, hedef `< 3 sn`) yarışır. Süreyi aşan kaynaklar yanıtı bekletmez, `sources_pending` dizisinde bildirilir ve tam sürüm `ctx.waitUntil` ile arkada önbelleğe alınır.
  - **Veri Yok Kuralı:** Tüm kaynaklar başarısızsa ve önbellek yoksa uydurma haber üretilmez (`ok: false`, `data_status: 'VERİ YOK'`, `items: []`, `last_live_cache: null`).
- **Eklenen Geriye Dönük Uyumlu Alanlar:**
  - `generated_at: string` (ISO-8601 UTC üretim zamanı)
  - `stale: boolean` (`true` = önbellekten bayat yanıt)
  - `age_seconds: number` (`generated_at` üzerinden geçen tam saniye)
  - `sources_pending: string[]` (soğuk zaman tavanında yetişmeyen kaynak kimlikleri; tamamlandığında `[]`)
  - `data_status: 'CANLI' | 'VERİ YOK'`
  - `last_live_cache: string | null` (bayat/çevrimdışı yanıtta son gerçek canlı üretim zaman damgası)

---

## 9. Boğaz Trafik Zaman Serisi ve Geçmiş Ucu (`GET /api/v1/traffic/strait-history`) — C2

- **Depolama & Cron:** Cloudflare Workers cron tetikleyicisi (`"*/5 * * * *"`, `wrangler.jsonc` & `deploy/cloudflare/wrangler.app.jsonc`) her 5 dakikada `deploy/cloudflare/worker-app.ts` içindeki `scheduled()` işleyicisini çalıştırır ve `functions/api/v1/_straits_watch_edge.ts` çıktısındaki canlı kapsamlı (`ais_ok && coverage === 'strait'`) her boğaz için D1 `strait_trend_samples` tablosuna (`db/d1/0004_strait_trend_history.sql`) bir satır yazar. 7 günden (168 saatten) eski satırlar aynı cron çalışmasında budanır.
- **Yetki & Hız Sınırı (PR #75 Yaklaşımı):** Çapraz kökenli tarayıcı istekleri (`Origin !== ownOrigin` veya `Sec-Fetch-Site` aynı-köken/none dışı) `403 CROSS_ORIGIN_REJECTED` ile reddedilir; Cloudflare `RL_TRAFFIC_HISTORY` bağlamasıyla IP başına dakikada 30 istek sınırı (`429 RATE_LIMITED`, `Retry-After: 60`) uygulanır.
- **Sıfır Uydurma / Boşluk Bildirimi:** Eksik veya AIS kesintili aralıklar asla doldurulmaz ya da enterpole edilmez. İki gerçek ölçüm arasında (veya pencere başlangıcı/sonu ile en yakın ölçüm arasında) 10 dakikadan uzun boşluk varsa `gaps` dizisinde bildirilir; hiç kayıt yoksa `data_status: "VERİ YOK"`, `points: []` döner.
- **Sorgu Parametreleri:**
  - `strait`: zorunlu, `"istanbul"` veya `"canakkale"` (aksi halde `400 INVALID_STRAIT_ID`).
  - `hours`: isteğe bağlı tam sayı `1..168` (varsayılan `24`, aksi halde `400 INVALID_HOURS_RANGE`).
- **Örnek Yanıt (`GET /api/v1/traffic/strait-history?strait=istanbul&hours=6`):**

```json
{
  "ok": true,
  "data_status": "CANLI",
  "strait": "istanbul",
  "hours": 6,
  "window_start_iso": "2026-12-14T06:00:00.000Z",
  "window_end_iso": "2026-12-14T12:00:00.000Z",
  "cadence_minutes": 5,
  "retention_days": 7,
  "point_count": 2,
  "points": [
    {
      "ts": "2026-12-14T11:30:00.000Z",
      "ts_ms": 1797247800000,
      "in_transit": 14,
      "queue_total": 22,
      "risk_score": 18,
      "risk_level": "normal",
      "provenance": {
        "source_url": "https://ais.openwaters.io/v1/vessels?bbox=40.85,28.7,41.5,29.5",
        "source_sha256": "a1b2c3...64hex",
        "observed_at_iso": "2026-12-14T11:30:00.000Z"
      }
    },
    {
      "ts": "2026-12-14T11:55:00.000Z",
      "ts_ms": 1797249300000,
      "in_transit": 16,
      "queue_total": 24,
      "risk_score": 40,
      "risk_level": "elevated",
      "provenance": {
        "source_url": "https://ais.openwaters.io/v1/vessels?bbox=40.85,28.7,41.5,29.5",
        "source_sha256": "d4e5f6...64hex",
        "observed_at_iso": "2026-12-14T11:55:00.000Z"
      }
    }
  ],
  "gaps": [
    {
      "from_iso": "2026-12-14T06:00:00.000Z",
      "to_iso": "2026-12-14T11:30:00.000Z",
      "duration_minutes": 330
    },
    {
      "from_iso": "2026-12-14T11:30:00.000Z",
      "to_iso": "2026-12-14T11:55:00.000Z",
      "duration_minutes": 25
    }
  ],
  "last_recorded_at": "2026-12-14T11:55:00.000Z"
}
```

---

## 10. Boğaz Trafiği Risk Eşikleri ve Tema Sözleşmesi (`/api/v1/traffic/strait-watch`)

Canlı boğaz izleme ucu (`functions/api/v1/_straits_watch_edge.ts`, yanıt alanları `risk_level: "normal" | "elevated" | "high"` ve `risk_reasons: string[]`) aşağıdaki deterministik eşikleri uygular. Ön yüz (`src/theme/caelusPalette.ts` → `STRAIT_RISK_THRESHOLDS`, `STRAIT_RISK_VISUALS`, `STRAIT_RISK_LABELS`) bu eşikleri birebir referans alır; risk kenar rengi **her zaman** 4 dilli metin etiketiyle (`tr/en/el/fr`) birlikte gösterilir (yalnız renge güvenilmez):

| Risk Düzeyi (`risk_level`) | Tetikleme Koşulu (Canlı Veri) | Metin Etiketi (`tr` / `en` / `el` / `fr`) | Kenar Rengi (`night` / `dusk` · `day` WCAG AA) |
|---|---|---|---|
| `normal` | Rüzgâr `< 22 kn` VE Görüş `>= 2000 m` VE Dalga `< 2.5 m` VE Demirleme kuyruğu `< 40` gemi | Normal / Normal / Κανονική / Normal | `#34D399` · `#047857` |
| `elevated` | Rüzgâr `>= 22 kn` VEYA Görüş `< 2000 m` VEYA Kuyruk `>= 40` gemi | Dikkat / Elevated / Αυξημένος / Vigilance | `#FBBF24` · `#B45309` |
| `high` | Rüzgâr `>= 30 kn` VEYA Görüş `< 1000 m` VEYA Dalga `>= 2.5 m` VEYA Kuyruk `>= 60` gemi | Yüksek risk / High risk / Υψηλός κίνδυνος / Risque élevé | `#F87171` · `#B91C1C` |

### Gündüz / Alacakaranlık / Gece Temaları (`data-lighting`)
- Tercih anahtarı: `localStorage["caelus_lighting_theme_pref_v1"]` (`"auto" | "day" | "dusk" | "night"`).
- `auto` kuralı: yerel saat `06:00–17:59` ve OS `prefers-color-scheme !== "dark"` → `day`; yerel saat `05:00–05:59` veya `18:00–20:59` → `dusk`; yerel saat `21:00–04:59` (veya gündüz OS `prefers-color-scheme: dark`) → `night`.
- Nötr siyah-beyaz mod (`data-theme-mode="mono-dark" | "mono-light"`, #63) ayrı tutulur ve ışık teması tarafından ezilmez.
- Tüm tema geçişleri `caelus-lighting-change` olayıyla MapLibre GL harita katmanlarını (`StraitsMap`, `MaritimeMapScene`) senkronize eder.
