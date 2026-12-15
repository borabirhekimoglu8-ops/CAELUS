/**
 * CAELUS Ağı — Passwordless Station Registration (`POST /api/v1/network/stations/register`).
 *
 * A station generates an Ed25519 keypair locally (`caelus_vault` or WebCrypto), signs a
 * registration claim (`CAELUS-AIS-REGISTER-V1\n<pubkey_hex>\n<timestamp_utc>`), and registers
 * ONLY its public key. Linked to the caller's company account when signed in, otherwise anonymous.
 */
import { jsonResponse, type PagesContext } from '../../_shared';
import { currentUser } from '../company/_auth';
import {
  buildRegisterSignMessage,
  deriveStationId,
  isTimestampWithinSkew,
  isValidEd25519PubkeyHex,
  roundPublicCoord,
  verifyEd25519SignatureHex,
} from './_crypto';
import { ensureCaelusNetworkSchema } from './_schema';

export interface RegisterStationPayload {
  pubkey_hex: string;
  timestamp_utc: string;
  signature_hex: string;
  label?: string;
  station_kind?: 'shore' | 'ship' | 'desktop';
  lat?: number | null;
  lon?: number | null;
  location_opt_in?: boolean;
}

export async function onRequestPost(
  context: PagesContext,
  opts: { nowFn?: () => number } = {}
): Promise<Response> {
  const db = context.env?.DB;
  if (!db) {
    return jsonResponse({ ok: false, error: 'NETWORK_DB_UNBOUND' }, 503);
  }
  await ensureCaelusNetworkSchema(db);

  let body: Partial<RegisterStationPayload>;
  try {
    body = (await context.request.json()) as Partial<RegisterStationPayload>;
  } catch {
    return jsonResponse({ ok: false, error: 'INVALID_JSON' }, 400);
  }

  const pubkeyHex = String(body.pubkey_hex ?? '').trim().toLowerCase();
  const timestampUtc = String(body.timestamp_utc ?? '').trim();
  const signatureHex = String(body.signature_hex ?? '').trim().toLowerCase();

  if (!isValidEd25519PubkeyHex(pubkeyHex)) {
    return jsonResponse({ ok: false, error: 'INVALID_ED25519_PUBKEY' }, 422);
  }
  const nowMs = (opts.nowFn ?? Date.now)();
  if (!isTimestampWithinSkew(timestampUtc, nowMs, 300_000)) {
    return jsonResponse({ ok: false, error: 'CLOCK_SKEW_EXCEEDED' }, 401);
  }

  const canonicalMsg = buildRegisterSignMessage(pubkeyHex, timestampUtc);
  const sigValid = await verifyEd25519SignatureHex(pubkeyHex, canonicalMsg, signatureHex);
  if (!sigValid) {
    return jsonResponse({ ok: false, error: 'INVALID_SIGNATURE' }, 401);
  }

  const stationId = await deriveStationId(pubkeyHex);
  const rawKind = String(body.station_kind ?? 'shore').trim().toLowerCase();
  const stationKind: 'shore' | 'ship' | 'desktop' =
    rawKind === 'ship' || rawKind === 'desktop' ? rawKind : 'shore';
  const label = body.label ? String(body.label).trim().slice(0, 64) : null;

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

  // Tie station to the signed-in company account if the caller has a valid session; otherwise anonymous.
  let companyId: string | null = null;
  try {
    const user = await currentUser(db, context.request);
    if (user) {
      const mem = await db
        .prepare('SELECT company_id FROM memberships WHERE user_id = ? ORDER BY created_at ASC LIMIT 1')
        .bind(user.id)
        .first<{ company_id: string }>();
      companyId = mem?.company_id ?? null;
    }
  } catch {
    // `users`/`memberships` tables may not exist on a minimal D1 test instance.
  }

  const nowIso = new Date(nowMs).toISOString();
  const existing = await db
    .prepare('SELECT id, company_id, status FROM network_stations WHERE id = ?')
    .bind(stationId)
    .first<{ id: string; company_id: string | null; status: string }>();

  if (existing) {
    await db
      .prepare(
        `UPDATE network_stations
            SET label = COALESCE(?, label),
                station_kind = ?,
                company_id = COALESCE(?, company_id),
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
        companyId,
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
        companyId,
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

  return jsonResponse(
    {
      ok: true,
      station_id: stationId,
      pubkey_hex: pubkeyHex,
      station_kind: stationKind,
      linked_company: Boolean(companyId || existing?.company_id),
      public_lat: optIn && exactLat !== null ? exactLat : latRounded,
      public_lon: optIn && exactLon !== null ? exactLon : lonRounded,
      location_opt_in: optIn,
      status: existing?.status ?? 'active',
      registered_utc: nowIso,
    },
    existing ? 200 : 201
  );
}
