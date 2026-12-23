# Liman, Acente ve Otoriteler sayfası

Onaylı "yaşayan deniz" tasarımının (22 Aralık 2026) liman sayfasına uygulanışı.

- **Tek iş:** Seçilen limanın önünde şu an ne olduğunu ve oraya girmek için ne gerektiğini söylemek.
- **Karakter:** Sayfanın üstü limanın kendi denizi. Ekranı kaplayan harita, üstünde gerçek AIS gemileri ve verinin yazdığı tek cümle.
- **İlk bakış:** Cümle ("4 gemi yürüyor, 21 gemi duruyor."), altında büyük ince sayılar, altında kaynak satırı.
- **Kutu yok:** Bölümler ince bir çizgiyle ayrılır. Eylemler altı çizili yazıdır; altın renk yalnız karar düğmesinde (acente talebi) kullanılır.
- **Liman seçilmemişse:** Dünya haritasında bütün limanlar; noktaya dokunmak ya da ada göre aramak limanı açar. Varsayılan ülke ya da liman yoktur.
- **Bilinmeyen:** Cevap vermeyen kaynak "bilinmiyor" ya da "—" yazar. Sıfır yalnızca kaynak sıfır dediğinde yazılır.
- **Telefon:** Harita üstte, cümle ve sayılar altında; ayrıntı bölümleri kapalı başlar, bir dokunuşla açılır.
- **Renkler:** `src/styles/sea-palette.css` (`--sea-*`): gündüz, alacakaranlık, gece ve köprü. Eski bileşenler aynı renkleri `--caelus-*` eşlemesiyle alır.
- **Acenteler (23 Aralık 2026):** Bölümün ilk cümlesi kimin çalıştığını söyler ("294 gemiye 35 acente bakıyor"). Önce limanın kendi listesinde gemisi olanlar gelir, sonra çevredeki bütün ofisler; büyüklük sıralama ölçütü değildir. Her satır gemileri, çalıştığı firmaları, ofisin uzaklığını, telefonu ve kaydın tarihini verir. "Haritada göster" acentenin ofisini ve o an limanda olan gemilerini birlikte gösterir. Şirket sicili ayrı başlıktadır, çünkü sicilde olmak limanda çalışmak demek değildir.
- **Kıyı tesisleri (23 Aralık 2026):** Limanın 16 deniz mili çevresindeki adı bilinen her iskele, marina, tersane, terminal ve rıhtım listelenir; her satırda en yakın gemi acentesi ve telefonu vardır. Arama kutusu dünyadaki bütün tesisleri de bulur. Haritada adsız bir iskeleye dokunmak da en yakın acenteleri açar. Sayfa, yakınlığın "tesisin kendi acentesi" demek olmadığını yazar.
- **Harita yakından:** Gerçek kıyı çizgisi, deniz derinliği, iskeleler, mendirekler ve binalar; ışık güneşin o limandaki yerinden gelir. Köprü ışığında uydu görüntüsü kapanır.
- **Yaşayan deniz:** Suyun üstündeki dalga çizgileri o anki dalganın yönünde ve periyoduyla yürür; dalga yüksekse daha parlaktır. Dalga bilinmiyorsa su durur. Hareketi azalt ayarı açıksa ya da harita ekranda değilse çizim durur.
- **Seçilen tesis:** Altın bir nokta, en yakın acentelerine uzanan ince eğri çizgiler ve yanında kart.
