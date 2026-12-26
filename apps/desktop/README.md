# CAELUS masaüstü uygulaması (Tauri 2)

Bu klasör, CAELUS'un web arayüzünü değiştirmeden Windows ve Linux'ta yerel uygulama olarak çalıştırır.
Arayüz kopyalanmaz: uygulama, web derlemesinin (`dist/`) masaüstü kopyasını (`dist-desktop/`) yükler.
Android, macOS ve iOS sonraki adımlardır.

## Nasıl çalışır

- **Tek arayüz:** `src/` altındaki React kodu hem web'de hem uygulamada aynen çalışır.
- **Tek veri erişim modülü:** `src/platform/dataAccess.ts`. Web'de hiçbir şey yapmaz. Uygulamada
  `/api/*` isteklerini şöyle yönlendirir:
  - Rust tarafının bildirdiği yerel uçlar cihazda yanıtlanır (yanıt başlığı `x-caelus-answered-by: cihazda`).
  - Diğer uçlar `https://app.caelusmaritime.dev` canlı API'sine Tauri HTTP eklentisiyle gider
    (`x-caelus-answered-by: çevrimiçi`).
  - Statik dosyalar ve `127.0.0.1:8787` yerel daemon istekleri olduğu gibi kalır.
- **Rust çekirdeği:** `caelus_vault` (ML-KEM-768 + X25519 + Ed25519 kasa öz testi) uygulamanın içinde
  çalışır. Öz test JSON'u `caelus_vault::pq_hybrid::self_test_status_json` ile hem daemon hem uygulama
  için tek yerden üretilir.
- **Z3:** Kurallar uygulamanın içindeki Z3 5.5.0 WebAssembly ile denetlenir; ağ gerekmez. Yerel Z3
  (`z3` crate) bağlanmadı: Windows'ta Ada SPARK kapısı (`caelus_spark_gate`) GNAT ister ve yerel
  kütüphane kurulum paketini büyütür.

### Yerel uçlar

| Yöntem | Yol | Ne yapar |
| --- | --- | --- |
| GET | `/api/v1/vault/crypto-status` | Kasa kripto öz testini cihazda çalıştırır |
| GET, POST | `/api/v1/vault/self-test` | Aynı öz test |
| GET | `/api/v1/desktop/status` | Uygulama sürümü, işletim sistemi, yerel uç listesi |
| POST | `/api/v1/crdt/sync` | Gemi–Ofis kayıtlarını daemon'un CRDT koduyla cihazda birleştirir ve şifreli depoya yazar |

### Şifreli yerel depo ve cihazlar arası eşitleme

- **Depo:** uygulama veri klasöründe `caelus-local.sqlite` (SQLite, `rusqlite` + gömülü SQLite). Her
  değer `caelus_vault` ML-KEM-768 + X25519 karma zarfıyla mühürlenir; anahtar cihaza özgüdür
  (`.keystore/`, `load_or_init_device_keystore`) ve diskte düz metin kalmaz. Zarf kaydın adına
  bağlıdır, başka kayda taşınan zarf açılmaz; başka cihazın anahtarı depoyu açamaz.
- **CRDT:** daemon'un Automerge düğümü `crates/caelus_pier_crdt` adlı ayrı crate'e taşındı;
  `caelus_hybrid_db` onu aynen yeniden dışa açar. Uygulama ve daemon aynı kodu kullanır, iki kopya yok.
  Kayıt başına son yazan kazanır (HLC zamanı, sonra yazar, sonra içerik), tekrar gelen paket bir şey
  değiştirmez.
- **Bulut:** oturum açıkken arayüz cihazın son paketini `POST /api/v1/desktop/sync` ucuna gönderir
  (D1 tablosu `desktop_sync_packets`, `db/d1/0009_desktop_device_sync.sql`). Uç aynı kullanıcının
  diğer cihazlarının son paketlerini döndürür, birleştirme yine cihazda yapılır. Ağ yoksa ya da
  oturum kapalıysa kayıtlar cihazda kalır ve arayüz bunu söyler.
