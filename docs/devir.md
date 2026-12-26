# Limit devri: Claude'dan Gemini'ye

Claude'un kullanım limiti dolmaya yaklaşınca yarım iş, devir notuyla birlikte Gemini'ye geçer. Kod `scripts/devir/` altındadır, bağımlılığı yoktur (Node 20 veya üstü ve git yeter).

## Nasıl çalışır

1. Claude bir işe başlarken onu ortak kayda yazar ve alır. Kayıtta ne yapıldığı, ne kaldığı ve kabul ölçütleri durur. Not eksikse iş alınamaz; böylece limit aniden bitse de devredilecek bir not hep vardır.
2. Limit eşiği (%85) geçilince Claude yeni iş almaz, elindekini gönderip bırakır. Limit aniden dolarsa kanca işi son notuyla bırakır.
3. Bilgisayarındaki devir modülü, bırakılan işi Gemini'ye kendi klasöründe (`.worktrees/devir-<iş>`) yaptırır, `gemini/<iş>` dalına gönderir ve taslak PR açar.
4. Claude geri dönünce önce bu PR'ları inceler. Bir işi yeniden yapmaz.

Kayıt, depodaki `caelus-devir` dalında tek bir JSON dosyasıdır (`devir/durum.json`). Bu dalı silme ve birleştirme. GitHub denetimlerini tetiklemez, ama Cloudflare ana dal dışındaki her gönderimi derlemeyi dener ve bu dalda derlenecek bir şey olmadığı için başarısız olur; canlı siteyi etkilemez. Bunu kapatmak için aşağıdaki 4. adıma bak. Yazma, "okuduğumdan beri değiştiyse reddet" kuralıyla yapılır; aynı işi aynı anda iki kişi alamaz. **Depo herkese açık olduğu sürece bu kayıt da herkese açıktır.** Anahtar, parola ve e-posta içeren not yazılamaz.

`docs/roadmap/handoff-carbon.md` ve `handoff-neon.md` yol haritası defterleri olarak aynen kalır. Kayıttaki `defter` alanı ilgili satırı gösterir.

## Limit nereden okunuyor

| Yer | Görülen | Kaynak |
|---|---|---|
| Claude Code, terminal | 5 saatlik ve haftalık yüzde, sıfırlanma saati | Durum satırına gelen `rate_limits` ([belge](https://code.claude.com/docs/en/statusline)); yalnız Pro, Max ve Ultra aboneliğinde, ilk yanıttan sonra |
| Claude Code, VS Code paneli veya masaüstü uygulaması | Yüzde yok; yalnız limit dolduğu an | `StopFailure` kancası, `rate_limit` ([belge](https://code.claude.com/docs/en/hooks)) |
| Bulut görevleri | Yüzde yok; yalnız durum | `get_session` yanıtındaki `rate_limit_info.status` (belgelenmemiş, 26 Aralık 2026'da görüldü) |
| Bedrock ile Claude Code | Yok | Abonelik limiti uygulanmaz |

## Ne otomatik, ne değil

- **Bilgisayarındaki Claude Code:** uyarı, bırakma ve (açarsan) Gemini'nin başlaması otomatiktir.
- **Bulut görevi:** Gemini'yi başlatamaz, bilgisayarına erişimi yoktur. İşi kayda bırakır; bilgisayarın açıksa zamanlanmış görev 15 dakika içinde görür. Bulut görevi hiçbir şey yazamadan kesilirse işi, son hareketinden 3 saat sonra serbest kalır.
- **Bilgisayar kapalıysa** iş bekler, kaybolmaz.

## Gemini neyi yapabilir

- Yalnız kendi klasöründeki dosyaları düzenler. Komut, ağ ve MCP kapalıdır. Ortamdaki anahtarlar ona geçirilmez, ücretli Google kredisi kullanımı kapalıdır.
- `.github`, `.claude`, `.agents`, `AGENTS.md`, `CLAUDE.md`, paket ve derleme ayarları, `deploy`, `db`, `verification` ve `scripts/devir` altına dokunursa ya da test silerse değişikliğin tamamı durdurulur ve iş `engelli` olur.
- Birleştirmez, ana dala göndermez. Testler GitHub denetimlerinde koşar; bilgisayarda yalnız tip denetimi yapılır.
- Bir işi en çok üç kez dener.
- Görsel onay, yeni kaynak, lisans ya da kural metni gerektiren işler `--gemini-kapali` ile eklenir.

## Bilgisayara kurulum (Windows, PowerShell)

1. Antigravity CLI yoksa [Google'ın kurulum sayfasından](https://antigravity.google/docs/cli/install) kur, sonra bir kez giriş yap:

   ```powershell
   agy login
   ```

2. Modülü al ve kur:

   ```powershell
   cd C:\Users\Lenovo\Desktop\CAELUS-main
   git fetch origin main
   git worktree add --detach .worktrees\devir-kurulum origin/main
   node .worktrees\devir-kurulum\scripts\devir\devir.mjs tatbikat
   node .worktrees\devir-kurulum\scripts\devir\devir.mjs kur --otomatik --izle
   git worktree remove .worktrees\devir-kurulum
   ```

   `--otomatik` limit dolduğu anda Gemini'yi başlatır. `--izle` bulut görevleri için 15 dakikada bir bakan Windows görevini kurar. İkisi de isteğe bağlıdır; yalnız `kur` yazarsan devir notu bırakılır, Gemini'yi sen başlatırsın.

3. Claude Code'u kapatıp aynı klasörde yeniden aç, bir mesaj gönder ve denetle:

   ```powershell
   node .git\caelus-devir\program\devir.mjs kontrol
   ```

`kur`, `.claude/settings.local.json` dosyasına üç kanca ve durum satırı ekler; kendi ayarlarını korur, eski hâlini `.git/caelus-devir/settings.local.yedek.json` olarak saklar. Program `.git/caelus-devir/program/` altına kopyalanır, bu yüzden dal değiştirmen onu bozmaz. Güncellemek için 2. adımı yinele. Geri almak için `devir.mjs kaldir`.

4. İsteğe bağlı: Cloudflare panelinde `caelus` Worker'ında **Settings > Build > Build watch paths** altındaki hariç tutulanlara `devir/*` ekle. Böylece devir kaydı boşuna derleme başlatmaz ([belge](https://developers.cloudflare.com/workers/ci-cd/builds/build-watch-paths/)).

Taslak PR'ın kendiliğinden açılması için GitHub CLI (`gh`) girişi gerekir. Yoksa dal yine gönderilir, PR'ı Claude dönünce ya da sen açarsın.

## Günlük komutlar

```powershell
node .git\caelus-devir\program\devir.mjs durum          # kim hangi işte
node .git\caelus-devir\program\devir.mjs gemini         # bekleyen işi şimdi Gemini'ye yaptır
node .git\caelus-devir\program\devir.mjs istem <iş>     # Antigravity'ye elle yapıştırılacak metin
```
