# Prompt 26 Teslimat Raporu — AIS Geçmişi, Son Sözleşmeler ve Rust → WASM (21 Aralık 2026)

| Görev | Kapsam | PR | Durum | Commit / Ölçüm |
|---|---|---|---|---|
| **Phase 0** | 17–25 yeniden denetimi (`docs/audit-2026-12-21.md`) | `#182` | Birleşti (`main`) | `1dd68276` — 20 Kısmen, 48 Yapılmadı, 6 Doğrulanamadı satırının güncel doğrulama haritası |
| **26.1** | D1 AIS geçmiş deposu (`0013_ais_history.sql`, `_ais_history.ts`, 5 dk cron, 35.000 yazma/gün sınırı, 8g/400g saklama, `GET /api/v1/ais/history/coverage`, `docs/free-plan-limits.md`) | `#185` | Birleşti (`main`) | `ba9b4563` — 35.000 yazma/gün sert tavan (`ais_history_coverage` sayacı + `caelus_ais_history_cap`), 21 Ara 2026 itibarıyla birikmeye başladı |
| **26.2 (`21.6`)** | Gerçek 24 saatlik AIS gemi izleri (`GET /api/v1/ais/track/:mmsi?hours=24`, `OceanMapLifeLayer.tsx`, `oceanMapLifeModel.ts`) | `#191` | Birleşti (`main`) | `e726a798` — Tahmini geri iz kaldırıldı; kapsam < 24 saat ise `"İz: son N saatlik kayıt"`, kayıt yoksa `"İz: kayıt yok"` |
| **26.3 (`23.2`)** | Deniz İkizi son 7 gün geçmiş oynatma kaydırıcısı (`GET /api/v1/ais/replay`, `SeaTwinMapControl.tsx`, `src/domain/seaTwin/pastReplay.ts`) | `#196` | Bu PR (`feat/sea-twin-past-7d-replay`) | `±10 dk` pencere, en yakın gözlemlenen konum (interpolasyon yok), 2.000 gemi tavanı; sol uç ilk kayıtlı güne kilitli (`"Geçmiş: N günlük kayıt (bugünden itibaren toplanıyor)"`); geçmiş taraf yalnızca kayıtlı gemileri gösterir ve hava geçmişinin tutulmadığını 4 dilde bildirir |
| **26.4 (`22.2`, `22.K2`)** | Rakip liman × gemi tipi örtüşme skoru (`GET /api/v1/companies/:cid/competitors/overlap`, `CompetitorOverlapCard.tsx`) | `#189` | Birleşti (`main`) | `66a7ab60` — 90 gün penceresi, erken kayıt etiketi (`"son N günlük kayda göre"`), yakın ofisli şirketleri dışlayan `22.K2` testi |
| **26.5 (`18.2`)** | Kalan Zod sözleşmeleri (`src/contracts/fleet.ts`, `src/contracts/agencies.ts`) | `#187` | Birleşti (`main`) | `91bcc9ee` — Worker `satisfies` + `safeParse`, istemci `CONTRACT_MISMATCH` |
| **26.6 (`18.6`)** | Saf hesap crate'leri için Rust → WASM (`crates/caelus_calc_wasm`, `route_feasibility_math.rs`, `vessel_route_matcher.rs`, `hydromech.rs`, `rule_catalog.rs`) | `#194` | Birleşti (`main`) | `d8cf7973` — Sahip onaylı `wasm-bindgen = "0.2.130"` (`MIT OR Apache-2.0`), native ↔ WASM eşlik testleri, tembel yükleme |

## Ölçülen Metrikler (Önce → Sonra)

