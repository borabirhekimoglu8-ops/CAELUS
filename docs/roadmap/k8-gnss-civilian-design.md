# K8 — Sivil Deniz Seyir Güvenliği: AIS Tabanlı GNSS Konum Sapması Uyarı Tasarım Notu

- **Durum:** Tasarım Notu Onaylandı, Adım 2 Uygulandı (`PR #377`) ve Varsayılan Açık Yayına Alındı (sahip onayı 25 Aralık 2026, Paket L — `gnss_safety_warning: true`, canlı saatlik `main` koşusu `#51779372927`: `528` eşleşen gemi, `0` doğrulanmış / `0` aday yanlış alarm, `SHA-256: d4126fae00f75552`; acil kapatma anahtarı KV `flags:v1` veya `?flags=-gnss_safety_warning`).
- **Dayanak:** `docs/research/gnss-interference.md` (Prompt 13 Track B3 fizibilite ölçümü, GitHub Actions koşusu `49787310939`), `docs/ais-sources.md`, `AGENTS.md` (Kural 1, 5, 8, 9, 11, 12, 13) ve `docs/roadmap/handoff-carbon.md` (`K8`).
- **Kapsam Sınırı:** Yalnızca sivil ticari denizcilik seyir emniyeti (IMO MSC.1/Circ.1575 ve SOLAS Bölüm V Kural 19 köprüüstü vardiya ihtiyatı: uydu konumunun görsel kerteriz, radar paralel indeks ve iskandil ile çapraz doğrulanması). Kaynak/ülke/aktör atfı, verici konumlandırma ve askeri/elektronik harp çerçevelemesi **kesinlikle kapsam dışıdır**.

---

## 1. Deterministik AIS Anomali Sinyalleri (Sıfır Kara Kutu ML, Sıfır Sentetik Küme)

Tüm hesaplamalar `functions/api/v1/network/_plausibility.ts` içindeki saf küresel geometri (`haversineNm`, `isValidMmsi`, `isHighSpeedOrSarVessel`, `isPositionOnCoarseLand`) ilkeleri üzerine kurulu, %100 deterministik ve denetlenebilir fizik kontrolleridir. Yalnızca geçerli deniz MMSI'si (`MID 2..7`; sabit istasyon `00xxxxxxx`, AtoN `99xxxxxxx`, yardımcı tekne `98xxxxxxx` ve SAR hava aracı `111xxxxxx` / `ship_type == 51` hariç) taşıyan gerçek zaman sıralı AIS çiftleri `(p_{t-1}, p_t)` değerlendirilir.

### S1 — Fiziksel Gövde Zarfını Aşan Sıçrama Hızı (`implied_sog_jump`)
Aynı MMSI'ye ait ardışık iki geçerli rapor arasında zaman farkı `30 s <= Δt <= 1800 s` (`0,5 dk .. 30 dk`) ve yer değiştirme `Δd >= 1,0 nm` iken ima edilen hız:

$$\text{SOG}_{\text{implied}} = \frac{\Delta d}{\Delta t / 3600}$$

Gemi tipine göre deterministik üst hız zarfı (`V_max`):
- Yük / Tanker (`ship_type 70..89`), Yolcu (`60..69`), Römorkör / Liman hizmet (`31..32, 52`): `V_max = 45 kn` (ayrıca raporlanan geçerli `sog_kn < 102,3` ile `|SOG_implied - sog_kn| > 25 kn` uyumsuzluğu kaydedilir).
- Tipi bilinmeyen veya genel ticari gemiler: `V_max = 60 kn` (`docs/research/gnss-interference.md` ve `_plausibility.ts` ile birebir uyumlu).
- Yüksek hızlı deniz araçları / WIG (`ship_type 20..29, 40..49`): `V_max = 100 kn`.
- **Kara sıçraması alt kontrolü:** `t-1` anında denizde seyir halinde (`sog_kn >= 2,0 kn`, kara maskesi dışında) olan bir geminin `Δt <= 1800 s` içinde `isPositionOnCoarseLand(lat, lon) === true` iç kara poligonuna sıçraması `S1` anomalisi olarak işaretlenir.

