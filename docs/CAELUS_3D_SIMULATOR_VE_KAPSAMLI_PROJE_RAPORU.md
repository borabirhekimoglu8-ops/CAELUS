# CAELUS OS — 3B Simülatör Açılmama Kök Nedenleri ve Kapsamlı Proje Denetim Raporu

**Tarih:** 2026-12-07  
**Kapsam:** `CAELUS-main` çalışma ağacının tamamı (`src/`, `public/`, `dist/`, `site/`, `crates/`, `daemon/`, `verification/`, `scripts/`, `tests/`, `.github/workflows/caelus-ci.yml`).  
**Doğrulama Yöntemleri:**
- Canlı Headless Chromium (1440×900, WebGL SwiftShader, `dist/` çıktısı + `public/_headers` Cloudflare Pages CSP kuralları) ile ana sayfadan liman seçimi, **"3B Sefer Sahnesini Aç"** akışı, `map3d` ↔ `globe3d` ↔ `ship360` geçişleri, IMO gemi seçimi (`CORONA SEA · IMO 9357597`), `/fleet` ve diğer tüm rotaların (`/agencies`, `/manifests`, `/executive`, `/worldmonitor`, `/vault`, `/assistant`) uçtan uca canlı tarayıcı denetimi.
- Otomatik statik ve derleme kapıları: `npx tsc --noEmit`, `npx oxlint src`, `npx knip`, `npm run audit:i18n`, `npm run gate:zero-fake`, `npx vitest run`, `MANIFEST.sha256` SHA-256 doğrulaması, `cargo check --workspace`, `dist/` ham ve gzip boyut analizi.

> [!NOTE]
> Bu denetim salt-okunurdur; kaynak kodda, yapılandırmalarda veya mevcut dokümanlarda değişiklik yapılmadan yalnızca bu rapor dosyası oluşturulmuştur.

---

## BÖLÜM 1 — 3B Simülatöre Geçerken Neden Hâlâ Açılmıyor? (Kök Neden Analizi)

Önceki düzeltmelerle `vendor-three-gltf` eval çökmesi, `ort-wasm` 25 MiB sınırı ve statik GeoJSON/gemi verisi eksikleri giderilmiş olsa da, **3B Sefer Simülatörüne geçişte ekranı tamamen yok eden bir CSS Grid çökmesi** ve **gemi seçildiğinde tetiklenen bir KTX2/BasisU CSP `EvalError` hatası** hâlâ aktiftir.

### 1.1 [P0 — ANA BLOKER] CSS Grid `0px` Sütun Çökmesi (Canlı Chromium'da %100 Yeniden Üretildi)

