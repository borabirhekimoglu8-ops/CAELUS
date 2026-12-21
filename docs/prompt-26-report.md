# Prompt 26 Durum Raporu — AIS Geçmişi, Son Sözleşmeler ve Altyapı (21 Aralık 2026)

| Görev | Kapsam | PR | Durum | Not / Ölçüm |
|---|---|---|---|---|
| **Phase 0** | 17–25 yeniden denetimi (`docs/audit-2026-12-21.md`) | `#182` | Birleşti (`main`) | 68 Kısmen/Yapılmadı maddenin güncel haritası |
| **26.1** | D1 AIS geçmiş deposu (`0013_ais_history.sql`, 5 dk cron, 35.000 yazma/gün sınırı, 8g/400g saklama, `/api/v1/ais/history/coverage`) | `#185` | Birleşti (`main`) | Yazma sınırı: 35.000 satır/gün (`ais_history_coverage` sayacı, üstünde `caelus_ais_history_cap`); 21 Ara 2026'da birikmeye başladı (henüz 1. gün) |
| **26.2 (`21.6`)** | Gerçek 24 saatlik AIS gemi izleri (`GET /api/v1/ais/track/:mmsi?hours=24`, `OceanMapLifeLayer.tsx`) | `#191` | Birleşti (`main`) | Tahmini geri iz kaldırıldı; kapsam < 24 saat ise `"son N saatlik kayıt"`, kayıt yoksa boş durum gösterilir |
| **26.3 (`23.2`)** | Deniz İkizi zaman kaydırıcısında son 7 gün geçmiş oynatma (`GET /api/v1/ais/replay`, `SeaTwinMapControl.tsx`, `src/domain/seaTwin/pastReplay.ts`) | `feat/sea-twin-past-7d-replay` | Bu PR'da tamamlandı | `±10 dk` pencere, en yakın gözlemlenen konum (interpolasyon yok), 2.000 gemi tavanı; sol uç ilk kayıtlı güne kilitli (`"Geçmiş: N günlük kayıt (bugünden itibaren toplanıyor)"`); ücretsiz geçmiş hava kaynağı bulunmadığından geçmiş taraf yalnızca kayıtlı gemileri gösterir ve hava geçmişinin tutulmadığını belirtir |
| **26.4 (`22.2`, `22.K2`)** | Rakip liman × gemi tipi örtüşme skoru (`GET /api/v1/companies/:cid/competitors/overlap`) | `#189` | Birleşti (`main`) | 90 gün penceresi, erken kayıt etiketi, yalnızca yakın ofisli şirketleri dışlayan `22.K2` testi |
| **26.5 (`18.2`)** | Kalan Zod sözleşmeleri (`fleet`, `agencies`) | `#187` | Birleşti (`main`) | Worker `satisfies` + `safeParse`, istemci `CONTRACT_MISMATCH` |
| **26.6 (`18.6`)** | Saf hesap crate'leri için Rust → WASM (`crates/caelus_calc_wasm`) | Bu konuşmada durduruldu | Ayrı konuşmaya bırakıldı | Sahip yönergesi gereği ayrı konuşmada ele alınır; `wasm-bindgen` yeni bağımlılık olduğundan kural 3 sahip onayı gerektirir (not: `.worktrees/prompt-26` içinde paralel `feat/rust-calc-wasm` çalışması gözlemlendi) |

## Kural ve Bütçe Özeti
- **Yeni ücretli servis / anahtar / Cloudflare kaynağı:** `0` (mevcut D1 `caelus-db`, KV `CAELUS_FLAGS`, `*/5 * * * *` cron kullanıldı).
- **Yeni bağımlılık (26.1–26.5):** `0`.
- **Çin menşeli model / servis:** `0` (yalnızca batı modelleri).
- **Kapsam günü (21 Aralık 2026 itibarıyla):** AIS geçmiş birikimi `#185` ile bugün başladı; 1 günlük canlı üretim ölçümü (`D1 writes/day`) 24 saatlik cron koşusu tamamlandıktan sonra güncellenir.
