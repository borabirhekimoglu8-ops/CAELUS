---
name: caelus-offline-audit
description: CAELUS kodunu çevrimdışı çalışma ve deterministiklik açısından denetler, bulguları önem derecesiyle raporlar. Kullanıcı "denetle", "kod incelemesi", "air-gap'te çalışır mı" dediğinde, bir PR'dan önce ya da büyük bir değişiklikten sonra kullan.
---

# CAELUS Çevrimdışı Kod Denetimi

Bu bir okuma ve raporlama becerisidir. Kullanıcı istemeden düzeltme uygulama; yamayı raporda öner.

## Ne aranır

### [CRITICAL]
- Çekirdek kapsamında (bkz. `caelus-deterministic-core`) `Date.now`, `new Date`, `Math.random`, `randomUUID`, `SystemTime::now`, `Instant::now`, `rand`
- Çekirdekte ağ çağrısı: `fetch(`, `XMLHttpRequest`, `WebSocket`, `reqwest`, `ureq`
- Kişisel verinin `localStorage`, `sessionStorage`, URL ya da `console.log` ile sızması
- Boş ya da sessiz hata yakalama: `catch {}`, `catch (e) {}`, `.catch(() => {})`, Rust'ta `let _ =` ile yutulan `Result`, kontrolsüz `unwrap_or_default`
- Emniyet/finans eşiğinde float kullanımı

### [HIGH]
- Uygulama çalışırken dış kaynaktan yüklenen dosya: `unpkg`, `jsdelivr`, `cdnjs`, `fonts.googleapis.com`, `fonts.gstatic.com`, dış `<script src>`
- SHA-256 doğrulaması olmadan yüklenen WASM, OCR (`tessdata`) ya da ONNX ağırlıkları
- `index.html` ve sunucu başlıklarında eksik ya da gevşek CSP (`default-src 'self'; connect-src 'self'` beklenir; canlı veri uçları açıkça listelenmeli)
- Telemetri, analitik ya da hata raporlama servisine çağrı
- `TODO`, `FIXME`, `todo!()`, `unimplemented!()`

### [MEDIUM]
- İnternet yokken soğuk başlangıçta (`cold-boot`) kırılabilecek kod yolu
- Kanonik sıralama olmadan imzalanan ya da özeti alınan JSON
- Önbellekteki veride `fetched_at` ya da kaynak bilgisi eksikliği

## Nasıl

1. `rg` (ripgrep) ile yukarıdaki kalıpları `src/`, `crates/`, `daemon/`, `functions/`, `index.html` altında ara. `node_modules`, `target`, `build`, `dist`, test dosyaları ayrı değerlendirilir.
2. Her eşleşmeyi aç ve bağlamına bak: alım/eşitleme katmanındaki `fetch` normaldir, çekirdekteki değildir.
3. `npm run gate:zero-fake` ve `cargo clippy --workspace -- -D warnings` çıktısını da rapora kat.

## Rapor biçimi

En üstte tek cümle: kaç CRITICAL, kaç HIGH, kaç MEDIUM bulgu var.
Sonra her bulgu için bir satır:
`[CRITICAL] src/naval/x.ts:42 — Math.random() çekirdekte. Öneri: rastgelelik tohumu girdi olarak verilsin.`

Kullanıcıya sade Türkçe yaz. Yanlış alarm olduğunu düşündüğün eşleşmeleri ayrı bir "kontrol edildi, sorun yok" listesinde kısaca belirt.
