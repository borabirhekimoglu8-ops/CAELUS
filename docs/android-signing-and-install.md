# CAELUS Android — İmzalama, Kurulum ve Doğrulama Rehberi

Bu rehber üç amaç taşır:

1. **Depo sahibi için:** İlk imzalı `android-v*` sürümü yayımlanmadan önce tamamlanması gereken **Sahip Durak Noktası (Owner Stop Point)** — Android sürüm anahtar deposu (`keystore`) üretimi, 4 GitHub Sırrının eklenmesi ve `android-v25.0.0` etiketinin açılması.
2. **Son kullanıcı ve saha testi için:** Doğrudan APK kurulumu (sideloading), `SHA256SUMS.txt` kriptografik doğrulaması ve fiziksel Android cihazda dürüst `C4.1` / `C4.3` doğrulama kontrol listesi.
3. **Dağıtım planı için:** **Ocak 2027 Google Android Geliştirici Doğrulama** gereksinimlerine göre dağıtım seçeneklerinin maliyet, avantaj, sakınca ve takvim karşılaştırması.

---

## 1. Sahip Durak Noktası (Owner Stop Point) — Android Keystore ve 4 GitHub Sırrı

> **DURAK NOKTASI:** `.github/workflows/android-release.yml` iş akışı **fail-closed** çalışır. Aşağıdaki 4 GitHub Sırrının tamamı tanımlanmadan iş akışı başlangıçta hata vererek durur ve **imzasız sürüm APK paketi ASLA yayımlamaz**:
> 1. `ANDROID_KEYSTORE_BASE64`
> 2. `ANDROID_KEYSTORE_PASSWORD`
> 3. `ANDROID_KEY_ALIAS`
> 4. `ANDROID_KEY_PASSWORD`

### Adım 1 — Android sürüm anahtar deposunu (`keystore`) yerel makinede üretin

JDK 17+ (`keytool`) ile yeni bir 4096-bit RSA anahtar deposu oluşturun:

```bash
keytool -genkeypair -v -keystore caelus-release.jks -keyalg RSA -keysize 4096 -validity 10000 -alias caelus
```

- `caelus-release.jks` dosyasını **ASLA Git deposuna, PR'a veya loglara eklemeyin.**
- Dosyayı ve belirlediğiniz parolaları çevrimdışı, şifreli parola yöneticisinde ve güvenli yedekte saklayın. Aynı paket kimliğiyle (`dev.caelusmaritime.app`) gelecekteki güncellemeleri imzalamak için bu anahtar deposu kalıcıdır.

### Adım 2 — Anahtar deposunu tek satırlık Base64 metnine çevirin

#### Linux / macOS

```bash
base64 -w 0 caelus-release.jks > caelus-release.jks.b64
```