- **Bilinen sınırlar:** D1'deki paketler uçtan uca şifreli değildir, yani sunucu kayıtların içeriğini
  görebilir (cihazlar arası anahtar paylaşımı sonraki iş). Silme işaretleri henüz cihazlar arasında taşınmaz,
  yalnız canlı kayıtlar eşitlenir. Kapsam kullanıcının kendi cihazlarıdır (en çok 20); şirket çapında
  paylaşım ayrı bir adım.

### Kurulum paketi boyutu

Kabul ölçütü: Windows kurulum paketi 25 MB altında (isteğe bağlı yerel model hariç).
`scripts/prepare-desktop-dist.mjs` üç şey yapar:

1. Z3 WebAssembly'yi gzip yerine ham koyar; Tauri her dosyayı brotli ile sıkıştırdığı için 8,85 MiB
   yerine yaklaşık 6,2 MiB yer tutar.
2. Fotoğraftan 3B gemi maskesi modelini (`u2netp.onnx`, 4,4 MiB) ve ONNX Runtime WebAssembly'sini
   (14,2 MiB) pakete koymaz; ölçülmüş limanların modeli ve fotoğrafı (`ports/`) da öyle. Uygulama bunları ilk kullanımda canlı siteden indirir, SHA-256 ile
   doğrular ve önbellekte tutar. İnternet hiç yokken bu özellik ilk kez kullanılamaz; bir kez
   indirildikten sonra çevrimdışı çalışır.
3. Kıyı tesisleri ve acente ofisleri verisini (`data/coastal-places`, `data/agency-offices`) pakete
   koymaz. Bu veri her ay yenilendiği için uygulama canlı siteden ister ve son aldığını saklar;
   internet yokken daha önce açılmış bölgeler görünür.

Ölçümler (Linux, bu PR'ın derlemesi): `.deb` 22,32 MiB (23.406.462 bayt). Windows NSIS ve MSI boyutu
CI'da ölçülür ve 25.000.000 baytı geçerse iş kırmızı olur.

## Çevrimdışı Çekirdek

Çevrimiçi her liman girişi denetiminde Çekirdek'in derlediği durum (gemi ölçüleri, liman sınırları,
varış tarihi ve varıştaki hava) cihazda saklanır (`src/core/offlineCore.ts`). Ağ yokken ya da günlük
soru hakkı dolmuşken aynı gemi ve liman sorulursa karar cihazda Z3 ile verilir:

- Sertifikalar her zaman cihazdaki güncel kayıttan okunur.
- Gemi, liman ve hava bilgisi son çevrimiçi denetimden gelir; yanıt bu verinin tarihini
  ("son veri …") söyler.
- Eksik bilgi uydurulmaz; eksikse hangisinin eksik olduğu söylenir.
- Cihazda kaydı olmayan gemi ya da liman için karar verilmez.

Yanıtın hangi yoldan geldiği arayüzde yazılır: **çevrimiçi** (canlı Çekirdek), **cihazda** (cihazdaki
model ya da cihazdaki son veriyle Z3) ya da **yalnız kurallar** (dil modeli yok, yalnız kurallar ve çözücü).

## Cihaz modeli (isteğe bağlı)

Ağ yokken ya da günlük soru hakkı dolmuşken, liman girişi dışındaki sorular da kullanıcı isterse
cihazda yanıtlanabilir. Model ve onu çalıştıran program **kurulum paketine konmaz**; Çekirdek
sekmesindeki "Cihaz modeli" kartından, boyutu ve bellek tahmini gösterildikten sonra indirilir.

- **Model:** Google Gemma 4 E2B (talimat), Q4_0 GGUF, Apache-2.0. Hugging Face'teki
  `ggml-org/gemma-4-E2B-it-GGUF` deposundan sabit bir sürümle (commit) indirilir ve SHA-256'sı
  `src-tauri/src/local_model.rs` içindeki değerle karşılaştırılır. İndirme 2,84 GB
  (2.841.481.184 bayt; boyut da denetlenir). CI'daki Linux makinesinde 4096 belirteçlik bağlamla
  en yüksek bellek kullanımı 4,08 GB ölçüldü; kart 4,1 GB gösterir. Kullanıcının dizüstünde ölçülmedi.
