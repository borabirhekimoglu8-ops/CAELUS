# CAELUS OS — Domain (`app.caelusmaritime.dev` & `caelusmaritime.dev`) ve Tüm Proje Kapsamlı Denetim Raporu

**Tarih:** 2026-12-07  
**Kapsam:** `CAELUS-main` deposundaki 876 takip edilen dosya (`src/`, `crates/`, `daemon/`, `public/`, `dist/`, `site/`, `tests/`, `scripts/`, `contracts/`, `verification/`, `.github/`) üzerinde salt-okunur inceleme; ayrıca mevcut `dist/` çıktısının Cloudflare Pages kurallarıyla (`public/_headers` + statik SPA fallback) yerel headless Chromium (Edge) simülasyonu ve `tsc`, `vitest`, `oxlint`, `knip`, `audit:i18n`, `gate:zero-fake`, `MANIFEST.sha256` doğrulamaları.

> [!NOTE]
> Bu rapor salt-okunur denetim sonucunda oluşturulmuştur; kaynak kodda, yapılandırmalarda veya mevcut dokümanlarda herhangi bir değişiklik yapılmamıştır.

---

## BÖLÜM 1 — Domainde (`app.caelusmaritime.dev` & `caelusmaritime.dev`) Sayfalar Neden Çalışmıyor? (Kök Neden Raporu)

`nslookup` ile her iki alan adının da **Cloudflare** (`104.21.61.91` / `172.67.208.146`) üzerinde barındırıldığı doğrulanmıştır. `dist/` çıktısı `public/_headers` ile statik olarak sunulduğunda sayfaların bozulmasının **8 doğrudan kök nedeni** vardır:

### 1. [P0 — ANINDA TAM EKRAN ÇÖKMESİ] `public/_headers` CSP Kuralı `Filo Stüdyosu` ve `3B Sefer Sahnesi` Sayfalarını Açıldığı Saniye Çökertiyor

* **Kanıt (Gerçek Chromium Testi):** `dist/` çıktısı `public/_headers` (`L1–L11`) başlıklarıyla açıldığında, sol menüden **Filo Stüdyosu (`fleet`)** veya iki liman seçip **"3B Sefer Sahnesini Aç"** tıklandığı anda tarayıcı şu yakalanmamış hatayı fırlatmaktadır:

```text
EvalError: Evaluating a string as JavaScript violates the following Content Security Policy directive
because 'unsafe-eval' is not an allowed source of script: script-src 'self' 'wasm-unsafe-eval'.
    at new Function (<anonymous>)
    at dist/assets/vendor-three-gltf-DGv4RVfh.js:20:2963
```

* **Sonuç:** `root.innerHTML` tamamen **0 bayta** düşer, sol navigasyon çubuğu dahil tüm arayüz yok olur ve kullanıcı bomboş `#070D19` karanlık ekranda kalır.
* **Neden lokalde fark edilmedi?**
  * `index.html` (`L6–L9`) ve `vite.config.ts` (`L742–L771`) içinde `script-src 'self' 'wasm-unsafe-eval' 'unsafe-eval' blob:` tanımlıdır.
  * Ancak Cloudflare Pages'in gönderdiği `public/_headers` (`L8`) satırında **`'unsafe-eval'` ve `blob:` YOKTUR.** Tarayıcılar HTTP başlığı ile `<meta>` CSP'nin **en sıkı kesişimini** uygular.
  * `@gltf-transform/functions` → `ndarray-ops` paketinin modül yükleme anında çalıştırdığı `new Function(...)` (ve `vendor-three-gltf` içinde 6×, `vendor-docs` içinde 3×, `transformers.web` içinde 1× `new Function`) üretimde anında `EvalError` üretir.
  * `audit-artifacts/neon-benchmark-after.json` (`L86–L90`) testi Cloudflare `_headers` yerine `vite preview` üzerinde koştuğu için bu çökme testlerden kaçmıştır.

### 2. [P0 — TÜM 3B GEMİ MODELLERİ VE MEDYA ENGELLENİYOR] `public/_headers` `connect-src` İçinde `blob:` ve `data:` Eksik

* `public/_headers` (`L8`): `connect-src 'self' http://127.0.0.1:8787 ws://127.0.0.1:8787;` (`blob:` ve `data:` yok; `media-src` hiç yok).
* Three.js `GLTFLoader` + `KTX2Loader` + `FileLoader`, gömülü KTX2 dokuları için `URL.createObjectURL` ile oluşturduğu `blob:` adreslerine `fetch('blob:...')` atar (`audit-artifacts/neon-benchmark-after.json` `L135–L138` kaydında da 4 adet `fetch: blob:...` ve 1 adet `script: blob:...` görülmektedir).
* Üretimde `'unsafe-eval'` düzeltilse bile, `connect-src`'de `blob: data:` olmadığı sürece **tüm `.glb` gemi modelleri yüklenemeyip gri yedek siluete (`YEDEK SİLUET`) düşer** ve `blob:` ses/medya akışları engellenir.

### 3. [P0 — CLOUDFLARE PAGES 25 MiB DEPLOY LİMİTİ AŞILDI] `dist/` Doğrudan Deploy Edilemiyor

* `dist/assets/ort-wasm-simd-threaded.asyncify-CxOG5pUO.wasm` dosyasının boyutu **26.861.777 bayt (25,62 MiB)** — Cloudflare Pages'in katı **25 MiB (26.214.400 B)** tekil dosya limitini **647.377 bayt** aşmaktadır.
* **İçe aktarma zinciri:** `src/App.tsx` (`L97–L98`) → `src/components/hud/ForensicAuditHud.tsx` (`L3`) → `src/ai/localBrowserFallback.ts` (`L32`, `await import("@huggingface/transformers")`).
* Üstelik bu özellik çalışma zamanında da **ölüdür**: `localBrowserFallback.ts` (`L35`) `localModelPath = "/models/"` ister ama repoda `public/models/` klasörü **yoktur**. Cloudflare Pages'e `dist/` gönderildiğinde ya deploy tamamen reddedilir (eski sürüm canlıda kalır) ya da dosya dışlanır.