### S2 — Sabit Nokta Yığılması, Çember ve Izgara Sahte Konum Kümesi (`spoof_cluster`)
`T = 15 dk` kayan zaman penceresi içinde bağımsız gemilerde görülen geometrik sahte konum imzaları:
- **S2a · Tek Noktaya Yığılma (Point Stacking):** Herhangi bir UN/LOCODE liman merkezinden (`public/data/ports_index.json`) `> 3,0 nm` açıkta **veya** raporlanan hızı `sog_kn >= 3,0 kn` olan `>= 3` farklı ticari MMSI'nin `<= 50 m` (`0,027 nm` / aynı `4` ondalık `(lat, lon)` hücresi) içine çakışması.
- **S2b · Çembersel Yörünge İmzası (Circular Ring):** `T = 15 dk` içinde `>= 3` farklı MMSI'nin her birinin en az `3` ardışık raporda ortak bir merkez `(lat_c, lon_c)` (`<= 0,25 nm` tolerans) etrafında sabit yarıçaplı çember çizmesi (`0,15 nm <= r_i <= 6,0 nm`, bağıl radyal standart sapma `σ_r / μ_r <= 0,08`, toplam açısal tarama `>= 45°`).
- **S2c · Düzenli Izgara Kuantizasyonu (Grid Snapping):** `R = 15 nm` yarıçap ve `T = 15 dk` penceresinde seyir halindeki (`sog_kn >= 2,0 kn`) `>= 4` farklı MMSI'nin doğal olmayan tam derece katlarına (`0,0100°` veya `0,0500°` ızgara düğümleri, kesir kalıntısı `< 10⁻⁴°`) eşzamanlı oturması.

### S3 — Eşzamanlı Çoklu Gemi Konum Kayması (`sync_vector_drift`)
`R = 25 nm` yarıçap (veya `0,5° × 0,5°` hücre + komşu halkası) ve `T = 15 dk` penceresinde (çift zaman farkı `|t_i - t_j| <= 300 s`):
- `>= N` (`N = 3`) bağımsız ticari MMSI'nin eşzamanlı olarak `S1` hız sıçraması veya `sog_kn >= 3,0 kn` iken raporlanan `cog_deg` ile gerçek yer değiştirme kerterizi `θ_i` arasında `> 60°` sapma göstermesi **ve** sıçrama vektörlerinin aynı yöne hizalanması:
  - Dairesel ortalama bileşke vektör uzunluğu $\bar{R} = \frac{1}{k}\left|\sum_{i=1}^{k}(\cos\theta_i, \sin\theta_i)\right| \ge 0.85$ (ortalama açısal dağılım `<= ~32°`) ve genlik oranı `max(Δd) / min(Δd) <= 2,5`, **veya** tüm sıçrama vektörlerinin `<= 0,5 nm` yarıçaplı tek bir çekim noktasına yakınsaması.

---

## 2. Çoklu Gemi Doğrulama Eşiği ve Dürüst Durum Makinesi

Tek bir gemideki alıcı arızası köprüüstü vardiyasına asla alarm üretmez. Her `0,5° × 0,5°` deniz hücresi (veya görünüm bölgesi) dört deterministik durumdan birini alır:

