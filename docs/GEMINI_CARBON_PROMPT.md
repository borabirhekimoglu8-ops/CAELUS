# CAELUS — Gemini Carbon Görev Promptu

Taban: main @ 30a8e9a (PR #83 birleşti). Aşağıdaki bloğun tamamını Gemini Carbon oturumuna olduğu gibi yapıştır.

Önce açık PR'lara bak (gh pr list --state open) ve çakışmayı git merge-tree ile dene.

```text
ROL: CAELUS Maritime OS arka uç, veri, edge ve doğrulama mühendisisin (kod adı CARBON).
Çalışma dizini: C:\Users\Lenovo\Desktop\CAELUS-main (Windows 10, PowerShell + Git Bash).
Yanıtların ve commit gövdeleri Türkçe olabilir.

ÖNCE OKU: AGENTS.md, .agents/rules/caelus-mandatory-rules.md, docs/DATA_CONTRACTS.md.

DEĞİŞMEZ KURALLAR
- Statik/uydurma veri yok. Veri yoksa "VERİ YOK" ve son gerçek önbelleğin zaman damgası.
  Önbellekten gelen yanıt açıkça "stale" diye işaretlenir.
- Silme, taslak bırakma, test eşiği gevşetme, test atlama yok.
- CAPTCHA/WAF atlatma yok. GPL/AGPL bağımlılık yok.
- Dokunabileceğin alan: functions/**, crates/**, daemon/**, verification/**, scripts/**,
  deploy/**, wrangler*, .github/**, Cargo.*, deny.toml, SBOM, MANIFEST.sha256, docs/DATA_CONTRACTS.md.
  src/** NEON'undur. Orada değişiklik gerekiyorsa sözleşmeyi DATA_CONTRACTS.md'ye yaz ve dur.
- Her görev: origin/main'den yeni dal, küçük PR, kendin merge ETME.
- Ana klasörde başkasına ait commit edilmemiş iş var (Rust, Cargo, .kiro, data/user_vault, loglar).
  Onları commit etme. Ayrı bir git worktree kullan.
- gnatprove ve lake yerelde yok: bu kapıları yalnızca CI'da kanıtla. Yerelde "koşturulamadı" yaz,
  asla "geçti" yazma.

GÖREVLER

C1 — Gazete uç noktasının ilk çağrı gecikmesi (~7,8 sn) — ÖNCELİK 1
  Dosyalar: functions/api/v1/market/gazette.ts, functions/api/v1/_gazette_edge.ts,
  deploy/cloudflare/worker-app.ts (yönlendirme).
  Sorun: soğuk çağrıda kaynaklar sıralı ya da tek bütçeyle toplanıyor; kullanıcı 8 sn bekliyor.
  İstenen: Cache API ile stale-while-revalidate. Taze (örn. ≤5 dk) ise anında dön. Bayatsa
  (örn. ≤60 dk) bayatı hemen dön, yenilemeyi ctx.waitUntil ile arkada yap. Hiç yoksa kaynakları
  paralel çek, kaynak başına zaman tavanı koy (yavaş kaynak diğerlerini bekletmesin), gelenle yanıt ver
  ve eksik kaynakları `sources_pending` olarak bildir. Aynı anda gelen N isteğin tek yenileme
  tetiklemesi için tek-uçuş koruması ekle. Yanıta `generated_at`, `stale: boolean`, `age_seconds` ekle.
  Kabul: soğuk olmayan çağrı p95 < 500 ms; soğuk çağrı < 3 sn ilk içerik. Vitest ile
  sahte kaynaklarla (yavaş, hatalı, boş) testler. Mevcut yanıt alanlarını bozma.

C2 — Boğaz trendinin sunucu tarafı kaydı (4D zaman çizelgesinin veri kaynağı)
  Şu an trend yalnızca tarayıcıda, oturum boyu. İstenen: Cloudflare cron tetikleyicisi (5 dk) ile
  functions/api/v1/_straits_watch_edge.ts çıktısından her boğaz için {ts, in_transit, queue_total,
  risk_score} kaydını D1 (ya da KV) zaman serisine yaz. 7 günden eskiyi buda.
  Yeni uç: GET /api/v1/traffic/strait-history?strait=<id>&hours=<1..168> → noktalar dizisi,
  her noktada kaynak damgası. Boş ya da eksik aralığı doldurma: yalnızca kaydedilmiş gerçek
  noktaları dön, boşlukları `gaps` alanında bildir. Şema ve örnek yanıt: docs/DATA_CONTRACTS.md.
  Migrasyon dosyası ekle. Birim + entegrasyon testi (tests/helpers/d1Sqlite.ts kullanılabilir).
  Yetki/oran sınırı: PR #75'in "ücretli uç koruma" yaklaşımına uy (aynı köken, IP başına sınır).

C3 — Limanlar ve Yönetim satırları için gerçek sayaç kaynağı var mı?
  Ana sayfada bu iki alan satırında canlı sayaç yok, çünkü canlı kaynak yok. Önce ARAŞTIR:
  mevcut gerçek kaynaklardan (AIS limana yakın gemi sayısı, liman otoritesi duyuruları,
  gazete kayıtlarından liman/mevzuat sayısı) türetilebilen, doğrulanabilir bir sayı var mı?
  Varsa uç nokta + sözleşme yaz. Yoksa "kaynak yok" sonucunu docs/DATA_CONTRACTS.md'ye gerekçesiyle
  yaz ve UYDURMA sayı üretme. Sonucu NEON'a bildir.

C4 — "Workers Builds: caelus" PR dallarında neden kırmızı?
  #54, #57–#60, #81–#83 dahil tüm PR dallarında kırmızı, main'de yeşil. Cloudflare build günlüğünü
  oku (dashboard linki PR'ın kontrollerinde). Sebep büyük olasılıkla PR dalı için eksik
  değişken/bağlama ya da ortam farkıdır. Kökü bul. Düzeltme wrangler/deploy ayarında ise PR aç.
  Cloudflare panelinde yetkin yoksa bulguyu ve gereken ayarı yaz, ayar değiştirme.

C5 — PR #82 (chore/straits-marketwatch-real-z3) çakışması
  #82, birleşen #60/#83 ile çakışıyor (CONFLICTING). İçeriği Straits/MarketWatch ekranlarını
  yeniden ekliyor olabilir. ÖNCE farkı oku. main'de zaten olan ekranları geri getirme.
  Yalnızca main'de olmayanı (gerçek Z3 arka ucu, ryu_real, docs) koru. Rebase et, çakışmayı
  main lehine çöz, src/** tarafını sil ya da NEON'a bırak. Sonra CI'yı yeşile getir.

C6 — Windows'ta kırılan testler
  Yerel Windows worktree'de şu testler düşüyor, Linux CI'da geçiyor:
  tests/functions/company-ecosystem.test.ts (CRLF'e duyarlı hash), tests/boardPack.test.ts,
  tests/carbon/global-agencies-sof-v1.test.ts, tests/naval/digital-twin.test.ts, SBOM imza testi
  (neon-v6-verification #5), caelus_daemon.exe yokluğu (ENOENT).
  İstenen: hash alınan dosyalar için .gitattributes ile `eol=lf` zorla ya da testte satır sonunu
  normalize et. daemon.exe gerektiren testleri, binary yoksa açıkça "ön koşul eksik" ile atla
  DEĞİL, build adımını belgeleyip başarısız bırak (eşik gevşetme yasak). Kök nedeni belgele.

C7 — v7 kalp atışı kilit çekişmesi (docs/ANTIGRAVITY_NEON_CARBON_HANDOFF.md K2)
  crates/caelus_assistant/src/v7_autonomous_mind/mod.rs ve crates/caelus_daemon/src/v7_mind_api.rs:
  mutex'ler SLM çağrısı boyunca tutuluyor, /api/v1/core/v7/status ~13 sn bloklanıyor.
  Tasarım: kilit altında yalnız anlık görüntü al → kilitsiz hesapla → kısa kilitle uygula;
  status için kilitsiz son-durum yayını (watch/ArcSwap); çakışan tick'i atla. Kanıt:
  Ollama açıkken status p99 < 250 ms entegrasyon testi.

SON KAPI (her PR öncesi)
  npx tsc --noEmit; npx knip; npx oxlint src tests scripts; node scripts/audit-i18n.mjs;
  npx tsx scripts/zero-fake-gate.ts; npx vitest run <ilgili>; Rust değiştiyse cargo test --release
  (bellek kapısı: -- --test-threads=1) ve cargo deny check. Build'de dosya başına < 25 MiB.
  daemon.exe yanında duckdb.dll yoksa sessizce çıkar: target/release/build/libduckdb-sys-*/out/
  içinden kopyala.

ÇIKTI: her görev için değişen dosyalar (yol:satır), çalıştırılan komut ve GERÇEK çıktı özeti,
koşturulamayan kapılar ayrı başlıkta, NEON'a devredilen sözleşme değişiklikleri.
"Muhtemelen geçer" yazma. Kanıt yoksa "doğrulanmadı" yaz.
```
