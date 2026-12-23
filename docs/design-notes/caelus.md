# CAELUS konuşan deniz

**Ekranın işi:** Kullanıcı CAELUS'a yazarak ya da konuşarak soru sorar, cevabı hem okur hem duyar.

**Neden:** Sahibinin sözü (23 Aralık 2026): "asistanı ana yap, unutma Caelus'un beyni o, aslında Caelus'un kendisi o". Bu yüzden ayrı bir yardımcı yoktur. Kâhin'de kullanılan konuşan deniz, CAELUS Çekirdek'in gövdesi ve sesidir; ana ekranda ilk sırada, Çekirdek sekmesinde en üstte durur. Kâhin liman sayfasındaki bir yeteneği olarak kalır.

**Veri:** Cevap `executeDualBrainCommand` üzerinden bugünkü beyinden gelir; kaynağı ve "Neden bu cevap?" bölümü altında durur. Dalga yüksekliği yalnızca açık bir rota varsa ve biliniyorsa denize yansır, yoksa hiçbir sayı yazılmaz.

**Ses:** Yalnızca cihazdaki ses kullanılır. iPhone ilk dokunuştan önce sesi sessizce atar, bu yüzden ses ilk dokunuşta hazırlanır (`src/voice/deviceVoice.ts`). Karşılama cümlesi kendiliğinden okunmaz, "Dinle" ile okunur. Mikrofon tarayıcının kendi konuşma tanımasıdır; tarayıcı sesi kendi hizmetine gönderebilir, bu düğmenin yanında yazar. iPhone ve Safari'de ses adı seçilmez: indirilen "geliştirilmiş" ses listede görünmediği için telefonun ayarındaki ses kullanılır.

**Hız:** Grafik çipi olmayan bir cihazda deniz hareket etmez, tek bir durgun resim olarak çizilir; yüklenirken yeri boş tutulur, sayfa zıplamaz.

**Yerleşim:** Geniş ekranda deniz solda, konuşma sağda. Telefonda deniz üstte, konuşma altta. Parlama ve çizilmiş dalga, sahibinin isteğiyle verilmiş bir istisnadır (bkz. `kahin.md`).

**Dosyalar:** `src/components/caelus/` (`CaelusSea`, `SeaCanvas`, `sea`, `seaSound`, `useSpeech`), `src/voice/listen.ts`.
