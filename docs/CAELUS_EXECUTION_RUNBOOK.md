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

## FAZ 5 — SAHA DOĞRULAMA BULGULARI VE ORTAM TUZAKLARI (KARBON)

Kök dizindeki geçmiş doğrulama günlüklerinden (`t1.txt`–`t11.txt`, `test-workspace.txt`, `z3-build.txt`, `ryu-build.txt`, `check-log.txt`, `real-z3-check-log.txt`) çıkarılan kalıcı mühendislik bulguları:

1. **Gerçek Z3 (`real-z3`) Varsayılan Doğrulaması:** `caelus_core` varsayılan `real-z3` (`z3 v0.20.2` vendored statik CMake + MSVC derlemesi) ile 81/81 birim ve özellik testini (`real_z3_agrees_with_pure_rust_verifier_on_every_invariant_family`, `transaction_helper_fails_closed_when_reference_verdict_is_wrong` dahil) `EXIT=0` ile geçer.
2. **RyuGraph (`real-graph`) Çapraz Doğrulaması:** `caelus_hybrid_db --features real-graph` (`ryugraph v25.9.2`) çok adımlı UBO graf sorgusunu saf Rust ontolojisiyle birebir doğrular (`real_graph_multi_hop_ubo_exposure_matches_pure_rust_ontology` `EXIT=0`).
3. **Bellek Kapısı ve Tek İş Parçacığı Zorunluluğu (`--release -- --test-threads=1`):** Debug profilinde veya çok iş parçacıklı paralel test koşusunda `caelus_daemon` WorkingSet `143.08 MiB` (`> 140 MiB`) ve PrivateBytes `110.33 MiB` (`> 100 MiB`) sınırını aşarak `/api/v1/system/memory-gate` ucunda `HTTP 409 Conflict` döndürür. `cargo test --release -p caelus_daemon -- --test-threads=1` ile koşulduğunda tüm daemon testleri ve bellek kapısı `EXIT=0` ile geçer.
4. **Windows `duckdb.dll` Çalışma Zamanı Kuralı:** `target/release/caelus_daemon.exe` yanında `duckdb.dll` yoksa süreç sessizce (`STATUS_DLL_NOT_FOUND`) kapanır. `target/release/build/libduckdb-sys-*/out/` (veya `target/duckdb-download/`) içindeki `duckdb.dll` dosyası `target/release/` dizinine kopyalanmalı veya `PATH` başına eklenmelidir.
5. **Kısıtlı RAM (~2 GB) Ardışık Koşum Kuralı:** Ağır `cargo` derlemesi ile tam paralel `vitest` eşzamanlı koşturulduğunda `global-searoute` ve worker `fetch` adımlarında `20000ms` zaman aşımı görülür; Rust ve Vitest kapıları ardışık koşturulmalıdır.
6. **Yerel Kasa ve Kriptografik Mühür Gizliliği (`.gitignore`):** `data/user_vault/` (`.keystore/fleet_kdf.salt`, yerel `/data/.keystore/` ana anahtarına bağlı `ML-KEM-768 + X25519 + ChaCha20-Poly1305` mühürleri ve Empty-Start sıfır ön-gemi kuralı) ile `data/memory_gate_latest.pqseal.json` cihaza özgü şifreli çalışma zamanı verisi taşıdığından sürüm kontrolüne alınmaz.
7. **Biçimsel Araç Zinciri (SPARK / Lean 4):** Yerel Windows geliştirme makinesinde `gnatprove` ve `lake` kurulu değildir; tam `gnatprove --level=2` ve `lake build` ispat kapıları yalnızca CI'da (`.github/workflows/caelus-ci.yml`) koşturulur. Yerelde yalnızca önceden derlenmiş `libcaelus_safety_gate.a`, `KernelGate.olean` ve `caelus_lean4_gate.exe` çalışma zamanı bağ testleri koşturulur.
