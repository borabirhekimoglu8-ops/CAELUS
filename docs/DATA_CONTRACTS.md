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

## 6. Canlı Gazete Uç Noktası (`GET /api/v1/market/gazette`) — Cache API SWR Sözleşmesi (C1)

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
