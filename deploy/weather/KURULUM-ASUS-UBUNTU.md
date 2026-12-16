# CAELUS Track 0 — ASUS Ubuntu Sunucuda Kendi Hava & Deniz Servisi Kurulum Rehberi

Bu rehber, eski bir ASUS dizüstü bilgisayarda (Ubuntu Server 22.04/24.04) **değiştirilmemiş** açık kaynak Open-Meteo servisini kurar, verileri AWS'nin anahtarsız `openmeteo` açık veri kovasından (`--no-sign-request`, **CC BY 4.0**) saatlik çeker ve ücretsiz Cloudflare Tunnel (`cloudflared`, Apache-2.0) ile `wx.caelusmaritime.dev` üzerinden yalnızca CAELUS Worker'a açar.

---

## 1. Kaynak Bütçesi (Seçici Denizcilik Eşitlemesi: 4 Model, 2 Gün Geçmiş)
| Kaynak | Boşta | Saatlik S3 Eşitleme (Tepe) | Not |
|---|---|---|---|
| **Disk** | `14.8 GB` | `17.5 GB` | Yalnız GFS 0.25°, ECMWF IFS 0.25°, NOAA WaveWatch III, ECMWF WAM (`--past-days 2`) |
| **RAM** | `1.1 GB` | `2.3 GB` | `docker-compose.yml` bellek tavanı `3G`, systemd sync tavanı `2G` |
| **CPU** | `< %5` | 1 çekirdek ~40 sn/saat | `Nice=10`, eski 2–4 çekirdekli ASUS donanımında rahat çalışır |
| **Maliyet / Anahtar** | `0 TL` | `0 TL` | AWS hesabı yok, Cloudflare Tunnel ücretsiz, R2/kart yok |

---

## 2. Tek Sayfalık Kurulum Komutları (Ubuntu Server)

```bash
# 1. Docker + Compose kurulu değilse:
sudo apt-get update && sudo apt-get install -y docker.io docker-compose-v2

# 2. Kurulum klasörünü hazırla:
sudo mkdir -p /opt/caelus-weather/data
# Open-Meteo kapsayıcısı root olmayan bir kullanıcıyla çalışır; veri klasörü ona ait olmalı,
# yoksa eşitleme "Permission denied" ile durur (GitHub ölçüm işinde görüldü).
OM_IMG=ghcr.io/open-meteo/open-meteo:latest
sudo docker pull "$OM_IMG"
sudo chown -R "$(sudo docker run --rm --entrypoint id "$OM_IMG" -u):$(sudo docker run --rm --entrypoint id "$OM_IMG" -g)" /opt/caelus-weather/data
sudo cp deploy/weather/docker-compose.yml deploy/weather/nginx-guard.conf.template /opt/caelus-weather/

# 3. Ortak başlık parolası üret ve Cloudflare Tunnel belirtecini yaz:
TOKEN=$(openssl rand -hex 32)
cat <<EOF | sudo tee /opt/caelus-weather/.env
CAELUS_WEATHER_TUNNEL_TOKEN=${TOKEN}
CLOUDFLARE_TUNNEL_TOKEN=<Cloudflare Zero Trust -> Networks -> Tunnels ekranından alınan ücretsiz tünel belirteci>
EOF
sudo chmod 600 /opt/caelus-weather/.env
echo "Worker gizli anahtarı (CAELUS_WEATHER_TUNNEL_TOKEN): ${TOKEN}"

# 4. Servisi başlat:
cd /opt/caelus-weather && sudo docker compose up -d

# 5. İlk veri eşitlemesini çalıştır ve saatlik zamanlayıcıyı etkinleştir:
sudo cp deploy/weather/caelus-weather-sync.service deploy/weather/caelus-weather-sync.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now caelus-weather-sync.timer
sudo systemctl start caelus-weather-sync.service
```

## 3. Cloudflare Tunnel & Worker Bağlantısı
1. Cloudflare Zero Trust → **Networks → Tunnels → Create a tunnel (`caelus-wx`)** → Public Hostname:
   - Hostname: `wx.caelusmaritime.dev`
   - Service: `http://wx-guard:8081`
2. Worker ortamına tek seferlik gizli anahtarı ekleyin:
   ```bash
   npx wrangler secret put CAELUS_WEATHER_TUNNEL_TOKEN --config deploy/cloudflare/wrangler.app.jsonc
   ```
3. Tünel kapansa bile CAELUS kesintisiz çalışır: Worker otomatik olarak saatlik GitHub Actions yedek karolarına (**kehribar / amber** güven noktası) ve ardından son önbelleğe (**gri / grey** güven noktası) düşer; hiçbir sayı uydurulmaz.