- **Çalışma ortamı:** `caelus-local-model` ayrı bir program (`local-model/`, llama.cpp üzerine
  `llama-cpp-2` bağlaması). Uygulama onu ayrı süreç olarak başlatır, soruyu JSON ile verir,
  240 saniyede yanıt yoksa durdurur. Her soruda programın SHA-256'sı yeniden denetlenir.
- **Neden ayrı program:** llama.cpp kurulum paketine girseydi Windows MSI 25 MB sınırını aşardı.
  Ayrıca AVX2 komutlarıyla derlenen kod eski işlemcilerde uygulamayı açılışta çökertebilirdi;
  ayrı süreçte yalnız işlemci denetimi (AVX2, FMA, F16C) geçtikten sonra çalışır.
- **Nereden gelir:** `local-model-runtime-v*` etiketi itildiğinde
  `.github/workflows/desktop-local-model.yml` Windows ve Linux ikililerini GitHub Releases'a koyar.
  Uygulama yalnız `src-tauri/local-model-runtime.json` içinde adresi ve SHA-256'sı yazılı dosyayı
  indirir. Bu dosyada henüz sürüm yoksa kart "çalışma ortamı henüz yayımlanmadı" der ve indirme
  düğmesi görünmez.
- **Listeyi doldurmak:** etiket işi, dosyaların boyutunu ve SHA-256'sını ölçüp dolu listeyi sürüme
  `local-model-runtime.json` adıyla ekler (`scripts/fill-local-model-runtime.mjs`). Kalan tek adım bu
  dosyayı bir PR ile `src-tauri/local-model-runtime.json` üzerine koymaktır. Etiket, dosyadaki
  `release_tag` ile aynı değilse iş durur.
- **Yanıt:** "cihazda" olarak işaretlenir ve altına "canlı veri ve kaynak denetimi yok" notu eklenir.
  Web sürümü cihaz modelini hiç çağırmaz.
- **CI:** aynı iş her ilgili PR'da modeli indirip SHA-256'sını doğrular ve gerçek bir soru sorar;
  yanıt boşsa iş kırmızı olur.

Yerel uçlar: `GET /api/v1/desktop/local-model`, `POST …/download` (`{"confirm": true}` ister),
`…/cancel`, `…/remove`, `…/ask`.

## Komutlar

```bash
npm run desktop:dist    # web derlemesi + dist-desktop/
npm run desktop:dev     # geliştirme penceresi (Vite 5173)
npm run desktop:build   # kurulum paketleri (bu işletim sisteminin hedefleri)
```

Linux'ta gerekenler: `libwebkit2gtk-4.1-dev libxdo-dev libssl-dev libayatana-appindicator3-dev librsvg2-dev`.
Windows'ta WebView2 yoksa kurulum paketi Microsoft'un küçük yükleyicisini indirir.

Uygulama simgeleri `public/brand/caelus-logo.svg` dosyasından yalnız ölçeklenerek üretilir
(`npx tauri icon`); kaynak dosyanın SHA-256'sı `src-tauri/icons/SOURCE.sha256` içindedir ve testle denetlenir.

## Önce / sonra işlev listesi

