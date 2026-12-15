# CAELUS Ağı — Kıyı Gönüllü İstasyonu Kurulum Rehberi / Shore Volunteer Station Guide

---

## Türkçe — Kıyı İstasyonu Kurulumu (Teknik Olmayan Kullanıcılar İçin)

Kıyıya yakın bir ev, ofis veya liman noktasından AIS sinyallerini alarak küresel **CAELUS Ağı**'na katkı sağlayabilir ve karşılığında **ücretsiz CAELUS Pro** kazanabilirsiniz.

### 1. Gerekli Donanım (Yaklaşık 60–90 USD, Tek Seferlik)
- **Bilgisayar:** Raspberry Pi 4 / 5 (veya eski bir Linux/Windows bilgisayar)
- **AIS Alıcı Dongle:** RTL-SDR Blog V4 (veya herhangi bir RTL2832U USB SDR alıcı)
- **Anten:** 162 MHz VHF deniz bandı anteni (balkona veya çatıya açık görüşle yerleştirin)
- **İnternet:** Standart ev/ofis interneti (sadece giden HTTPS 443; port açmaya gerek yok)

### 2. AIS-catcher Kurulumu (Ayrı Açık Kaynak Program)
`AIS-catcher` GPL-3.0 lisanslı bağımsız bir yazılımdır; CAELUS içine gömülmez ve ayrı bir işlem olarak sizin tarafınızdan kurulur. Sadece yerel bilgisayarda (`127.0.0.1:10110`) UDP üzerinden NMEA verisi gönderir:

```bash
# Raspberry Pi / Debian / Ubuntu üzerinde AIS-catcher kurulumu
sudo apt update && sudo apt install -y rtl-sdr
# AIS-catcher resmi kurulum betiği veya paketini kurun (https://github.com/jvde-github/AIS-catcher)
# Ardından sadece yerel UDP 10110 portuna akış verin:
AIS-catcher -u 127.0.0.1 10110 -q
```

### 3. `caelus-station` Kurulumu (Şifresiz, E-postasız Ed25519 Kimlik)
Şifre veya e-posta gerekmez. `caelus-station` yerel cihazınızda bir Ed25519 anahtar çifti üretir; sunucuya **yalnızca açık anahtar** gönderilir:

```bash
# 1. Anahtar oluşturun ve istasyonu kaydedin (konum varsayılan olarak 0.1° hassasiyete yuvarlanır)
caelus-station keygen --key-file /var/lib/caelus-station/station-key.json
caelus-station register \
  --key-file /var/lib/caelus-station/station-key.json \
  --endpoint https://app.caelusmaritime.dev \
  --label "Cesme-Kiyi-01" \
  --kind shore \
  --lat 38.32 \
  --lon 26.30

# 2. Systemd servisi ve otomatik güncelleme zamanlayıcısını etkinleştirin
sudo cp deploy/station/caelus-station.service /etc/systemd/system/
sudo cp deploy/station/caelus-station-update.service /etc/systemd/system/
sudo cp deploy/station/caelus-station-update.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now caelus-station.service caelus-station-update.timer
```

### 4. Gizlilik ve Katkı Programı (Ücretsiz CAELUS Pro)
- **Gizlilik:** Açık kapsam haritasında istasyon konumunuz açık izniniz (`--opt-in-exact-location`) olmadıkça **0.1° (~11 km)** hassasiyete yuvarlanır. Adınız, e-postanız veya ev adresiniz asla yayımlanmaz.
- **CAELUS Pro Eşiği:** Son 7 günde ortalama **günde en az 10 tekil gemi** ve **%90 veya üzeri çalışma süresi** sağlayan istasyonlar bağlı hesapta **CAELUS Pro** statüsünü otomatik açar. Durumunuzu uygulamadaki **Boğazlar → CAELUS Ağı → İstasyonum** sekmesinden takip edebilirsiniz.

---

## English — Shore Volunteer Station Guide (For Non-Technical Hosts)

Receive live VHF AIS signals from a coastal home, office, or harbour and share them with **CAELUS Network** to unlock **free CAELUS Pro**.

### 1. Hardware Checklist (~$60–90 USD one-time)
- **Host computer:** Raspberry Pi 4 / 5 (or any spare Linux/Windows PC)
- **USB SDR receiver:** RTL-SDR Blog V4 (or compatible RTL2832U receiver)
- **Antenna:** 162 MHz marine VHF whip antenna mounted with clear line of sight to the sea
- **Internet:** Standard broadband (outbound-only HTTPS port 443; no inbound firewall rules or port forwarding needed)

### 2. Install `AIS-catcher` Separately (GPL-3.0 Boundary)
`AIS-catcher` is a separate GPL-3.0 programme installed by the host; CAELUS never links or bundles it. Configure it to stream standard NMEA 0183 sentences to localhost UDP port `10110`:

```bash
sudo apt update && sudo apt install -y rtl-sdr
# Install AIS-catcher from https://github.com/jvde-github/AIS-catcher
AIS-catcher -u 127.0.0.1 10110 -q
```

### 3. Install & Register `caelus-station` (No Password, No Email)
`caelus-station` creates a local Ed25519 key pair using `caelus_vault` and registers only its public key:

```bash
caelus-station keygen --key-file /var/lib/caelus-station/station-key.json
caelus-station register \
  --key-file /var/lib/caelus-station/station-key.json \
  --endpoint https://app.caelusmaritime.dev \
  --label "Piraeus-Shore-01" \
  --kind shore \
  --lat 37.94 \
  --lon 23.64

sudo cp deploy/station/caelus-station.service /etc/systemd/system/
sudo cp deploy/station/caelus-station-update.service /etc/systemd/system/
sudo cp deploy/station/caelus-station-update.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now caelus-station.service caelus-station-update.timer
```

### 4. Privacy & Contributor Programme (Free CAELUS Pro)
- **Privacy:** Unless you pass `--opt-in-exact-location`, your station appears on the public coverage map rounded to **0.1° (~11 km)**. Operator identity is never published.
- **CAELUS Pro Unlock:** Stations maintaining at least **10 unique vessels/day (7-day average)** and **90% uptime over 7 days** automatically unlock **CAELUS Pro** for their linked account. Check live progress in **Straits → CAELUS Network → My Station**.
