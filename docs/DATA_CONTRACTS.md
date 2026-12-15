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

## 7. Boğaz Trafiği Risk Eşikleri ve Tema Sözleşmesi (`/api/v1/traffic/strait-watch`)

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