| Durum | Koşul | Arayüz Gösterimi |
|---|---|---|
| `unknown` (`"bilinmiyor"`) | AIS kaynağı yanıt vermedi (`error` / `not_asked`), veri bayat (`yaş > 15 dk`) veya `R = 25 nm`, `T = 15 dk` içinde eşleşen ardışık çift sayısı `matched_pairs < 3` | Kırmızı renk yok; sorgulanan veri satırında açıkça `"GNSS anomali durumu: bilinmiyor (yetersiz AIS çifti)"` |
| `normal` | `matched_pairs >= 3` ve anomali gösteren bağımsız gemi sayısı `< 3` (`0`, `1` veya `2` tekil transponder gürültüsü bastırılır) | Haritada ek katman yok; durum sayfasında `"Doğrulanmış çoklu gemi konum sapması görülmedi"` |
| `candidate` (`"aday"`) | Saatlik toplu pakette tek bir `3 dk` örnekleminde küme adayı görülüp ardışık pencerede henüz tekrarlanmamış (`docs/research/gnss-interference.md` gereği) | Köprüüstü kırmızı uyarısı **üretmez**; yalnızca veri durumu inceleme tablosunda `"aday (doğrulanmadı)"` |
| `verified_warning` | `R = 25 nm` ve `T = 15 dk` içinde **`N >= 3` bağımsız ticari MMSI** (`en az 2` tanesi geçerli IMO kontrol basamağına veya Sınıf A ticari `ship_type 30..89` kaydına sahip) üzerinde `S2`, `S3` veya en az `2` ardışık örneklemde süren `S1` tespiti **ve** etkilenen gemi oranının bölgedeki eşleşen gemilerin `>= %15`'i (veya yoğun koridorlarda mutlak `>= 5` bağımsız Sınıf A gemi) olması | Yalnızca özellik bayrağı açıkken sivil seyir emniyeti uyarısı ve `#b8452f` sınır çizgisi |

---

## 3. Kesin Sivil Deniz Emniyeti Çerçevesi (Sıfır Atıf, Sıfır Hedefleme, Sıfır Yasaklı Dil)

### 3.1 Onaylı Sivil Uyarı Metinleri (4 Ana Dil)
- **TR:** `"GNSS konum sapması şüphesi — görsel/radar doğrulaması önerilir"`
  - Alt açıklama: `"Bölgedeki birden fazla geminin AIS konum raporlarında eşzamanlı fizik dışı sapma ölçüldü. Konumu görsel kerteriz, radar paralel indeks ve derinlik konturu ile çapraz doğrulayın."`
- **EN:** `"Suspected GNSS position anomaly — verify with visual/radar bearings"`
  - Sub-line: `"Simultaneous non-physical position jumps measured across multiple vessels' AIS reports in this area. Cross-check position with visual bearings, radar parallel indexing, and depth contours."`
- **EL:** `"Πιθανή απόκλιση θέσης GNSS — συνιστάται επαλήθευση με οπτικές διοπτεύσεις ή ραντάρ"`
- **FR:** `"Anomalie de position GNSS suspectée — vérification par relèvements visuels ou radar recommandée"`

### 3.2 Bağlayıcı Güvenlik ve Dil Kısıtları
1. **Sıfır Ülke / Aktör / Kaynak Atfı:** Kodda, API şemasında, günlüklerde veya arayüzde hiçbir ülke, bayrak devleti, kurum, askeri unsur veya "karıştırıcı kaynak / verici noktası" adı geçmez; sinyal kaynağı üçgenleme (emitter localization) hesabı **yapılmaz**.
2. **Sıfır Askeri Çerçeveleme:** Elektronik harp terimleri, tehdit derecelendirmesi veya hedefleme kavramları yer almaz; yalnızca sivil köprüüstü seyir emniyeti tavsiyesi sunulur.
3. **Sıfır Yasaklı Kelime:** `.agents/rules/caelus-mandatory-rules.md` Bölüm 4'teki yasaklı ifadelerin tamamında kod, çeviri ve test genelinde `0` eşleşme zorunludur.

---

## 4. Yanlış Pozitif Korumaları ve Dürüst Bilinmeyenler

1. **Yoğun Liman, Tersane, Havuz ve Demir Yerleri:** `public/data/ports_index.json` içindeki herhangi bir limana `<= 3,0 nm` mesafede `sog_kn < 3,0 kn` veya `nav_status` `{1 (demirde), 5 (bağlı)}` olan gemiler `S2a` yığılma kontrolünden muaf tutulur (havuzdaki gemiler, borda bordaya römorkörler ve barçlar yanlış alarm üretmez). Yoğun boğaz/liman yaklaşımlarında `%15` oran veya `>= 5` bağımsız Sınıf A IMO gemisi şartı tekil çok-yollu (multipath) yansımaları eler.
2. **AIS Alıcı Boşlukları ve Zaman Damgası Titremesi:**
   - `Δt < 30 s` olan çiftler elenir (iki farklı kıyı istasyonundan gelen yuvarlanmış koordinatın `2–5 s` arayla bölündüğünde yapay `> 60 kn` hız üretmesi engellenir).
   - `Δt > 1800 s` (`30 dk`) alıcı kapsama boşlukları ve `Δt <= 0` sıra dışı paketler `S1` hesabına sokulmaz.
   - AIS tanımsız/nöbetçi değerleri (`sog == 102,3`, `cog == 360,0`, `lat == 91`, `lon == 181`, `|lat| < 10⁻⁴ && |lon| < 10⁻⁴`) girişte düşürülür.
