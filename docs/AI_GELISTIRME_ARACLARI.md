# CAELUS — Yapay Zekâ Geliştirme Araçları Değerlendirmesi

Tarih: 2026-12-14. Dört paylaşılan listedeki 87 farklı depo (TokenEconomizer dahil), CAELUS'un gerçek koduna göre tarandı
(React 19 + Vite, MapLibre GL v5 + three.js, Rust/WASM çekirdek, Cloudflare Workers).
Yıldız, lisans ve son güncelleme bilgisi GitHub'dan 2026-12-14'te okundu.

Ölçütler: depoda aynı işi gören kod var mı, giriş paketi 250 KB gzip sınırı (CI), `knip` kullanılmayan
bağımlılık kontrolü, lisans (GPL/LGPL/AGPL yasak, `scripts/generate-sbom.mjs`), bakım durumu.

## 1. Bu PR ile depoya girenler

| Ne | Nereye | Neden |
|---|---|---|
| Claude Code Action (`anthropics/claude-code-action`, MIT) | `.github/workflows/claude.yml` | PR ve issue'larda `@claude` yazınca inceleme veya düzeltme yapar. Yalnızca depo sahibi tetikleyebilir. |
| Playwright MCP (`microsoft/playwright-mcp`, Apache-2.0) | `.mcp.json` | Claude Code yerel arayüzü (`localhost:5173`) kendisi açıp bakabilir; görsel kanıt kapısına yardımcı olur. |
| CAELUS proje skill'leri (kendi yazdıklarımız) | `.claude/skills/` (10 skill) ve `CLAUDE.md` | Claude Code ve `@claude` iş akışı CAELUS kurallarını (`AGENTS.md`), derleme/test kapısını, sahte veri ve çevrimdışı denetimlerini, tasarım sistemini ve Gemini alt ajanını otomatik kullanır. |

Uygulamanın kendisine (package.json) **yeni bağımlılık eklenmedi**. Gerekçeler aşağıda.

## 2. Bilgisayarına kurulacaklar (depoya girmez)

Bunlar kendi Claude Code ortamın içindir. Anahtar veya oturum açma adımı senindir; depoya sır konmaz.