### 1. D1 AIS Geçmiş Deposu ve Canlı Kapsam
- **Günlük yazma tavanı:** Ücretsiz D1 kotasının (`100.000` yazma/gün) %35'inde, `35.000` yazma/gün olarak sert sınırlı (`ais_history_coverage` tablosu üzerinden sayaç, sınır aşımında `caelus_ais_history_cap` yapılandırılmış uyarısı ve sessiz ekleme durdurma).
- **Kayıt azaltma & saklama:** 10 dakikalık UTC dilimleme + önceki kayıttan `> 0,05 NM` hareket veya `nav_status` değişimi koşulu; `ais_track_points` 8 gün, `ais_port_calls` 400 gün saklama.
- **Canlı kapsam (21 Aralık 2026 itibarıyla):** Canlı veri toplama `#185` ile bugün (`2026-12-21`) ücretsiz/anahtarsız kaynaklardan (`openwaters`, `digitraffic`, `caelus-network`) mevcut `*/5 * * * *` cron üzerinde başladı (`0–1` kayıt günü). İlk tam 24 saatlik ampirik `D1 writes/day` ölçümü 24 saatlik cron döngüsü tamamlandığında `/api/v1/ais/history/coverage` çıktısından okunabilir.

### 2. Web Ana JS Paketi ve WASM Yükü (Önce → Sonra)
- **Ana giriş paketi (`dist/assets/index-*.js`):**
  - Görev 26.6 öncesi (`PR #191` sonrası): `~703,7 KB` ham / `233,6 KB` gzip (`<= 250 KB` gzip CI bütçesi).
  - Görev 26.6 (`#194`) + `#190` + `#196` birleşimi sonrası (`dist/assets/index-BGGscQqs.js`): **`720.612` bayt (`703,7 KB` KiB) ham / `239.201` bayt (`233,6 KB` KiB) gzip** — ana giriş paketine **`0 KB` artış**, `<= 250 KB` bütçesi içinde.
- **Tembel yüklenen `caelus_calc_wasm` (`fetchWasmBytes` + dinamik `import()`):**
  - `public/generated/caelus-calc/caelus_calc_wasm_bg.wasm`: `269.152` bayt (`262,8 KB`) ham / `105.521` bayt (`103,0 KB`) gzip.
  - `src/wasm/generated/caelus_calc_wasm.js`: `12.113` bayt (`11,8 KB`) ham / `2.541` bayt (`2,5 KB`) gzip.

### 3. Masaüstü Kurulum Paketi Boyutu — Windows NSIS (`CAELUS_25.0.0_x64-setup.exe`, Önce → Sonra)
- **Önce (Görev 26.6 öncesi, `PR #191` CI ölçümü):** `23.061.397` bayt (`23,06 MB` / `21,99 MiB`; bilgi amaçlı MSI: `23.957.504` bayt).
- **Sonra (Görev 26.6 `caelus_calc_wasm` sonrası, `PR #194` CI ölçümü):** `23.164.899` bayt (`23,16 MB` / `22,09 MiB`, net `+103.502` bayt / `+101,1 KB`; bilgi amaçlı MSI: `24.059.904` bayt) — `25.000.000` bayt (`25 MB`) CI üst sınırının altında.

## Durdurulan / Kapsam Dışı Bırakılan Kalemler ve Kural Uyumu
- **Görev 26.6 (`wasm-bindgen = "0.2.130"`):** Yeni bağımlılık kuralı (Kural 3) gereği kontrol noktasında durdurulup sahip onayı alındı; onay sonrası `crates/caelus_calc_wasm` tamamlanıp `PR #194` (`d8cf7973`) ile birleştirildi. `26.1–26.5` kapsamında eklenen yeni bağımlılık sayısı: `0`.
- **Görev 26.3 (`23.2`) geçmiş hava katmanı:** Halihazırda bağlı anahtarsız/ücretsiz geçmiş hava arşivi bulunmadığından yeni ücretli veya harici kaynak eklenmedi; geçmiş oynatma yalnızca kayıtlı AIS gemilerini gösterir ve hava geçmişinin tutulmadığını TR/EN/EL/FR dillerinde açıkça bildirir (`weatherHistoryAvailable: false`).
- **Kapsam dışı bırakılanlar ("Not in this prompt"):** `18.7` (`pnpm` monorepo), `24.x` radikal özellikler ve kalan UI iyileştirmeleri (Prompt 27 / Neon) Prompt 26 kapsamı dışında tutuldu.
- **Sıfır ücretli servis / gizli anahtar / yeni Cloudflare kaynağı / Çin menşeli model:** Tüm görevler mevcut D1 (`caelus-db`), KV (`CAELUS_FLAGS`), `*/5 * * * *` cron ve batı modelleri / anahtarsız kaynaklarla tamamlandı.
