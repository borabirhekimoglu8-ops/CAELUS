/**
 * CAELUS OS · Dalga 2 · Modül 5 — AIS Spoofing & GNSS Jamming Kinematik Tespit Motoru
 *
 * Tamamen deterministik fizik kuralları (ML yok, ağ yok):
 *   IMPOSSIBLE_SPEED          ardışık iki konum arasında ima edilen hız > azami fiziksel hız
 *   IMPOSSIBLE_ACCELERATION   |Δv/Δt| > azami ivme (SOG varsa SOG'dan, yoksa ima edilen hızdan)
 *   SOG_POSITION_MISMATCH     beyan edilen SOG ile konumdan türetilen hız tutarsız
 *   POSITION_ON_LAND          konum kara poligonu içinde (enjekte edilen LandMask)
 *   CIRCULAR_SPOOF_PATTERN    Kåsa çember uydurma: düşük artık + ≥ 360° kümülatif dönüş + küçük yarıçap
 *   MMSI_CLONE                aynı MMSI'nin zamanda örtüşen ≥ 2 kinematik olarak ayrık izi
 *   INVALID_MMSI              9 hane değil / gemi istasyonu MID aralığı (2xx–7xx) dışında
 *   POSITION_FREEZE           SOG ≥ eşik iken konum donuk (GNSS karıştırma / bayat çözüm)
 *   COMMON_POINT_CONVERGENCE  ≥ 3 farklı seyir halindeki MMSI aynı dakikada < 100 m (spoofing kümesi)
 */
import { haversineMeters, MPS_PER_KNOT, toLocalMeters } from '../math/geo';
import { pickLocaleText } from '../../i18n/activeLocale';

export interface AisFix {
  mmsi: string;
  timestampMs: number;
  lat: number;
  lon: number;
  sogKnots?: number;
  cogDeg?: number;
}

export interface LandMask {
  isLand(lat: number, lon: number): boolean;
}

export type SpoofRuleId =
  | 'IMPOSSIBLE_SPEED'
  | 'IMPOSSIBLE_ACCELERATION'
  | 'SOG_POSITION_MISMATCH'
  | 'POSITION_ON_LAND'
  | 'CIRCULAR_SPOOF_PATTERN'
  | 'MMSI_CLONE'
  | 'INVALID_MMSI'
  | 'POSITION_FREEZE'
  | 'COMMON_POINT_CONVERGENCE';

export type Severity = 'info' | 'medium' | 'high' | 'critical';

export interface SpoofAlert {
  rule: SpoofRuleId;
  severity: Severity;
  mmsi: string;
  atMs: number;
  measured: number;
  threshold: number;
  unit: string;
  detailTr: string;
}

export interface SpoofDetectorConfig {
  maxSpeedKnots: number;
  maxAccelMps2: number;
  minDtSeconds: number;
  positionNoiseMeters: number;
  sogMismatchKnots: number;
  sogMismatchRatio: number;
  circleWindow: number;
  circleMaxRadiusM: number;
  circleMaxRelResidual: number;
  freezeMinSogKnots: number;
  freezeMinMinutes: number;
  cloneMinFixesPerTrack: number;
  convergenceRadiusM: number;
  convergenceMinVessels: number;
  convergenceMinSogKnots: number;
}

/**
 * Varsayılanlar gerekçeleri:
 *  • 60 kn — en hızlı ticari HSC feribotların (~40–50 kn) üstünde güvenli pay.
 *  • 0,5 m/s² — konvansiyonel gemiler ≪ 0,1 m/s²; HSC tam gaz ivmesi dahi bu sınırın altında kalır.
 *  • 50 m gürültü tabanı — tipik GNSS + AIS konum çözünürlüğü (1/10000 dk ≈ 0,19 m) üstü jitter.
 */
