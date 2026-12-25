/**
 * CAELUS Desktop — Signed-In Company AIS Station Registration (`POST /api/v1/desktop/station/register`).
 *
 * Unlike anonymous CLI registration (`POST /api/v1/network/stations/register`), this endpoint
 * strictly requires a signed-in user session (`caelus_sid` cookie) and verified D1 `memberships`
 * linkage, verifies the device's Ed25519 signature over `CAELUS-AIS-REGISTER-V1`, blocks
 * cross-company station hijacking (`409 STATION_OWNED_BY_OTHER_COMPANY`), and links the station
 * to the caller's verified company so `GET /api/v1/network/my-stations` immediately lists it
 * and unlocks `company_pro_unlocked` once contributor thresholds are met (`S4`).
 */
import { jsonResponse, type PagesContext } from '../../../_shared';
import { assertSameOrigin, currentUser, HttpError } from '../../company/_auth';
import {
  buildRegisterSignMessage,
  deriveStationId,
  isTimestampWithinSkew,
  isValidEd25519PubkeyHex,
  roundPublicCoord,
  verifyEd25519SignatureHex,
} from '../../network/_crypto';
import { ensureCaelusNetworkSchema } from '../../network/_schema';

export interface DesktopStationRegisterBody {
  station_id?: string;
  pubkey_hex: string;
  timestamp_utc: string;
  signature_hex: string;
  company_id?: string;
  label?: string;
  station_kind?: 'shore' | 'ship' | 'desktop';
  lat?: number | null;
  lon?: number | null;
  location_opt_in?: boolean;
}

const PRIVATE_HEADERS: Record<string, string> = {
  Vary: 'Cookie',
  'Cache-Control': 'no-store',
};

function privateJson(data: unknown, status = 200): Response {
  return jsonResponse(data, status, PRIVATE_HEADERS);
}