### Codex plugin (`openai/codex-plugin-cc`, Apache-2.0)
ChatGPT hesabı (ücretsiz dahil) veya OpenAI API anahtarı gerekir. Node 18.18+.
```
/plugin marketplace add openai/codex-plugin-cc
/plugin install codex@openai-codex
/reload-plugins
/codex:setup
```
Kullanım: `/codex:review --base main` (dalı Codex'e okutur), `/codex:adversarial-review`.

### Codex Security (`openai/codex-security`, Apache-2.0)
OpenAI hesabı gerekir. Node 22.13+ (22.x) veya 24/26, Python 3.10+. Tarama OpenAI modelleriyle çalışır, yani kod OpenAI'a gider.
```
npx @openai/codex-security scan .
```
İlk seferde `npx @openai/codex-security login`. Bulgular yalnızca rapordur, kodu kendisi değiştirmez.
GitHub Actions'ta zamanlanmış tarama da mümkün (`CODEX_SECURITY_API_KEY` sırrı gerekir); bu PR'a eklenmedi.

### Tanıtım videosu: HyperFrames (`heygen-com/hyperframes`, Apache-2.0)
HTML, CSS ve JS'i MP4'e çevirir; CAELUS'un kendi ekranlarını ve renklerini doğrudan kullanabilir.
Yerelde (headless Chrome + FFmpeg) render eder; açık kaynak CLI için hesap gerekmez, bulut render isteğe bağlı.
Node 22.19+ ve FFmpeg gerekir. Ana uygulamanın dışında ayrı bir klasörde:
```
claude plugin marketplace add heygen-com/hyperframes
claude plugin install hyperframes@hyperframes
npx hyperframes init caelus-tanitim
```
Alternatif: Remotion (`remotion-dev/remotion` + `remotion-dev/skills`). React bileşenleriyle çalışır ama kendi
lisansı var (bireyler ve en fazla 3 çalışanlı şirketler için ücretsiz) ve skills deposunda lisans dosyası yok;
bu yüzden ikisinden birini seçmek yeterli, HyperFrames öneriliyor.

### Arayüz incelemesi: Impeccable (`pbakaus/impeccable`, Apache-2.0)
Ajan için tasarım sözlüğü: `critique` (puanlı kullanılabilirlik incelemesi), `audit` (teknik kalite raporu),
`distill` ve `quieter` (sadeleştirme). Sade ve kurumsal görünüm hedefiyle örtüşüyor. Detektörü API anahtarı istemez;
telemetriyi `npx impeccable telemetry off` ile kapatabilirsin.
```
/plugin marketplace add pbakaus/impeccable
```
Sonra `/plugin` içinden kur ve `/impeccable init`. Hareket kuralları için isteğe bağlı olarak
`LottieFiles/motion-design-skill` (MIT) eklenebilir.

### Ekran kaydı: OpenScreen (`getopenscreen/openscreen`, MIT)
Demo için ekran kaydı uygulaması (isteğe bağlı, bilgisayara kurulur). Başvuru videolarında gerçek kullanım kaydı için.

### Çevrimdışı model: gpt-oss-20b (`openai/gpt-oss`, Apache-2.0)
CAELUS zaten Ollama üzerinden yerel model kullanabiliyor (`src/voice/dualBrainAssistant.ts`). Açık ağırlıklı
gpt-oss-20b yaklaşık 16 GB bellekle yerelde çalışır; kod değişikliği gerektirmez, yalnızca model seçimi:
`ollama pull gpt-oss:20b`. Bilgisayarının belleği yetiyorsa denenebilir.

### Superpowers (`obra/superpowers`, MIT)
Planlama, TDD ve hata ayıklama için hazır çalışma biçimleri (skill).
```
/plugin install superpowers@claude-plugins-official
```

### TokenEconomizer (`microsoft/TokenEconomizer`, MIT)
Microsoft'un GitHub hesabında gerçek bir depo. API anahtarı istemez, öğrendiklerini `~/.tokeneconomizer`
altında tutar. Tasarruf rakamları (%18–31) yazarların kendi ölçümüdür. X'teki "yorumlara TOKEN yaz, DM'den
göndereyim" rehberini kullanma; resmi depodan kur:
```
git clone https://github.com/microsoft/TokenEconomizer.git
claude plugin marketplace add "$PWD/TokenEconomizer"
claude plugin install tokeneconomizer@tokeneconomizer
```
Python 3.10+ gerekir. Sonra Claude Code içinde `/tokeneconomizer:status`.

### Context7 (`upstash/context7`, MIT)
MapLibre, React, Vite ve three.js için güncel belgeleri getirir. Sorgular Upstash'in sunucusuna gittiği için
`caelus-mcp` skill'indeki "internete veri gönderen MCP önerme" kuralı gereği depoya konmadı. İstersen yalnızca
kendi bilgisayarında, kullanıcı düzeyinde ekleyebilirsin:
```
claude mcp add --scope user --transport http context7 https://mcp.context7.com/mcp
```

### Küçük yardımcılar
- **ccusage** (`ccusage/ccusage`, MIT): token ve maliyet takibi. `npx ccusage@latest`
- **ccstatusline** (`sirmalloc/ccstatusline`, MIT): durum satırı. `npx -y ccstatusline@latest`

## 3. Alınmayanlar ve nedenleri

### Animasyon ve çizim kütüphaneleri
- **Motion** (`motiondivision/motion`, MIT): Depoda zaten `src/components/motion/` altında GPU dostu,
  180 ms'lik kendi geçiş bileşenleri var (PanelTransition, EditorialReveal, TelemetryNumber). Motion
  ancak gerçekten kullanılan bir yerle eklenebilir (aksi halde `knip` CI'ı düşürür) ve giriş paketine
  yük bindirir. Sürükle-bırak veya yay (spring) fiziği gereken bir ekran gelirse yeniden bakılır.
- **anime.js, TweenJS, shifty:** Aynı iş CSS geçişleri ve yukarıdaki bileşenlerle görülüyor. TweenJS 2023'ten beri güncellenmiyor.
- **Konva, two.js, lume:** Harita ve 3B tarafını MapLibre ve three.js karşılıyor; ikinci bir çizim motoru paketi büyütür.
- **Lottie:** After Effects animasyonu yok; marka görünümü sade ve kurumsal.
- **gifenc:** Rota tekrarını GIF olarak paylaşma özelliği istenirse sonra eklenebilir (MIT, küçük).
- **Manim, motion-canvas:** Sunum videosu için iyi ama HyperFrames CAELUS ekranlarını doğrudan kullanabildiği için daha uygun.
- **affectui:** Ajan arayüzü bileşenleri; CAELUS'un kendi tasarım sistemiyle çakışır.

### OpenAI çerçeveleri
- **Codex CLI:** Codex plugin zaten gerekirse kurar.
- **openai-agents (Python/JS), realtime-agents, symphony, evals, mcp-extensions:** CAELUS Çekirdeği kendi
  orkestratörünü kullanıyor; şu aşamada ikinci bir ajan çerçevesi gerekmiyor. `realtime-agents` Ocak 2026'dan beri güncellenmiyor.

### Video ve hareket listesi
- **Zaten var:** Three.js (bağımlılık), Whisper (`src/voice` altında whisper.cpp ile çevrimdışı çalışıyor).
- **Lisans nedeniyle alınmadı:** Blender MCP (`ahujasid/mcp-for-blender`, GPL-3.0; ayrıca ajana Blender'ın tam
  denetimini verir, GLB hattı zaten `@gltf-transform` ile çalışıyor). Lemo-Opuscar ve onetake'te açık bir lisans yok.
  GSAP açık kaynak lisanslı değil (ücretsiz ama kendi lisansı) ve aynı işi mevcut geçişler görüyor.
- **Görünüme uymayan:** Sakuga VFX (anime tarzı efektler), EffectCraft (VFX), huashu-motion ve cinetic (müzikli,
  sinematik lansman filmi; HyperFrames yeterli, ikisi de çok yeni ve tek geliştiricili).
- **Gereksiz:** video-use (ham çekim kurgusu, ham çekim yok), scarlet (masaüstü kurgu uygulaması, Kasım 2026'da açıldı),
  Meng To Skills (Impeccable ile çakışır), Remotion Skills (HyperFrames seçilirse gerekmez).

### OpenAI depoları (üçüncü liste)
- **skills:** Codex için; genel lisans dosyası yok. **cookbook, openai-python, openai-node, tiktoken:** CAELUS OpenAI
  API'sini kullanmıyor (yerel Ollama/llama.cpp ve Cloudflare). **cs-agents-demo, realtime-console, apps-sdk-examples:**
  örnek uygulamalar; ilk ikisi 2025'ten beri güncellenmiyor.

### Obsidian ve kişisel bilgi listesi
Hiçbiri CAELUS deposuna girmez; yalnızca Obsidian kullanıyorsan kişisel araç olarak anlamlı.
- **obsidian-skills (kepano):** Obsidian CLI, Markdown, Bases ve JSON Canvas için skill paketi. Obsidian kullanıyorsan tek kurulacak bu.
- **obsidian-mind (MIT), obsidian-claude-pkm (MIT, Şubat 2026'dan beri güncellenmiyor), obsidian-agent-vault-template (MIT, 84 yıldız):**
  hedefleri ve görevleri Claude Code oturumuna taşır; Claude Duet'in kendi belleği ve görev sayfası aynı işi görüyor, ikisini birden tutmak çift kayıt olur.
- **wiki-master:** 6 yıldız ve lisans yok; alınmadı.

### Web tarama, potansiyel müşteri ve e-posta listesi
Bu listenin çoğu otomatik soğuk satış zinciri (sitelerden ve LinkedIn'den kişi verisi toplamak, puanlamak, toplu e-posta atmak).
CAELUS'a girmez ve şu haliyle kullanılması önerilmez: LinkedIn kazımayı kullanım koşullarında yasaklıyor, kişi verisini
izinsiz toplamak KVKK ve GDPR açısından risk, istenmeyen toplu e-posta da spam sayılır ve alan adının itibarını düşürür.
- **firecrawl:** AGPL-3.0, proje kuralı gereği alınmadı.
- **browser-use (MIT):** kendini "gizli tarayıcı" olarak tanıtıyor; CAELUS kuralı CAPTCHA/WAF atlatmayı yasaklıyor.
- **crawl4ai (Apache-2.0):** İnternet Araştırma Ajanı için resmi ve açık kaynakları (IMO, liman duyuruları, RSS) çekmekte işe yarayabilir,
  ama Python ekler; ihtiyaç doğarsa robots.txt'ye uyan, kaynağı ve zaman damgasını kaydeden biçimde `caelus-integration` skill'ine göre değerlendirilir.
- **qdrant (Apache-2.0):** vektör veritabanı; CAELUS'ta şu an buna ihtiyaç duyan bir arama yok.
- **litellm:** model yönlendirme; CAELUS kendi katmanlı yönlendirmesini (Ollama, llama.cpp, Cloudflare) kullanıyor.
- **n8n:** "fair-code" lisanslı (açık kaynak değil) otomasyon platformu; CAELUS'un içinde yeri yok.
- **postal (MIT):** kendi e-posta sunucun; şu an toplu gönderim ihtiyacı yok, kurmak ve bakımı ağır.

### Claude Code listesi
- **AGPL lisanslı olduklarından alınmadı:** Claude Squad, opcode, Claude Code UI. (Proje kuralı GPL/AGPL'yi yasaklıyor;
  bilgisayarında ayrı araç olarak kullanmak lisansı depoya taşımaz ama gerek de yok.)
- **Zaten kullandığın veya gereksiz olanlar:** Claude Code, Plugins Official (Superpowers bunun içinden kurulur),
  Skills (`anthropics/skills`: genel lisans dosyası yok, gerekirse tek tek skill kur), Claude Cookbooks (okuma kaynağı),
  MCP Servers (depoda `mcp/mcp_config.json` zaten bunlardan dosya sistemi ve git sunucularını kullanıyor),
  Awesome Claude Code ve Awesome Subagents (liste depoları).
- **Fazla ağır veya çakışan:** Claude-Mem (Claude Duet ve proje belleği bu işi görüyor), SuperClaude ve
  wshobson/agents ve Claude Code Templates ve Ruflo (onlarca ek komut ve ajan; mevcut `.agents/` kurallarıyla çakışır),
  Claude Code Router (başka model sağlayıcılarına yönlendirme; Gemini skill'i zaten var), Spec Kit (ayrı bir
  şartname süreci getirir), Serena (Rust + TS kod gezinme için güzel ama Python `uv` ve dil sunucuları ister; ileride denenebilir),
  TDD Guard (testleri yazmadan kod yazmayı engeller; mevcut ağır CI ile birlikte iş akışını yavaşlatır).