export const DEFAULT_SPOOF_CONFIG: SpoofDetectorConfig = {
  maxSpeedKnots: 60,
  maxAccelMps2: 0.5,
  minDtSeconds: 5,
  positionNoiseMeters: 50,
  sogMismatchKnots: 8,
  sogMismatchRatio: 0.6,
  circleWindow: 16,
  circleMaxRadiusM: 9260, // 5 nm
  circleMaxRelResidual: 0.08,
  freezeMinSogKnots: 3,
  freezeMinMinutes: 5,
  cloneMinFixesPerTrack: 3,
  convergenceRadiusM: 100,
  convergenceMinVessels: 3,
  convergenceMinSogKnots: 2,
};

export interface VesselSpoofReport {
  mmsi: string;
  fixCount: number;
  trackCount: number;
  riskScore: number;
  verdictTr: 'Clean' | 'Suspicious' | 'Spoofed Track' | 'Temiz' | 'Şüpheli' | 'Sahte İz (Spoofing)';
  alerts: SpoofAlert[];
}

export interface SpoofDetectionResult {
  vessels: VesselSpoofReport[];
  alerts: SpoofAlert[];
  evaluatedFixes: number;
}

// ───────────────────────── Kara maskesi (GeoJSON) ─────────────────────────

type Ring = number[][];

function pointInRing(lon: number, lat: number, ring: Ring): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0];
    const yi = ring[i][1];
    const xj = ring[j][0];
    const yj = ring[j][1];
    if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** GeoJSON Polygon/MultiPolygon FeatureCollection'dan ışın-atma (ray casting) kara maskesi. */
export function createGeoJsonLandMask(geojson: any): LandMask {
  const polys: { bbox: [number, number, number, number]; rings: Ring[] }[] = [];
  const addPoly = (rings: Ring[]) => {
    if (!rings.length) return;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const [x, y] of rings[0]) {
      minX = Math.min(minX, x); maxX = Math.max(maxX, x);
      minY = Math.min(minY, y); maxY = Math.max(maxY, y);
    }
    polys.push({ bbox: [minX, minY, maxX, maxY], rings });
  };
  const visit = (g: any) => {
    if (!g) return;
    if (g.type === 'FeatureCollection') g.features.forEach((f: any) => visit(f.geometry));
    else if (g.type === 'Feature') visit(g.geometry);
    else if (g.type === 'Polygon') addPoly(g.coordinates);
    else if (g.type === 'MultiPolygon') g.coordinates.forEach((p: Ring[]) => addPoly(p));
    else if (g.type === 'GeometryCollection') g.geometries.forEach(visit);
  };
  visit(geojson);
  return {
    isLand(lat: number, lon: number): boolean {
      for (const p of polys) {
        const [a, b, c, d] = p.bbox;
        if (lon < a || lon > c || lat < b || lat > d) continue;
        if (!pointInRing(lon, lat, p.rings[0])) continue;
        let inHole = false;
        for (let h = 1; h < p.rings.length; h++) if (pointInRing(lon, lat, p.rings[h])) inHole = true;
        if (!inHole) return true;
      }
      return false;
    },
  };
}

// ───────────────────────── Yardımcılar ─────────────────────────

/** ITU-R M.585: gemi istasyonu MMSI = MID(3) + 6 hane; MID ilk hanesi 2–7. */
export function classifyMmsi(mmsi: string): { valid: boolean; kind: 'ship' | 'coast_station' | 'sar_aircraft' | 'aids_to_navigation' | 'sart_mob_epirb' | 'invalid' } {
  if (!/^\d{9}$/.test(mmsi)) return { valid: false, kind: 'invalid' };
  if (/^[2-7]/.test(mmsi)) return { valid: true, kind: 'ship' };
  if (mmsi.startsWith('00')) return { valid: true, kind: 'coast_station' };
  if (mmsi.startsWith('111')) return { valid: true, kind: 'sar_aircraft' };
  if (mmsi.startsWith('99')) return { valid: true, kind: 'aids_to_navigation' };
  if (/^97[024]/.test(mmsi)) return { valid: true, kind: 'sart_mob_epirb' };
  return { valid: false, kind: 'invalid' };
}

