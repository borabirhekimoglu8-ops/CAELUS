---
name: caelus-deterministic-core
description: CAELUS deterministik çekirdek kuralları. Çekirdek motorlara, durum geçişlerine, emniyet ya da finans hesaplarına, yerel kasaya (vault) veya kişisel veri (manifesto, pasaport, MRZ) işleyen koda dokunmadan önce ve kod incelemesinde kullan.
---

# CAELUS Deterministik Çekirdek Kuralı

Bağlayıcı kaynak: `.agents/rules/caelus-mandatory-rules.md`. Bu dosya onun çekirdek kısmını uygulanabilir kurallara çevirir.

## Kapsam: çekirdek nedir

- Rust: `crates/caelus_core`, `crates/caelus_spark_gate`, `crates/caelus_vault`
- TypeScript (`scripts/zero-fake-gate.ts` içindeki `DETERMINISTIC_CORE_PATHS` ile aynı): `src/core/provenance.ts`, `src/routing/routeSafetySnapshot.ts`, `src/commercial/unifiedFeasibilityEngine.ts`, `src/naval/`
- Yeni bir çekirdek motor eklersen onu `DETERMINISTIC_CORE_PATHS` listesine de ekle.

Canlı veri çekme (AIS, hava, haber) çekirdeğin **dışında**, alım ve eşitleme katmanında olur. Çekirdek yalnızca doğrulanmış, imzalı ve zaman damgalı girdiyle çalışır.

## 1. Saf geçiş

Her çekirdek adım şu biçimde olmalı:
`(Durum, DoğrulanmışOlay, MantıksalZamanSaniye) -> (YeniDurum, DenetimKaydı)`

Çekirdekte yasak:
- `Date.now()`, `new Date()`, `performance.now()`, `Math.random()`, `crypto.randomUUID()`
- Rust'ta `SystemTime::now()`, `Instant::now()`, `rand`
- `fetch`, `XMLHttpRequest`, `WebSocket`, dosya sistemi ya da ağ erişimi
- Global değişebilir durum

Zaman ve rastgelelik gerekiyorsa dışarıdan parametre olarak gelir ve denetim kaydına yazılır.

## 2. Sayılar

Emniyet ve finans eşiklerinde kayan nokta (float) kullanma. Tam sayı birimler kullan: `epoch_sec`, `kg`, `cents`, oranlar için `bps` (0 ile 10000 arası).

## 3. Serileştirme

İmzalanan ya da özeti alınan her yapıda anahtarları kanonik sıraya koy. Aynı girdi her zaman aynı baytları üretmeli.

## 4. Güvenli kilitlenme

Eksik girdi, şema uyuşmazlığı, imza/MAC hatası ya da eşik altı OCR güveni (`< 9800 bps`, yönetici onayı yoksa) olduğunda `HALT_SAFE_REJECT` durumuna geç. Boş ya da sessiz `catch` bloğu kritik hatadır. Varsayılan değerle "devam et" yok.

## 5. Yerel kasa ve kişisel veri

- Şifreleme: kasa için kural dosyasındaki hibrit yapı (Ed25519 + ML-KEM-768); tarayıcıda WebCrypto `AES-256-GCM`, her yazmada yeni 96-bit IV.
- Anahtar türetme: `Argon2id` ya da `PBKDF2-SHA-256` en az 600.000 iterasyon, dışa aktarılamaz `CryptoKey`.
- Kişisel veri asla `localStorage`, `sessionStorage`, URL, `console.log` ya da şifresiz IndexedDB'ye gitmez.
- Dışa aktarma sonrası `URL.revokeObjectURL` çağır.

## Kontrol

Değişiklikten sonra `npm run gate:zero-fake` ve ilgili crate testlerini çalıştır. Kuralı ihlal eden bir kod bulursan düzeltmeden önce kullanıcıya göster.
