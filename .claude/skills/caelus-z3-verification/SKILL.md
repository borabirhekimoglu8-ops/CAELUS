---
name: caelus-z3-verification
description: CAELUS'un emniyet kurallarını gerçek Z3 (z3-solver) ispat testlerine çevirir. Yeni bir emniyet kuralı, kapasite, gümrük, sınır kapısı ya da yakıt eşiği eklendiğinde veya kullanıcı "Z3 ile doğrula", "invariant testi yaz" dediğinde kullan.
---

# CAELUS Z3 Doğrulama Testleri

Amaç: her emniyet kuralı için `Domains ∧ Guards ∧ ¬SafetyInvariant` formülünün `unsat` olduğunu gerçek bir çözücüyle kanıtlamak. Etiket, sabit `passed: true` ya da sahte "Z3 doğrulandı" bayrağı yasak.

## 1. Önce durumu kontrol et

- `package.json` içinde `z3-solver` var mı bak. Rust tarafında `z3` crate'i var mı bak.
- Yoksa ve eklemek gerekiyorsa **önce kullanıcıya sor**, sonra ekle. Lisansı kontrol et (`z3-solver` ve Z3 MIT lisanslı; `deny.toml` ile uyumlu olmalı).
- Mevcut testlerde (`tests/`) yalnızca `z3_smt: { passed: true }` gibi sabit değer veren yerler varsa bunları rapora "gerçek çözücüye bağlı değil" diye yaz.

## 2. Kanonik teoremler

Tüm değerler tam sayı (bkz. `caelus-deterministic-core`):

- `THM_CAPACITY`: `cleared_to_sail ⇒ 0 ≤ boarded_count ≤ max_pax_capacity`
- `THM_CUSTOMS_EXCLUSIVITY`: `(is_cross_border ⇒ customs_regime = INTERNATIONAL) ∧ (¬is_cross_border ⇒ customs_regime = CABOTAGE)`
- `THM_BORDER_GATE`: `(boarded ∧ is_cross_border) ⇒ (arrival_epoch ≤ cutoff_epoch ∧ ¬manifest_sealed ∧ ocr_conf_bps ≥ 9800 ∧ doc_expiry_days ≥ 90 ∧ (is_eu_schengen ∨ has_valid_visa_or_voa))`
- `THM_BUNKER_RESERVE`: `cleared_to_sail ⇒ bunker_current_kg ≥ leg_burn_kg + bunker_reserve_kg`

Lean 4 (`verification/lean4`) ve SPARK (`crates/caelus_spark_gate`) tarafındaki kapılarla aynı kuralı ifade ettiğinden emin ol; ayrışma varsa kullanıcıya bildir.

## 3. Her teorem için iki test

1. **İspat testi:** Uygulamadaki gerçek kapı fonksiyonunun mantığını Z3 ifadelerine çevir, `solver.add(Not(invariant))` ekle, sonucun `unsat` olduğunu doğrula.
2. **Karşı örnek testi:** Kapıyı bilerek boz (ör. kapasite kontrolünü kaldır) ve sonucun `sat` olduğunu, Z3'ün bir karşı örnek verdiğini doğrula. Bu, testin gerçekten bir şey ölçtüğünü kanıtlar.

TypeScript'te `z3-solver` başlatması asenkrondur (`await init()`); Vitest testinde zaman aşımını uzun tut ve testi tek iş parçacığında çalıştır.

## 4. Kurallar

- Test geçmiyorsa eşiği değiştirme; kapı kodunu ya da ontolojiyi düzelt, gerekirse kullanıcıya sor.
- Her yeni teoremi `verification/` altında kısa bir tabloya ekle: ad, formül, test dosyası, son sonuç.
- Bittikten sonra `caelus-build-test-gate` ile tüm kapıyı çalıştır.
