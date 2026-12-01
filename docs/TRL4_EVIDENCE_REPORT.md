# CAELUS OS v25 — TRL 4+ Teknik Kanıt ve Doğrulama Raporu (Opus 5.5 Dalga 2)

**Belge Durumu:** Laboratuvar Doğrulama Kanıt Paketi (NASA / Horizon Europe **TRL 4** — *Bileşen ve Alt Sistemlerin Laboratuvar Ortamında Entegre Doğrulanması*)  
**Tarih:** 2026-12-01  
**Doğrulama Kapısı:** `npx vitest run tests/opus-wave2/` — **8/8 test dosyası, 31/31 senaryo %100 YEŞİL** + `tsc --noEmit` sıfır tip hatası

---

## 1. TRL 4 Kapsamı ve Dürüst Sınır Beyanı

* **Kanıtlanan Seviye (TRL 4+):** Dalga 1 dörtlü çekirdeğinin üzerine inşa edilen 10 ileri mühendislik motoru; deterministik matematiksel modeller, gerçek WebAssembly çözücüsü (`HiGHS 1.16.0`), standart kriptografik ilkeller (`WebCrypto AES-256-GCM` + `@noble/post-quantum` NIST FIPS 203/204), gerçek yerel önbellek verileri (23.878 satır OpenSanctions denizcilik CSV'si, Natural Earth GeoJSON kara poligonları) ve çevrimdışı ağ kesici (`Zero-Internet Killswitch`) altında uçtan uca entegre edilerek doğrulanmıştır.
* **TRL 5/6 İçin Gereken Sonraki Adımlar (Sınır Beyanı):**
  1. Köprüüstü NMEA 0183 / NMEA 2000 adaptörünün (`nmea-iec61162-adapter.ts`) fiziksel RS-422 seri hat / Actisense NGT-1 / IEC 61162-450 UDP multicast donanımı üzerinde canlı gemi seyir testinden (sea trial) geçirilmesi.
  2. Aktüeryal P&I/Hull puan kartı ağırlıklarının (`insurance-actuarial.ts`) gerçek kulüp/sendika hasar frekans-şiddet tablolarıyla aktüeryal kalibrasyonu (mevcut model şeffaf bir ön-eleme puan kartıdır; Lloyd's tarafından onaylanmış piyasa primi değildir).
  3. 2031–2035 CII indirim faktörleri (`Z%`) IMO tarafından henüz kabul edilmediğinden sistemde açıkça `extrapolated` (+2,625 puan/yıl) olarak etiketlenmektedir.

---

## 2. Dalga 2 — 10 Mühendislik Motoru ve Standart Eşlemesi

| # | Modül | Kaynak Dosya | Matematiksel / Mevzuat Çekirdeği | Doğrulama Kanıtı |
| :- | :--- | :--- | :--- | :--- |
| **1** | **Deterministik Monte Carlo Risk Motoru** | `src/workers/wasm/montecarlo.worker.ts` `src/domain/math/prng.ts` | `splitmix32` tohumlu `xoshiro128**` PRNG; Weibull rüzgâr iptali, martingal GBM yakıt ve FX şoku, Marsaglia–Tsang Beta doluluk; `Float64Array` P10/P50/P90, CaR ve Expected Shortfall. | `montecarlo-perf.test.ts`: 10.000 senaryo × 90 gün **~223–577 ms (< 800 ms)**; bit-özdeş tekrar üretilebilirlik; analitik Weibull yakınsaması (< 0,003 fark). |
| **2** | **Nash Dengesi / Oyun Teorisi Rakip Savaş Motoru** | `src/workers/wasm/nash-gametheory.worker.ts` | İki aşamalı slot + farklılaştırılmış Bertrand fiyat oyunu (`d < b` büzülme → tekil fiyat dengesi); kapasite kısıtlı Jacobi en iyi tepki + destek sayımı (`supportEnumeration`) ile saf/karma Nash dengeleri. | `nash-equilibrium.test.ts`: Kapalı form ile `1e-6` uyum; 4.000 noktalı ızgarada tek taraflı sapma kazancı `≤ 0`; Matching Pennies `(0.5, 0.5)` karma denge. |
| **3** | **Bileşik Şok Stres Testi** | `src/workers/wasm/compound-shock.worker.ts` | Eşzamanlı boğaz kapanması + yakıt sıçraması + 35 kn fırtına + havuz (drydock) altında günlük nakit akışı, kredi limiti dayanma günü (`survivalDays`) ve doğrusal olmayan şok etkileşim terimi. | `zero-internet-killswitch.test.ts`: 4 eşzamanlı şok ayrıştırması ve nakit erime yörüngesi doğrulandı. |
| **4** | **Çoklu Gemi Filo Atama Çözücüsü (`HiGHS` MILP)** | `src/workers/wasm/highs-fleet-milp.worker.ts` | Gerçek `highs.wasm` üzerinde 3–10 gemi × N hat tam sayılı doğrusal programlama; bakım saati, **STCW A-VIII/1** (7 günde ≥ 77 sa dinlenme ⇒ vardiya başına ≤ 91 sa çalışma), LOA/su çekimi ve rıhtım slot kısıtları + bağımsız çözüm denetçisi. | `zero-internet-killswitch.test.ts`: 4 gemi × 3 hat MILP `Optimal`, bağımsız kısıt ve amaç fonksiyonu doğrulaması `violations: []`. |
| **5** | **AIS Spoofing & GNSS Jamming Dedektörü** | `src/domain/sync/ais-spoofing-detector.ts` | Deterministik kinematik kurallar: imkânsız hız (> 60 kn), imkânsız ivme (> 0,5 m/s²), SOG-konum uyumsuzluğu, GeoJSON ışın-atma kara sıçraması, **Kåsa cebirsel çember uydurma** + merkezi süpürme açısı, MMSI klonlama, GNSS donması, çoklu gemi yakınsaması. | `ais-spoofing.test.ts`: Temiz Ege izinde 0 yanlış pozitif; kara sıçraması, Kåsa dairesel sahte iz, MMSI klon ve 3-gemi yakınsaması %100 yakalandı. |
| **6** | **OFAC/EU/UN Yaptırım & Gölge Filo + BIMCO/FONASBA Clause Diff** | `src/domain/compliance/sanctions-darkfleet.ts` `src/domain/compliance/contract-clause-diff.ts` | RFC 4180 CSV ayrıştırıcı, SOLAS XI-1/3 IMO kontrol hanesi, Jaro-Winkler bulanık ad eşleme, `ComplianceLockError` kilidi (yalnız IMO/MMSI kimlik eşleşmesinde kilit; isim benzerliği `REVIEW`); sözleşmede 27 madde deseni + 6 eksiklik kuralı + LCS kelime farkı. | `zero-internet-killswitch.test.ts`: 23.878 satırlık yerel OpenSanctions CSV indeksleme, OFAC/EU `LOCKED` kilidi ve çarter tadilinde `DEM_PART_THEREOF` / `OFFHIRE_WHATSOEVER` tespiti. |
| **7** | **Otomatik Laytime & Demurrage Hesaplayıcı** | `src/domain/compliance/laytime-demurrage.ts` | **GENCON 1994 Kl. 6(c)** (≤ 12:00 → 13:00; > 12:00 → sonraki çalışma günü 06:00), `SHINC`, `SHEX UU/EIU`, `FHEX UU/EIU`, `WWD`, shifting/arıza istisnaları, *once on demurrage always on demurrage*, WTS/ATS despatch ve tersinir (reversible) havuz. | `laytime-demurrage.test.ts`: Dakika ve kuruş (cent) hassasiyetinde EIU vs UU 600 dk farkı, sürastaryada yağmur/vinç arızası ayrımı ve reversible despatch. |
| **8** | **Aktüeryal Sigorta Puanlayıcı + 2026–2035 CII Motoru** | `src/domain/compliance/insurance-actuarial.ts` `src/domain/regulations/cii-trajectory-2035.ts` `vite.config.ts` | 0–1000 açıklanabilir P&I ve Hull puan kartı + `POST /api/insurance/score` REST uç noktası; IMO **MEPC.353(78)** referans çizgileri, **MEPC.354(78)** A–E sınırları, **MEPC.400(83)** 2027–2030 Z faktörleri (13,625% → 21,5%), AB ETS ve NPV/IRR retrofit geri dönüşü. | `zero-internet-killswitch.test.ts`: P&I/Hull ağırlık toplamı = 1000/1000, HTTP 200 uç nokta uyumu, Ro-Pax 10 yıllık CII yörüngesi ve pozitif NPV doğrulaması. |
| **9** | **Kuantum-Dayanıklı Kasa + CRDT Gemi–Ofis Senkronu** | `src/domain/compliance/crypto-pqc-vault.ts` `src/domain/sync/crdt-vessel-office.ts` | `ML-KEM-768` + `HKDF-SHA-256` + `AES-256-GCM` (AAD başlıklı) + `ML-DSA-65` imzalı `SHA-256` zincirli `DecisionLedger` + `PBKDF2-SHA-256` anahtar sarma; HLC zaman damgalı LWW-Map, PN-Counter, Add-Wins OR-Set, CausalLog ve bitişik-önek sürüm vektörlü δ-CRDT. | `pqc-vault.test.ts` & `crdt-merge.test.ts`: FIPS bayt boyutları, 1-bit kurcalama reddi, zincir kırılma tespiti; değişme/birleşme/eşgüçlülük ve uydu paket kaybı telafisi. |
| **10** | **NMEA 0183 / 2000 (IEC 61162) Köprüüstü Adaptörü** | `src/domain/sync/nmea-iec61162-adapter.ts` | XOR sağlama toplamı, IEC 61162-450 etiket blokları, `$GPGGA`, `$GPRMC`, `$IIVHW`, `$IIMWV`, `$IIDBT`, çok parçalı `!AIVDM` (Tip 1/2/3/5/18/24) ve NMEA 2000 PGN (129025, 129026, 127250, 128259, 128267, 130306 / `$PCDIN`) + `.nmea` replay. | `nmea-replay.test.ts`: Bozuk sağlama toplamı reddi, 2-parçalı AIS Tip 5 birleştirme, PGN 129025 çözümü ve `.nmea` → AIS spoofing uçtan uca yakalama. |

---

## 3. Doğrulama Kapısı Telemetrisi (`tests/opus-wave2/`)

| Test Paketi | Senaryo Sayısı | Durum | Ölçülen Süre | Kritik Eşik / Kanıt |
| :--- | :---: | :---: | :---: | :--- |
| `montecarlo-perf.test.ts` | 5 | **GEÇTİ** | ~247–577 ms (10k koşu) | `< 800 ms` SLA karşılandı; bit-özdeş PRNG determinizmi |
| `nash-equilibrium.test.ts` | 5 | **GEÇTİ** | ~11–28 ms | Kapalı form & 4.000 noktalı sapma denetimi `≤ 1e-4` |
| `ais-spoofing.test.ts` | 5 | **GEÇTİ** | ~44–83 ms | Hız, ivme, Natural Earth kara, Kåsa çember, MMSI klon |
| `laytime-demurrage.test.ts` | 4 | **GEÇTİ** | ~321–364 ms | GENCON 94 Kl. 6(c), SHEX UU/EIU, WWD, reversible |
| `pqc-vault.test.ts` | 5 | **GEÇTİ** | ~600–796 ms | FIPS 203/204 + AES-256-GCM kurcalama ve hash zinciri |
| `crdt-merge.test.ts` | 3 | **GEÇTİ** | ~147–188 ms | Yarı-kafes yasaları, uydu paket kaybı, ML-DSA-65 delta imzası |
| `nmea-replay.test.ts` | 3 | **GEÇTİ** | ~39–55 ms | GGA/RMC/VHW/MWV/DBT/AIVDM/N2K + spoofing entegrasyonu |
| `zero-internet-killswitch.test.ts` | 1 (10-motor uçtan uca) | **GEÇTİ** | ~666–1320 ms | Harici `fetch` → HTTP 503 bloklandı; 10 motor %100 çevrimdışı |

### Yeniden Üretim Komutları

```bash
npx tsc --noEmit
npx vitest run tests/opus-wave2/
```