### 4. [P0 — STATİK DOMAİNDE `/api/*` YOK] Harita Boş Okyanus, Gemi Arama ve Acente/SOF Tamamen Ölü

`vite.config.ts` (`L71–L738`) içindeki `caelusLocalBridgePlugin` ve `/api/v1` proxy'si **yalnızca `vite dev` / `vite preview`** sırasında çalışır. Cloudflare Pages üzerinde ne bu middleware ne de `functions/` vardır; ayrıca `data/offline_cache/` klasörü `.gitignore` (`L32`) ile tamamen git dışındadır. Statik domainde tüm `/api/*` istekleri Cloudflare SPA fallback'e düşüp **`200 OK text/html` (`index.html`)** döndürür:

| İstek | Çağıran Dosya | Canlı Domaindeki Etki |
|---|---|---|
| `GET /api/geo/land` & `GET /api/geo/coastline` | `src/map/MaritimeMapScene.tsx` (`L225–L230`) | `index.html` döner → `r.json()` patlar → `EMPTY_FC`. **3B Harita ve 3B Dünya Küresinde HİÇ kara parçası ve kıyı şeridi çizilmez (bomboş okyanus)!** |
| `HEAD /api/tiles/basemap.pmtiles` | `src/map/pmtilesProtocol.ts` (`L45`) | `public/tiles/` klasörü repoda yok. Vektör altlık haritası hiç yok. |
| `GET /api/vessels` & `POST /api/vessel-photo/:imo/resolve` | `src/data/imoVesselsRegistry.ts` (`L245–L307`) | `index.html` döner → `[]`. **Küresel IMO gemi araması %100 çalışmaz**, "Gemi Seçin" her zaman 0 sonuç verir; 3-Dk Jüri Demosu da gemi seçemez (`src/App.tsx` `L469`). |
| `GET/POST /api/v1/agencies*`, `/api/v1/sof*`, `/api/v1/invariants` | `src/data/globalAgencySofClient.ts` (`L180–L375`) | `resolveDaemonBaseUrl()` gerçek tarayıcıda `''` (same-origin) döndürdüğü için `https://app.caelusmaritime.dev/api/v1/agencies` adresine gider → HTML döner → **Liman Acenteleri / Karne / BIMCO SOF sayfası (`ports_authorities`) kalıcı olarak çevrimdışı ve boştur** (yerelde daemon çalışsa bile!). |
| `GET /api/ports` | `src/data/portsRegistry.ts` (`L399`) | 116.000+ UN/LOCODE CSV araması çalışmaz; yalnızca gömülü küçük liste kalır. |
| `GET /api/slm-status`, `POST /api/slm-translate` | `src/voice/dualBrainAssistant.ts` (`L207–L449`) | HTML fallback'e düşer; yalnızca regex yedek çalışır. |
| `GET /api/glb-vault-status/:imo`, `POST /api/glb-pipeline`, `/api/insurance/score`, `/api/seeds/*`, `/api/firecrawl-status` | `src/three/glbVault.ts` (`L199`), `src/three/hybridGlbPipeline.ts` (`L356`) | Tamamı üretimde 404/HTML döner. |

### 5. [P0 — URL ROUTING YOK, `_redirects` YOK, KÖK DOMAİN BAĞLANTISIZ]

* **URL yönlendirmesi sıfır:** Projede React Router, `history.pushState`, `popstate` veya `hashchange` yoktur. Tüm sayfa/sekme durumu yalnızca `src/App.tsx` (`L210–L219`) içindeki React `useState` değişkenlerindedir.
  * `https://app.caelusmaritime.dev/fleet`, `/passage`, `/agencies` gibi doğrudan sayfa adresleri her zaman boş başlangıç ekranını açar (Chromium testinde `DIRECT /fleet` → ana sayfa doğrulandı).
  * F5 yenileme aktif ekranı sıfırlar; tarayıcı Geri/İleri tuşları uygulamadan çıkarır. `public/_redirects` dosyası da yoktur.
* **Kök domain (`caelusmaritime.dev` / `site/index.html`):**
  * Uygulamaya (`https://app.caelusmaritime.dev`) giden **tek bir link veya CTA butonu yoktur** — sadece sayfa içi `#` çapaları ve `mailto:contact@caelusmaritime.dev` vardır.
  * **Kritik Görsel Hata (`site/index.html` `L14`):** `--bg-canvas: #186dc3;` olarak parlak mavi verilmiş; ancak tüm metin renkleri açık zemin (`#F8FAFC`) için tasarlanmış koyu gri/lacivert (`#0F172A`, `#475569`, `#64748B`, `#1E3A8A`)! Kontrast oranları **1.07:1 – 3.5:1** arasına düşerek kart ve dipnot yazılarını neredeyse görünmez yapmaktadır.

### 6. [P1 — HİÇ `ErrorBoundary` YOK] Tek Hata Tüm Uygulamayı Öldürüyor

* Tüm `src/` genelinde **0 adet** `ErrorBoundary` / `componentDidCatch` / `getDerivedStateFromError` vardır.
* `src/App.tsx` (`L94–L190`) ve `src/components/PassageSimulatorShell.tsx` (`L61–L69`) içindeki **20+ lazy chunk** çıplak `<Suspense>` içinde sarılıdır. Herhangi bir chunk yükleme hatası (yeni deploy sonrası eski hash), CSP hatası veya WebGL çökmesi tüm `#root` ağacını siler.

### 7. [P1 — `127.0.0.1:8787` LOOPBACK DAEMON BAĞIMLILIĞI, CORS/PNA & COEP ÇAKIŞMASI]