| İşlev | Önce | Bu PR'dan sonra |
| --- | --- | --- |
| Arayüz | Yalnız tarayıcıda | Tarayıcıda aynen; ayrıca Windows ve Linux uygulamasında aynı arayüz |
| Kasa kripto öz testi | Sunucuda ya da yerel daemon'da | Uygulamada cihazda çalışır, yanıt "cihazda" diye işaretlenir |
| Diğer API çağrıları | Tarayıcıdan aynı köke | Uygulamada canlı API'ye, "çevrimiçi" işaretiyle |
| Z3 kural denetimi | Tarayıcıda WebAssembly | Değişmedi; uygulamada da aynı WebAssembly, ağ gerektirmez |
| Fotoğraftan 3B maske modeli | Siteyle birlikte gelir | Web'de aynı; uygulamada ilk kullanımda indirilir ve doğrulanır |
| Gemi–Ofis CRDT eşitlemesi | Yerel daemon varsa ona, yoksa tarayıcı içi özet | Uygulamada cihazda şifreli depoya; oturum açıkken aynı kullanıcının diğer cihazlarıyla D1 üzerinden |
| Kurulum paketleri | Yok | CI'da Windows NSIS/MSI, Linux deb/AppImage; boyut sınırı denetlenir |
| SBOM ve lisans denetimi | Kök çalışma alanı | Masaüstü crate'leri de SBOM'da; `cargo deny` masaüstü için ayrıca çalışır |
| Çekirdek, ağ yokken liman girişi sorusu | Hazır yanıtlara düşer, karar yok | Cihazdaki son veriyle ve yerel Z3 ile karar verir, verinin tarihini söyler |
| Çekirdek, günlük soru hakkı dolunca | "Yarın yeniden sor" | Liman girişi sorusunu cihazda yanıtlar; başka sorularda aynı mesaj |
| Çekirdek, yanıtın nereden geldiği | Gösterilmiyordu | "Yanıt: çevrimiçi / cihazda / yalnız kurallar" (web'de de) |
| Çekirdek, uygulamada canlı sohbet | Linux'ta `localhost` kökü yüzünden açılmıyordu | Uygulamada da canlı API'ye gider |
| Çekirdek, ağ yokken genel soru | Hazır yanıtlara düşer | Uygulamada cihaz modeli kuruluysa cihazda yanıt verir ("cihazda", canlı veri yok notuyla); kurulu değilse aynı mesaj |
| Çekirdek, günlük hak dolunca genel soru | "Yarın yeniden sor" | Uygulamada cihaz modeli kuruluysa cihazda yanıt; değilse aynı mesaj |
| Cihaz modeli indirme | Yok | Çekirdek sekmesinde kart: boyut, bellek tahmini, lisans, ilerleme, iptal, kaldırma; SHA-256 doğrulaması |

Henüz yok (sonraki PR'lar): İstasyon ekranı, belge ve e-posta çıkarımı, köprü modu penceresi,
yerel bildirimler, Android, imzalı güncelleme ve dağıtım.

## Yeni bağımlılıklar ve lisansları

| Paket | Sürüm | Lisans |
| --- | --- | --- |
| `tauri` (crate) | 2.13.1 | Apache-2.0 OR MIT |
| `tauri-build` (crate) | 2.8.1 | Apache-2.0 OR MIT |
| `tauri-plugin-http` (crate) | 2.10.0 | Apache-2.0 OR MIT |
| `@tauri-apps/api` (npm) | 2.13.0 | Apache-2.0 OR MIT |
| `@tauri-apps/plugin-http` (npm) | 2.10.0 | Apache-2.0 OR MIT |
| `@tauri-apps/cli` (npm, geliştirme) | 2.13.1 | Apache-2.0 OR MIT |
| `rusqlite` (crate, `bundled`) | 0.41.1 | MIT |
| `libsqlite3-sys` (crate, geçişli; içindeki SQLite kamu malı) | 0.39.1 | MIT |
| `automerge` (crate; daemon zaten kullanıyordu, masaüstüne `caelus_pier_crdt` ile geldi) | 0.5.12 | MIT |

Cihaz modeli için (kurulum paketine girmez, ayrı indirilir):

| Paket | Sürüm | Lisans |
| --- | --- | --- |
| `llama-cpp-2` (crate) | 0.1.161 | MIT OR Apache-2.0 |
| `llama-cpp-sys-2` (crate; içindeki llama.cpp ve ggml) | 0.1.161 | MIT OR Apache-2.0 (llama.cpp: MIT) |
| Gemma 4 E2B talimat modeli, Q4_0 GGUF (veri, kod değil) | commit `64ef033` | Apache-2.0 |
| Derleme sırasında: `bindgen`, `cmake`, `cc`, `glob`, `find_cuda_helper` | — | BSD-3-Clause, MIT OR Apache-2.0 |

`caelus_vault`'a eklenen akışlı SHA-256 mevcut `libcrux-sha2` bağımlılığını kullanır; yeni paket yok.

Geçişli bağımlılıklar dahil `cargo deny check licenses bans sources advisories` masaüstü crate'i ve
`local-model` için ayrı ayrı temiz; SBOM'da GPL/LGPL/AGPL yok. `r-efi` üç lisanslıdır
(MIT OR Apache-2.0 OR LGPL-2.1-or-later); MIT seçilir.