*(macOS'ta `-w 0` yerine `base64 -i caelus-release.jks | tr -d '\n' > caelus-release.jks.b64` kullanın.)*

#### Windows (PowerShell)

```powershell
[Convert]::ToBase64String([IO.File]::ReadAllBytes(".\caelus-release.jks")) | Set-Content -NoNewline .\caelus-release.jks.b64
```

Geçici `.b64` dosyasını GitHub Sırlarına aktardıktan hemen sonra yerel diskten silin.

### Adım 3 — 4 sırrı GitHub Repository Secrets'a ekleyin

GitHub deposunda **Settings → Secrets and variables → Actions → New repository secret** yolunu izleyin ve şu 4 sırrı oluşturun:

| Sır Adı | Değer |
|---|---|
| `ANDROID_KEYSTORE_BASE64` | `caelus-release.jks` dosyasının tek satırlık Base64 metni |
| `ANDROID_KEYSTORE_PASSWORD` | Anahtar deposu (`-keystore`) parolası |
| `ANDROID_KEY_ALIAS` | Anahtar takma adı (ör. `caelus`) |
| `ANDROID_KEY_PASSWORD` | Anahtar (`-alias`) parolası |

### Adım 4 — İlk imzalı Android taslak sürümünü kesin (`android-v25.0.0`)

```bash
git tag android-v25.0.0
git push origin android-v25.0.0
```

1. `.github/workflows/android-release.yml` ön denetimden geçer, `dist-desktop` arayüzünü ve `aarch64-linux-android` (`arm64-v8a`) sürüm APK'sını derler.
2. APK dosyasını `zipalign -f -p 4` ile hizalar, `apksigner sign` ile imzalar ve `apksigner verify --verbose --print-certs` ile doğrular.
3. `CAELUS_25.0.0_arm64-v8a.apk` ve `SHA256SUMS.txt` dosyalarıyla **taslak (draft)** bir GitHub Release oluşturur.
4. Sürüm notlarını ve imza doğrulama çıktısını kontrol ettikten sonra taslağı GitHub üzerinden yayımlayın.

---

## 2. Doğrudan APK Kurulumu (Sideloading) ve SHA-256 Doğrulama

### Kurulumdan önce `SHA256SUMS.txt` doğrulaması

APK dosyasını Android cihazına aktarmadan önce aynı GitHub sürümündeki `SHA256SUMS.txt` dosyasıyla kriptografik özetini karşılaştırın:

#### Linux / macOS

```bash
sha256sum -c SHA256SUMS.txt
```

#### Windows (PowerShell)

```powershell
Get-FileHash -Algorithm SHA256 .\CAELUS_*_arm64-v8a.apk
Get-Content .\SHA256SUMS.txt
```

Hesaplanan 64 karakterlik özet `SHA256SUMS.txt` satırıyla birebir eşleşmiyorsa APK'yı kurmayın.

### Android cihazda kurulum adımları

1. Doğrulanmış `CAELUS_*_arm64-v8a.apk` dosyasını cihaza aktarın (USB, yerel dosya aktarımı veya doğrudan GitHub Releases indirmesi).
2. Dosya yöneticisinden APK'ya dokunun. Android ilk kez kurulum yaparken *"Bilinmeyen uygulamaları yükle"* izni ister: **Ayarlar → Bu kaynaktan izin ver** seçeneğini açın.
3. Kurulum tamamlandıktan sonra güvenlik için dosya yöneticisinin *"Bilinmeyen uygulamaları yükle"* iznini tekrar kapatabilirsiniz.
4. **Kapsam notu (C4.4):** Android'de yerel AIS istasyonu yalnız uygulama açıkken **UDP** NMEA 0183 (`!AIVDM` / `!AIVDO`) akışını destekler; doğrudan USB seri AIS alıcıları Android'de kapsam dışıdır (`USB_SERIAL_UNSUPPORTED_ON_ANDROID`).

---

## 3. Fiziksel Android Cihaz Doğrulama Kontrol Listesi (`C4.1` / `C4.3`)

CI işi (`android.yml`) gerçek `arm64-v8a` derlemesini ve `libcaelus_desktop_lib.so` bütünlüğünü doğrular; ancak aşağıdaki çalışma zamanı ölçümleri **yalnızca gerçek bir fiziksel Android cihazda** yapılabilir ve tahmin edilmez:

- [ ] **Kasa, SQLite ve CRDT (`C4.1`):** Uygulama açılışında `/api/v1/vault/crypto-status` cihazda `ml_kem_768_fips203: true` ve `answered_by: "cihazda"` döner; uçak modunda kapatıp açınca şifreli SQLite + CRDT kayıtları korunur.
- [ ] **WebView Z3 kural denetimi (`C4.1`):** Android System WebView içinde Z3 WASM (`wasm/z3-built.wasm.data`) uçak modunda yüklenir ve kural denetimi yanıt verir.
- [ ] **MapLibre v5 ve 3B gemi görünümü (`C4.1`):** Gerçek cihazda harita kaydırma, 3B görünüm kare hızı (FPS), tepe bellek kullanımı (RAM MB) ve APK kurulu depolama boyutu ölçülüp kaydedilir.
- [ ] **Oturum çerezi kalıcılığı (`C4.1`):** Giriş yapıldıktan sonra uygulama tamamen kapatılıp yeniden açıldığında `tauri-plugin-http` çerez deposu üzerinden oturum korunur.
- [ ] **Zamanlanmış sertifika hatırlatmaları (`C4.3`):** Kullanıcının girdiği gerçek sertifika için `GET /api/v1/desktop/alerts/schedule` 30 gün önce, 7 gün önce ve bitiş günü `09:00:00Z` kayıtlarını listeler; uçak modunda yerel bildirim üretilir.
- [ ] **Android Doze / pil kısıtlaması altında gerçek periyodik uyarı gecikmesi (`C4.3`):** Ekran kilitliyken ve cihaz Doze modundayken `POST /api/v1/desktop/alerts/evaluate` üzerinden ölçülen gerçek `measured_delay_ms` değeri kaydedilir (üretici pil optimizasyonu etkisi dürüstçe raporlanır).

---

## 4. Ocak 2027 Google Android Geliştirici Doğrulama Seçenekleri

Google, **Ocak 2027** itibarıyla sertifikalı Android cihazlarda (Google Play Protect kapsamındaki cihazlarda) Play Store dışından doğrudan yüklenen APK'lar için de **geliştirici kimlik doğrulaması ve paket adı kaydı** gereksinimini aşamalı olarak devreye almaktadır. CAELUS Android dağıtımı için seçeneklerin karşılaştırması aşağıdadır:

| Seçenek | Maliyet | Avantajlar | Sakıncalar | Takvim ve Uygunluk |
|---|---|---|---|---|
| **Doğrudan APK (GitHub Releases) + Google Geliştirici Kimlik Doğrulaması** | 0 USD *(yalnızca Google'ın ücretsiz/düşük kapsamlı geliştirici kimlik kaydı; Play mağaza ücreti gerekmez)* | Play Store inceleme kuyruğu yoktur; `SHA256SUMS.txt` ve `apksigner` ile şeffaf doğrudan dağıtım; komisyon/mağaza kuralı sürtünmesi en azdır. | Ocak 2027 sonrasında kimlik kaydı yapılmayan paket adları sertifikalı Android cihazlarda engellenebilir veya ek kullanıcı uyarısı çıkarabilir; otomatik arka plan güncellemesi yoktur. | İlk faz (2026) doğrudan GitHub Releases APK ile başlar; **Ocak 2027 öncesi** `dev.caelusmaritime.app` paket adı ve imzalama sertifikası Google geliştirici kimliğine kaydedilir. |
| **Google Play Console (Resmi Mağaza / Kapalı-Açık Test)** | 25 USD *(tek seferlik kayıt ücreti)* | Otomatik güncelleme, Play Protect uyumu, kurumsal/bireysel kullanıcılarda "bilinmeyen kaynak" adımı olmadan tek dokunuşla kurulum, dahili test kanalları. | Kişisel hesaplarda yeni uygulamalar için kapalı test (12+ test kullanıcısı, 14 gün) ve politika incelemesi gerekir; Play App Signing anahtar yönetimi ek süreç getirir. | Geniş denizci/kaptan dağıtımı hedeflendiğinde en düşük kurulum sürtünmeli uzun vadeli kanal; 2026 Q3–Q4 içinde açılması uygundur. |
| **Kurumsal MDM / Yönetilen Cihazlar (Android Enterprise) veya F-Droid** | MDM: filonun mevcut EMM/MDM lisansı; F-Droid: 0 USD | **Kurumsal MDM:** Şirket/gemi tabletlerine BT yöneticisi doğrudan imzalı APK dağıtabilir, mağaza beklemez. **F-Droid:** Tamamen açık kaynak derleme zinciriyle bağımsız dağıtım. | **MDM:** Yalnız yönetilen şirket cihazlarında geçerlidir, bireysel telefonlara uygulanmaz. **F-Droid:** Yalnızca tamamen açık kaynak (FOSS) lisanslı uygulamaları kabul eder; CAELUS paket lisansı ve kapalı iş kurallarıyla uyum değerlendirmesi gerekir. | Gemi köprüsü / şirket tablet filoları için MDM paralel kanal olarak hemen kullanılabilir; genel dağıtım için Google Geliştirici Doğrulaması veya Play Console ile birlikte planlanır. |

### Önerilen yol haritası

1. **Hemen (2026):** `android-release.yml` ile `apksigner` imzalı `arm64-v8a` APK + `SHA256SUMS.txt` GitHub Releases üzerinden dağıtılır; gemi tabletleri için istenirse kurumsal MDM ile doğrudan yüklenir.
2. **Ocak 2027 öncesi karar noktası:** Depo sahibi, `dev.caelusmaritime.app` paket kimliğini ya **Google Geliştirici Kimlik Doğrulaması** (doğrudan APK) ile tescil eder ya da tek seferlik **25 USD** ile **Google Play Console** dağıtımını açar.