* Canlı `https://app.caelusmaritime.dev` ziyaretçilerinde yerel Rust daemon (`127.0.0.1:8787`) çalışmaz; çalışsa dahi Safari/Firefox HTTPS sayfadan `ws://127.0.0.1:8787` isteğini **Mixed Content** olarak engeller.
* `src/modules/carbonDaemonStore.ts` (`L44–L98`) her 15 saniyede `http://127.0.0.1:8787/api/health` isteği atarak sürekli konsol `ERR_CONNECTION_REFUSED` hatası üretir; M15, M32, M36, M43 modülleri, `CommandPaletteOS` kasa araması ve `FleetStudio` senkronizasyonu kalıcı kopuk kalır.
* `public/_headers` (`L3`) `Cross-Origin-Embedder-Policy: require-corp` zorlarken, `crates/caelus_daemon/src/main.rs` (`L507–L530`) yanıtlarında `Cross-Origin-Resource-Policy: cross-origin` başlığı **hiç gönderilmiyor**; ayrıca CORS `allow_origin` listesinde `https://caelusmaritime.dev` ve `http://127.0.0.1:4173` (`npm run preview`) **eksik**.

### 8. [P1 — EMPTY-START SESSİZ KİLİTLENMELERİ & `dist/index.html` MOJIBAKE]

* İlk açılışta `originPort = null`, `destinationPort = null`, `selectedVessel = null`. Bu durumda:
  * `ensureRouteAndEnterPassage` (`src/App.tsx` `L610–L620`) rota yoksa **hiçbir uyarı/yönlendirme vermeden sessizce return eder** — sesli asistan komutları, sürükle-bırak dosya açma butonları (`UniversalDropOverlay`) ve Watchlist "İncele" butonları tıklanınca hiçbir şey olmaz.
  * 15+ operasyonel çekmece ve `MorningBriefing` kısayollarının tamamı rota seçilene kadar kilitlidir.
* `dist/index.html` (`L17`) satırında çift UTF-8 kodlama bozulması (**mojibake**) vardır: `CAELUS OS â€” KÃ¼resel Denizcilik...` (kaynak `index.html` temiz olmasına rağmen mevcut `dist/` bozuk kodlamayla üretilmiş).

---

## BÖLÜM 2 — Tüm Proje Geneli Kapsamlı Sorun Raporu

### 2.1 Frontend Runtime, State, React 19, UX & CSS Sorunları

1. **`DossierScreen.tsx` PDF/ZIP İndirme Butonları Gerçek Tarayıcıda Kalıcı `disabled`:**
   * `src/screens/operations/DossierScreen.tsx` (`L63–L136`): `const now = ctx.now()` her render'da yeni `new Date()` üretir (`src/App.tsx` `L1181`). `inputKey` içine `now.toISOString()` gömüldüğü için `await buildPortCallDossier(...)` bittiğinde yeni render'da `inputKey` milisaniye farkıyla değişmiş olur; `built.key === inputKey` her zaman `false` döner ve `Tek PDF indir` / `ZIP indir` butonları **asla aktifleşmez** (sadece saati donduran birim testlerde geçer).
2. **`WhatIfScreen.tsx` Rüzgâr Sürgüsü Hiçbir İşe Yaramıyor:**
   * `src/screens/commercial/WhatIfScreen.tsx` (`L98–L106`) `ctx.setParams({ windKnots: v })` çağırır, ancak `src/App.tsx` (`L1196–L1202`) içindeki `setParams` `windKnots` alanını **hiç işlemez**.
3. **React 19 Async State Updater Yarışı (`handleAddDeckLog` Kayıt Kaybı):**
   * `src/App.tsx` (`L622–L667`): `created` yerel değişkeni `setDeckLogEntries((prev) => { created = ... })` içinde atanıp hemen dışarıda `if (created)` ile `persistDeckLogbookRecord` çağrılıyor. React 19 otomatik batching altında updater fonksiyonu sonraki render'da çalıştığı için `if (created)` **`false`** kalır; seyir defteri kayıtları IndexedDB/daemon'a yazılmaz ve sesli asistana `null` döner.
4. **`offlineModeController` Bozuk Durum Makinesi — Kalıcı `AIRGAPPED_FORCED`:**
   * `src/core/offlineModeController.ts` (`L69–L93`, `L175–L190`): `onlineOptIn` varsayılan `false` ve üst çubuktaki `toggleOfflineMode()` bunu hiç `true` yapmaz. Sonuç olarak üst çubuk yanıltıcı biçimde "Çevrimiçi/Wi-Fi" gösterirken devre kesici tüm dış istekleri HTTP 503 ile engeller.
5. **CSS Containing-Block ve Z-Index Tuzakları (`TopTelemetryBar`):**
   * `src/styles/caelus.css` (`L305`, `contain: layout style`) ve `src/styles/tokens.css` (`L353`, `backdrop-filter: blur(12px)`) birlikte `.caelus-command-header` için yeni bir `fixed` kapsayıcı blok oluşturur. İçinde render edilen `ModuleM50WrkCalm` (`position: fixed; bottom: 14px`) alt köşeye değil **48px üst çubuğun içine hapsolur**. Aynı şekilde `TopTelemetryBar` içindeki M42/M43/M49/Provenance popover'ları `z-index: 45` bağlamına sıkışıp `FloatingVoiceAssistant` (`55`) ve `ForensicAuditHud` (`8000`) altında kalır.
   * **Yatay Taşma:** `src/components/hud/TopTelemetryBar.tsx` (`L266`) sağ bloğu (~20 düğme, ~950–1050px) `flexShrink: 0` ile 1280px ve altı ekranlarda sağdan kırpılır (`body { overflow: hidden }`).
   * **Çakışan Sabit Paneller:** `ForensicAuditHud` (`bottom: 14px; right: 14px; zIndex: 8000`) doğrudan `FloatingVoiceAssistant` (`bottom: 16px; right: 16px; zIndex: 55`) ve `UniversalDropOverlay` (`bottom: 70px; right: 18px; zIndex: 48`) üzerine biner.
6. **Inline ECDIS Paleti Tema Modlarını Eziyor:**
   * `src/theme/ecdisPalettes.ts` (`L74–L86`) `<html>` elementine inline `--caelus-surface` yazar; bu, `tokens.css`'deki `mono-dark` ve `mono-light` tema modlarını ezer. Ayrıca 3-Dk Demo durdurulunca `dusk` paleti geri alınmaz.
