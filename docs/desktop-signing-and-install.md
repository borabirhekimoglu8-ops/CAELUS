# CAELUS Masaüstü — İmzalama, Kurulum ve Doğrulama Rehberi

Bu rehber iki amaç taşır:

1. **Depo sahibi için:** İlk imzalı `desktop-v*` sürümü yayımlanmadan önce tamamlanması gereken **Sahip Durak Noktası (Owner Stop Point)** — minisign anahtar çifti üretimi, GitHub Sırları ve `tauri.conf.json` açık anahtar ayarı.
2. **Son kullanıcı için:** Windows SmartScreen uyarısının dürüst açıklaması, ilk kurulum adımları, `SHA256SUMS.txt` kriptografik bütünlük doğrulaması ve Windows Authenticode kod imzalama seçeneklerinin karşılaştırması.

---

## 1. Sahip Durak Noktası (Owner Stop Point) — İmza Anahtarı ve GitHub Sırları

> **DURAK NOKTASI:** `.github/workflows/desktop-release.yml` iş akışı **fail-closed** çalışır. Aşağıdaki iki koşul birlikte sağlanmadan iş akışı başlangıçta hata vererek durur ve **imzasız güncelleme üstverisi (`latest.json`) ASLA yayımlamaz**:
> 1. GitHub deposunda `TAURI_SIGNING_PRIVATE_KEY` sırrının tanımlı olması,
> 2. `apps/desktop/src-tauri/tauri.conf.json` içinde `plugins.updater.pubkey` alanının gerçek açık anahtar ile dolu olması.

### Adım 1 — Minisign anahtar çiftini yerel makinede üretin

Windows (PowerShell) veya Linux/macOS kabuğunda Tauri CLI ile yeni bir Ed25519/minisign anahtar çifti oluşturun:

```bash
# Linux / macOS
npx tauri signer generate -w ~/.tauri/caelus.key
```

```powershell
# Windows (PowerShell)
npx tauri signer generate -w "$env:USERPROFILE\.tauri\caelus.key"
```

Bu komut güçlü bir parola sorar ve iki dosya üretir:
- **Özel anahtar:** `~/.tauri/caelus.key` (veya `%USERPROFILE%\.tauri\caelus.key`) — **ASLA Git deposuna, PR'a veya loglara eklemeyin.** Çevrimdışı şifreli parola yöneticisinde saklayın.
- **Açık anahtar:** `~/.tauri/caelus.key.pub` (tek satırlık Base64 metni).

### Adım 2 — Özel anahtarı GitHub Repository Secrets'a ekleyin

GitHub deposunda **Settings → Secrets and variables → Actions → New repository secret** yolunu izleyin ve şu iki sırrı oluşturun:

| Sır Adı | Değer |
|---|---|
| `TAURI_SIGNING_PRIVATE_KEY` | `~/.tauri/caelus.key` dosyasının tam içeriği |
| `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` | Anahtar üretiminde belirlediğiniz parola |

### Adım 3 — Açık anahtarı `tauri.conf.json` içine yerleştirin

`~/.tauri/caelus.key.pub` dosyasındaki açık anahtar metnini `apps/desktop/src-tauri/tauri.conf.json` içindeki `plugins.updater.pubkey` alanına yazın ve commit edin:

```json
{
  "plugins": {
    "updater": {
      "pubkey": "<BURAYA ~/.tauri/caelus.key.pub İÇERİĞİ>",
      "endpoints": [
        "https://github.com/borabirhekimoglu8-ops/CAELUS/releases/download/desktop-stable/latest.json"
      ]
    }
  }
}
```

### Adım 4 — İlk imzalı taslak sürümü oluşturun ve `desktop-stable` kanalına alın

1. `desktop-v<sürüm>` etiketi itin (ör. `git tag desktop-v25.0.0 && git push origin desktop-v25.0.0`).
2. `.github/workflows/desktop-release.yml` Windows (`*-setup.exe` `< 25 MB` denetimli + `*.msi`) ve Linux (`*.deb` + `*.AppImage`) paketlerini derleyip `.sig` dosyaları, `SHA256SUMS.txt` ve `latest.json` ile birlikte **taslak (draft)** bir GitHub Release oluşturur.
3. Paket boyutlarını ve imzaları doğruladıktan sonra taslak sürümü GitHub üzerinde yayımlayın.
4. Sabit `desktop-stable` güncelleme kanalını güncellemek için **Actions → CAELUS Masaüstü İmzalı Sürüm (Tauri 2) → Run workflow** ekranından `tag_name` alanına aynı etiketi yazıp `publish_stable: true` seçeneğiyle çalıştırın.
5. Sürüm yayımlanınca `site/index.html` içindeki "Masaüstü sürümü henüz yayımlanmadı" kutusunu kaldırın, indirme düğmesini `desktop-stable` sürümüne geri bağlayın ve `tests/desktop-release-workflow.test.ts` ile `MANIFEST.sha256` dosyasını birlikte güncelleyin.

---

## 2. İlk Kurulum Rehberi — Windows SmartScreen ve SHA-256 Doğrulama

### Paket seçenekleri

- **Windows (önerilen kullanıcı kurulumu):** NSIS kurulum dosyası (`CAELUS_*_x64-setup.exe`, 25 MB altında).
- **Windows (kurumsal dağıtım):** MSI paketi (`CAELUS_*_x64_en-US.msi`).
- **Linux:** Debian/Ubuntu için `*.deb` veya taşınabilir `*.AppImage`.
- **Not:** İsteğe bağlı cihaz içi dil modeli kurulum paketine dahil edilmez; kullanıcı isterse uygulama içinden SHA-256 doğrulamasıyla ayrıca indirir.

