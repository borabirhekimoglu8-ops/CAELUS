# Kâhin

Sahibinin istekleri (23 Aralık 2026): "arayüzünü çok şık yap, canlı insan gibi olsun", ardından "yüze gerek yok, okyanus ve hologram konuşuyormuş gibi olsun, görselliği daha da arşa çıkar, sesli de olsun".

- **Tek iş:** Gemi sahibine "bu planı ne bozar?" sorusunun cevabını konuşarak vermek.
- **Karakter:** Hologram gibi duran yuvarlak bir deniz parçası. Konuşan, denizin kendisidir: her harf ortadaki suyu iter, halkalar dalga denklemine göre dışarı yayılır, her ünlü suda kendi şeklini kurar. Çizgiler deniz haritasındaki eş yükselti çizgileridir.
- **Veri:** Dalganın boyu varıştaki dalga tahmininden gelir. Altın çizgi geminin su çekimi, dip ise girilen derinliktir; bilinmeyen dip çizilmez, su karanlığa karışır. Bir kural bozulunca deniz mercan rengine döner.
- **Konuşma:** Tek seferde tek soru. Her cevaptan sonra ne değiştiğini söyler. "Bilmiyorum" geçerli bir cevaptır. Bütün cümleler hesaplanan sayılardan kurulur (`words.ts`).
- **Ses:** İlk açılışta açıktır, tek dokunuşla kapanır ve tercih hatırlanır. Konuşan, cihazın kendi sesidir; metni sunucuya gönderen sesler kullanılmaz. Cihazın sesi yoksa, kayıt kullanılmadan üretilen bir deniz sesi harflerle birlikte fısıldar (`seaSound.ts`). Cihazın sesi varsa deniz susar: altına karışınca ses cızırtılı ve çift duyuluyordu.
- **Kural dışı kalan yer:** Tasarım kuralları ışımayı ve çizilmiş dalgayı yasaklar. Hologramı sahibi istedi; ışıma yalnız bu alandadır ve dalga gerçek tahmine bağlıdır.
- **Riskler:** Ekranda değilken çizim durur, yavaş cihazda çözünürlük düşer. "Hareketi azalt" ayarında tek kare çizilir. WebGL 2 yoksa yazı ve ses çalışmaya devam eder. Ekran okuyucu cümlenin tamamını okur.