* **İlgili Dosyalar:**
  * [src/App.tsx](file:///c:/Users/Lenovo/Desktop/CAELUS-main/src/App.tsx#L1368-L1391)
  * [src/styles/caelus.css](file:///c:/Users/Lenovo/Desktop/CAELUS-main/src/styles/caelus.css#L56-L68) ve [L126-L136](file:///c:/Users/Lenovo/Desktop/CAELUS-main/src/styles/caelus.css#L126-L136)

* **Kök Neden Mekanizması:**
  1. `.caelus-workspace-shell` sınıfı iki sütunlu bir CSS Grid tanımlar:
     ```css
     .caelus-workspace-shell {
       display: grid;
       grid-template-columns: var(--caelus-rail-active-w, var(--caelus-rail-w-collapsed)) minmax(0, 1fr);
       grid-template-rows: minmax(0, 1fr);
       overflow: hidden;
     }
     ```
  2. Kullanıcı iki liman seçip **"3B Sefer Sahnesini Aç"** butonuna bastığında (`screen === 'passage' && activeRoute`), `src/App.tsx` **aynı anda iki şey** yapar:
     - İlk sütun genişliğini `--caelus-rail-active-w: '0px'` olarak ayarlar (`grid-template-columns: 0px minmax(0, 1fr)` -> hesaplanan değer `"0px 1440px"`).
     - Grid'in 1. çocuğu olan `<PrimaryNavigationRail />` bileşenini DOM'dan tamamen kaldırır (`{!(screen === 'passage' && activeRoute) && (<PrimaryNavigationRail ... />)}`).
  3. Sonuç olarak `<div className="caelus-workspace-main">` grid içindeki **tek ve 1. çocuk** (`shellChildren: 1`) hâline gelir. Üzerinde `grid-column: 2` tanımlı olmadığı için CSS Grid otomatik yerleştirme algoritması bu kapsayıcıyı **1. sütuna (`0px`)** koyar; 2. sütun (`1440px`) tamamen boş kalır!
  4. `overflow: hidden` nedeniyle tüm `PassageSimulatorShell`, sol 56 px ray, `MaritimeMapScene`, `ShipStudio360`, sağ üst görünüm modu anahtarı (`3B Harita | 3B Dünya Küresi | 360° Gemi`) ve çekmeceler **0 piksel genişliğe kırpılır**. Kullanıcı üstteki 48 px başlık çubuğu dışında yalnızca bomboş `#070D19` arka planını görür.

* **Canlı Headless Chromium (1440×900) Kanıtı:**

| Ölçülen Eleman / Özellik | Mevcut Durum (Bozuk) | Tarayıcı Belleğinde `grid-template-columns: minmax(0, 1fr)` Uygulandıktan Sonra |
|---|---|---|
| `.caelus-workspace-shell` `gridTemplateColumns` | `"0px 1440px"` | `"1440px"` |
| `.caelus-workspace-shell` çocuk sayısı | `1` | `1` |
| `.caelus-workspace-main` `BoundingBox` | `x: 0, y: 48, width: 0, height: 852` | `x: 0, y: 48, width: 1440, height: 852` |
| `.caelus-passage-layout` `BoundingBox` | `x: 0, y: 48, width: 0, height: 852` | `width: 1440, height: 852` |
| `.caelus-scene-stage` `BoundingBox` | `x: 56, y: 48, width: 0, height: 852` | `x: 56, y: 48, width: 1384, height: 852` |
| `[data-testid="passage-map-canvas"]` `BoundingBox` | `x: 56, y: 48, width: 0, height: 852` | `x: 56, y: 48, width: 1384, height: 852` |
| WebGL `<canvas>` boyutu | `400 × 852` (MapLibre 0px container fallback'i — görünmez) | `1384 × 852` (Tam görünür) |
| `[data-testid="scene-mode-switch"] button` tıklama | `TimeoutError: element is outside of the viewport` | Anında çalışıyor (`map3d`, `globe3d`, `ship360` açılıyor) |

* **Etkilenen Tüm Akışlar:** Ana ekran **"3B Sefer Sahnesini Aç"**, `CommandPaletteOS` hızlı koridor komutu (`open_trsef_grsmi`), `FleetStudioView` (**"Kürede Aç"**), `GuidedDemoOverlay`, `FloatingVoiceAssistant`, `WatchlistNotificationCard` ve `MorningBriefing` kısayollarının tamamı.
* **Neden Testlerden Kaçtı?** Vitest `jsdom` ortamında CSS Grid yerleşim geometrisi hesaplanmadığı için unit/component testleri DOM varlığını görüp geçmektedir; CI'da ise gerçek tarayıcı `boundingBox().width` kapısı bulunmamaktadır.

* **Somut Çözüm Önerisi:**
  1. [src/styles/caelus.css](file:///c:/Users/Lenovo/Desktop/CAELUS-main/src/styles/caelus.css#L56-L68) içine tek sütun durumu eklenmelidir:
     ```css
     .caelus-workspace-shell[data-rail-hidden="true"] {
       grid-template-columns: minmax(0, 1fr);
     }
     ```
  2. [src/App.tsx](file:///c:/Users/Lenovo/Desktop/CAELUS-main/src/App.tsx#L1368-L1381) üzerinde `.caelus-workspace-shell` elemanına `data-rail-hidden={screen === 'passage' && Boolean(activeRoute) ? 'true' : 'false'}` verilmelidir.
  3. [src/map/MaritimeMapScene.tsx](file:///c:/Users/Lenovo/Desktop/CAELUS-main/src/map/MaritimeMapScene.tsx#L882-L900) içinde `containerRef.current` üzerine bir `ResizeObserver` bağlanarak konteyner genişlik/yükseklik değiştiğinde `map.resize()` çağrılmalıdır.

---

### 1.2 [P0 — GEMİ SEÇİLİNCE 3B DOKU ÇÖKMESİ] KTX2 / BasisU Transcoder Worker CSP `EvalError`

Grid düzeltmesi tarayıcı belleğinde geçici olarak uygulandığında, `map3d` → `globe3d` → `ship360` görünümlerinin kendisi açılmakta; ancak **bir IMO gemisi seçildiği anda (`CORONA SEA · IMO 9357597`)** KTX2 doku çözücüsü `public/_headers` ve `index.html` CSP kurallarına çarparak yakalanmamış hata üretmektedir:

* **İlgili Dosyalar:** [public/_headers](file:///c:/Users/Lenovo/Desktop/CAELUS-main/public/_headers#L8), [index.html](file:///c:/Users/Lenovo/Desktop/CAELUS-main/index.html#L8), [vite.config.ts](file:///c:/Users/Lenovo/Desktop/CAELUS-main/vite.config.ts#L814), `public/libs/basis/basis_transcoder.js`, [src/three/neonGlbManager.ts](file:///c:/Users/Lenovo/Desktop/CAELUS-main/src/three/neonGlbManager.ts#L637-L652).
* **Canlı Chromium Stack Trace Kanıtı (`CORONA SEA IMO 9357597` seçildiğinde 2× `pageerror`):**
  ```text
  EvalError: Evaluating a string as JavaScript violates the following Content Security Policy directive
  because 'unsafe-eval' is not an allowed source of script: script-src 'self' 'wasm-unsafe-eval' blob:".
      at Function (<anonymous>)
      at newFunc (blob:http://127.0.0.1:<port>/...:15:30364)
      at craftInvokerFunction (blob:http://127.0.0.1:<port>/...:15:32979)
      at __embind_register_function (blob:http://127.0.0.1:<port>/...:15:39992)
  ```
* **Kök Neden:** Three.js `KTX2Loader`, `public/libs/basis/basis_transcoder.js` dosyasını `blob:` Web Worker olarak başlatmaktadır. Bu Emscripten çıktısının içindeki `embind` katmanı çalışma zamanında `new Function(...)` (`craftInvokerFunction`) çağırmakta; ancak hem `public/_headers` hem `index.html` `script-src 'self' 'wasm-unsafe-eval' blob:` uyguladığı için tarayıcı `EvalError` fırlatmaktadır.
* **Ek CSP Riski:** `dist/assets/vendor-docs-D2-70_ms.js` içinde hâlâ `3× new Function` ve `12× Function()` bulunmaktadır (doküman parse/export sırasında CSP `EvalError` riski taşır).
* **Çözüm:**
  - `basis_transcoder.{js,wasm}` ikililerini Emscripten `-sDYNAMIC_EXECUTION=0` ile derlenmiş CSP-uyumlu sürümle değiştirmek **veya** sınıf `.glb` modellerini KTX2 yerine gömülü standart WebP/PNG dokularla paketleyip KTX2 worker'ını yalnızca CSP izinli ortamlarda çağırmak.
  - `vendor-docs` içindeki `xlsx` / dinamik fonksiyon üreten bağımlılığı CSP-güvenli alternatife (ör. yalnızca `exceljs`) indirmek.

---

### 1.3 [P1 — 3B SİMÜLATÖR İKİNCİL DAVRANIŞ VE MİMARİ SORUNLARI]

1. **`3B Dünya Küresi` (`globe3d`) Modunda 3B `.glb` Gemi Yüklenmiyor:**
   - [src/map/MaritimeMapScene.tsx](file:///c:/Users/Lenovo/Desktop/CAELUS-main/src/map/MaritimeMapScene.tsx#L1617): `if (!vessel || !mapRef.current || globeMode) return;` satırı yüzünden küre görünümünde 3B gemi modeli hiç oluşturulmaz; yalnızca 2B nokta/ikon gösterilir.
2. **Varsayılan Rota Yakınlaştırmasında 3B `.glb` Gemi Görünmüyor (LOD Eşiği):**
   - [src/map/MaritimeMapScene.tsx](file:///c:/Users/Lenovo/Desktop/CAELUS-main/src/map/MaritimeMapScene.tsx#L273-L277) ve [L1868](file:///c:/Users/Lenovo/Desktop/CAELUS-main/src/map/MaritimeMapScene.tsx#L1868): `zoom < 10.2` iken `activeLodTier === 2` seçilir ve `parsedGlbTemplateRef.current.visible = activeLodTier < 2` ile 3B model gizlenir. İlk açılış `zoom ≈ 4.2` olduğundan kullanıcı 10.2'ye kadar yakınlaşmadıkça 3B gemi göremez.
3. **F5 Yenilemede Simülatör Durumunun Kaybolması:**
   - [src/App.tsx](file:///c:/Users/Lenovo/Desktop/CAELUS-main/src/App.tsx#L253-L291): URL `/passage` olarak güncellenir ancak seçili `originPort`, `destinationPort`, `viewMode` ve `selectedVessel.imo` URL query parametrelerine (`?origin=NLRTM&dest=SGSIN&view=map3d&imo=...`) yazılmaz. Yenileme (`F5`) veya doğrudan `/passage` paylaşımı kullanıcıyı ana sayfaya atar.
4. **Üçlü WebGL Yönetim Katmanı & GPU ReadPixels Uyarıları:**
   - `webglBudgetGuard` ([src/webgl/webglBudgetGuard.ts](file:///c:/Users/Lenovo/Desktop/CAELUS-main/src/webgl/webglBudgetGuard.ts)), `singleWebGLContext` ([src/core/webgl/SingleWebGLContext.ts](file:///c:/Users/Lenovo/Desktop/CAELUS-main/src/core/webgl/SingleWebGLContext.ts)) ve `sharedWebGLRenderer` ([src/three/sharedWebGLRenderer.ts](file:///c:/Users/Lenovo/Desktop/CAELUS-main/src/three/sharedWebGLRenderer.ts)) ayrı ayrı yaşam döngüsü tutmaktadır.
   - MapLibre başlatılırken Chromium konsolunda `GL Driver Message (OpenGL, Performance, GL_CLOSE_PATH_NV, High): GPU stall due to ReadPixels` uyarıları üretilmektedir.

---

## BÖLÜM 2 — Proje Geneli Baştan Sona Denetim Raporu

### 2.1 Otomatik Kapılar, Derleme ve Paket Bütçesi Özeti

| Kontrol / Kapı | Durum | Gözlemlenen Gerçek Çıktı |
|---|---|---|
| `npx tsc --noEmit` | **GEÇTİ** | 0 hata (`exit code 0`). |
| `npx oxlint src` | **GEÇTİ (0 hata)** | 0 hata; `no-await-in-loop` (`App.tsx`, `LiveMeetingActionExtractor.ts`, `photoToGlbBridge.ts`) ve `no-map-spread` uyarıları mevcut. |
| `npx knip` | **GEÇTİ** | 0 kullanılmayan dosya/bağımlılık hatası (`exit code 0`). |
| `MANIFEST.sha256` | **GEÇTİ** | 20/20 dosya SHA-256 doğrulandı (`mismatch=0, missing=0`). |
| `cargo check --workspace` | **GEÇTİ** | 14 workspace üyesi `rustc 1.95.0` ile hatasız derlendi (`10.63s`). |
| `npm run audit:i18n` | **GEÇTİ (Kısmi kapsam)** | 4 dil (`tr-TR`, `en-US`, `el-GR`, `fr-FR`) 536 JSON & 485 FTL anahtarı %100 eşit; **ancak 56 legacy TSX dosyasında 585 sabit metin** raporlandı. |
| `npm run gate:zero-fake` | **GEÇTİ** | 336 dosya AST denetiminden geçti (0 ihlal). |
| `npx vitest run` | **BAŞARISIZ (65/66 dosya, 396/397 test)** | [tests/opus-wave2/montecarlo-perf.test.ts:37](file:///c:/Users/Lenovo/Desktop/CAELUS-main/tests/opus-wave2/montecarlo-perf.test.ts#L37) paralel test yükünde `904.22 ms < 800 ms` zaman sınırını aştı. |
| `dist/` Paket Analizi | **21.54 MiB / 129 dosya** | `> 25 MiB` dosya: **0** (Cloudflare Pages 25 MiB sınırı içinde). Ana giriş `index-8Y4WLV9l.js`: **666.0 KB ham / 217.7 KB gzip** (`<= 250 KB` bütçesi içinde). |

#### Önceki Denetimden Bu Yana Çözülmüş Olan Başlıca Sorunlar
Önceki raporda ([docs/CAELUS_DOMAIN_VE_GENEL_DENETIM_RAPORU.md](file:///c:/Users/Lenovo/Desktop/CAELUS-main/docs/CAELUS_DOMAIN_VE_GENEL_DENETIM_RAPORU.md)) yer alan kritik bulguların önemli bir kısmı mevcut çalışma ağacında giderilmiştir:
- 25.62 MiB `ort-wasm-*.wasm` paketten çıkarıldı (`dist/` toplamı 21.54 MiB'e indi).
- `CaelusErrorBoundary` ([src/components/ui/CaelusErrorBoundary.tsx](file:///c:/Users/Lenovo/Desktop/CAELUS-main/src/components/ui/CaelusErrorBoundary.tsx)) tüm ağır lazy görünümlere eklendi.
- Statik kara/kıyı (`public/geo/*`), liman/gemi indeksi (`public/data/*`) ve `public/_redirects` eklendi; `/agencies`, `/manifests`, `/executive`, `/worldmonitor`, `/vault`, `/assistant`, `/fleet` rotaları artık açılıyor.
- `site/index.html` renk kontrastı (`#F8FAFC` / `#0F172A`) ve `https://app.caelusmaritime.dev` CTA bağlantıları düzeltildi.
- `dist/index.html` UTF-8 başlığı temizlendi; 7 yetim Rust crate'i kaldırıldı; `KernelGate.olean` derlendi; `caelus_glb_forge` `image` crate ile gerçek PNG/JPEG/WebP decode ediyor; `DossierScreen` sabit `now`, `WhatIfScreen` `windKnots`, `handleAddDeckLog` ref ve `wasmWorkerClient` eklendi.

---

### 2.2 Frontend, Arayüz, PWA, i18n ve Performans Bulguları

1. **[P0/P1] `caelus_daemon` Bearer Token ↔ Frontend UX Kopukluğu:**
   - [crates/caelus_daemon/src/main.rs](file:///c:/Users/Lenovo/Desktop/CAELUS-main/crates/caelus_daemon/src/main.rs#L599-L625) `/api/health` dışındaki tüm uç noktalarda `Authorization: Bearer <token>` doğrulaması zorunlu kılmaktadır.
   - Frontend'de [src/core/daemonBridgeClient.ts](file:///c:/Users/Lenovo/Desktop/CAELUS-main/src/core/daemonBridgeClient.ts#L37-L76) `setDaemonBearerToken()` fonksiyonunu tanımlamış olsa da, tüm `src/` içinde **0 çağırıcısı** vardır. UI'da token girilecek veya yerel eşleştirme yapılacak bir alan olmadığı için yerel daemon çalıştığında bile tüm `/api/v1/*`, `/api/search` ve `/mcp` istekleri `401 UNAUTHORIZED` döner.

2. **[P1] Service Worker (`src/sw.ts`) Kayıtlı ve Derlenmiş Değil:**
   - [src/sw.ts](file:///c:/Users/Lenovo/Desktop/CAELUS-main/src/sw.ts) dosyası mevcut olmasına rağmen `src/` içinde `navigator.serviceWorker.register` çağrısı yoktur ve `vite build` çıktısında `dist/sw.js` üretilmemektedir (`Test-Path dist\sw.js -> False`). Çevrimdışı PWA önbelleklemesi fiilen devre dışıdır.

3. **[P1] Statik Domainde Boşuna `/api/*` → HTML İstekleri & Lokal `ERR_CONNECTION_REFUSED` Gürültüsü:**
   - Canlı Chromium ağ günlüğünde `dist/` sunucusu üzerinde `/api/slm-status`, `/api/tiles/basemap.pmtiles`, `/api/geo/land`, `/api/geo/coastline`, `/api/vessels?q=93&limit=15`, `/api/v1/agencies?limit=25` çağrılarının hepsinin önce `200 text/html` (`index.html` SPA fallback) döndüğü, ardından statik JSON fallback'ine düştüğü doğrulandı.
   - [src/modules/carbonDaemonStore.ts](file:///c:/Users/Lenovo/Desktop/CAELUS-main/src/modules/carbonDaemonStore.ts#L53-L58) `remoteProbeFailed` korumasını yalnızca `proto === 'https:'` uzak hostlar için uygular; yerel `http://127.0.0.1` / `localhost` üzerinde daemon kapalıyken her 15 saniyede bir konsola `ERR_CONNECTION_REFUSED` hatası düşmeye devam eder.
   - Statik domain (`app.caelusmaritime.dev`) üzerinde `globalAgencySofClient` ([src/data/globalAgencySofClient.ts](file:///c:/Users/Lenovo/Desktop/CAELUS-main/src/data/globalAgencySofClient.ts)) hâlâ yerel daemon uç noktalarına bağımlıdır.

4. **[P1] CSS `contain: layout style` Fixed Popover Tuzağı:**
   - [src/styles/caelus.css](file:///c:/Users/Lenovo/Desktop/CAELUS-main/src/styles/caelus.css#L305) içinde `.caelus-command-header { contain: layout style; }` tanımlıdır; bu kural içinde açılan [src/components/hud/TopTelemetryBar.tsx](file:///c:/Users/Lenovo/Desktop/CAELUS-main/src/components/hud/TopTelemetryBar.tsx#L548) içindeki `position: fixed; top: 52px; right: 16px; zIndex: 9700` veya diğer sabit katmanlar için `contain: layout` yeni bir kapsayıcı blok oluşturma ve stacking context kısıtlama riski taşır.

5. **[P1] 56 Dosyada 585 Çevrilmemiş Sabit Metin & Statik `WorldMonitorTab`:**
   - `npm run audit:i18n` çıktısına göre 33 strict TSX dosyası temizdir; ancak `src/screens/` ve eski bileşenleri kapsayan **56 legacy TSX dosyasında 585 adet sabit Türkçe metin** hâlâ i18n dışındadır.
   - [src/components/WorldMonitorTab.tsx](file:///c:/Users/Lenovo/Desktop/CAELUS-main/src/components/WorldMonitorTab.tsx) 4 dile çevrilmiştir ancak gösterdiği boğaz bekleme süreleri ve transit sayıları tamamen sabit `GLOBAL_CHOKEPOINTS_REFERENCE` dizisinden okunur (canlı/daemon akışı bağlı değildir).

6. **[P2] İlk Açılış `modulepreload` Şişkinliği & Kopya Marka Varlığı:**
   - `dist/index.html` ilk açılışta henüz girilmemiş olan 3B ve deniz rota motorlarının dev paketlerini hemen `modulepreload` eder:
     - `vendor-three-gltf-C3k4suUy.js`: `1175.3 KB` ham / `326.1 KB` gzip
     - `vendor-searoute-LHn-S8u9.js`: `1311.5 KB` ham / `196.9 KB` gzip
   - Ayrıca `vendor-docs-D2-70_ms.js` `2779.2 KB` ham / `1003.8 KB` gzip boyutundadır ve `xlsx` + `exceljs` + `pdf-lib` + `mammoth` paketlerini tek pakette taşır.
   - `public/brand/caelus-logo.png` ile `public/brand/caelus-logo-dusk.png` hâlâ bayt olarak aynı boyuttadır (`33.671 B`).

7. **[P2] Monolit Dosyalar ve Bakım Karmaşıklığı:**
   - [src/map/MaritimeMapScene.tsx](file:///c:/Users/Lenovo/Desktop/CAELUS-main/src/map/MaritimeMapScene.tsx) (2.416 satır), [src/App.tsx](file:///c:/Users/Lenovo/Desktop/CAELUS-main/src/App.tsx) (1.625 satır), [src/three/ShipStudio360.tsx](file:///c:/Users/Lenovo/Desktop/CAELUS-main/src/three/ShipStudio360.tsx) (1.476 satır), [src/three/neonGlbManager.ts](file:///c:/Users/Lenovo/Desktop/CAELUS-main/src/three/neonGlbManager.ts) (1.007 satır) ve [vite.config.ts](file:///c:/Users/Lenovo/Desktop/CAELUS-main/vite.config.ts) (900 satır) tek dosyada çok fazla sorumluluk taşımaktadır.

---

### 2.3 Rust Backend (`crates/`, `daemon/`, `verification/`), Güvenlik ve Mimari Farklar

| Bileşen | Dosya | Mevcut Durum ve Gerçeklik Farkı |
|---|---|---|
| Z3 SMT Çözücüsü | [crates/caelus_core/src/z3_formal.rs](file:///c:/Users/Lenovo/Desktop/CAELUS-main/crates/caelus_core/src/z3_formal.rs) | `caelus_core/Cargo.toml` içinde gerçek `z3` bağımlılığı yoktur; Rust içinde deterministik kural değerlendirmesi ve test amaçlı `simulated_delay` bulunur. |
| Kuzu Graf DB | [crates/caelus_hybrid_db/src/kuzu_ontology.rs](file:///c:/Users/Lenovo/Desktop/CAELUS-main/crates/caelus_hybrid_db/src/kuzu_ontology.rs) | Gerçek `kuzu` kütüphanesi yoktur; Cypher DDL doğrulayıcı ve bellek içi koleksiyonlar kullanılmaktadır. |
| OpenUSD `.usdc` | [crates/caelus_glb_forge/src/glb_usd_export.rs](file:///c:/Users/Lenovo/Desktop/CAELUS-main/crates/caelus_glb_forge/src/glb_usd_export.rs#L1-L15) | Çıktı gerçek Pixar binary Crate `.usdc` formatı değil, `PXR-USDC` başlıklı zlib sıkıştırmalı ASCII `.usda` akışıdır (`CAELUS_USDA`). |
| Wasmtime Eklenti Hostu | [crates/caelus_daemon/src/wasm_host.rs](file:///c:/Users/Lenovo/Desktop/CAELUS-main/crates/caelus_daemon/src/wasm_host.rs#L102-L125) | WASI 0.2 bileşenini boyut kontrolünden geçirip sınırlandırılmış `Store` + `Linker` ile derler; ancak henüz WIT host fonksiyonlarını bağlayıp guest işlevi çalıştırmaz. |
| Daemon Başlatma Ortam Değişkeni | [scripts/dev-bootstrap.ps1](file:///c:/Users/Lenovo/Desktop/CAELUS-main/scripts/dev-bootstrap.ps1#L66) vs [crates/caelus_daemon/src/main.rs](file:///c:/Users/Lenovo/Desktop/CAELUS-main/crates/caelus_daemon/src/main.rs#L526) | `dev-bootstrap.ps1` `CAELUS_PORT` ayarlar, ancak `caelus_daemon` `CAELUS_DAEMON_PORT` okumaktadır (`-SyncPort` 8787 dışında farklı port verilirse yok sayılır). |
| Git & Çalışma Ağacı Hijyeni | `git status` | Çalışma ağacında çok sayıda commit edilmemiş değişiklik ve yeni dosya mevcuttur; sürüm/manifest takibi için atomik commit disiplini gereklidir. |

---

### 2.4 Test, CI/CD, E2E ve Dağıtım Bulguları

1. **CI Pipeline'ında Gerçek Tarayıcı (Playwright) E2E Kapısı Yok:**
   - [.github/workflows/caelus-ci.yml](file:///c:/Users/Lenovo/Desktop/CAELUS-main/.github/workflows/caelus-ci.yml) Rust Clippy, Cargo test, Vitest, Oxlint, Knip ve Vite Build koşturmakta; ancak Playwright E2E testlerini çalıştırmamaktadır. Bu nedenle `0px` CSS Grid çökmesi ve BasisU CSP `EvalError` hataları CI'dan sıfır uyarıyla geçmektedir.
2. **`playwright.config.ts` Ortam Bağımlılığı:**
   - [playwright.config.ts](file:///c:/Users/Lenovo/Desktop/CAELUS-main/playwright.config.ts#L9) `channel: "chrome"` sabitlemesi ve `vite preview` kullanımı nedeniyle Cloudflare Pages `public/_headers` davranışını test etmemektedir.
3. **Kırılgan Performans Birim Testi:**
   - [tests/opus-wave2/montecarlo-perf.test.ts:37](file:///c:/Users/Lenovo/Desktop/CAELUS-main/tests/opus-wave2/montecarlo-perf.test.ts#L37) paralel Vitest koşusunda `904.22 ms` sürmüş ve `expect(wallMs).toBeLessThan(800)` iddiasından kalmıştır.
4. **Dosya Kodlama Küçük Kusuru:**
   - [build/toolchains/reproducible_build_spec.toml:1](file:///c:/Users/Lenovo/Desktop/CAELUS-main/build/toolchains/reproducible_build_spec.toml#L1) yorum satırında UTF-8 mojibake (`â€”`) bulunmaktadır.

---

## BÖLÜM 3 — Önceliklendirilmiş Geliştirme Önerileri ve Eylem Planı

### P0 — Acil (3B Simülatörü ve Canlı Üretimi Açma)

1. **CSS Grid `0px` Çökmesini Giderin + `ResizeObserver` Ekleyin:**
   - [src/styles/caelus.css](file:///c:/Users/Lenovo/Desktop/CAELUS-main/src/styles/caelus.css#L56-L68) içine `.caelus-workspace-shell[data-rail-hidden="true"] { grid-template-columns: minmax(0, 1fr); }` ekleyin ve [src/App.tsx](file:///c:/Users/Lenovo/Desktop/CAELUS-main/src/App.tsx#L1368) üzerinde bu niteliği `screen === 'passage' && Boolean(activeRoute)` koşuluna bağlayın.
   - `MaritimeMapScene.tsx` içine `ResizeObserver` ekleyerek konteyner boyutu değiştiğinde `map.resize()` çağrılmasını garanti edin.
2. **BasisU / KTX2 Worker CSP `EvalError` ve `vendor-docs` Eval Riskini Kaldırın:**
   - `public/libs/basis/basis_transcoder.{js,wasm}` dosyalarını `-sDYNAMIC_EXECUTION=0` (eval-free) derlenmiş sürüme güncelleyin **veya** sınıf `.glb` dosyalarını gömülü standart WebP/PNG dokularla üretip CSP-strict ortamlarda KTX2 worker'ını devre dışı bırakın.
   - `vendor-docs` içindeki `xlsx` paketini kaldırıp yalnızca CSP-uyumlu `exceljs` kullanarak `dist/` içindeki tüm `new Function` / `Function()` çağrılarını sıfırlayın.
3. **CI'ya `public/_headers` + Playwright Gerçek Tarayıcı Kapısı Ekleyin:**
   - En az bir E2E testi `dist/` çıktısını `public/_headers` CSP başlıklarıyla sunup şunları doğrulamalıdır:
     - Liman seçimi → **"3B Sefer Sahnesini Aç"** → `[data-testid="passage-map-canvas"]` `boundingBox().width > 800`, WebGL `<canvas>` görünür.
     - `3B Dünya Küresi` (`globe3d`) ve `360° Gemi` (`ship360`) modlarına geçiş hatasız.
     - IMO gemi seçimi sonrası `0` `pageerror` ve `0` `EvalError`.

### P1 — Kısa Vadede (Güvenlik, Çevrimdışı PWA ve UX)

1. **Daemon Bearer Token Eşleştirme Arayüzü & Bootstrap Düzeltmesi:**
   - `TopTelemetryBar` / `ForensicAuditHud` veya ayar çekmecesine yerel `caelus_daemon` oturum token'ını girecek/kopyalayacak bir UI bağlayın (`setDaemonBearerToken` ile kalıcı hâle getirin).
   - `scripts/dev-bootstrap.ps1` içinde `CAELUS_PORT` yerine `CAELUS_DAEMON_PORT` kullanın.
2. **Service Worker (`src/sw.ts`) Aktivasyonu:**
   - `src/sw.ts` dosyasını Vite build sürecinde `dist/sw.js` olarak derleyip `src/main.tsx` içinde üretime özel (`import.meta.env.PROD`) kaydedin.
3. **URL Tabanlı Simülatör Kalıcılığı & Akıllı Statik Host Algılama:**
   - `/passage?origin=NLRTM&dest=SGSIN&view=map3d&imo=9357597` query parametrelerini okuyup yazarak `F5` yenileme ve doğrudan link paylaşımında 3B sahnenin korunmasını sağlayın.
   - Statik hostlarda (`!import.meta.env.DEV` ve yerel bridge yoksa) `/api/geo/*`, `/api/vessels` gibi uç noktalar yerine doğrudan `/geo/*` ve `/data/*` okuyun; yerel daemon kapalıyken 15 sn'lik polling'i kullanıcı tetiklemeli veya sessiz backoff'lu hâle getirerek `ERR_CONNECTION_REFUSED` gürültüsünü durdurun.
4. **3B Küre & Orta Zoom Gemi Görünürlüğü:**
   - `MaritimeMapScene.tsx`'te `globe3d` modunda da aktif gemi ikon/3B pozisyon senkronizasyonunu açın ve orta zoom seviyelerinde (`zoom >= 6.5`) isteğe bağlı ölçekli 3B gemi gösterimi sunun.
5. **TopTelemetryBar Portal Düzeltmesi:**
   - `TopTelemetryBar` içindeki `position: fixed` popover/toast bileşenlerini `createPortal(..., document.body)` ile render ederek `.caelus-command-header` içindeki `contain: layout style` kısıtlamasından kurtarın.

### P2 — Orta Vadede (Performans, i18n ve Kod Kalitesi)

1. **İlk Açılış JS Preload Optimizasyonu:**
   - `vite.config.ts` içinde `build.modulePreload.resolveDependencies` kullanarak `vendor-three-gltf` (326 KB gzip) ve `vendor-searoute` (197 KB gzip) chunk'larını başlangıç `<link rel="modulepreload">` listesinden çıkarın; bunlar yalnızca kullanıcı 3B sahne/rota başlattığında yüklensin.
2. **Tam i18n Kapsamı:**
   - 56 legacy TSX dosyasındaki 585 sabit Türkçe metni `src/i18n/locales/*.ftl` veya `src/locales/*.json` sözlüklerine taşıyıp `audit-i18n.mjs` kapısını tüm `src/` için zorunlu kılın.
3. **Modülerleştirme ve Test Stabilitesi:**
   - `MaritimeMapScene.tsx` (2.416 satır), `App.tsx` (1.625 satır), `ShipStudio360.tsx` (1.476 satır) ve `crates/caelus_daemon/src/main.rs` (1.690 satır) dosyalarını sorumluluk alanlarına göre alt modüllere bölün.
   - Üç WebGL yöneticisini (`webglBudgetGuard`, `SingleWebGLContext`, `sharedWebGLRenderer`) tek bir arayüz altında birleştirin.
   - `tests/opus-wave2/montecarlo-perf.test.ts` zamanlama eşikli testini paralel Vitest koşusundan ayırıp ayrı `npm run test:bench` adımına taşıyın.

### P3 — Uzun Vadede (Derin Mühendislik ve Doküman Tutarlılığı)

1. **Backend Gerçeklik-Doküman Hizalaması:**
   - `z3_formal.rs`, `kuzu_ontology.rs`, `glb_usd_export.rs` (`.usdc`), `wasm_host.rs` için ya gerçek motor entegrasyonunu tamamlayın ya da mimari doküman ve API tanımlarını mevcut deterministic/in-memory davranışla birebir uyumlu isimlendirin.
2. **Canlı Telemetri & Çift Domain CI/CD:**
   - `WorldMonitorTab.tsx` ve `globalAgencySofClient` için statik snapshot + isteğe bağlı daemon/feed senkronizasyonu ekleyin; `site/` (`caelusmaritime.dev`) ve `dist/` (`app.caelusmaritime.dev`) için otomatik Cloudflare Pages dağıtım ve smoke test adımlarını `caelus-ci.yml` içinde aktifleştirin.
