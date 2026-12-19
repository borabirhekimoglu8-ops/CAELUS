# Dış kaynaklı Claude becerilerini alma kuralları

Bu kurallar `.claude/skills/` altına üçüncü taraf beceri eklerken ve haftalık taramada geçerlidir. Her ekleme ya da güncelleme tek bir PR ile gelir; doğrudan `main`'e yazılmaz.

## Nereye bakılır
- Anthropic'in resmi beceri deposu ve Claude Code eklenti dizini.
- Halihazırda kullanılan kaynakların yeni sürümleri (`vendored-skills.lock.json` içindeki depolar).
- Tanınmış, kimliği açık geliştiricilerin herkese açık GitHub depoları.
- Sosyal medya listeleri yalnızca aday bulmak içindir; karar her zaman adayın kendi deposu okunarak verilir.

## Kabul şartları (hepsi gerekli)
1. **Lisans:** MIT, Apache-2.0 ya da CC BY-SA 4.0 (yalnızca değiştirilmeden kopyalanan metin becerileri için, 2026-12-19'da kullanıcı onayıyla eklendi). Kaynak lisans dosyası beceri klasörüne konur. Lisanssız ya da "source-available" depolar alınmaz.
2. **Köken:** Kullanıcı kuralı gereği Çin menşeli ürün ve modeller alınmaz. Köken belirsizse alınmaz, kullanıcıya sorulur.
3. **Yalnız metin:** Beceri Markdown talimatı ve isteğe bağlı şablonlardan oluşur. Kurulumda çalışan betik, hook, `.mcp.json`, ayar dosyası, ikili dosya, uzaktan kod indiren komut (`curl | sh`, `npx -y`, `pip install` vb.) veya güncelleme denetimi içermez.
4. **Veri dışarı çıkmaz:** Telemetri, analiz, dış API çağrısı ya da CDN yüklemesi yok (CAELUS çevrimdışı kuralı).
5. **Güvenliği gevşetmez:** İzin istemlerini atlatan, "sormadan yap" diyen, test eşiklerini düşüren ya da işlev silmeyi öneren talimat yok. AGENTS.md ile çelişen beceri alınmaz.
6. **Gerçek ihtiyaç:** CAELUS'un işine yarar (Rust/TS geliştirme, doğrulama, güvenlik, MCP, Tauri, Workers, arayüz kalitesi) ve mevcut bir beceriyle örtüşmez. Pazarlama, kariyer, sosyal medya ve kişisel yanıt üslubu becerileri alınmaz.

## Ekleme adımları
1. Kaynağı belirli bir commit'te klonla, beceri klasörünü değiştirmeden `.claude/skills/<ad>/` altına kopyala, kaynağın `LICENSE` dosyasını yanına koy.
2. `vendored-skills.lock.json` içine kaynak, commit, lisans, yazar ve amaç satırını ekle; `node scripts/vendored-skills-lock.mjs` çalıştır.
3. `CLAUDE.md` listesini güncelle.
4. `npx vitest run tests/functions/vendored-skills.test.ts tests/functions/claude-tooling-security.test.ts` geçmeli.
5. PR açıklamasında seçilen ve reddedilen adayları birer satır gerekçeyle yaz.

## Güncelleme ve çıkarma
- Kaynak depoda yeni commit varsa farkı oku; yukarıdaki şartların hepsi hâlâ sağlanıyorsa aynı adımlarla güncelle.
- Şartlardan birini artık sağlamayan beceri PR ile çıkarılır ve nedeni yazılır.
