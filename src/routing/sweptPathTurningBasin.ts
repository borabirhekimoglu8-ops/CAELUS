import type { GlobalPort, TurningBasinSpec } from '../contracts';

const EARTH_RADIUS_M = 6371008.8;

function destPointMeters(
  lonDeg: number,
  latDeg: number,
  bearingDeg: number,
  distanceMeters: number
): [number, number] {
  const angDist = distanceMeters / EARTH_RADIUS_M;
  const brng = (bearingDeg * Math.PI) / 180;
  const lat1 = (latDeg * Math.PI) / 180;
  const lon1 = (lonDeg * Math.PI) / 180;

  const sinLat1 = Math.sin(lat1);
  const cosLat1 = Math.cos(lat1);
  const sinAng = Math.sin(angDist);
  const cosAng = Math.cos(angDist);

  const sinLat2 = sinLat1 * cosAng + cosLat1 * sinAng * Math.cos(brng);
  const lat2 = Math.asin(Math.max(-1, Math.min(1, sinLat2)));
  const y = Math.sin(brng) * sinAng * cosLat1;
  const x = cosAng - sinLat1 * sinLat2;
  const lon2 = lon1 + Math.atan2(y, x);

  return [
    Number(((lon2 * 180) / Math.PI).toFixed(6)),
    Number(((lat2 * 180) / Math.PI).toFixed(6)),
  ];
}

/**
 * Rıhtım ve Manevra Süpürme Alanı (Swept-Path & Turning Basin):
 * Seçilen geminin tam boyuna göre liman havzasındaki 2.5 × LOA çaplı (1.25 × LOA yarıçaplı)
 * gerçek metre ölçekli dönüş dairesini ve rüzgâr sürüklenme (leeway) vektörünü hesaplar.
 */
export function computePortTurningBasinAndDrift(params: {
  port: GlobalPort;
  vesselLoaMeters: number;
  windSpeedKnots?: number;
  windFromDirectionDeg?: number;
}): TurningBasinSpec {
  const loa = Math.max(24, params.vesselLoaMeters);
  const diameterMeters = Number((2.5 * loa).toFixed(2));
  const radiusMeters = Number((1.25 * loa).toFixed(2));

  // Manevra havzası merkezi: rıhtım ile mendirek çıkışı arasındaki korunaklı iç havza
  const centerLon = Number((params.port.lon * 0.65 + params.port.breakwaterExit[0] * 0.35).toFixed(6));
  const centerLat = Number((params.port.lat * 0.65 + params.port.breakwaterExit[1] * 0.35).toFixed(6));
  const centerCoord: [number, number] = [centerLon, centerLat];

  const segments = 48;
  const polygonRing: [number, number][] = [];
  for (let i = 0; i <= segments; i++) {
    const bearing = (i / segments) * 360;
    polygonRing.push(destPointMeters(centerLon, centerLat, bearing, radiusMeters));
  }

  const windKn = params.windSpeedKnots ?? 14.0;
  const windFromDeg = params.windFromDirectionDeg ?? 315;
  // Rüzgârın gemiyi sürüklediği yön (rüzgâr geliş açısı + 180°)
  const driftHeadingDeg = (windFromDeg + 180) % 360;
  const driftSpeedKnots = Number((windKn * 0.045).toFixed(2));
  const driftVectorLengthMeters = Math.max(radiusMeters * 1.35, windKn * 12);

  const toCoord = destPointMeters(
    centerLon,
    centerLat,
    driftHeadingDeg,
    driftVectorLengthMeters
  );

  return {
    portUnlocode: params.port.unlocode,
    centerCoord,
    diameterMeters,
    radiusMeters,
    polygonRing,
    windDriftVector: {
      fromCoord: centerCoord,
      toCoord,
      driftSpeedKnots,
      driftHeadingDeg,
    },
  };
}

