---
name: caelus-design-inspiration
description: Yeni bir CAELUS ekranı, bölümü ya da büyük görsel değişiklik tasarlanmadan önce ilham ve referans toplar, kısa bir tasarım notu çıkarır. Kullanıcı "yeni ekran", "yeniden tasarla", "ilham", "referans", "nasıl görünmeli" dediğinde kullan. Kodlamaya geçmeden önce çalışır; uygulama kuralları caelus-design-system becerisindedir.
---

# CAELUS Tasarım İlhamı ve Referans Notu

## Amaç
Kodlamadan önce ekranın neye benzeyeceğini gerçek referanslarla netleştirmek. Ekran görüntüsü, varlık ya da kod kopyalanmaz; yalnızca düzen, hiyerarşi ve bilgi yoğunluğu fikirleri alınır.

## Referans havuzu

Kullanıcının kendi seçtiği referanslar (önceliklidir):
- **Kurumsal okuma disiplini:** Bloomberg terminali (bilgi yoğunluğu), Stripe ve Linear (sadelik, boşluk, tipografi), İsviçre bankacılığı raporları (ölçülü renk).
- **Operasyon yüzeyi:** Palantir, Anduril, SpaceX, NATO DIANA sunum dili (net çizgi, keskin geometri, sıfır süs).
- **Rota fizibilitesi bölümü:** Dribbble'daki PASSAGE denizcilik paneli. Yalnızca yeni rota fizibilite bölümü için; ana uygulamanın düzeni bu yüzden değişmez.
- **Kartografya:** `design_tokens.json` içindeki "Swiss Cartography & Frosted Paper" yönü.

Denizcilik sunum standartları (bilgi ve renk kararları için resmi kaynak):
- **IHO S-52:** ECDIS deniz haritası renk ve sembol sunumu (gündüz / alacakaranlık / gece paletleri `src/theme/ecdisPalettes.ts` ile bağlantılı).
- **IEC 62288:** Gemi seyir ekranlarında bilgi sunumu (renk, simge, uyarı hiyerarşisi).
- **IMO ECDIS performans standartları:** Uyarı ve alarm sunumu.

Bir standarttan kural alıyorsan belgeyi ya da resmi özetini gerçekten aç ve hangi maddeye dayandığını nota yaz. Hatırladığın bir maddeyi kaynak diye yazma.

## Süreç

1. **Ekranın işi:** Kullanıcı bu ekranda hangi kararı veriyor? Tek cümle.
2. **Veri envanteri:** Ekranda hangi gerçek veriler var, her birinin kaynağı ve güncellenme sıklığı ne? (Uydurma veri yok, bkz. `caelus-real-data-audit`.)
3. **Referans seçimi:** Havuzdan en fazla 3 referans seç; her biri için "neyini alıyoruz" tek satır (ör. "Linear: liste satırlarında sabit yükseklik ve sessiz ayırıcı").
4. **Yerleşim taslağı:** Metinle ya da basit ASCII kutularla: alt kartlar, ana sayı, kanıt çekmecesi, harita alanı. Üst menü yok.
5. **Token eşlemesi:** Her renk ve ölçü `design_tokens.json` / `tokens.css` içindeki bir değere bağlanır. Yeni değer gerekiyorsa gerekçesiyle öner, kendin ekleme.
6. **Riskler:** Iris Xe grafik bütçesi, çeviri uzunluğu (Türkçe, İngilizce, Yunanca, Fransızca metin taşması), çevrimdışı durum.

## Çıktı

`docs/design-notes/<ekran-adı>.md` dosyasına kısa bir not (en fazla bir sayfa): ekranın işi, veri envanteri, seçilen referanslar, yerleşim taslağı, token eşlemesi, riskler. Kullanıcıya özetini sade Türkçe göster ve onay al; sonra `caelus-design-system` kurallarıyla kodla.

## Yapma
- Başka bir ürünün logosunu, ikonunu, ekran görüntüsünü ya da kodunu projeye koyma.
- Lisansı belirsiz font, ikon ya da fotoğraf ekleme.
- İlham diye neon, cam efekti ya da bilimkurgu süs getirme.
