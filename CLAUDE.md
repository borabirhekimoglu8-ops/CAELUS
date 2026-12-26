# CAELUS — Claude Code

Bu depodaki bağlayıcı kurallar AGENTS.md ve .agents/rules/ altındadır. Onları oku ve uygula.

@AGENTS.md

Proje becerileri `.claude/skills/` altında:
- Kalite: caelus-build-test-gate, caelus-offline-audit, caelus-real-data-audit, caelus-z3-verification
- Çekirdek: caelus-deterministic-core
- Tasarım: caelus-design-inspiration (önce), caelus-design-system (sonra), ayrıca .agents/skills/caelus-visual-audit
- Entegrasyon: caelus-integration, caelus-mcp
- Devir: limit-devri (işe başlarken, bırakırken ve kullanım limiti yaklaşınca; `node scripts/devir/devir.mjs durum`)
- Alt ajan: ask-gemini (Antigravity CLI, `agy -p`), ask-codex (Codex CLI, `codex exec`, salt okunur)
- Dış kaynaklı (değiştirilmeden kopyalandı, kaynak ve lisans `.claude/skills/vendored-skills.lock.json` içinde):
  - Planlama: grilling, grill-me (Matt Pocock, MIT)
  - Hata ayıklama ve mimari: diagnosing-bugs, codebase-design (Matt Pocock, MIT)
  - Güvenlik: security-and-hardening (Addy Osmani, MIT)
  - Trail of Bits (CC BY-SA 4.0): rust-review, sharp-edges, differential-review, property-based-testing, writing-lean-proofs

Dış kaynaklı bir beceri AGENTS.md veya `.agents/rules/` ile çelişirse CAELUS kuralları geçerlidir: işlev ve test silinmez, eşik gevşetilmez, CDN veya dış servis eklenmez.
Dış kaynaklı becerileri elle düzenleme. Güncellerken dosyaları kaynaktan kopyala ve `node scripts/vendored-skills-lock.mjs` çalıştır; `tests/functions/vendored-skills.test.ts` özetleri denetler.

Yeni bağımlılık eklemeden, dış servise bağlanmadan ya da `.mcp.json` dosyasını değiştirmeden önce kullanıcıya sor.
