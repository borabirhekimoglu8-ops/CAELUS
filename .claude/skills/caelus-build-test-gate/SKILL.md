---
name: caelus-build-test-gate
description: CAELUS'un derleme ve test kapısını çalıştırır ve sonucu tek raporda verir. Bir görevi "bitti" demeden önce, yeni özelliğe başlamadan önce, bir PR'dan önce ya da kullanıcı "derle", "testleri çalıştır", "her şey geçiyor mu" dediğinde kullan.
---

# CAELUS Derleme ve Test Kapısı

Bağlayıcı kaynak: `.agents/rules/caelus-mandatory-rules.md` bölüm 5 ve `.github/workflows/caelus-ci.yml`. Bu beceri o kapıyı yerelde, sırayla çalıştırır. Kurallar ile bu dosya ayrışırsa kural dosyası geçerlidir.

## Temel kural

- Eşik gevşetme, test atlama, `#[ignore]`, `.skip`, `--no-verify`, `|| true` ekleme yasak.
- Bir adım çalıştırılamadıysa (araç kurulu değil, ör. `gnatprove`, `lake`, `cargo-deny`, `just`) onu **"çalıştırılamadı"** olarak raporla. "Geçti" deme.
- Çıktıyı gerçekten okumadan sonuç yazma.

## Sıra

Proje kökünde, birini bitirmeden sonrakine geçme. Bir adım başarısız olursa dur, nedenini bul, düzelt, o adımdan yeniden başla.

### A. Rust
1. `cargo fmt --all -- --check`
2. `cargo check --workspace`
3. `cargo clippy --workspace -- -D warnings`
4. `cargo test --workspace --exclude caelus_verification --exclude caelus_plugin_collector --exclude caelus_plugin_ingest --exclude caelus_plugin_glb_forge -- --test-threads=1`
5. `CAELUS_REQUIRE_NATIVE_SPARK=1 cargo test --manifest-path crates/caelus_mcp_connectors/Cargo.toml`
   - Windows PowerShell'de: `$env:CAELUS_REQUIRE_NATIVE_SPARK="1"; cargo test --manifest-path crates/caelus_mcp_connectors/Cargo.toml`
6. `cargo build -p caelus_plugin_collector -p caelus_plugin_ingest -p caelus_plugin_glb_forge --target wasm32-wasip2 --release`
7. `cargo deny check licenses` (GPL, LGPL, AGPL çıkarsa kapı başarısız)

### B. Biçimsel doğrulama (kuruluysa)
8. `gnatprove -P crates/caelus_spark_gate/caelus_safety_gate.gpr --level=2` (0 ispatlanmamış VC)
9. `cd verification/lean4 && lake build` (0 `sorry`)

### C. Web
10. `npm run audit:i18n`
11. `npm run gate:zero-fake`
12. `npm run typecheck`
13. `npm run lint`
14. `npm run test`
15. `npm run test:bench`
16. `npm run build` (çıktı 25 MiB altında, giriş dosyası gzip ile 250 KB altında)

### D. Arayüz değiştiyse
17. `npm run dev` açıkken `node .agents/skills/caelus-visual-audit/scripts/visual-proof-gate.mjs --url http://localhost:5173`, sonra `audit-artifacts/visual-proof/` altındaki 3 PNG'yi aç ve gözle incele.

## Rapor biçimi

Kullanıcıya sade Türkçe, kısaltmasız yaz:

| Adım | Sonuç | Not |
|---|---|---|
| Rust testleri | Geçti / Başarısız / Çalıştırılamadı | başarısızsa ilk hata satırı |

En üste tek cümle koy: kaç adım geçti, kaçı başarısız, kaçı çalıştırılamadı. Başarısız her adım için dosya ve satırı ver.

## Not
Geliştirme bilgisayarı Intel Iris Xe tümleşik grafikli bir ThinkPad, NVIDIA/CUDA yok. GPU gerektiren bir test bu yüzden çalışmazsa bunu ayrı belirt.