3. **Tekil Gürültülü Sınıf B Transponder & Klon MMSI Koruması:**
   - Yat/küçük tekne Sınıf B (`ship_type 36, 37` veya IMO numarasız tekil kayıt) arızası tek başına veya iki tekneyle asla eşiği geçemez (`N >= 3` + en az `2` doğrulanmış IMO / Sınıf A ticari gemi şartı).
   - Aynı MMSI altında `> 100 nm` uzakta iki farklı noktadan saniyeler içinde dönüşümlü yayın yapan klonlanmış/hatalı MMSI çatışmaları (`ping-pong duplicate MMSI`) tekil gemi sıçraması sayılmaz, MMSI çakışması olarak ayrıştırılır.
4. **Bayat Veri ve Çevrimdışı Önbellek:** `freshness !== 'live'` (`yaş > 15 dk`) raporlar canlı uyarı tetiklemez. Çevrimdışı/air-gap modunda son mühürlü paket açıkça `"ÇEVRİMDIŞI ÖNBELLEK (Son Canlı: <UTC>)"` etiketiyle ve kırmızı aktif tehlike vurgusu olmadan gösterilir.
5. **Seyrek Deniz Alanları (`< 3` gemi):** Açık okyanusta veya kapsama dışı hücrelerde (`no_reports`, `not_asked`, `matched_pairs < 3`) asla `"0 anomali / güvenli"` yazılmaz; dürüstçe `"bilinmiyor"` döner.

---

## 5. Veri Kaynakları, Mimari ve Lisanslama (%100 Ücretsiz, Anahtarsız, İzinli)

Yeni hiçbir ücretli servis, API anahtarı, kullanıcı hesabı veya üçüncü parti npm/Cargo bağımlılığı eklenmez (`AGENTS.md` Kural 11, `deny.toml`).

| Kaynak | Mevcut CAELUS Konumu | Lisans & Koşul | K8 Rolü |
|---|---|---|---|
| **Open Waters AIS** | `functions/api/v1/ais/_providers` (`openwaters`) | Gelir öncesi ücretsiz/anahtarsız; mevcut `TokenBucket` ve `guardedFetchJson` bütçesi içinde | Küresel kıyısal `10°×10°` hücre AIS anlık görüntüleri (ek canlı sorgu yapılmaz, mevcut `/api/v1/world/ships` akışı yeniden kullanılır) |
| **Fintraffic Digitraffic AIS** | `functions/api/v1/ais/_providers` (`digitraffic`) | `CC BY 4.0` (Fintraffic Marine kaynak gösterimi) | Baltık Denizi ve Kuzey Avrupa anahtarsız saatlik toplu doğrulama ve yedek canlı akış |
| **Kystverket AIS** | `functions/api/v1/ais/_providers` (`kystverket`) | `NLOD 2.0` (Kystverket kaynak gösterimi) | Norveç Deniz Alanı ve Kuzey Atlantik anahtarsız açık GeoJSON akışı |
| **CAELUS Yerel Alıcı Ağı / NMEA** | `functions/api/v1/network/*` & yerel `caelus_daemon` | `CAELUS` (`MIT` / kendi ağı) | Saha/air-gap modunda yerel AIS NMEA 0183/2000 akışı üzerinde aynı saf değerlendiricinin çalışması |
| **NGA MSI & SeaLagom WWNWS** *(opsiyonel çapraz referans)* | `functions/api/v1/navwarnings.ts` & `scripts/build-navwarnings-pack.ts` | ABD Kamu Malı (`nga-msi`) & Açık WWNWS JSON (`sealagom-wwnws`) | Yalnızca resmi yayınlanmış sivil `HYDROLANT/HYDROPAC/NAVAREA` metinlerinde `GNSS/GPS` geçiyorsa resmi bülten numarasını kaynak olarak iliştirir; **tek başına AIS anomalisi üretmez** |

