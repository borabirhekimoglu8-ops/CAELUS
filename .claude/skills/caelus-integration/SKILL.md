---
name: caelus-integration
description: CAELUS'a yeni bir canlı veri kaynağı, resmi API, RSS/XML akışı, AIS sağlayıcısı ya da dış servis entegre ederken veya mevcut bir akışı değiştirirken kullan. Kullanıcı "şu kaynağı bağla", "yeni veri ekle", "API entegrasyonu" dediğinde çalışır.
---

# CAELUS Entegrasyon Kuralları

## Ne zaman kullanıcıya sorulur
Şunlardan önce **dur ve kullanıcıya sor**:
- Yeni bir npm paketi ya da Rust crate'i eklemek
- API anahtarı, hesap ya da ücretli plan gerektiren bir servise bağlanmak
- Kullanım şartları ya da lisansı belirsiz bir kaynağı eklemek
API anahtarı ya da parola isteme, koda yazma, depoya koyma. Anahtarlar yalnızca ortam değişkeninden okunur ve `.gitignore` kapsamındaki yerel dosyada durur.

## Mimari yeri
- Canlı veri çekme yalnızca alım ve eşitleme katmanında olur: `crates/caelus_ingest`, `crates/caelus_daemon` (yerel sunucu `127.0.0.1:8787`), `src/services/liveMaritimeFeeds.ts`.
- Deterministik çekirdek (bkz. `caelus-deterministic-core`) ağa hiç dokunmaz; yalnızca doğrulanmış, imzalı, zaman damgalı kaydı okur.
- Arayüz dış kaynağa doğrudan istek atmaz; yerel sunucunun uçlarını kullanır.

## Her kayıt için zorunlu alanlar
`source_url`, `fetched_at` (UTC), `sha256` (ham yanıtın özeti), `license` (kaynak lisansı ya da kullanım şartı adı). Bu alanlardan biri eksikse kayıt arayüze çıkmaz.

## Yeni kaynak ekleme adımları
1. **Kaynağı doğrula:** Resmi kurum ya da sağlayıcının kendi sitesi mi? Belgelenmiş bir API ya da akış mı? Kazıma (scraping) son çaredir ve `robots.txt` ile kullanım şartlarına uyulur. CAPTCHA, Cloudflare ya da WAF asla atlatılmaz.
2. **Lisansı kontrol et:** Ticari kullanıma izin veriyor mu, atıf istiyor mu? Örneğin OpenSanctions verisi ticari kullanım için ayrı lisans istiyor. Belirsizse kullanıcıya sor.
3. **İstek disiplini:** Zaman aşımı, yeniden deneme sınırı (üstel bekleme), oran sınırı, `User-Agent` olarak genel bir uygulama adı (kişisel e-posta ya da isim yok).
4. **Önbellek:** Yanıt SHA-256 ile mühürlenip yerel önbelleğe yazılır; aynı girdi yeniden çekilmez. İnternet yokken son kayıt "ÇEVRİMDIŞI ÖNBELLEK (Son Canlı: <tarih>)" etiketiyle sunulur, değer uydurulmaz.
5. **Şema:** Gelen veri sıkı şemayla doğrulanır (`schemas/`); uymayan kayıt reddedilir ve günlüğe yazılır, sessizce düzeltilmez.
6. **Durum ucu:** Kaynak `/api/v1/feeds/status` ucunda adı, son başarılı çekim zamanı ve hata sayısıyla görünür.
7. **Test:** Gerçek bir yanıtın kaydı `tests/fixtures` altına konur (kişisel veri temizlenmiş); ayrıştırıcı bu kayıtla test edilir. Testler internete çıkmaz.
8. **Kapsam:** Kaynak tek bir bölgeyi kapsıyorsa diğer kıtalar için eşdeğer kaynakları da listele; CAELUS küreseldir.

## Projede zaten kullanılan kaynaklar (koddan)
Fintraffic Digitraffic Marine, Open-Meteo (deniz ve hava), NOAA NDBC, USGS deprem, NASA EONET, CelesTrak, OpenSky, Wikidata, Wikimedia Commons, OpenSanctions, IMO ve GISIS, EUR-Lex, eCFR, UK legislation, mevzuat.gov.tr, Resmî Gazete, Kıyı Emniyeti, Tokyo MOU ve çeşitli ülke denizcilik idareleri. Yeni kaynak eklemeden önce bunlardan biri zaten işi görüyor mu bak.

## Bittiğinde
`caelus-offline-audit` ve `caelus-build-test-gate` becerilerini çalıştır. Kullanıcıya sade Türkçe özet ver: kaynak, lisans, güncellenme sıklığı, çevrimdışı davranış.