export async function onRequestPost(
  context: PagesContext,
  opts: { nowFn?: () => number } = {}
): Promise<Response> {
  try {
    assertSameOrigin(context.request);
  } catch (err) {
    if (err instanceof HttpError) {
      return privateJson({ ok: false, error: err.code, ...err.details }, err.status);
    }
    throw err;
  }

  const db = context.env?.DB;
  if (!db) {
    return privateJson({ ok: false, error: 'NETWORK_DB_UNBOUND' }, 503);
  }
  await ensureCaelusNetworkSchema(db);

  const user = await currentUser(db, context.request);
  if (!user) {
    return privateJson({ ok: false, error: 'AUTH_REQUIRED' }, 401);
  }

  let body: Partial<DesktopStationRegisterBody>;
  try {
    const raw = (await context.request.json()) as unknown;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return privateJson({ ok: false, error: 'INVALID_JSON' }, 400);
    }
    body = raw as Partial<DesktopStationRegisterBody>;
  } catch {
    return privateJson({ ok: false, error: 'INVALID_JSON' }, 400);
  }

  const requestedCompanyId =
    typeof body.company_id === 'string' && body.company_id.trim().length > 0
      ? body.company_id.trim()
      : null;

  let verifiedCompanyId: string | null = null;
  if (requestedCompanyId) {
    const mem = await db
      .prepare('SELECT company_id FROM memberships WHERE company_id = ? AND user_id = ?')
      .bind(requestedCompanyId, user.id)
      .first<{ company_id: string }>();
    if (!mem?.company_id) {
      return privateJson({ ok: false, error: 'COMPANY_MEMBERSHIP_REQUIRED' }, 403);
    }
    verifiedCompanyId = mem.company_id;
  } else {
    const mem = await db
      .prepare('SELECT company_id FROM memberships WHERE user_id = ? ORDER BY created_at ASC LIMIT 1')
      .bind(user.id)
      .first<{ company_id: string }>();
    if (!mem?.company_id) {
      return privateJson({ ok: false, error: 'COMPANY_MEMBERSHIP_REQUIRED' }, 403);
    }
    verifiedCompanyId = mem.company_id;
  }

  const pubkeyHex = String(body.pubkey_hex ?? '').trim().toLowerCase();
  const timestampUtc = String(body.timestamp_utc ?? '').trim();
  const signatureHex = String(body.signature_hex ?? '').trim().toLowerCase();

  if (!isValidEd25519PubkeyHex(pubkeyHex)) {
    return privateJson({ ok: false, error: 'INVALID_ED25519_PUBKEY' }, 422);
  }

  const nowMs = (opts.nowFn ?? Date.now)();
  if (!isTimestampWithinSkew(timestampUtc, nowMs, 300_000)) {
    return privateJson({ ok: false, error: 'CLOCK_SKEW_EXCEEDED' }, 401);
  }

  const canonicalMsg = buildRegisterSignMessage(pubkeyHex, timestampUtc);
  const sigValid = await verifyEd25519SignatureHex(pubkeyHex, canonicalMsg, signatureHex);
  if (!sigValid) {
    return privateJson({ ok: false, error: 'INVALID_SIGNATURE' }, 401);
  }

  const stationId = await deriveStationId(pubkeyHex);
  if (typeof body.station_id === 'string' && body.station_id.trim().length > 0) {
    if (body.station_id.trim() !== stationId) {
      return privateJson({ ok: false, error: 'STATION_ID_MISMATCH' }, 400);
    }
  }

  const rawKind = String(body.station_kind ?? 'desktop').trim().toLowerCase();
  const stationKind: 'shore' | 'ship' | 'desktop' =
    rawKind === 'shore' || rawKind === 'ship' ? rawKind : 'desktop';
  const trimmedLabel = typeof body.label === 'string' ? body.label.trim().slice(0, 64) : '';
  const label = trimmedLabel.length > 0 ? trimmedLabel : null;

  const lat =
    typeof body.lat === 'number' && Number.isFinite(body.lat) && body.lat >= -90 && body.lat <= 90
      ? body.lat
      : null;
  const lon =
    typeof body.lon === 'number' && Number.isFinite(body.lon) && body.lon >= -180 && body.lon <= 180
      ? body.lon
      : null;
  const optIn = Boolean(body.location_opt_in);
  const latRounded = lat !== null ? roundPublicCoord(lat) : null;
  const lonRounded = lon !== null ? roundPublicCoord(lon) : null;
  const exactLat = optIn && lat !== null ? Number(lat.toFixed(5)) : null;
  const exactLon = optIn && lon !== null ? Number(lon.toFixed(5)) : null;

  const existing = await db
    .prepare('SELECT id, company_id, status FROM network_stations WHERE id = ?')
    .bind(stationId)
    .first<{ id: string; company_id: string | null; status: string }>();

  if (existing && existing.company_id && existing.company_id !== verifiedCompanyId) {
    return privateJson({ ok: false, error: 'STATION_OWNED_BY_OTHER_COMPANY' }, 409);
  }

  const nowIso = new Date(nowMs).toISOString();
  if (existing) {
    await db
      .prepare(
        `UPDATE network_stations
            SET label = COALESCE(?, label),
                station_kind = ?,
                company_id = ?,
                lat_rounded = COALESCE(?, lat_rounded),
                lon_rounded = COALESCE(?, lon_rounded),
                exact_lat = CASE WHEN ? = 1 THEN ? ELSE NULL END,
                exact_lon = CASE WHEN ? = 1 THEN ? ELSE NULL END,
                location_opt_in = ?
          WHERE id = ?`
      )
      .bind(
        label,
        stationKind,
        verifiedCompanyId,
        latRounded,
        lonRounded,
        optIn ? 1 : 0,
        exactLat,
        optIn ? 1 : 0,
        exactLon,
        optIn ? 1 : 0,
        stationId
      )
      .run();
  } else {
    await db
      .prepare(
        `INSERT INTO network_stations
          (id, pubkey_hex, company_id, label, station_kind, lat_rounded, lon_rounded, exact_lat, exact_lon, location_opt_in, status, created_utc)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?)`
      )
      .bind(
        stationId,
        pubkeyHex,
        verifiedCompanyId,
        label,
        stationKind,
        latRounded,
        lonRounded,
        exactLat,
        exactLon,
        optIn ? 1 : 0,
        nowIso
      )
      .run();
  }

  return privateJson(
    {
      ok: true,
      station_id: stationId,
      pubkey_hex: pubkeyHex,
      station_kind: stationKind,
      company_id: verifiedCompanyId,
      linked_company: true,
      public_lat: optIn && exactLat !== null ? exactLat : latRounded,
      public_lon: optIn && exactLon !== null ? exactLon : lonRounded,
      location_opt_in: optIn,
      status: existing?.status ?? 'active',
      registered_utc: nowIso,
    },
    200
  );
}