7. **Navigasyon & Klavye Tuzakları:**
   * **Çift Sol Menü Rayı:** Passage ekranına girilince sol tarafta hem `PrimaryNavigationRail` (56–220px) hem `PassageSimulatorShell`'in kendi 56px rayı yan yana biner; `.caelus-single-drawer` (`src/styles/caelus.css` `L462`) `calc(100vw - 72px)` kullandığından ray açıkken sağdan taşar.
   * **Zen Modu Tuzağı:** `src/components/PassageSimulatorShell.tsx` (`L278–L280`) `Space` tuşuna basılınca tüm arayüzü gizler, ancak çıkış düğmesi veya uyarısı yoktur. Üstelik `<button>` odaklıyken `Space` basmak da butonu tıklamak yerine Zen Modunu açar (`tag === 'button'` hariç tutulmamış).
   * **Küresel Kısayol Çakışması:** `src/components/command/CommandPaletteOS.tsx` (`L60`) yalın `Shift+P` ile gizlilik bulanıklığını açar; Passage modunda ilk sol ray düğmesine (`globe`) basmak ana sayfaya dönmek yerine `globe3d` moduna geçirir.
8. **Boş Başlangıçta Kullanılamayan / Bozuk Ekranlar:**
   * `src/screens/suppliersLegal/QuotesScreen.tsx` (`L38–L188`): Teklif/tedarikçi ekleme formu olmadığı için boş başlangıçta tamamen boş kalır.
   * `src/components/GBrainCorporateTab.tsx` (`L68–L296`): Sağdaki belge/sertifika kasasına UI'dan belge ekleme yolu yoktur (kalıcı boş); i18n'i tamamen yok sayar.
   * `src/components/WorldMonitorTab.tsx` (`L16–L82`): "Canlı" görünse de %100 sabit kodlanmış Türkçe dizidir (canlı akış ve i18n yok).
   * `src/components/FloatingVoiceAssistant.tsx` (`L95–L106`): Küresel `useI18n()` ile bağlantısız kendi `lang` state'ini tutar (`fr` dili eksik).
   * `src/data/liveWeather.ts` (`L184–L188`): Saat parametresi verilmediği için varsayılan `2026-12-01T09:00:00.000Z` sabitini kullanır; ana ekranda saat her zaman donmuş (`12:00`) görünür.
   * `src/views/FleetStudio/FleetStudio3DRoom.tsx` (`L421–L432`): IMO numarasında veya ölçülerde her tek karakter değişikliğinde tüm Three.js sahnesini + PMREM ortamını + GLB çözümleyicisini yıkıp baştan kurar.
   * `src/components/agency/GlobalAgencyDirectoryView.tsx` (`L122–L145`): Her tuş vuruşunda debounce'suz HTTP isteği atar ve `agencies.length` için bayat closure (stale closure) hatası vardır.
   * `TurnaroundScreen`, `ScheduleScreen`, `PdaFdaScreen`, `DossierScreen`, `LegalDeskScreen`, `BimcoSofTallyView`: Rota/gemi değişince ilk `useState` kopyalarını güncellemezler.
   * **Null-Dereference Riski:** `DrydockScreen.tsx:131`, `DiversionScreen.tsx:67–74`, `DossierScreen.tsx:65–67`, `ScheduleScreen.tsx:102–105`, `AuthoritiesScreen.tsx:35` `ctx.route` / `ctx.evalBundle` için null kontrolü yapmaz.
9. **Ölü Kod & Kayıt Edilmemiş Service Worker:**
   * `src/sw.ts`: Hiçbir yerde `navigator.serviceWorker.register` ile kaydedilmez, Vite tarafından build edilmez (`dist/sw.js` yok), ayrıca var olmayan `/data/seeds/`, `/data/geo/`, `/api/geo/` yollarını hedefler.
   * `CommandPaletteModal` (`src/App.tsx` `L304`) ve `src/ui/layout/AppShell.tsx` (yalnızca testten çağrılan paralel kabuk) tamamen ölü koddur.

---

### 2.2 3B Motor, Harita, WebGL, WASM, Worker & Paket/Varlık Sorunları

1. **`@dvt3d/maplibre-three-plugin` GPU Önbelleğini Bozuyor ve Bellek Sızdırıyor:**
   * `src/map/MaritimeMapScene.tsx` (`L1529`) `removeObject(grp)` çağırdığında, eklenti tüm alt `geometry` ve `material` nesnelerini koşulsuz `.dispose()` eder — `neonGlbManager` LRU önbelleğindeki paylaşımlı GPU kaynaklarını **imha eder**.
   * `CameraSync.dispose()` içinde `this._map.off("move", this.syncCamera.bind(this))` yeni fonksiyon referansı ürettiği için harita event listener'ları her kapanışta **sızar**.
   * `MapScene` kurucusu `window.devicePixelRatio` değerini kırpmadan uygular (2.0× DPR sınırı delinir).
2. **İlk Açılışta 3B Gemi Yarış Durumu (Race Condition):**
   * `src/map/MaritimeMapScene.tsx` (`L1550–L1568`): GLB yüklemesi MapLibre `style.load` olayından önce biterse efekt erken return eder ve `style.load` sonrası yeniden tetiklenmez → gemi haritada görünmez.
3. **`gltfpack` Tarayıcıda Her Zaman Hata Veriyor:**
   * `src/three/photoToGlbBridge.ts` (`L69`) `gltfpackMod.init(...)` çağırmadan `gltfpackMod.pack(...)` çağırır → tarayıcıda her zaman `Error('init must be called before pack')` fırlatır.
4. **WASM Worker'ları Gerçekte Ana İş Parçacığını (Main Thread) Kilitliyor:**
   * `src/workers/wasm/{highs-fleet-milp,montecarlo,compound-shock,nash-gametheory}.worker.ts` dosyaları **hiçbir yerde `new Worker(...)` ile başlatılmıyor** — `src/assistant/RedTeamDevilsAdvocate.ts` (`L11–L28`) ve `CompoundShockPanel.tsx:22` bunları doğrudan ana iş parçacığına import edip 5.000 Monte Carlo iterasyonunu UI thread'inde koşturuyor.
