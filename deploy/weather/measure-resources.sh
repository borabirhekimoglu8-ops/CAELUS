#!/usr/bin/env bash
# CAELUS Track 0 — ASUS (or any Ubuntu host) resource measurement for the self-hosted Open-Meteo.
# Run on the host after `docker compose up -d` in /opt/caelus-weather:
#   sudo bash deploy/weather/measure-resources.sh /opt/caelus-weather
# Prints real numbers only: data disk use, one timed sync with peak RAM/CPU of the sync,
# and steady RAM/CPU of the serving container. Paste the output into the PR or the setup guide.
set -euo pipefail
DIR="${1:-/opt/caelus-weather}"
cd "$DIR"
MODELS="ncep_gfs025,ecmwf_ifs025,ncep_gfswave025,ecmwf_wam025"
VARS="temperature_2m,wind_speed_10m,wind_direction_10m,wind_gusts_10m,pressure_msl,precipitation,visibility,weather_code,wave_height,wave_direction,wave_period,swell_wave_height,swell_wave_direction,swell_wave_period,wind_wave_height,sea_surface_temperature,ocean_current_velocity,ocean_current_direction"

echo "== host"
uname -sr; nproc; free -h | sed -n 1,2p; df -h "$DIR" | tail -1

echo "== disk before sync"
du -sh "$DIR/data" 2>/dev/null || echo "data: empty"

echo "== timed sync (same command as caelus-weather-sync.service)"
STATS=$(mktemp)
( while true; do docker stats --no-stream --format '{{.Name}} {{.MemUsage}} {{.CPUPerc}}' caelus-open-meteo >> "$STATS" 2>/dev/null; sleep 2; done ) &
POLL=$!
START=$(date +%s)
docker compose exec -T open-meteo openmeteo-api sync "$MODELS" "$VARS" --past-days 2
END=$(date +%s)
kill "$POLL" 2>/dev/null || true
echo "sync wall time: $((END-START)) s"
echo "peak during sync (container mem / cpu%):"
sort -k2 -h "$STATS" | tail -1
sort -t' ' -k5 -n "$STATS" | tail -1

echo "== disk after sync"
du -sh "$DIR/data"

echo "== steady (serving, 3 samples 10 s apart)"
for _ in 1 2 3; do docker stats --no-stream --format '{{.Name}} {{.MemUsage}} {{.CPUPerc}}' caelus-open-meteo caelus-wx-guard caelus-wx-tunnel; sleep 10; done
rm -f "$STATS"
