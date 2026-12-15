/**
 * Pure 4D physical solar azimuth/elevation math without Three.js dependency.
 */
export interface SolarAngleCore {
  readonly utcEpochMs: number;
  readonly elevationDeg: number;
  readonly azimuthDeg: number;
  readonly sunDirectionTuple: readonly [number, number, number];
  readonly nightFactor: number;
  readonly twilightFactor: number;
  readonly isColregsNight: boolean;
}

export function computePhysicalSolarAngleCore(
  utcEpochMs: number,
  latDeg: number,
  lonDeg: number
): SolarAngleCore {
  const date = new Date(utcEpochMs);
  const startOfYear = Date.UTC(date.getUTCFullYear(), 0, 1);
  const dayOfYear = Math.floor((utcEpochMs - startOfYear) / 86_400_000) + 1;
  const utcHours =
    date.getUTCHours() +
    date.getUTCMinutes() / 60 +
    date.getUTCSeconds() / 3600;

  const gamma = ((2 * Math.PI) / 365) * (dayOfYear - 1 + (utcHours - 12) / 24);

  const eqTime =
    229.18 *
    (0.000075 +
      0.001868 * Math.cos(gamma) -
      0.032077 * Math.sin(gamma) -
      0.014615 * Math.cos(2 * gamma) -
      0.040849 * Math.sin(2 * gamma));

  const decl =
    0.006918 -
    0.399912 * Math.cos(gamma) +
    0.070257 * Math.sin(gamma) -
    0.006758 * Math.cos(2 * gamma) +
    0.000907 * Math.sin(2 * gamma) -
    0.002697 * Math.cos(3 * gamma) +
    0.00148 * Math.sin(3 * gamma);

  const trueSolarTimeMin = ((utcHours * 60 + eqTime + 4 * lonDeg) % 1440 + 1440) % 1440;
  const hourAngleDeg = trueSolarTimeMin / 4 - 180;
  const haRad = (hourAngleDeg * Math.PI) / 180;
  const latRad = (latDeg * Math.PI) / 180;

  const sinEl = Math.max(
    -1,
    Math.min(1, Math.sin(latRad) * Math.sin(decl) + Math.cos(latRad) * Math.cos(decl) * Math.cos(haRad))
  );
  const elRad = Math.asin(sinEl);
  const elevationDeg = (elRad * 180) / Math.PI;

  const cosAz = Math.max(
    -1,
    Math.min(
      1,
      (Math.sin(decl) - Math.sin(latRad) * sinEl) / Math.max(1e-5, Math.cos(latRad) * Math.cos(elRad))
    )
  );
  let azimuthDeg = (Math.acos(cosAz) * 180) / Math.PI;
  if (hourAngleDeg > 0) azimuthDeg = 360 - azimuthDeg;

  const azRad = (azimuthDeg * Math.PI) / 180;
  const sunY = Math.sin(elRad);
  const horiz = Math.cos(elRad);
  const rx = Math.sin(azRad) * horiz;
  const ry = Math.max(-0.4, sunY);
  const rz = -Math.cos(azRad) * horiz;
  const len = Math.hypot(rx, ry, rz) || 1;

  const nightFactor = Math.max(0, Math.min(1, (-elevationDeg + 2) / 14));
  const twilightFactor = Math.max(0, 1 - Math.abs(elevationDeg) / 10);

  return {
    utcEpochMs,
    elevationDeg: Number(elevationDeg.toFixed(2)),
    azimuthDeg: Number(azimuthDeg.toFixed(2)),
    sunDirectionTuple: [rx / len, ry / len, rz / len],
    nightFactor: Number(nightFactor.toFixed(3)),
    twilightFactor: Number(twilightFactor.toFixed(3)),
    isColregsNight: elevationDeg < 0,
  };
}