5. **Ölü WebGL Koruma Modülleri:**
   * `src/core/webgl/{ContextLossGuard,GpuBudgetGuard,SingleWebGLContext}.ts` hiçbir üretim bileşeni tarafından import edilmiyor (`MaritimeMapScene.tsx` üzerinde `webglcontextlost` dinleyicisi yok).
6. **Giriş Paketi Bütçesi Aşımı, Kopya Dosyalar & Ölü Bağımlılıklar:**
   * **Giriş paketi (bütçe <= 250 KB gzip):** `dist/assets/index-BSP-QqrA.js` = **819,6 KB ham / 258,6 KB gzip** (bütçeyi aşmaktadır!).
   * **İlk yüklemede 6,01 MiB JS preload:** `dist/index.html` (`L18–L21`) başlangıçta `vendor-docs` (**2,75 MB** — ExcelJS, XLSX, pdf-lib, mammoth!), `vendor-searoute` (1,34 MB) ve `vendor-map-deck` (1,08 MB) paketlerini hemen yükler.
   * **Kullanılmayan ağır bağımlılıklar:** `z3-solver` ve `@duckdb/duckdb-wasm` `package.json`'da var ancak **`src/` içinde 0 import**! 7 adet `@deck.gl/*` paketi de `MaritimeMapScene.tsx`'de hiç render edilmiyor (sadece ölü katman fonksiyonları 1,08 MB taşıyor).
   * **Birebir kopya dosyalar (`dist/` toplam 47,65 MiB):**
     * `highs.wasm` iki kez var: `dist/wasm/highs.wasm` (3,99 MB) + `dist/assets/highs-DJjroKmQ.wasm` (3,99 MB — boşa).
     * `public/assets/glb/*` ile `public/assets/models/*` %100 bayt-birebir kopya (260 KB boşa; `ropax.glb` ve `ferry.glb` üçlü kopya; bağımsız `.ktx2` dosyaları zaten `.glb` içine gömülü olduğundan hiç fetch edilmiyor).
     * `public/brand/caelus-logo.png` == `public/brand/caelus-logo-dusk.png` (33,7 KB kopya).

---

### 2.3 Ekranlar, Hesaplama Motorları, Dışa Aktarım & i18n Sorunları

1. **9 Amiral Gemisi Modül UI'a Hiç Bağlı Değil (0 Import in `src/`):**
   * `site/index.html` üzerinde öne çıkarılan şu modüllerin tamamı üretim arayüzünde **hiç kullanılmıyor**:
     * `src/domain/compliance/crypto-pqc-vault.ts` (ML-KEM-768 / ML-DSA-65)
     * `src/domain/compliance/sanctions-darkfleet.ts` (OpenSanctions / gölge filo)
     * `src/domain/compliance/contract-clause-diff.ts`
     * `src/domain/compliance/laytime-demurrage.ts` (`src/engines/laytime/laytime.ts` ile çifte)
     * `src/domain/regulations/cii-trajectory-2035.ts` (`compoundShock.ts` ile çifte)
     * `src/domain/sync/{ais-spoofing-detector,crdt-vessel-office,nmea-iec61162-adapter}.ts`
     * `src/commercial/unifiedFeasibilityEngine.ts` (1.110 satır — 0 import)
2. **Hesaplama ve Matematik Hataları:**
   * **Hatalı Geri Ödeme Yılı (`src/domain/regulations/cii-trajectory-2035.ts` `L247`):** `startYear > start` (örn. 2028) olan retrofitlerde ilk yıl `cumulative = 0`, `capexBefore = 0` olduğundan `0 - 0 >= 0` koşulu doğru çıkar ve yatırım yapılmadan önce `2026` geri ödeme yılı olarak raporlanır.
   * **Çelişkili IMO CII Formülleri:** `src/engines/finance/compoundShock.ts` (`L193–L224`, `a=7540, c=0.587`, 2030 Z=%19) ile `src/domain/regulations/cii-trajectory-2035.ts` (`L51–L69`, `a=2023, c=0.46`, 2030 Z=%21.5) arasında **>%15** fark var.
   * **Bozuk AB ETS Kapsamı (`src/engines/commercial/whatif.ts` `L178–L190`):** Sadece `country === 'GR'` (Yunanistan) kontrolü yapıyor; FR, IT, ES, DE, NL gibi diğer tüm AB ülkelerinde `etsScopeRatio = 0` dönüyor.
   * **Kullanılmayan Kur Girdileri (`src/engines/finance/currencyHedge.ts` `L19–L145`):** `eurTry` ve `eurUsd` parametreleri fonksiyon içinde hiç okunmuyor.
   * **Null Gemi Çelişkileri:** `DrydockScreen` gemi yokken `0 €` gösterirken `drydockBoardSection` (`board.ts:34–89`) aynı durumda `UNASSIGNED_VESSEL_ENVELOPE` üzerinden **57.800 €+** bakım maliyeti hesaplıyor; `src/screens/classFleet/FitScreen.tsx` (`L124–L141`) `loa=0, draft=0` nedeniyle gemi yokken **her limana "Uyumlu"** diyor.
3. **"Sıfır Sahtelik (Zero-Fake)" İlkesini İhlal Eden Yerleşik Sabitler / Şablonlar:**
   * `src/operations/watchlistEngine.ts` (`L29–L109`): Herhangi bir koridor için koşulsuz sahte `DODEKANISOS EXPRESS (IMO 9216171)` (`29.4 kn`, `'09:00'`) AIS alarmı üretiyor.
   * `src/operations/correspondenceTranslator.ts` (`L46–L265`): Gerçek çevirmen değil — 5 anahtar kelimelik regex ile sabit Ege/AB şablon cümleleri ve `'M/V İDO EGE (IMO 8607933)'` döndürüyor.
   * `src/assistant/spatialIntentEngine.ts` (`L137–L282`): Sabit `2026-07-15` tarihi ve aslında hiç çalıştırılmayan uydurma `executedSqlQuery` / `executedGraphQuery` metinleri üretiyor.
   * `src/engines/financeCrewSeason/stcw.ts` (`L312–L350`) + `financeCrewSeason/board.ts` (`L98–L132`): Boş başlangıçta Kurul Paketine ve Sabah Brifingine 7 kişilik sahte mürettebat ekliyor.
   * `screens/commercial/shared.ts`, `screens/wave2FinanceRisk/index.ts`, `screens/wave2FinanceStudio/index.ts`, `engines/classFleet/drydock.ts`, `engines/strategy/hubSpoke.ts`, `exports/boardPackModel.ts`: Sabit İDO EGE değerleri (`449 pax`, `38.8 m`, `3960 kW`, `1120 kg`, `980 €`, `5.2M €` vb.) barındırıyor.
