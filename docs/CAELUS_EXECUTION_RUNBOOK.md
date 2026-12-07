# CAELUS OS — CARBON YÜRÜTME VE DOĞRULAMA RUNBOOK (V4.0)

## FAZ 1 — ÖN KONTROL VE ŞİŞKİNLİK AYIKLAMA
```powershell
# 1. Araç zinciri ve RAM kapısı denetimi
./scripts/caelus-preflight.ps1

# 2. Çift veritabanı ve Zero-Fake taraması (önce kuru çalıştırma)
npx tsx scripts/purge-bloat.ts --dry-run

# 3. Onaylıysa package.json temizliği (yedek .caelus_quarantine/ altına alınır)
npx tsx scripts/purge-bloat.ts --apply
```

## FAZ 2 — WASM TOPLAYICI VE DAEMON DERLEME
```powershell
# 1. WASM Component hedefini ekle (ilk seferlik)
rustup target add wasm32-wasip2

# 2. Korumalı WASM eklentisini derle
just build-wasm

# 3. 127.0.0.1:8787 yerel daemon çekirdeğini derle
just build-daemon
```

## FAZ 3 — ÇALIŞTIRMA VE CANLI DOĞRULAMA
```powershell
# 1. Fail-closed Air-Gap kipinde daemon başlat
just run-daemon

# 2. Sağlık ve MCP JSON-RPC 2.0 doğrulaması (yeni terminalde)
just verify-health
./scripts/caelus-preflight.ps1
```

## FAZ 4 — KABUL KRİTERLERİ (HEPSİ YEŞİL OLMALI)
- [ ] `http://127.0.0.1:8787/api/health` -> `status: "OK"`, `airgap_strict: true`.
- [ ] `http://127.0.0.1:8787/mcp` -> `tools/list` geçerli JSON-RPC 2.0 yanıtı verir.
- [ ] `caelus_daemon` WorkingSet RAM `< 140 MiB` ve PrivateBytes `< 100 MiB` (`WASM` eklenti belleği `<= 32 MiB`).
- [ ] `data/inbox/` klasörüne bırakılan dosya anında `SHA-256` ile `inbox_artifacts` tablosuna işlenir ve `/api/stream` üzerinden yayınlanır.
- [ ] `purge_audit_report.json` içinde `zeroFakeCount === 0` ve `bloatCount === 0`.