/** Kåsa cebirsel çember uydurma — {cx, cy, r, rmsResidual}. */
export function fitCircleKasa(pts: { x: number; y: number }[]): { cx: number; cy: number; r: number; rms: number } | null {
  const n = pts.length;
  if (n < 3) return null;
  let sx = 0, sy = 0, sxx = 0, syy = 0, sxy = 0, sz = 0, sxz = 0, syz = 0;
  for (const { x, y } of pts) {
    const z = x * x + y * y;
    sx += x; sy += y; sxx += x * x; syy += y * y; sxy += x * y; sz += z; sxz += x * z; syz += y * z;
  }
  // [sxx sxy sx; sxy syy sy; sx sy n] · [D E F]ᵀ = −[sxz syz sz]ᵀ
  const M = [
    [sxx, sxy, sx, -sxz],
    [sxy, syy, sy, -syz],
    [sx, sy, n, -sz],
  ];
  for (let c = 0; c < 3; c++) {
    let piv = c;
    for (let r = c + 1; r < 3; r++) if (Math.abs(M[r][c]) > Math.abs(M[piv][c])) piv = r;
    if (Math.abs(M[piv][c]) < 1e-9) return null;
    [M[c], M[piv]] = [M[piv], M[c]];
    for (let r = 0; r < 3; r++) {
      if (r === c) continue;
      const f = M[r][c] / M[c][c];
      for (let k = c; k < 4; k++) M[r][k] -= f * M[c][k];
    }
  }
  const D = M[0][3] / M[0][0];
  const E = M[1][3] / M[1][1];
  const F = M[2][3] / M[2][2];
  const cx = -D / 2;
  const cy = -E / 2;
  const r2 = cx * cx + cy * cy - F;
  if (!(r2 > 0)) return null;
  const r = Math.sqrt(r2);
  let acc = 0;
  for (const p of pts) {
    const e = Math.hypot(p.x - cx, p.y - cy) - r;
    acc += e * e;
  }
  return { cx, cy, r, rms: Math.sqrt(acc / n) };
}

function sweptCentralAngleRad(pts: { x: number; y: number }[], cx: number, cy: number): number {
  let total = 0;
  let prev = Math.atan2(pts[0].y - cy, pts[0].x - cx);
  for (let i = 1; i < pts.length; i++) {
    const cur = Math.atan2(pts[i].y - cy, pts[i].x - cx);
    let d = cur - prev;
    while (d > Math.PI) d -= 2 * Math.PI;
    while (d < -Math.PI) d += 2 * Math.PI;
    total += d;
    prev = cur;
  }
  return total;
}

const SEVERITY_POINTS: Record<Severity, number> = { info: 2, medium: 10, high: 25, critical: 40 };

// ───────────────────────── Ana dedektör ─────────────────────────