4. **Dışa Aktarım (`src/exports/*`) Hataları:**
   * `src/exports/boardPack.ts` (`L55–L59`) & `src/screens/executive/BoardPackScreen.tsx` (`L39–L55`): Sadece HTML indirmek istense bile PDF + XLSX + HTML birlikte üretilir; herhangi biri hata verirse hepsi başarısız olur ve `catch` hatayı sessizce yutar.
   * `src/exports/portCallDossier.ts` (`L716–L740`): `site/index.html`'de "SHA-256 doğrulamalı ZIP" iddia edilmesine rağmen `MANIFEST.json` içinde hiç SHA-256 özeti yok.
   * `src/exports/pdfKit.ts` (`L180–L293`): `title`/`heading`/`keyValues` satır sarmalamaz (taşma); `table()` boş `cells` dizisinde `Math.max()` nedeniyle `-Infinity` döndürür.
5. **Çok Dilli Yapı (i18n) Boşlukları:**
   * `src/locales/*.json` (286 anahtar) ve `src/i18n/locales/*.ftl` (485 anahtar) sözlüklerinin kendi içi %100 dengeli; **ancak** `scripts/audit-i18n.mjs` (`L16`) sabit metin AST taramasını **yalnızca `src/components/agency` (4 dosya)** üzerinde çalıştırıyor!
   * `src/screens/` altındaki **43 dosyanın 0'ında** i18n var — dil EN/EL/FR seçilse de 15 görev rayı ekranının tamamı Türkçe kalıyor.
   * `src/i18n/fluentEngine.ts` (`L70–L77`): Eksik anahtarda `en-US` mesajını alıp yine orijinal (yanlış) `bundle` üzerinde formatlıyor. `formatDurationMinutes` (`src/i18n/index.tsx` `L201–L204`) tüm dillerde İngilizce `h`/`m` eki basıyor.

---

### 2.4 Rust Backend (`crates/`, `daemon/`), Güvenlik, Kriptografi & Gerçeklik-Doküman Farkları

#### A. Kritik Güvenlik ve Kriptografi Açıkları

1. **Yeniden Başlatmada Katastrofik AEAD Nonce Tekrarı:**
   * `crates/caelus_vault/src/lib.rs` (`L344–L425`): `nonce_prefix_4` anahtardan deterministik türetiliyor ve `nonce_counter` her açılışta `0`'dan başlıyor → süreç yeniden başlatıldığında aynı ChaCha20-Poly1305 / AES-256-GCM anahtarıyla `seq = 0, 1, 2...` nonce'ları **birebir tekrarlanıyor** (gizlilik ve bütünlük tamamen kırılır).
   * `crates/caelus_hybrid_db/src/crypto_vault_dag.rs` (`L70–L164`): Aynı nonce tekrarı + `L239–L268` Ed25519 imzasını kendi sabit anahtarı yerine güvenilmeyen düğümün içindeki `node.signer_pubkey_hex` ile doğruluyor!
2. **Sabit Kodlanmış Anahtarlar ve Zayıf KDF:**
   * `crates/caelus_daemon/src/main.rs` (`L186–L324`): Sabit yedek şifre `"CAELUS-OFFLINE-LOCAL-DEVICE-KEY-V4"`, sabit tuz `b"CAELUS_CARBON_V4"` ve her kurulumda aynı **sabit Ed25519 imzalama tohumu `&[0xCAu8; 32]`**.
   * `caelus_vault/src/lib.rs` (`L357`): Argon2id yalnızca `4 MiB` (`m_cost_kib = 4_096`), OWASP minimumunun çok altında. `fleet_vault.rs` (`L438–L446`) tuzsuz tekil SHA-256 ile anahtar türetiyor.
   * **Frontend Sahte Ed25519 İmzası:** `src/data/fleetVaultStore.ts` (`L204–L208`) `computeEd25519SealHex` fonksiyonu iki SHA-256 özetini uç uca ekleyip Ed25519 imzası diye kaydediyor.
3. **Kimlik Doğrulamasız Yıkıcı MCP Araçları, Keyfi Dosya Okuma/Yazma & SSRF:**
   * `127.0.0.1:8787` üzerindeki **hiçbir uç noktada kimlik doğrulama yok**.
   * `POST /api/airgap` ile air-gap kapatılıp `POST /api/v1/agencies/harvest` üzerinden keyfi URL/iç ağa SSRF yapılabiliyor.
   * `crates/caelus_mcp_fleet/src/lib.rs` (`L80–L127`): `audit_and_purge_legacy_mocks` (`dryRun: false`) çalışma alanındaki `>50 MB` dosyaları ve `vendor/`/`tmp_audit/` dizinlerini kalıcı siler; `forge_vessel_glb*` (`L274–L279`) keyfi `photoPath` okur; `run_spark_rapids_ais_batch` (`L428–L451`) DuckDB `COPY ... TO` ile keyfi dosya üstüne yazar.
   * `crates/caelus_daemon/src/main.rs` (`L532–L550`): `pna_header_middleware`, `Origin` doğrulaması yapmadan her isteğe `Access-Control-Allow-Private-Network: true` ekliyor.
   * `vite.config.ts` (`L507–L562`): `/api/glb-pipeline` sınırsız gövde boyutu kabul ediyor ve temizlenmemiş argümanlarla alt süreç başlatıyor.

