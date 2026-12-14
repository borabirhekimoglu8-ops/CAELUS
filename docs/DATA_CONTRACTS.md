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

## 6. Ana Sayfa Alan Satırları Canlı Sayaç Denetimi — Limanlar & Yönetim (CARBON C3)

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