### Kurulumdan önce kriptografik SHA-256 doğrulaması

İndirdiğiniz paketi çalıştırmadan önce aynı sürümdeki `SHA256SUMS.txt` dosyasıyla özetini karşılaştırın:

#### Windows (PowerShell)

```powershell
# 1. İndirilen kurulum paketinin SHA-256 özetini hesaplayın
Get-FileHash -Algorithm SHA256 .\CAELUS_*_x64-setup.exe

# 2. Sürümle birlikte indirilen SHA256SUMS.txt içindeki değerle birebir karşılaştırın
Get-Content .\SHA256SUMS.txt
```

Hesaplanan 64 karakterlik özet, `SHA256SUMS.txt` satırıyla birebir eşleşmiyorsa dosyayı çalıştırmayın.

#### Linux

```bash
sha256sum -c --ignore-missing SHA256SUMS.txt
```

İndirdiğiniz `.deb` veya `.AppImage` satırında `OK` (veya `TAMAM`) çıktısı görmelisiniz.

### Windows SmartScreen uyarısı (dürüst açıklama)

Windows Authenticode kod imzalama sertifikası bulunmayan (veya yeni yayımlanmış) kurulum paketlerinde Windows Defender SmartScreen ilk çalıştırmada uyarı ekranı gösterir. Bu uyarı, dosyanın zararlı olduğu anlamına gelmez; Microsoft'un Authenticode sertifika ve indirme itibarı tablosunda henüz yer almadığını gösterir.

`SHA256SUMS.txt` doğrulamasını tamamladıktan sonra kurulumu şu adımlarla başlatabilirsiniz:

1. Ekranda **"Windows kişisel bilgisayarınızı korudu"** (İngilizce: *"Windows protected your PC"*) penceresi açılır.
2. Metnin altındaki **"Ek bilgi"** (*"More info"*) bağlantısına tıklayın.
3. Dosya adını doğruladıktan sonra **"Yine de çalıştır"** (*"Run anyway"*) düğmesine basın.

---

## 3. Windows Authenticode Kod İmzalama Seçenekleri Karşılaştırması

| Seçenek | Yaklaşık Yıllık Maliyet | SmartScreen Davranışı | CI / GitHub Actions Uyumu | Özet Değerlendirme |
|---|---|---|---|---|
| **İmzasız (Authenticode yok) + SHA-256 + Minisign Güncelleyici** *(mevcut)* | 0 USD / yıl | İlk kurulumda *"Windows kişisel bilgisayarınızı korudu → Ek bilgi → Yine de çalıştır"* uyarısı görünür. | Tam otomatik, ek ücretli anahtar veya bulut hesabı gerekmez. | İlk dağıtım ve açık kaynak doğrulama için sıfır maliyetli; bütünlük `SHA256SUMS.txt` ve `minisign` ile korunur. |
| **Azure Trusted Signing (Microsoft)** | ~120 USD / yıl *(Basic plan ~9,99 USD/ay; tüzel kişilik doğrulaması ve desteklenen ülke koşulu gerekir)* | Microsoft kök güven zinciriyle SmartScreen uyarısı ilk günden itibaren kalkar veya çok hızlı kaybolur. | Bulut tabanlı OIDC / hizmet sorumlusu ile GitHub Actions içinde doğrudan çalışır; fiziksel USB token gerekmez. | Uygun şirket kaydı açıldığında kurumsal Windows dağıtımı için en düşük sürtünmeli ve öngörülebilir maliyetli yol. |
| **OV / EV HSM Kod İmzalama Sertifikası** *(DigiCert, Sectigo, GlobalSign vb.)* | ~200–700 USD / yıl *(bulut HSM ek ücreti hariç)* | OV sertifikasında itibar indirme sayısıyla oluşur; EV/yüksek itibarlı HSM imzalarında SmartScreen uyarısı en aza iner. | FIPS 140-2 Seviye 2+ donanım tokenı gerektirdiğinden CI için bulut HSM veya yerel imzalama makinesi gerekir. | Klasik kurumsal sertifika modeli; donanım/HSM operasyon yükü ve yenileme maliyeti yüksektir. |

### Neden minisign güncelleme doğrulaması Authenticode'dan bağımsızdır?

Windows Authenticode ile Tauri v2 minisign imzası iki farklı güvenlik katmanıdır:

- **Windows Authenticode**, işletim sisteminin ilk indirmede `.exe` / `.msi` dosyasını çalıştırırken gösterdiği SmartScreen güven katmanını yönetir.
- **Tauri v2 minisign (`Ed25519`)**, kurulu CAELUS uygulamasının kendi içinde yaptığı otomatik güncellemeleri korur. Uygulama, `desktop-stable/latest.json` içindeki imza alanını (`signature`) ve indirilen paketi, uygulama içine gömülü `plugins.updater.pubkey` açık anahtarıyla **kurulumdan önce kriptografik olarak doğrular**.
- Bu nedenle Authenticode sertifikası olmasa bile, ele geçirilmiş bir indirme sunucusu veya ağ saldırganı CAELUS masaüstü uygulamasına sahte bir güncelleme kabul ettiremez.
