# Kâhin

Sahibinin isteği (23 Aralık 2026): "arayüzünü çok şık yap, canlı insan gibi olsun."

- **Tek iş:** Gemi sahibine "bu planı ne bozar?" sorusunun cevabını konuşarak vermek.
- **Karakter:** Gravür çizgileriyle çizilmiş canlı bir yüz. Sakin deniz çizgilerinden yükselir; nefes alır, göz kırpar, imlece ve doldurulan alana bakar, söylediği harfe göre dudağı oynar. Kötü haberde kaşı çatılır.
- **Yüz kimin:** Hiç kimsenin. Google MediaPipe'ın genel yüz ölçüsü (`face.json`, Apache-2.0); gerçek bir kişiye ait değildir.
- **Konuşma:** Tek seferde tek soru. Her cevaptan sonra ne değiştiğini söyler. "Bilmiyorum" geçerli bir cevaptır. Bütün cümleler hesaplanan sayılardan kurulur (`words.ts`).
- **Ses:** Yalnızca cihazın kendi sesi varsa düğme çıkar. Metni sunucuya gönderen sesler kullanılmaz.
- **Veri:** Varış ve dalga canlı tahminden, belgeler kullanıcının listesinden, gerisi kullanıcıdan.
- **Renk:** "Yaşayan deniz" renkleri (`--sea-*`); altın renk yalnız cevap düğmesinde.
- **Riskler:** Yüz kare başına yaklaşık 4 ms çizim ister, saniyede en çok 30 kare çizilir ve ekranda değilken durur. "Hareketi azalt" ayarında kıpırdamaz. Ekran okuyucu cümlenin tamamını okur.