#### B. Frontend ↔ Daemon Protokol ve Çalışma Zamanı Uyumsuzlukları

* **400 Hatası & FTS5 Çökmesi:** `src/modules/types.tsx` (`L94`) `/api/search?module=...` çağırıyor ama daemon `q` parametresi zorunlu tutuyor (400 Bad Request); `crates/caelus_daemon/src/db.rs` (`L157–L179`) ham `q` metnini temizlemeden FTS5 `MATCH`'e verdiği için `-`, `"`, `:` karakterlerinde 400 patlıyor.
* **Air-Gap Öz-Sabotajı:** `src/modules/carbonDaemonStore.ts` (`L92–L95`) `navigator.onLine === false` olunca yerel `127.0.0.1:8787` sağlık kontrolünü kesip bağlantıyı koparıyor (gerçek hava boşluğu ortamında yerel servisi kullanılmaz hale getiriyor!).
* **`redb` Çifte Açılış Çökmesi:** MCP `upsert_company_profile` (`crates/caelus_daemon/src/mcp.rs` `L245–L256` → `caelus_mcp_fleet/src/lib.rs:384`) daemon'ın zaten açık tuttuğu `redb` dosyasını yeniden açmaya çalışıp `DatabaseAlreadyOpen` hatası veriyor.
* **6 Eksik HTTP Başlığı:** `src/contracts/fleetStudioIpc.ts` (`L716–L936`) 6 `X-Caelus-*` başlığı bekliyor ama `crates/caelus_daemon/src/fleet_api.rs` (`L328–L345`) hiçbirini göndermiyor ve `expose_headers` listesinde de yok.
* **GLB SHA-256 Kayması & Ölü Uç Noktalar:** `fleetVaultStore.ts:649` daemon'a `photoHex` yollamadığı için daemon farklı parametrik GLB üretip farklı SHA-256 mühürlüyor; `state.scenarios` (`crates/caelus_daemon/src/main.rs` `L341`) hiç yazılmadığı için M45 sapmaları hep `null`; `/api/v1/snapshot`, `/api/sse`, `/api/v1/inbox/*`, `/api/v1/crdt/sync`, `/api/v1/ipc/*`, `/api/v1/assistant/*` uç noktalarının `src/` içinde **0 çağırıcısı** var.
* **Sahte Hex Hash:** `src/components/hud/TopTelemetryBar.tsx` (`L127`) `"carbon040verifiedlocalspined8787..."` şeklinde geçersiz hex olmayan sabit metin gömüyor.

#### C. Doküman / Mimari İddiaları vs. Gerçek Uygulama Farkları

1. **Rust Z3 SMT Çözücüsü Mock:** `crates/caelus_core/Cargo.toml` (`L8–L23`) içinde `z3` bağımlılığı **yok**; `crates/caelus_core/src/z3_formal.rs` (`L238–L502`) yalnızca Rust boolean'ları değerlendirip sentetik SMT-LIB2 stringi üretiyor ve test için `set_simulated_delay()` barındırıyor.
2. **Kuzu Graf Veritabanı Yok:** `crates/caelus_hybrid_db/src/kuzu_ontology.rs` (`L235–L322`) `kuzu` bağımlılığı olmadan bellek içi `BTreeMap` + JSON kaydediyor.
3. **TensorRT / ONNX GLB Forge & `.usdc` Sahte:** `crates/caelus_glb_forge/Cargo.toml` içinde ONNX/CUDA/TensorRT/görüntü çözücü yok. `crates/caelus_glb_forge/src/silhouette_matting.rs` (`L210–L244`) **JPEG ve WebP fotoğraflarını hiç decode etmiyor** (sabit yamuk + ham dosya başlık baytları `16..18` ile renk!). `crates/caelus_glb_forge/src/glb_usd_export.rs` (`L565–L586`) gerçek Pixar USDC yerine zlib sıkıştırılmış `.usda` metnine `PXR-USDC` başlığı ekliyor.
4. **Wasmtime Eklenti Ana Makinesi Hiç Eklenti Çalıştırmıyor:** `crates/caelus_daemon/src/wasm_host.rs` (`L33–L107`) sadece dosya boyutuna/derlenebilirliğe bakıyor; WIT `Linker` bağlamı veya guest çağrısı hiç yok.
5. **Lean 4 Daemon'a Bağlı Değil & Eksik `.olean`:** `SandboxedLean4KernelBridge` yalnızca `verification/` testlerinde çağrılıyor; `verification/lean4/.lake/build/lib/CaelusMaritime/` içinde `KernelGate.olean` eksik.
6. **7 Yetim Rust Crate & Çelişkili Bellek Kapıları:** `crates/` içindeki 7 eski (`0.9.1`) crate (`caelus_ai`, `caelus_atlas`, `caelus_brush_worker`, `caelus_graph`, `caelus_mcp`, `caelus_tui`, `caelus_ui`) `Cargo.toml` (`L3–L18`) workspace dışına atılmış ama repoda duruyor (içlerinde üretim `panic!`/`.unwrap()` ve çelişen `wasmtime 47` sürümleri var). Aktif workspace'te `reqwest 0.12` + `0.13` çiftleniyor; RAM kapısı kodda `140/100 MiB`, yorum/preflight'ta `350/270 MiB`, runbook'ta `512 MiB` ve macOS'ta `0` dönüp boş yere geçiyor.

---

### 2.5 Otomatik Denetim, Test, Lint, CI/CD & Manifest Sonuçları