export function detectAisSpoofing(
  fixes: AisFix[],
  options: { landMask?: LandMask; config?: Partial<SpoofDetectorConfig> } = {}
): SpoofDetectionResult {
  const cfg: SpoofDetectorConfig = { ...DEFAULT_SPOOF_CONFIG, ...options.config };
  const byMmsi = new Map<string, AisFix[]>();
  for (const f of fixes) {
    if (!Number.isFinite(f.lat) || !Number.isFinite(f.lon) || Math.abs(f.lat) > 90 || Math.abs(f.lon) > 180) continue;
    const arr = byMmsi.get(f.mmsi) ?? [];
    arr.push(f);
    byMmsi.set(f.mmsi, arr);
  }
  const all: SpoofAlert[] = [];
  const reports: VesselSpoofReport[] = [];
  const maxMps = cfg.maxSpeedKnots * MPS_PER_KNOT;

  for (const [mmsi, raw] of [...byMmsi.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const seq = [...raw].sort((a, b) => a.timestampMs - b.timestampMs || a.lat - b.lat || a.lon - b.lon);
    const alerts: SpoofAlert[] = [];
    const push = (a: Omit<SpoofAlert, 'mmsi'>) => alerts.push({ ...a, mmsi });

    const cls = classifyMmsi(mmsi);
    if (!cls.valid) {
      push({
        rule: 'INVALID_MMSI',
        severity: 'high',
        atMs: seq[0].timestampMs,
        measured: mmsi.length,
        threshold: 9,
        unit: pickLocaleText({ tr: 'hane', en: 'digits' }),
        detailTr: pickLocaleText({
          tr: `MMSI "${mmsi}" ITU-R M.585 biçimine uymuyor.`,
          en: `MMSI "${mmsi}" does not conform to ITU-R M.585 format.`,
        }),
      });
    } else if (cls.kind !== 'ship') {
      push({
        rule: 'INVALID_MMSI',
        severity: 'info',
        atMs: seq[0].timestampMs,
        measured: 0,
        threshold: 0,
        unit: '-',
        detailTr: pickLocaleText({
          tr: `MMSI gemi istasyonu değil (${cls.kind}).`,
          en: `MMSI is not a ship station (${cls.kind}).`,
        }),
      });
    }

    // 1) Kinematik iz ayrıştırma (klon tespiti için)
    const tracks: AisFix[][] = [];
    const trackOf = new Map<AisFix, number>();
    for (const f of seq) {
      let bestIdx = -1;
      let bestDist = Infinity;
      tracks.forEach((t, idx) => {
        const last = t[t.length - 1];
        const dist = haversineMeters(last.lat, last.lon, f.lat, f.lon);
        const dt = (f.timestampMs - last.timestampMs) / 1000;
        const reachable = dist <= cfg.positionNoiseMeters || (dt > 0 && dist / dt <= maxMps);
        if (reachable && dist < bestDist) {
          bestDist = dist;
          bestIdx = idx;
        }
      });
      if (bestIdx < 0) {
        tracks.push([f]);
        trackOf.set(f, tracks.length - 1);
      } else {
        tracks[bestIdx].push(f);
        trackOf.set(f, bestIdx);
      }
    }
    const solid = tracks.filter((t) => t.length >= cfg.cloneMinFixesPerTrack);
    let cloneConfirmed = false;
    for (let i = 0; i < solid.length && !cloneConfirmed; i++) {
      for (let j = i + 1; j < solid.length && !cloneConfirmed; j++) {
        const a0 = solid[i][0].timestampMs, a1 = solid[i][solid[i].length - 1].timestampMs;
        const b0 = solid[j][0].timestampMs, b1 = solid[j][solid[j].length - 1].timestampMs;
        if (Math.max(a0, b0) < Math.min(a1, b1)) {
          cloneConfirmed = true;
          const sep = haversineMeters(solid[i][0].lat, solid[i][0].lon, solid[j][0].lat, solid[j][0].lon);
          push({
            rule: 'MMSI_CLONE',
            severity: 'critical',
            atMs: Math.max(a0, b0),
            measured: sep / 1852,
            threshold: 0,
            unit: pickLocaleText({ tr: 'nm ayrım', en: 'nm sep' }),
            detailTr: pickLocaleText({
              tr: `Aynı MMSI zamanda örtüşen ${solid.length} ayrık iz yayınlıyor (≈${(sep / 1852).toFixed(1)} nm ayrım).`,
              en: `Same MMSI broadcasting ${solid.length} time-overlapping distinct tracks (~${(sep / 1852).toFixed(1)} nm separation).`,
            }),
          });
        }
      }
    }

    // 2) Ham ardışık çiftlerde imkânsız hız
    let suppressed = 0;
    for (let i = 1; i < seq.length; i++) {
      const a = seq[i - 1];
      const b = seq[i];
      const dist = haversineMeters(a.lat, a.lon, b.lat, b.lon);
      if (dist <= cfg.positionNoiseMeters) continue;
      const dt = (b.timestampMs - a.timestampMs) / 1000;
      const v = dt > 0 ? dist / dt : Infinity;
      if (v > maxMps) {
        if (cloneConfirmed && trackOf.get(a) !== trackOf.get(b)) {
          suppressed++;
          continue;
        }
        const kn = v / MPS_PER_KNOT;
        push({
          rule: 'IMPOSSIBLE_SPEED',
          severity: 'high',
          atMs: b.timestampMs,
          measured: Number.isFinite(kn) ? kn : 1e9,
          threshold: cfg.maxSpeedKnots,
          unit: 'kn',
          detailTr: pickLocaleText({
            tr: `${(dist / 1852).toFixed(2)} nm sıçrama ${dt.toFixed(0)} s içinde (ima edilen ${Number.isFinite(kn) ? kn.toFixed(0) : '∞'} kn).`,
            en: `${(dist / 1852).toFixed(2)} nm jump in ${dt.toFixed(0)} s (implied ${Number.isFinite(kn) ? kn.toFixed(0) : '∞'} kn).`,
          }),
        });
      }
    }

    // 3) İz içi ivme, SOG uyumsuzluğu, donma, kara
    for (const t of tracks) {
      for (let i = 1; i < t.length; i++) {
        const a = t[i - 1];
        const b = t[i];
        const dt = (b.timestampMs - a.timestampMs) / 1000;
        const dist = haversineMeters(a.lat, a.lon, b.lat, b.lon);
        if (dt >= cfg.minDtSeconds && a.sogKnots !== undefined && b.sogKnots !== undefined) {
          const acc = (Math.abs(b.sogKnots - a.sogKnots) * MPS_PER_KNOT) / dt;
          if (acc > cfg.maxAccelMps2) {
            push({
              rule: 'IMPOSSIBLE_ACCELERATION',
              severity: 'high',
              atMs: b.timestampMs,
              measured: acc,
              threshold: cfg.maxAccelMps2,
              unit: 'm/s²',
              detailTr: pickLocaleText({
                tr: `SOG ${a.sogKnots}→${b.sogKnots} kn, ${dt.toFixed(0)} s içinde.`,
                en: `SOG ${a.sogKnots}→${b.sogKnots} kn in ${dt.toFixed(0)} s.`,
              }),
            });
          }
        } else if (i >= 2 && a.sogKnots === undefined) {
          const p = t[i - 2];
          const dt1 = (a.timestampMs - p.timestampMs) / 1000;
          if (dt1 >= cfg.minDtSeconds && dt >= cfg.minDtSeconds) {
            const v1 = haversineMeters(p.lat, p.lon, a.lat, a.lon) / dt1;
            const v2 = dist / dt;
            const acc = Math.abs(v2 - v1) / ((dt1 + dt) / 2);
            const noiseFloor = (2 * cfg.positionNoiseMeters) / Math.min(dt1, dt);
            if (acc > cfg.maxAccelMps2 && Math.abs(v2 - v1) > noiseFloor) {
              push({
                rule: 'IMPOSSIBLE_ACCELERATION',
                severity: 'high',
                atMs: b.timestampMs,
                measured: acc,
                threshold: cfg.maxAccelMps2,
                unit: 'm/s²',
                detailTr: pickLocaleText({
                  tr: `Konumdan türetilen hız ${(v1 / MPS_PER_KNOT).toFixed(1)}→${(v2 / MPS_PER_KNOT).toFixed(1)} kn.`,
                  en: `Position-derived speed ${(v1 / MPS_PER_KNOT).toFixed(1)}→${(v2 / MPS_PER_KNOT).toFixed(1)} kn.`,
                }),
              });
            }
          }
        }
        if (dt >= 60 && dist > 4 * cfg.positionNoiseMeters && a.sogKnots !== undefined && b.sogKnots !== undefined) {
          const implied = dist / dt / MPS_PER_KNOT;
          const reported = (a.sogKnots + b.sogKnots) / 2;
          const diff = Math.abs(implied - reported);
          if (diff > cfg.sogMismatchKnots && diff / Math.max(implied, reported, 1) > cfg.sogMismatchRatio) {
            push({
              rule: 'SOG_POSITION_MISMATCH',
              severity: 'medium',
              atMs: b.timestampMs,
              measured: diff,
              threshold: cfg.sogMismatchKnots,
              unit: 'kn',
              detailTr: pickLocaleText({
                tr: `Beyan SOG ${reported.toFixed(1)} kn, konumdan türetilen ${implied.toFixed(1)} kn.`,
                en: `Reported SOG ${reported.toFixed(1)} kn vs position-derived ${implied.toFixed(1)} kn.`,
              }),
            });
          }
        }
      }
      // Donma: SOG ≥ eşik iken konum sabit
      let runStart = 0;
      for (let i = 1; i <= t.length; i++) {
        const same =
          i < t.length &&
          haversineMeters(t[i].lat, t[i].lon, t[runStart].lat, t[runStart].lon) < 1 &&
          (t[i].sogKnots ?? 0) >= cfg.freezeMinSogKnots;
        if (!same) {
          const durMin = (t[i - 1].timestampMs - t[runStart].timestampMs) / 60000;
          if (i - 1 > runStart && durMin >= cfg.freezeMinMinutes && (t[runStart].sogKnots ?? 0) >= cfg.freezeMinSogKnots) {
            push({
              rule: 'POSITION_FREEZE',
              severity: 'medium',
              atMs: t[i - 1].timestampMs,
              measured: durMin,
              threshold: cfg.freezeMinMinutes,
              unit: pickLocaleText({ tr: 'dk', en: 'min' }),
              detailTr: pickLocaleText({
                tr: `SOG ≥ ${cfg.freezeMinSogKnots} kn iken konum ${durMin.toFixed(1)} dk donuk (GNSS karıştırma/bayat çözüm).`,
                en: `Position frozen for ${durMin.toFixed(1)} min while SOG >= ${cfg.freezeMinSogKnots} kn (GNSS jamming / stale fix).`,
              }),
            });
          }
          runStart = i;
        }
      }
      // Çember deseni (Kåsa uydurma + merkez etrafında taranan açı ≥ 324°)
      if (t.length >= cfg.circleWindow) {
        const winSizes = [...new Set([cfg.circleWindow, Math.min(t.length, 24), Math.min(t.length, 36)])].filter(
          (w) => w >= cfg.circleWindow && w <= t.length
        );
        let circleDetectedOnTrack = false;
        for (const winLen of winSizes) {
          if (circleDetectedOnTrack) break;
          for (let s = 0; s + winLen <= t.length; ) {
            const win = t.slice(s, s + winLen);
            const lat0 = win[0].lat;
            const lon0 = win[0].lon;
            const pts = win.map((f) => toLocalMeters(f.lat, f.lon, lat0, lon0));
            const fit = fitCircleKasa(pts);
            const swept = fit ? Math.abs(sweptCentralAngleRad(pts, fit.cx, fit.cy)) : 0;
            if (fit && fit.r <= cfg.circleMaxRadiusM && fit.r > cfg.positionNoiseMeters && fit.rms / fit.r <= cfg.circleMaxRelResidual && swept >= 1.8 * Math.PI) {
              push({
                rule: 'CIRCULAR_SPOOF_PATTERN',
                severity: 'critical',
                atMs: win[win.length - 1].timestampMs,
                measured: fit.r,
                threshold: cfg.circleMaxRadiusM,
                unit: pickLocaleText({ tr: 'm yarıçap', en: 'm radius' }),
                detailTr: pickLocaleText({
                  tr: `Düzenli dairesel iz: r=${fit.r.toFixed(0)} m, artık/r=${(fit.rms / fit.r).toFixed(3)}, süpürülen açı ${((swept / Math.PI) * 180).toFixed(0)}°.`,
                  en: `Regular circular track: r=${fit.r.toFixed(0)} m, residual/r=${(fit.rms / fit.r).toFixed(3)}, swept angle ${((swept / Math.PI) * 180).toFixed(0)}°.`,
                }),
              });
              circleDetectedOnTrack = true;
              s += winLen;
            } else {
              s += Math.max(1, Math.floor(winLen / 4));
            }
          }
        }
      }
    }
    if (options.landMask) {
      for (const f of seq) {
        if (options.landMask.isLand(f.lat, f.lon)) {
          push({
            rule: 'POSITION_ON_LAND',
            severity: 'high',
            atMs: f.timestampMs,
            measured: 1,
            threshold: 0,
            unit: pickLocaleText({ tr: 'kara', en: 'land' }),
            detailTr: pickLocaleText({
              tr: `Konum (${f.lat.toFixed(4)}, ${f.lon.toFixed(4)}) kara poligonu içinde.`,
              en: `Position (${f.lat.toFixed(4)}, ${f.lon.toFixed(4)}) falls inside land polygon.`,
            }),
          });
        }
      }
    }
    if (suppressed > 0) {
      alerts.forEach((a) => {
        if (a.rule === 'MMSI_CLONE') {
          a.detailTr += pickLocaleText({
            tr: ` (${suppressed} izler arası hız ihlali klonla açıklandı)`,
            en: ` (${suppressed} cross-track speed violation(s) explained by cloning)`,
          });
        }
      });
    }
    reports.push({ mmsi, fixCount: seq.length, trackCount: tracks.length, riskScore: 0, verdictTr: pickLocaleText({ tr: 'Temiz', en: 'Clean' }), alerts });
  }

  // 4) Çapraz gemi yakınsama (ortak sahte nokta)
  const buckets = new Map<string, AisFix[]>();
  for (const f of fixes) {
    if ((f.sogKnots ?? 0) < cfg.convergenceMinSogKnots) continue;
    const key = `${Math.floor(f.timestampMs / 60000)}`;
    const arr = buckets.get(key) ?? [];
    arr.push(f);
    buckets.set(key, arr);
  }
  const flagged = new Set<string>();
  for (const [, group] of buckets) {
    for (const f of group) {
      const near = new Set<string>([f.mmsi]);
      for (const g of group) if (g.mmsi !== f.mmsi && haversineMeters(f.lat, f.lon, g.lat, g.lon) <= cfg.convergenceRadiusM) near.add(g.mmsi);
      if (near.size >= cfg.convergenceMinVessels) {
        for (const m of near) {
          const key = `${m}@${Math.floor(f.timestampMs / 60000)}`;
          if (flagged.has(key)) continue;
          flagged.add(key);
          const rep = reports.find((r) => r.mmsi === m);
          rep?.alerts.push({
            rule: 'COMMON_POINT_CONVERGENCE',
            severity: 'high',
            mmsi: m,
            atMs: f.timestampMs,
            measured: near.size,
            threshold: cfg.convergenceMinVessels,
            unit: pickLocaleText({ tr: 'gemi', en: 'vessels' }),
            detailTr: pickLocaleText({
              tr: `${near.size} seyir halindeki gemi aynı dakikada ${cfg.convergenceRadiusM} m içinde (ortak sahte GNSS noktası).`,
              en: `${near.size} underway vessels within ${cfg.convergenceRadiusM} m in the same minute (shared spoofed GNSS point).`,
            }),
          });
        }
      }
    }
  }

  for (const rep of reports) {
    rep.alerts.sort((a, b) => a.atMs - b.atMs || a.rule.localeCompare(b.rule));
    // Kural başına en yüksek etkiyi bir kez + tekrar başına küçük artış say
    const perRule = new Map<SpoofRuleId, number>();
    for (const a of rep.alerts) perRule.set(a.rule, (perRule.get(a.rule) ?? 0) + 1);
    let score = 0;
    for (const [rule, count] of perRule) {
      const sev = rep.alerts.find((a) => a.rule === rule)!.severity;
      score += SEVERITY_POINTS[sev] + Math.min(10, count - 1);
    }
    rep.riskScore = Math.min(100, score);
    rep.verdictTr =
      rep.riskScore >= 40
        ? pickLocaleText({ tr: 'Sahte İz (Spoofing)', en: 'Spoofed Track' })
        : rep.riskScore >= 10
          ? pickLocaleText({ tr: 'Şüpheli', en: 'Suspicious' })
          : pickLocaleText({ tr: 'Temiz', en: 'Clean' });
    all.push(...rep.alerts);
  }
  return { vessels: reports, alerts: all, evaluatedFixes: fixes.length };
}
