/**
 * CAELUS OS · Dalga 2 · Jeodezik yardımcılar (WGS-84 küresel yaklaşım)
 */

/** IUGG ortalama yer yarıçapı (m). */
export const EARTH_MEAN_RADIUS_M = 6_371_008.8;
/** 1 uluslararası deniz mili (m) — tanım gereği. */
export const METERS_PER_NM = 1852;
/** 1 knot = 1852 m / 3600 s. */
export const MPS_PER_KNOT = 1852 / 3600;

const DEG = Math.PI / 180;

/** Haversine büyük daire mesafesi (metre). */
export function haversineMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const dLat = (lat2 - lat1) * DEG;
  const dLon = (lon2 - lon1) * DEG;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * DEG) * Math.cos(lat2 * DEG) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return 2 * EARTH_MEAN_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(a)));
}

export function haversineNm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  return haversineMeters(lat1, lon1, lat2, lon2) / METERS_PER_NM;
}

/** Başlangıç kerterizi (0..360°, gerçek kuzeyden saat yönü). */
export function initialBearingDeg(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const p1 = lat1 * DEG;
  const p2 = lat2 * DEG;
  const dl = (lon2 - lon1) * DEG;
  const y = Math.sin(dl) * Math.cos(p2);
  const x = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl);
  return (Math.atan2(y, x) / DEG + 360) % 360;
}

/** Yerel teğet düzlem (ENU) projeksiyonu — küçük alanlar (< ~50 km) için metre cinsinden x/y. */
export function toLocalMeters(lat: number, lon: number, lat0: number, lon0: number): { x: number; y: number } {
  return {
    x: (lon - lon0) * DEG * EARTH_MEAN_RADIUS_M * Math.cos(lat0 * DEG),
    y: (lat - lat0) * DEG * EARTH_MEAN_RADIUS_M,
  };
}

/** Bir noktadan kerteriz ve mesafeyle hedef nokta (büyük daire). */
export function destinationPoint(lat: number, lon: number, bearingDeg: number, distanceM: number): { lat: number; lon: number } {
  const delta = distanceM / EARTH_MEAN_RADIUS_M;
  const theta = bearingDeg * DEG;
  const p1 = lat * DEG;
  const l1 = lon * DEG;
  const p2 = Math.asin(Math.sin(p1) * Math.cos(delta) + Math.cos(p1) * Math.sin(delta) * Math.cos(theta));
  const l2 = l1 + Math.atan2(Math.sin(theta) * Math.sin(delta) * Math.cos(p1), Math.cos(delta) - Math.sin(p1) * Math.sin(p2));
  return { lat: p2 / DEG, lon: (((l2 / DEG + 540) % 360) - 180) };
}