| Denetim | Sonuç | Somut Bulgular |
|---|---|---|
| `npx tsc --noEmit` | **GEÇTİ (0 hata)** | Ancak `tsconfig.json` (`L12–L16`) `noUnusedLocals: false` ve `composite: true` olmadan `package.json` `tsc -b` kullanıyor (repoda bayat `tsconfig.tsbuildinfo` commit'li). |
| `npx vitest run` | **BAŞARISIZ (64/66 dosya, 395/397 test)** | **1)** `tests/verificationGate.test.tsx` (`L125`): `studio-tab-3d` 6 sn içinde aktifleşmedi (`disabled` kaldı) — **üstelik bu test CI'da da koşuyor!** **2)** `tests/carbon/global-agencies-sof-v1.test.ts` (`L410`): `caelus_daemon` `reqwest` istemcisi loopback için `.no_proxy()` ayarlamadığı için sistem proxy'si üzerinden HTTP 400/502 aldı. |
| `npx oxlint src` | **BAŞARISIZ (1 hata, 43 uyarı)** | Hata: `src/map/MaritimeMapScene.tsx` (`L1619`) `unicorn(no-useless-fallback-in-spread)` (`...(glbInstance.userData || {})`). |
| `npx knip` | **BAŞARISIZ (1 hata)** | `@deck.gl/mapbox` kullanılmayan bağımlılık; ayrıca `knip.json` (`L2–L16`) `knip@5` şemasına işaret ediyor ve `tests/**` giriş noktası olduğu için ölü üretim kodlarını maskeliyor. |
| `npm run gate:zero-fake` & `audit:i18n` | **GEÇTİ (Dar kapsamlı)** | `audit:i18n` yalnızca 4 agency bileşenini tarıyor; `zero-fake` ise `screens/` ve `operations/` içindeki sabit değerleri yakalamıyor. |
| `MANIFEST.sha256` | **BAŞARISIZ (9/20 UYUŞMAZLIK)** | `Cargo.toml`, `caelus_daemon/{Cargo.toml,db.rs,inbox_watcher.rs,main.rs,mcp.rs,wasm_host.rs}`, `caelus_plugin_collector/Cargo.toml`, `scripts/caelus-preflight.ps1` hash'leri güncel değil + 1. satırda mojibake. |
| `.github/workflows/caelus-ci.yml` | **EKSİK & KIRILGAN** | ~45 Vitest dosyasını atlıyor; Rust CI, WASI, `oxlint`, `knip`, `audit:i18n`, `zero-fake`, Playwright ve Cloudflare Pages deploy iş akışı **hiç yok**. |
| Yardımcı Betikler | **KIRIK / SADECE WINDOWS** | `scripts/dev-bootstrap.ps1/.sh` var olmayan `sync-server.mjs`'yi ve yanlış `/health` yolunu arıyor; `tests/e2e/audit-perf-irisxe.spec.ts` `npx playwright test`'i kırıyor; `build-brand-assets.mjs` ve `justfile` yalnızca Windows'a sabit; `rust-toolchain.toml` (`stable`) ile `reproducible_build_spec.toml` (`1.94.0`) çelişiyor. |

---

## BÖLÜM 3 — Öncelik Sıralı Çözüm Yol Haritası

1. **P0 — Domaini Hemen Ayağa Kaldırma (En Acil):**
   * `public/_headers` CSP'sini `index.html` ile hizalamak (`script-src` içine `'unsafe-eval' blob:`, `connect-src` içine `blob: data:`, `media-src 'self' blob:`) — ya da `@gltf-transform/functions` / `ndarray-ops` runtime paketini istemci bundle'ından çıkarıp `'unsafe-eval'` ihtiyacını kökten kaldırmak.
   * `@huggingface/transformers` / 25,62 MiB `ort-wasm-*.wasm` dosyasını üretim `dist/` paketinden çıkararak Cloudflare Pages 25 MiB engelini kaldırmak.
   * Uygulama köküne ve lazy sekmelere React `ErrorBoundary` + kurtarma UI eklemek.
   * Statik domainde çalışan verileri (`ne_110m_land.geojson`, `ne_50m_coastline.geojson`, özet IMO gemi/liman indeksi) `public/geo/` ve `public/data/` altına taşıyıp `/api/geo/*` ile `/api/vessels` için statik fallback eklemek; `globalAgencySofClient` için yerel daemon vs. statik host ayrımı yapmak.
   * URL hash/path yönlendirmesi + `public/_redirects` eklemek; `site/index.html` (`L14`) `--bg-canvas` değerini `#F8FAFC` yapıp `https://app.caelusmaritime.dev` CTA bağlantısı eklemek; `dist/index.html` UTF-8 kodlamasıyla temiz yeniden derlemek.
2. **P1 — Güvenlik & Kripto Acil Yamaları:**
   * `LibcruxVerifiedVault` ve `HardenedCryptoVaultDag`'de kalıcı/rastgele nonce üretimine geçmek, sabit kodlanmış Ed25519 seed (`&[0xCA; 32]`) ve fallback parolaları kaldırmak, Argon2id parametrelerini güçlendirmek, `127.0.0.1:8787` için yerel oturum token'ı (Bearer auth) zorunlu kılmak ve yıkıcı/dosya erişimli MCP araçlarını kısıtlamak; `caelus_daemon` CORS + `CORP: cross-origin` + `Origin`-doğrulamalı PNA düzeltmesini yapmak.
3. **P2 — Runtime, UX ve Hesaplama Hataları:**
   * `DossierScreen.tsx` sabit `inputKey`, `WhatIfScreen.tsx` `windKnots`, `App.tsx` React 19 `handleAddDeckLog`, `offlineModeController`, `carbonDaemonStore` air-gap loopback, `TopTelemetryBar` containing-block/taşma, `MaritimeMapScene` `style.load` + `maplibre-three-plugin` LRU dispose koruması, `cii-trajectory-2035.ts` payback ve `whatif.ts` AB ETS kapsamı hatalarını düzeltmek.
4. **P3 — Temizlik, Performans & CI/CD:**
   * Kullanılmayan `z3-solver`, `@duckdb/duckdb-wasm`, `@deck.gl/*`, `highs.wasm` / `assets/models` kopyaları ve 7 yetim Rust crate'ini temizlemek; `vendor-docs` paketini lazy-load'a alıp başlangıç paketini `<= 250 KB` gzip altına çekmek; `caelus-ci.yml` içine tam test + lint + Rust + Cloudflare Pages deploy adımlarını eklemek ve `MANIFEST.sha256` ile doküman iddialarını gerçek kodla hizalamak.
