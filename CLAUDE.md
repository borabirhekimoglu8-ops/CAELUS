# CAELUS — Claude Code

Bu depodaki bağlayıcı kurallar AGENTS.md ve .agents/rules/ altındadır. Onları oku ve uygula.

@AGENTS.md

Proje becerileri `.claude/skills/` altında:
- Kalite: caelus-build-test-gate, caelus-offline-audit, caelus-real-data-audit, caelus-z3-verification
- Çekirdek: caelus-deterministic-core
- Tasarım: caelus-design-inspiration (önce), caelus-design-system (sonra), ayrıca .agents/skills/caelus-visual-audit
- Entegrasyon: caelus-integration, caelus-mcp
- Alt ajan: ask-gemini

Yeni bağımlılık eklemeden, dış servise bağlanmadan ya da `.mcp.json` dosyasını değiştirmeden önce kullanıcıya sor.
