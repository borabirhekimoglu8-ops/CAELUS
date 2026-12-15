# CAELUS Ağı — Gemi İstasyonu Kurulum ve Siber Güvenlik Rehberi / Ship Kit Guide

---

## Türkçe — Bağımsız Gemi Alıcı Kiti (IACS UR E26 / UR E27 Uyumlu)

Açık denizde (uydu AIS gerektiren okyanus geçitlerinde) müşteri gemileriniz çevrelerindeki AIS trafiğini **gemi sistemlerinden tamamen bağımsız** küçük bir kit ile Starlink/mürettebat interneti üzerinden CAELUS Ağı'na iletebilir.

### 1. Kırmızı Çizgi — Tam Fiziksel Ayrım (IACS UR E26 & UR E27)
> **KRİTİK GÜVENLİK KURALI:** 1 Temmuz 2024 ve sonrası sözleşmeli yeni inşa gemiler için zorunlu olan **IACS UR E26** (geminin siber dayanıklılığı) ve **IACS UR E27** (üçüncü taraf ekipman siber dayanıklılığı) kuralları gereği:
> - CAELUS Gemi İstasyonu kiti **ASLA** köprüüstü seyir ekipmanlarına, geminin kendi AIS transponderine, ECDIS'e, VDR'a, NMEA 0183/2000 omurgasına veya gemi OT (Operasyonel Teknoloji) ağına **bağlanmaz**.
> - Kitin **kendi bağımsız VHF alıcı anteni** (yalnızca dinleme / receive-only, verici yok) ve **kendi güç adaptörü** vardır.
> - Ağ bağlantısı **yalnızca mürettebat Wi-Fi / Starlink internet VLAN'ına** yapılır.
> - Veri akışı **%100 tek yönlü dışa çıkıştır (outbound-only HTTPS 443)**. Cihaz dışarıdan gelen hiçbir bağlantıyı kabul etmez.

### 2. Donanım Paketi
- Bağımsız, yalnızca dinleme yapan (RX-only) AIS alıcı veya RTL-SDR V4 + Raspberry Pi 4/5
- Köprüüstü kanadında / güvertede ayrı küçük 162 MHz VHF çubuk anten (mevcut gemi VHF/AIS anten bölücüsüne bağlamayın)
- Mürettebat/Starlink yönlendiricisine Ethernet veya Wi-Fi bağlantısı

### 3. Kurulum
```bash
# 1. Yalnızca yerel dinleyen AIS-catcher (GPL-3.0 ayrı işlem)
AIS-catcher -u 127.0.0.1 10110 -q

# 2. İstasyonu 'ship' türüyle kaydedin (şifresiz Ed25519 kimlik)
caelus-station keygen --key-file /var/lib/caelus-station/station-key.json
caelus-station register \
  --key-file /var/lib/caelus-station/station-key.json \
  --endpoint https://app.caelusmaritime.dev \
  --label "MV-Horizon-Kit" \
  --kind ship

# 3. Giden-tek-yönlü imzalı gzip aktarıcıyı başlatın
caelus-station run \
  --key-file /var/lib/caelus-station/station-key.json \
  --udp 127.0.0.1:10110 \
  --endpoint https://app.caelusmaritime.dev \
  --batch-max 500 \
  --flush-ms 10000
```

### 4. Bant Genişliği Tüketimi (Starlink Dostu)
- 500 NMEA cümlesi gzip sıkıştırmasıyla ortalama **~9–14 KB** tutar.
- Yoğun bir boğazda dahi saatlik toplam veri kullanımı **< 2 MB/saat** (açık denizde **< 100 KB/saat**) düzeyindedir.

---

## English — Standalone Ship Kit Guide (IACS UR E26 / UR E27 Compliant)

Customer vessels crossing open oceans can share live surrounding AIS traffic with **CAELUS Network** over crew/Starlink internet using a completely standalone receive-only kit.

### 1. Mandatory Air-Gap from Bridge & Ship OT (IACS UR E26 / UR E27)
> **NON-NEGOTIABLE SAFETY & CYBER ISOLATION:** In alignment with **IACS UR E26** and **IACS UR E27** (mandatory for newbuilds contracted on or after 1 July 2024):
> - The CAELUS Ship Kit MUST **NEVER** connect to bridge navigation systems, the ship's own AIS transponder, ECDIS, VDR, the NMEA 0183/2000 backbone, or any ship OT network.
> - It uses its **own independent receive-only VHF whip antenna** (no RF transmit capability) and independent power supply.
> - Network connectivity is **strictly limited to the isolated crew Wi-Fi / Starlink internet VLAN**.
> - Traffic is **100% outbound-only HTTPS (TCP 443)** carrying Ed25519-signed gzip batches. No inbound listening ports are exposed on the network.

### 2. Kit Components
- Standalone RX-only USB AIS receiver or RTL-SDR V4 + Raspberry Pi 4/5
- Dedicated 162 MHz VHF whip antenna on bridge wing / external deck (never tapped into the vessel's navigation VHF splitter)
- Crew/Starlink Ethernet or Wi-Fi uplink

### 3. Quick Start
```bash
# 1. User-installed external AIS-catcher streaming strictly to localhost UDP
AIS-catcher -u 127.0.0.1 10110 -q

# 2. Generate local Ed25519 key pair & register as kind=ship
caelus-station keygen --key-file /var/lib/caelus-station/station-key.json
caelus-station register \
  --key-file /var/lib/caelus-station/station-key.json \
  --endpoint https://app.caelusmaritime.dev \
  --label "MV-Horizon-Kit" \
  --kind ship

# 3. Start outbound-only signed gzip forwarder
caelus-station run \
  --key-file /var/lib/caelus-station/station-key.json \
  --udp 127.0.0.1:10110 \
  --endpoint https://app.caelusmaritime.dev \
  --batch-max 500 \
  --flush-ms 10000
```

### 4. Bandwidth Footprint (Starlink-Friendly)
- Each gzipped 500-sentence batch is **~9–14 KB** on the wire.
- Typical usage: **< 100 KB/hour** in open ocean, **< 2 MB/hour** in dense coastal straits.
