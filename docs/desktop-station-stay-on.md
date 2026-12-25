# CAELUS Masaüstü — Açık Kalma, Sistem Tepsisi ve Toparlanma Kılavuzu

Bu sayfa, CAELUS yerel masaüstü uygulamasının (Windows ve Linux) AIS istasyonu ve arka plan uyarıları çalışırken nasıl açık kaldığını, tek örnek kuralını, isteğe bağlı otomatik başlatmayı ve uyku/ağ kesintisi sonrası toparlanma davranışını özetler.

## 1. Sistem Tepsisinde Açık Kalma

- CAELUS ana penceresinin kapatma (`×`) düğmesine bastığınızda:
  - **Yerel AIS istasyonu çalışıyorsa** veya **arka plan uyarıları için tepside kalma tercihi açıksa**, uygulama kapanmaz; pencere sistem tepsisine gizlenir ve veri akışı kesintisiz sürer.
  - **İstasyon kapalıysa** ve tepside kalma tercihi kapalıysa, uygulama normal şekilde kapanır; kapanmadan önce şifreli yerel depo (`caelus-local.sqlite`) diske yazılır.
- Sistem tepsisindeki simge, CAELUS'un resmi 3-Hilal logosundan türetilir. Tepsi simgesine tek sol tıklama ana pencereyi yeniden öne getirir.
- Tepsi sağ tık menüsü şu dört öğeyi içerir:
  1. **CAELUS'u Göster** — Gizlenmiş veya küçültülmüş ana pencereyi geri getirir ve odaklar.
  2. **Köprü Gece Penceresi** — Saf siyah/kırmızı ayrı Köprü Gece penceresini son hatırlanan monitörde açar veya odaklar.
  3. **İstasyon Durumu** — Ana pencereyi açıp yerel AIS istasyon ekranına geçer.
  4. **Çıkış** — Çalışan AIS istasyonunun bekleyen cümlelerini gönderip atomik sıra numarasını (`seq`) kaydeder, şifreli yerel deponun WAL günlüğünü diske aktarır ve uygulamayı tam olarak sonlandırır.
- Başsız veya sistem tepsisi bulunmayan Linux ortamlarında uygulama hata vermez; yalnızca pencere kipinde çalışmaya devam eder.

## 2. Tek Örnek (Single-Instance) Davranışı

- CAELUS masaüstü uygulaması aynı kullanıcı oturumunda yalnızca **tek bir süreç** olarak çalışır.
- Masaüstü kısayolundan veya Başlat menüsünden uygulamayı ikinci kez açtığınızda yeni bir örnek başlatılmaz; bunun yerine zaten çalışan ana pencere (sistem tepsisinde gizli olsa bile) görünür hale getirilir ve odaklanır.
- Bu kural aynı USB seri portuna (`COM` / `/dev/ttyUSB*`) veya aynı UDP portuna (`127.0.0.1:10110`) iki kez bağlanıp port çakışması yaşanmasını önler.

## 3. İsteğe Bağlı Otomatik Başlatma (Varsayılan: Kapalı)

- Oturum açılışında otomatik başlatma **varsayılan olarak kapalıdır** (`enabled: false`). CAELUS sizin açık onayınız olmadan Windows Kayıt Defteri'ne veya Linux `~/.config/autostart/` klasörüne giriş eklemez.
- İsterseniz uygulama içindeki masaüstü ayarından (`POST /api/v1/desktop/autostart`) açabilirsiniz. Seçiminiz hem işletim sistemine işlenir hem de cihazdaki şifreli yerel depoda (`desktop_autostart_v1`) saklanır.
- İstediğiniz an tek tıkla kapatabilir, işletim sistemi girişini silebilirsiniz.

## 4. Uyku, Hazırda Bekletme ve Ağ Kesintisi Sonrası Toparlanma

- Bilgisayar uyku veya hazırda bekletme durumundan döndüğünde sistem saati **30 saniyeden fazla** ileri atlamışsa ya da internet bağlantısı kesilip geri geldiğinde, uygulama yerel toparlanma ucunu (`POST /api/v1/desktop/station/recover`) çağırır.
- Çalışan bir AIS istasyonunun kaynağı (`UDP` veya `USB seri`) koptuysa veya uzun uyku sonrası soket askıda kaldıysa, istasyon aynı mühürlü Ed25519 kimliği ve atomik paket sıra numarası (`seq`) korunarak temiz şekilde yeniden başlatılır.
- İstasyon sağlıklı dinliyorsa ve saat atlaması yoksa çalışan bağlantıya dokunulmaz.
- **Kullanıcı kontrolü korunur:** Sizin elle durdurduğunuz bir istasyon uyku veya ağ dönüşünde kendiliğinden yeniden başlatılmaz.
