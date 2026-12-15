---
name: caelus-real-data-audit
description: CAELUS'ta uydurma, temsili, örnek ya da sabit yazılmış veri kalıp kalmadığını denetler. Kullanıcı "sahte veri var mı", "mock kaldı mı" dediğinde, yeni bir ekran ya da veri kaynağı eklendikten sonra ve her yayın öncesi kullan.
---

# CAELUS Gerçek Veri Denetimi

Kural: CAELUS'ta sıfır uydurma ya da temsili veri. Her veri gerçek bir kaynaktan gelir ve 7 kıtayı kapsar, bölgesel değildir. Bağlayıcı kaynak: `.agents/rules/caelus-mandatory-rules.md` bölüm 1.

## 1. Otomatik kapı

```
npm run gate:zero-fake
```
Bu kapı `scripts/zero-fake-gate.ts` ile `src/` altını tarar. Çıktısını olduğu gibi rapora koy. Kapının kurallarını gevşetme.

## 2. Kapının görmediği yerler

Elle şunlara bak:
- `src/data/`, `public/`, `data/`, `db/`, `sql/` altındaki sabit JSON, CSV ve SQL tohumları: her kaydın `source_url` ve `fetched_at` bilgisi var mı?
- Rust tarafı (`crates/`): sabit gemi listesi, sabit liman, sabit fiyat, `vec![...]` ile doldurulmuş demo verisi
- Rakam uydurma kalıpları: yuvarlak sabit yüzdeler, `|| 850`, `?? 2.05` gibi sessiz varsayılanlar
- `Lorem ipsum`, `Örnek`, `Sample`, `Demo`, `Test Ship`, `ACME`, `Tedarikçi A/B/C` gibi metinler
- Kodla çizilmiş kutu ya da silindir gemi modelleri (`BoxGeometry`, `CylinderGeometry` ile gemi), yer tutucu görseller
- Tek bir bölgeye (ör. yalnızca Ege) kilitli veri: kapsam küresel olmalı

Test klasöründeki fikstürler (`tests/fixtures`) kullanıcıya gösterilmediği sürece sorun değildir; ama uygulama koduna sızıyorsa bulgudur.

## 3. Çevrimdışı durum

İnternet yoksa rakam uydurulmaz. Son gerçek canlı eşitlemeden kalan önbellek, zaman damgasıyla "ÇEVRİMDIŞI ÖNBELLEK (Son Canlı: <tarih>)" etiketiyle gösterilir. Bu etiket eksikse bulgudur.

## 4. Rapor

En üstte tek cümle: kapı sonucu ve elle bulunan bulgu sayısı.
Sonra her bulgu bir satır: dosya:satır, ne bulundu, hangi gerçek kaynakla değiştirilebileceği.

Gerçek veriyi bulmak için kaynak öner, ama kaynak uydurma: yalnızca açtığın ve okuduğun resmi kaynakları (IMO, UN/LOCODE, AIS sağlayıcıları, Open-Meteo, NOAA, şirketlerin kendi siteleri) yaz. Bulamadığını "kaynak bulunamadı" diye belirt.