**İki Katmanlı Hafif Çalışma Modeli (Worker CPU Bütçesi Dostu):**
1. **Saatlik Toplu Paket (`scripts/build-gnss-safety-pack.ts` + `.github/workflows/gnss-safety-pack.yml`):** `docs/research/gnss-interference.md` önerisi doğrultusunda GitHub Actions üzerinde saatte bir `3 dk` aralıklı anahtarsız AIS anlık görüntülerini karşılaştırır; son `24 saat` / `7 gün` hücre sayımlarını `world-data-latest/gnss_safety_cells.json` olarak yayınlar (`withReleaseMirror` ile Worker'da `< 5 ms` okuma, atomik yazım: tüm kaynaklar başarısızsa önceki paket korunur ve `stale: true` yaşlanır).
2. **Tarayıcı İçi Saf Değerlendirici (`src/domain/gnss/evaluateGnssSafety.ts`):** `useStageShips` tarafından zaten çekilen ardışık görünüm anlık görüntülerini bellekte değerlendirir; dış kaynaklara sıfır ek HTTP yükü bindirir.

---

## 6. Horizon Arayüz Yerleşimi, Erişilebilirlik ve 14 Dil Planı

- **Özellik Bayrağı (Varsayılan Açık — Acil Kapatma Anahtarı Korunur):** `src/domain/flags/featureFlags.ts` içinde `gnss_safety_warning: true` (25 Aralık 2026 sahip onayı, Paket L) ve `docs/feature-flags.md` içine belgelenmiştir. KV `flags:v1` (`"gnss_safety_warning":false`) veya URL `?flags=-gnss_safety_warning` ile deploy gerektirmeden anında kapatılabilir.
- **Yerleşim Noktaları (`gnss_safety_warning === true` iken):**
  1. **Dünya Sahnesi (`src/world/`):**
     - Harita katmanı (`src/world/layers/gnssSafety.ts`): Yalnızca `verified_warning` hücreleri için kesikli hücre sınırı (`line-color: '#b8452f'`, `line-width: 2`, `line-dasharray: [4, 2]`, `fill-opacity: 0.08`, `0px` keskin köşe). `normal`, `candidate` ve `unknown` hücreler haritayı kirletmez. `prefers-reduced-motion` altında animasyon sıfırdır.
     - Klavye ve ekran okuyucu eşlik listesi (`src/world/ui/GnssSafetyNote.tsx`, `StormList.tsx` ve `ShipList.tsx` ile aynı desen): `.ws-panel` içinde semantik liste; haritadaki her uyarı hücresine `Tab` / `Enter` ile odaklanılıp kamera taşınabilir, dar ekranda (`<= 759px`) dokunma hedefi `min-height: 44px`.
  2. **Boğazlar ve Deniz İzleme (`#/work/worldmonitor`, `StraitsPage.tsx`) & Veri Durumu (`#/work/data_status`, `DataStatusPage.tsx`):**
     - Horizon `.hp-list` satırı olarak doğrulanmış hücreler veya dürüst `"bilinmiyor"` durumu, UTC gözlem penceresi, kaynak adı/lisansı, `etkilenen / eşleşen gemi` sayısı ve `SHA-256` özetiyle listelenir.
- **Tipografi, Geometri ve 4 Işık Modunda WCAG AA (`>= 4.5:1`) Kontrast Garantisi:**
  - Köşe yarıçapı her bileşende `0px`; en küçük yazı boyutu dünya panelinde `>= 14px`, Horizon çalışma sayfalarında `>= 15px`.
  - Kırmızı tehlike vurgusu (`#b8452f`) **yalnızca** `status === 'verified_warning'` (`N >= 3` çoklu gemi eşiği sağlandığında) kullanılır.
  - **Kontrast Hesabı (`src/styles/sea-palette.css`):** `#b8452f` (`L = 0,1307`) koyu gece zemininde (`#040b14`, `L = 0,0063`) düz metin rengi olarak kullanılırsa `3,21:1 < 4,5:1` kalacağı için **metin rengi olarak kullanılmaz**; harita vektör sınır çizgisinde, `3px` sol vurgu çizgisinde (`border-inline-start: 3px solid #b8452f`) veya `#ffffff` metinli rozet zemininde (`5,81:1 >= 4,5:1`) kullanılır. Uyarı metinleri tüm ışık modlarında `--sea-text` (`day` `#0a1f30` / `#eef2f0` → `14,5:1`; `dusk` `#f3f5f8` / `#101d2f` → `13,3:1`; `night` `#eef3f7` / `#040b14` → `17,3:1`; `bridge` `#ff6a4d` / `#060000` → `6,4:1`), kaynak/UTC satırı `--sea-quiet` (`>= 5,2:1`) kullanır. Gece köprüüstü kırmızı ışık modunda (`html[data-lighting='bridge']`) beyaz rozet bastırılıp gece görüşünü koruyan tek renk kırmızı palet uygulanır.
- **4 Dil + 10 Dil Eşlik ve `MANIFEST.sha256` Planı:**
  - **Carbon (Adım 2 PR):** `tr`, `en`, `el`, `fr` çevirilerini (`src/locales/{tr,en,el,fr}.json`, `src/i18n/locales/{tr-TR,en-US,el-GR,fr-FR}.ftl` ve Horizon kopya dosyaları) eksiksiz ekler; `src/locales/*.json` dosyaları `MANIFEST.sha256` içinde izlendiğinden aynı PR'da `MANIFEST.sha256` güncellenir ve `npm run audit:i18n` doğrulanır.
  - **Neon Devri (`N4` Sınırı):** Carbon/Neon dosya sınırına (`docs/roadmap/handoff-carbon.md`) uyularak `src/i18n/extra/**` ve `src/screens/horizon/words/{es,de,it,pl,nb,hr,ru,uk,zh,ar}*.ts` dosyalarına Adım 2'de dokunulmaz; Adım 2 `main`'e birleştikten sonra Neon 10 ek dilin tembel (lazy) çeviri parçalarını ekler ve 14 dil tamlık kapısını (`tests/i18n-14-locales-completeness.test.tsx`, `<= 250 KB` ana paket gzip sınırı, Arapça RTL kontrolü) kapatır.

---

## 7. Adım 2 Kesin Dosya Sınırı, Test Planı ve Kabul Kriterleri

*(Yalnızca sahip `"onaylıyorum / başla"` onayını verdikten sonra ayrı bir PR'da uygulanacaktır.)*

### 7.1 Adım 2 Dosya Sınırı
- **Yeni saf alan modülü:** `src/domain/gnss/{types,signals,evaluateGnssSafety,index}.ts`
- **Özellik bayrağı & doküman:** `src/domain/flags/featureFlags.ts`, `docs/feature-flags.md`
- **Toplu paket üretici & uç:** `scripts/build-gnss-safety-pack.ts`, `.github/workflows/gnss-safety-pack.yml`, `functions/api/v1/world/gnss-safety.ts`
- **Horizon / Dünya arayüzü (Carbon sınırı):** `src/world/data/gnssSafety.ts`, `src/world/layers/gnssSafety.ts`, `src/world/ui/GnssSafetyNote.tsx`, `src/world/light.ts`, `src/world/ui/WorldStage.tsx`, `src/screens/horizon/{StraitsPage.tsx,straitsPageCopy.ts,DataStatusPage.tsx,dataStatusCopy.ts}`
- **4 ana dil & manifest:** `src/locales/{tr,en,el,fr}.json`, `src/i18n/locales/{tr-TR,en-US,el-GR,fr-FR}.ftl`, `MANIFEST.sha256`, `docs/roadmap/handoff-carbon.md`
- **Testler:** `tests/domain/gnss-safety.test.ts`, `tests/functions/gnss-safety-endpoint.test.ts`, `tests/e2e/k8-gnss-civilian-warning.spec.ts`
- **Dokunulmayacaklar:** `crates/**`, `verification/lean4/**`, Neon dil dosyaları (`src/i18n/extra/**`, `src/screens/horizon/words/*.ts`), `public/brand/caelus-logo.svg`.

### 7.2 Birim, Çekişmeli (Adversarial) ve E2E Test Planı
1. **Tekil arızalı Sınıf B testi:** `15` normal gemi içinde `1` veya `2` teknenin `140 kn` sıçraması → `status === 'normal'`, `0` uyarı.
2. **Yoğun liman / tersane testi:** Rotterdam (`NLRTM`) liman merkezine `1,2 nm` mesafede `0,2 kn` hızla `40 m` içine yanaşmış `8` römorkör/gemi → `status === 'normal'`, `0` uyarı.
3. **Seyrek açık deniz ve kapsama boşluğu testi:** Bölgede `< 3` eşleşen gemi, `Δt = 4 s` çift istasyon titremesi, `Δt = 45 dk` alıcı boşluğu veya `sog = 102,3` → `status === 'unknown'` (`"bilinmiyor"`), `0` uyarı.
4. **Klon MMSI çatışması testi:** Aynı MMSI'nin `250 nm` arayla dönüşümlü raporları → MMSI çakışması olarak ayrıştırılır, yanlış `S1` kümesi üretmez.
5. **Bayat / çevrimdışı önbellek testi:** `45 dk` eski paket → `stale: true`, çevrimdışı zaman damgası gösterilir, `#b8452f` kırmızı aktif tehlike rengi **uygulanmaz**.
6. **Pozitif çoklu gemi doğrulama testleri:** Limandan `12 nm` açıkta `4` bağımsız Sınıf A IMO gemisinin (a) `1,5 nm` yarıçaplı sahte çember çizmesi (`S2b`) ve (b) `5 dk` içinde `110 kn` ima edilen hızla aynı yöne (`R̄ >= 0,85`) sıçraması (`S1 + S3`) → `status === 'verified_warning'`, UTC penceresi ve kaynak listesi dolu.
7. **Çekişmeli sivil güvenlik ve dil kapısı:** Üretilen tüm API yanıtları ve `tr/en/el/fr` metinleri üzerinde ülke/aktör adı (`0`), verici koordinatı alanı (`0`) ve yasaklı kelime listesi (`0`) denetimi.
8. **Canlı tarayıcı ve kontrast E2E (`k8-gnss-civilian-warning.spec.ts`):** Bayrak kapalıyken `0` DOM/katman izi; bayrak açıkken `day`, `dusk`, `night`, `bridge` ışık modlarında ve `360×640`, `390×844`, `1440×900` boyutlarında `>= 4.5:1` kontrast, `0px` köşe, `>= 14px` yazı, `>= 44px` dokunma hedefi ve klavye ile liste odaklanması.

### 7.3 Ölçülebilir Kabul Kriterleri (Adım 2 Definition of Done)
- [x] `gnss_safety_warning` varsayılan olarak `false`; kapalıyken mevcut ekranlarda sıfır görsel veya ağ farkı.
- [x] `S1`, `S2`, `S3` sinyalleri %100 deterministik; sentetik demo kümesi veya ML modeli yok; `< 3` gemide ve tüm tekil transponder/liman senaryolarında `0` yanlış alarm.
- [x] Her doğrulanmış uyarıda sivil seyir emniyeti metni, UTC gözlem aralığı, AIS kaynak/lisans atfı ve `SHA-256` özeti mevcut; ülke/aktör/verici atfı ve yasaklı kelime eşleşmesi `0`.
- [x] `day/dusk/night/bridge` ışık modlarında ve `360×640`, `390×844`, `1440×900` görünümlerinde kontrast `>= 4.5:1`, köşe yarıçapı `0px`, yazı `>= 14px`, `#b8452f` yalnız doğrulanmış çoklu gemi eşiğinde.
- [x] `npm run typecheck`, `npm run lint`, `npm run audit:i18n`, `npm run gate:zero-fake`, `MANIFEST.sha256` kontrolü, birim/çekişmeli testler ve CI kapılarının tamamı yeşil.
