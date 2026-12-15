/**
 * CAELUS Ağı — Signed Gzip NMEA Batch Ingest (`POST /api/v1/network/ingest`).
 *
 * Accepts up to 500 raw NMEA AIVDM/AIVDO sentences (gzip or JSON), verifies Ed25519 signature,
 * enforces clock skew and replay protection (monotonic `seq` + `network_replay_nonces`),
 * decodes ITU-R M.1371 types 1/2/3/5/18/19/21/24/27, filters implausible/spoofed targets,
 * auto-quarantines poisoned stations, aggregates positions per vessel per minute before D1 batch writes,
 * forwards decoded vessels to the Task 02 AIS router (`caelus-network`) and Task 05 Sea Memory,
 * and evaluates the 7-day Contributor Programme CAELUS Pro unlock (`>= 10 vessels/day` & `>= 90% uptime`).
 */
import { jsonResponse, type D1DatabaseLike, type PagesContext } from '../../_shared';
import { writeFact } from '../agents/_sea_memory';
import { VESSEL_IDENTITY_TTL_S } from '../agents/vesselIdentity';
import { TRAFFIC_AIS_TTL_S } from '../agents/traffic';
import { verifyImoCheckDigit } from '../fleet/imo/[imo]/harvest-and-forge';
import { upsertHotCaelusNetworkPositions } from '../ais/_providers/caelusNetwork';
import type { AisPosition } from '../ais/_providers/types';
import { decodeAivdmBatch, type DecodedAisMessage } from './_aivdm';
import {
  buildIngestSignMessage,
  isTimestampWithinSkew,
  roundPublicCoord,
  sha256HexUtf8,
  verifyEd25519SignatureHex,
} from './_crypto';
import {
  checkAisPlausibility,
  evaluateStationQuarantine,
  haversineNm,
  type PlausibilityDropReason,
} from './_plausibility';
import { ensureCaelusNetworkSchema } from './_schema';

export const MAX_SENTENCES_PER_BATCH = 500;
export const MAX_DECOMPRESSED_BODY_BYTES = 512 * 1024;
export const PRO_UNLOCK_MIN_VESSELS_PER_DAY = 10;
export const PRO_UNLOCK_MIN_UPTIME_RATIO = 0.9;
export const PRO_UNLOCK_WINDOW_HOURS = 168; // 7 days
export const CAELUS_NETWORK_COVERAGE_URL = 'https://app.caelusmaritime.dev/api/v1/network/coverage';

interface IngestBatchBody {
  station_id: string;
  station_clock_utc: string;
  seq: number;
  signature_hex: string;
  station_pos?: { lat?: number; lon?: number; opt_in?: boolean } | null;
  sentences: string[];
}

interface StationRow {
  id: string;
  pubkey_hex: string;
  company_id: string | null;
  status: 'active' | 'quarantined';
  quarantine_reason: string | null;
  implausible_streak: number;
  lat_rounded: number | null;
  lon_rounded: number | null;
  exact_lat: number | null;
  exact_lon: number | null;
  location_opt_in: number;
  max_range_nm: number;
  last_batch_seq: number;
}

interface ExistingVesselRow {
  mmsi: string;
  imo: string | null;
  name: string | null;
  call_sign: string | null;
  ship_type: number | null;
  nav_status: number | null;
  lat: number;
  lon: number;
  sog_kn: number | null;
  cog_deg: number | null;
  heading_deg: number | null;
  draught_m: number | null;
  destination: string | null;
  eta: string | null;
  length_m: number | null;
  beam_m: number | null;
  minute_bucket: number;
  reported_utc: string;
}

// Per-isolate anonymous rate limiter: 12 batches/min anonymous, 60 batches/min company-linked
const stationRateBuckets = new Map<string, { windowMin: number; count: number }>();

export function resetIngestRateLimiterForTests(): void {
  stationRateBuckets.clear();
}

function checkStationRateLimit(stationId: string, linkedCompany: boolean, nowMs: number): boolean {
  const windowMin = Math.floor(nowMs / 60_000);
  const limit = linkedCompany ? 60 : 12;
  const entry = stationRateBuckets.get(stationId);
  if (!entry || entry.windowMin !== windowMin) {
    stationRateBuckets.set(stationId, { windowMin, count: 1 });
    return true;
  }
  if (entry.count >= limit) return false;
  entry.count += 1;
  return true;
}

async function readPossiblyGzippedJson(request: Request): Promise<
  | { ok: true; data: Partial<IngestBatchBody> }
  | { ok: false; status: number; error: string }
> {
  const enc = (request.headers.get('Content-Encoding') || '').trim().toLowerCase();
  try {
    let rawText: string;
    if (enc === 'gzip' || enc === 'x-gzip') {
      const compressed = await request.arrayBuffer();
      if (compressed.byteLength > MAX_DECOMPRESSED_BODY_BYTES) {
        return { ok: false, status: 413, error: 'PAYLOAD_TOO_LARGE' };
      }
      if (typeof DecompressionStream === 'undefined') {
        return { ok: false, status: 415, error: 'GZIP_DECOMPRESSION_UNSUPPORTED' };
      }
      const stream = new Response(compressed).body!.pipeThrough(new DecompressionStream('gzip'));
      const reader = stream.getReader();
      const chunks: Uint8Array[] = [];
      let total = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          total += value.byteLength;
          if (total > MAX_DECOMPRESSED_BODY_BYTES) {
            await reader.cancel();
            return { ok: false, status: 413, error: 'DECOMPRESSED_PAYLOAD_TOO_LARGE' };
          }
          chunks.push(value);
        }
      }
      const merged = new Uint8Array(total);
      let offset = 0;
      for (const c of chunks) {
        merged.set(c, offset);
        offset += c.byteLength;
      }
      rawText = new TextDecoder().decode(merged);
    } else {
      rawText = await request.text();
      if (rawText.length > MAX_DECOMPRESSED_BODY_BYTES) {
        return { ok: false, status: 413, error: 'PAYLOAD_TOO_LARGE' };
      }
    }
    const parsed = JSON.parse(rawText) as Partial<IngestBatchBody>;
    if (!parsed || typeof parsed !== 'object') {
      return { ok: false, status: 400, error: 'INVALID_JSON' };
    }
    return { ok: true, data: parsed };
  } catch {
    return { ok: false, status: 400, error: 'INVALID_JSON_OR_GZIP' };
  }
}

export interface ContributorProEvaluation {
  active_hours_7d: number;
  uptime_7d_ratio: number;
  uptime_7d_pct: number;
  avg_unique_vessels_per_day: number;
  pro_unlocked: boolean;
}

export async function evaluateContributorProStatus(
  db: D1DatabaseLike,
  stationId: string,
  nowMs: number
): Promise<ContributorProEvaluation> {
  const cutoffIso = new Date(nowMs - PRO_UNLOCK_WINDOW_HOURS * 3_600_000).toISOString().slice(0, 13);
  const rows = await db
    .prepare(
      `SELECT hour_bucket, messages_ok, unique_mmsis_json
         FROM network_station_hourly
        WHERE station_id = ? AND hour_bucket >= ?
        ORDER BY hour_bucket DESC
        LIMIT 168`
    )
    .bind(stationId, cutoffIso)
    .all<{ hour_bucket: string; messages_ok: number; unique_mmsis_json: string }>();

  const list = rows.results ?? [];
  let activeHours = 0;
  const vesselsByDay = new Map<string, Set<string>>();
  for (const r of list) {
    if ((r.messages_ok ?? 0) > 0) activeHours += 1;
    const day = r.hour_bucket.slice(0, 10);
    let set = vesselsByDay.get(day);
    if (!set) {
      set = new Set<string>();
      vesselsByDay.set(day, set);
    }
    try {
      const arr = JSON.parse(r.unique_mmsis_json || '[]') as unknown;
      if (Array.isArray(arr)) {
        for (const m of arr) {
          if (typeof m === 'string') set.add(m);
        }
      }
    } catch {
      // ignore corrupted bucket json
    }
  }

  let sumDailyUnique = 0;
  for (const s of vesselsByDay.values()) sumDailyUnique += s.size;
  const avgUniquePerDay = Number((sumDailyUnique / 7).toFixed(2));
  const uptimeRatio = Math.min(1, activeHours / PRO_UNLOCK_WINDOW_HOURS);
  const uptimePct = Number((uptimeRatio * 100).toFixed(1));
  const proUnlocked =
    avgUniquePerDay >= PRO_UNLOCK_MIN_VESSELS_PER_DAY &&
    uptimeRatio >= PRO_UNLOCK_MIN_UPTIME_RATIO;

  return {
    active_hours_7d: activeHours,
    uptime_7d_ratio: Number(uptimeRatio.toFixed(4)),
    uptime_7d_pct: uptimePct,
    avg_unique_vessels_per_day: avgUniquePerDay,
    pro_unlocked: proUnlocked,
  };
}

export async function onRequestPost(
  context: PagesContext,
  opts: { nowFn?: () => number } = {}
): Promise<Response> {
  const startedMs = Date.now();
  const nowMs = (opts.nowFn ?? Date.now)();
  const nowIso = new Date(nowMs).toISOString();
  const db = context.env?.DB;
  if (!db) {
    return jsonResponse({ ok: false, error: 'NETWORK_DB_UNBOUND' }, 503);
  }
  await ensureCaelusNetworkSchema(db);

  const decodedBody = await readPossiblyGzippedJson(context.request);
  if (!decodedBody.ok) {
    return jsonResponse({ ok: false, error: decodedBody.error }, decodedBody.status);
  }
  const body = decodedBody.data;

  const stationId = String(body.station_id ?? '').trim();
  const stationClockUtc = String(body.station_clock_utc ?? '').trim();
  const seq = Number(body.seq);
  const signatureHex = String(body.signature_hex ?? '').trim().toLowerCase();
  const sentences = Array.isArray(body.sentences) ? body.sentences.map(String) : [];

  if (!/^stn_[0-9a-f]{24}$/.test(stationId)) {
    return jsonResponse({ ok: false, error: 'INVALID_STATION_ID' }, 422);
  }
  if (!Number.isInteger(seq) || seq < 1) {
    return jsonResponse({ ok: false, error: 'INVALID_SEQUENCE_NUMBER' }, 422);
  }
  if (sentences.length === 0) {
    return jsonResponse({ ok: false, error: 'EMPTY_BATCH' }, 422);
  }
  if (sentences.length > MAX_SENTENCES_PER_BATCH) {
    return jsonResponse(
      { ok: false, error: 'BATCH_SIZE_EXCEEDED', max_sentences: MAX_SENTENCES_PER_BATCH },
      422
    );
  }
  if (!isTimestampWithinSkew(stationClockUtc, nowMs, 300_000)) {
    return jsonResponse({ ok: false, error: 'CLOCK_SKEW_EXCEEDED' }, 401);
  }

  const station = await db
    .prepare(
      `SELECT id, pubkey_hex, company_id, status, quarantine_reason, implausible_streak,
              lat_rounded, lon_rounded, exact_lat, exact_lon, location_opt_in, max_range_nm, last_batch_seq
         FROM network_stations WHERE id = ?`
    )
    .bind(stationId)
    .first<StationRow>();

  if (!station) {
    return jsonResponse({ ok: false, error: 'STATION_NOT_REGISTERED' }, 401);
  }

  if (!checkStationRateLimit(stationId, Boolean(station.company_id), nowMs)) {
    return jsonResponse({ ok: false, error: 'STATION_RATE_LIMITED' }, 429, { 'Retry-After': '60' });
  }

  // Verify Ed25519 signature over canonical ingest envelope
  const sentencesHash = await sha256HexUtf8(sentences.join('\n'));
  const canonicalMsg = buildIngestSignMessage(stationId, stationClockUtc, seq, sentencesHash);
  const sigOk = await verifyEd25519SignatureHex(station.pubkey_hex, canonicalMsg, signatureHex);
  if (!sigOk) {
    return jsonResponse({ ok: false, error: 'INVALID_SIGNATURE' }, 401);
  }

  // Replay protection: strictly monotonic sequence number + nonce hash uniqueness
  if (seq <= (station.last_batch_seq ?? 0)) {
    return jsonResponse(
      { ok: false, error: 'REPLAY_DETECTED', reason: 'NON_MONOTONIC_SEQ', last_seq: station.last_batch_seq },
      409
    );
  }
  const nonceHash = await sha256HexUtf8(`${stationId}|${stationClockUtc}|${seq}|${signatureHex}`);
  const existingNonce = await db
    .prepare('SELECT nonce_hash FROM network_replay_nonces WHERE station_id = ? AND nonce_hash = ?')
    .bind(stationId, nonceHash)
    .first();
  if (existingNonce) {
    return jsonResponse({ ok: false, error: 'REPLAY_DETECTED', reason: 'DUPLICATE_NONCE' }, 409);
  }

  // Update optional station position (respecting 0.1° rounding when opt_in is false)
  let stationLat = station.exact_lat ?? station.lat_rounded;
  let stationLon = station.exact_lon ?? station.lon_rounded;
  let updatedLatRounded = station.lat_rounded;
  let updatedLonRounded = station.lon_rounded;
  if (
    body.station_pos &&
    typeof body.station_pos.lat === 'number' &&
    typeof body.station_pos.lon === 'number' &&
    Number.isFinite(body.station_pos.lat) &&
    Number.isFinite(body.station_pos.lon) &&
    body.station_pos.lat >= -90 &&
    body.station_pos.lat <= 90 &&
    body.station_pos.lon >= -180 &&
    body.station_pos.lon <= 180
  ) {
    stationLat = body.station_pos.lat;
    stationLon = body.station_pos.lon;
    updatedLatRounded = roundPublicCoord(body.station_pos.lat);
    updatedLonRounded = roundPublicCoord(body.station_pos.lon);
  }

  // Record replay nonce even if station is already quarantined
  await db
    .prepare('INSERT OR IGNORE INTO network_replay_nonces (station_id, nonce_hash, received_utc) VALUES (?, ?, ?)')
    .bind(stationId, nonceHash, nowIso)
    .run();

  if (station.status === 'quarantined') {
    await db
      .prepare('UPDATE network_stations SET last_batch_seq = ?, last_seen_utc = ? WHERE id = ?')
      .bind(seq, nowIso, stationId)
      .run();
    return jsonResponse(
      {
        ok: true,
        station_id: stationId,
        quarantined: true,
        quarantine_reason: station.quarantine_reason,
        accepted_positions: 0,
        dropped: sentences.length,
        duration_ms: Date.now() - startedMs,
      },
      202
    );
  }

  // 1. Decode NMEA AIVDM/AIVDO batch (types 1/2/3/5/18/19/21/24/27)
  const decoded = decodeAivdmBatch(sentences);
  const staticByMmsi = new Map<string, Partial<DecodedAisMessage>>();
  const dynamicMessages: DecodedAisMessage[] = [];
  for (const m of decoded.messages) {
    if (m.messageType === 5 || m.messageType === 24) {
      const prev = staticByMmsi.get(m.mmsi) ?? {};
      staticByMmsi.set(m.mmsi, {
        ...prev,
        ...(m.imo ? { imo: m.imo } : {}),
        ...(m.callSign ? { callSign: m.callSign } : {}),
        ...(m.name ? { name: m.name } : {}),
        ...(m.shipType != null ? { shipType: m.shipType } : {}),
        ...(m.lengthM != null ? { lengthM: m.lengthM } : {}),
        ...(m.beamM != null ? { beamM: m.beamM } : {}),
        ...(m.draughtM != null ? { draughtM: m.draughtM } : {}),
        ...(m.destination ? { destination: m.destination } : {}),
        ...(m.eta ? { eta: m.eta } : {}),
      });
    } else {
      if (m.messageType === 19 || m.messageType === 21) {
        const prev = staticByMmsi.get(m.mmsi) ?? {};
        staticByMmsi.set(m.mmsi, {
          ...prev,
          ...(m.name ? { name: m.name } : {}),
          ...(m.shipType != null ? { shipType: m.shipType } : {}),
          ...(m.lengthM != null ? { lengthM: m.lengthM } : {}),
          ...(m.beamM != null ? { beamM: m.beamM } : {}),
        });
      }
      dynamicMessages.push(m);
    }
  }

  // Load existing vessel tracks for jump/merge checks in one query
  const uniqueCandidateMmsis = Array.from(
    new Set([...dynamicMessages.map((d) => d.mmsi), ...staticByMmsi.keys()])
  );
  const existingMap = new Map<string, ExistingVesselRow>();
  if (uniqueCandidateMmsis.length > 0) {
    const placeholders = uniqueCandidateMmsis.slice(0, 120).map(() => '?').join(',');
    const prevRows = await db
      .prepare(`SELECT * FROM network_vessel_positions WHERE mmsi IN (${placeholders})`)
      .bind(...uniqueCandidateMmsis.slice(0, 120))
      .all<ExistingVesselRow>();
    for (const r of prevRows.results ?? []) {
      existingMap.set(r.mmsi, r);
    }
  }

  // 2. Plausibility filtering + 1-minute per-vessel aggregation
  const minuteBucket = Math.floor(nowMs / 60_000);
  const dropReasons: Record<PlausibilityDropReason, number> = {
    invalid_mmsi: 0,
    invalid_coordinates: 0,
    implausible_speed: 0,
    position_on_land: 0,
    impossible_jump: 0,
  };
  let implausibleCount = 0;
  let maxBatchRangeNm = station.max_range_nm ?? 0;

  // Aggregated map: at most ONE write per vessel per minute
  const aggregatedPositions = new Map<
    string,
    {
      mmsi: string;
      imo: string | null;
      name: string | null;
      callSign: string | null;
      shipType: number | null;
      navStatus: number | null;
      lat: number;
      lon: number;
      sogKn: number | null;
      cogDeg: number | null;
      headingDeg: number | null;
      draughtM: number | null;
      destination: string | null;
      eta: string | null;
      lengthM: number | null;
      beamM: number | null;
      reportedUtc: string;
    }
  >();

  for (const msg of dynamicMessages) {
    const prevDb = existingMap.get(msg.mmsi);
    const mergedStatic = staticByMmsi.get(msg.mmsi);
    const effectiveShipType = msg.shipType ?? mergedStatic?.shipType ?? prevDb?.ship_type ?? null;
    const verdict = checkAisPlausibility({
      mmsi: msg.mmsi,
      lat: msg.lat,
      lon: msg.lon,
      sogKn: msg.sogKn,
      shipType: effectiveShipType,
      reportedUtc: stationClockUtc,
      previous: prevDb
        ? { lat: prevDb.lat, lon: prevDb.lon, reportedUtc: prevDb.reported_utc }
        : null,
    });
    if (!verdict.ok) {
      implausibleCount += 1;
      if (verdict.reason) dropReasons[verdict.reason] += 1;
      continue;
    }

    const lat = msg.lat!;
    const lon = msg.lon!;
    if (stationLat !== null && stationLon !== null) {
      const dist = haversineNm(stationLat, stationLon, lat, lon);
      if (dist <= 350 && dist > maxBatchRangeNm) {
        maxBatchRangeNm = Number(dist.toFixed(1));
      }
    }

    aggregatedPositions.set(msg.mmsi, {
      mmsi: msg.mmsi,
      imo: mergedStatic?.imo ?? prevDb?.imo ?? null,
      name: msg.name ?? mergedStatic?.name ?? prevDb?.name ?? null,
      callSign: mergedStatic?.callSign ?? prevDb?.call_sign ?? null,
      shipType: effectiveShipType,
      navStatus: msg.navStatus ?? prevDb?.nav_status ?? null,
      lat,
      lon,
      sogKn: msg.sogKn ?? null,
      cogDeg: msg.cogDeg ?? null,
      headingDeg: msg.headingDeg ?? null,
      draughtM: mergedStatic?.draughtM ?? prevDb?.draught_m ?? null,
      destination: mergedStatic?.destination ?? prevDb?.destination ?? null,
      eta: mergedStatic?.eta ?? prevDb?.eta ?? null,
      lengthM: msg.lengthM ?? mergedStatic?.lengthM ?? prevDb?.length_m ?? null,
      beamM: msg.beamM ?? mergedStatic?.beamM ?? prevDb?.beam_m ?? null,
      reportedUtc: stationClockUtc,
    });
  }

  // 3. Automatic quarantine check for poisoned stations
  const quarantineCheck = evaluateStationQuarantine({
    evaluatedPositions: dynamicMessages.length,
    implausibleCount,
    previousStreak: station.implausible_streak ?? 0,
  });

  const totalDropped =
    decoded.malformedCount +
    decoded.checksumFailedCount +
    decoded.incompleteMultipartCount +
    implausibleCount;

  if (quarantineCheck.quarantine) {
    await db
      .prepare(
        `UPDATE network_stations
            SET status = 'quarantined',
                quarantine_reason = ?,
                implausible_streak = ?,
                total_dropped = total_dropped + ?,
                last_batch_seq = ?,
                last_seen_utc = ?
          WHERE id = ?`
      )
      .bind(
        quarantineCheck.reason,
        quarantineCheck.nextStreak,
        totalDropped,
        seq,
        nowIso,
        stationId
      )
      .run();

    return jsonResponse(
      {
        ok: true,
        station_id: stationId,
        quarantined: true,
        quarantine_reason: quarantineCheck.reason,
        accepted_positions: 0,
        dropped: totalDropped,
        drop_reasons: dropReasons,
        duration_ms: Date.now() - startedMs,
      },
      202
    );
  }

  // 4. Batched D1 writes (1-minute per-vessel aggregation avoids redundant writes within same minute)
  const batchStmts = [];
  const hotPositions: AisPosition[] = [];
  let aggregatedSkippedSameMinute = 0;

  for (const v of aggregatedPositions.values()) {
    const prevDb = existingMap.get(v.mmsi);
    const sameMinuteSkip =
      prevDb &&
      prevDb.minute_bucket === minuteBucket &&
      prevDb.name === v.name &&
      prevDb.imo === v.imo;

    hotPositions.push({
      mmsi: v.mmsi,
      imo: v.imo,
      name: v.name,
      lat: v.lat,
      lon: v.lon,
      sogKn: v.sogKn,
      cogDeg: v.cogDeg,
      headingDeg: v.headingDeg,
      navStatus: v.navStatus,
      shipType: v.shipType,
      reportedAtUtc: v.reportedUtc,
      source: 'caelus-network',
      sourceUrl: CAELUS_NETWORK_COVERAGE_URL,
      destination: v.destination,
      eta: v.eta,
      lengthM: v.lengthM,
      beamM: v.beamM,
      draughtM: v.draughtM,
      estimated: false,
    });

    if (sameMinuteSkip) {
      aggregatedSkippedSameMinute += 1;
      continue;
    }

    batchStmts.push(
      db
        .prepare(
          `INSERT INTO network_vessel_positions
            (mmsi, imo, name, call_sign, ship_type, nav_status, lat, lon, sog_kn, cog_deg, heading_deg,
             draught_m, destination, eta, length_m, beam_m, station_id, minute_bucket, reported_utc, received_utc)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(mmsi) DO UPDATE SET
             imo = COALESCE(excluded.imo, network_vessel_positions.imo),
             name = COALESCE(excluded.name, network_vessel_positions.name),
             call_sign = COALESCE(excluded.call_sign, network_vessel_positions.call_sign),
             ship_type = COALESCE(excluded.ship_type, network_vessel_positions.ship_type),
             nav_status = COALESCE(excluded.nav_status, network_vessel_positions.nav_status),
             lat = excluded.lat,
             lon = excluded.lon,
             sog_kn = excluded.sog_kn,
             cog_deg = excluded.cog_deg,
             heading_deg = excluded.heading_deg,
             draught_m = COALESCE(excluded.draught_m, network_vessel_positions.draught_m),
             destination = COALESCE(excluded.destination, network_vessel_positions.destination),
             eta = COALESCE(excluded.eta, network_vessel_positions.eta),
             length_m = COALESCE(excluded.length_m, network_vessel_positions.length_m),
             beam_m = COALESCE(excluded.beam_m, network_vessel_positions.beam_m),
             station_id = excluded.station_id,
             minute_bucket = excluded.minute_bucket,
             reported_utc = excluded.reported_utc,
             received_utc = excluded.received_utc`
        )
        .bind(
          v.mmsi,
          v.imo,
          v.name,
          v.callSign,
          v.shipType,
          v.navStatus,
          v.lat,
          v.lon,
          v.sogKn,
          v.cogDeg,
          v.headingDeg,
          v.draughtM,
          v.destination,
          v.eta,
          v.lengthM,
          v.beamM,
          stationId,
          minuteBucket,
          v.reportedUtc,
          nowIso
        )
    );
  }

  // Also apply static-only updates (Type 5/24) to already-tracked vessels
  for (const [mmsi, st] of staticByMmsi.entries()) {
    if (aggregatedPositions.has(mmsi)) continue;
    if (!existingMap.has(mmsi)) continue;
    batchStmts.push(
      db
        .prepare(
          `UPDATE network_vessel_positions
              SET imo = COALESCE(?, imo),
                  name = COALESCE(?, name),
                  call_sign = COALESCE(?, call_sign),
                  ship_type = COALESCE(?, ship_type),
                  draught_m = COALESCE(?, draught_m),
                  destination = COALESCE(?, destination),
                  eta = COALESCE(?, eta),
                  length_m = COALESCE(?, length_m),
                  beam_m = COALESCE(?, beam_m)
            WHERE mmsi = ?`
        )
        .bind(
          st.imo ?? null,
          st.name ?? null,
          st.callSign ?? null,
          st.shipType ?? null,
          st.draughtM ?? null,
          st.destination ?? null,
          st.eta ?? null,
          st.lengthM ?? null,
          st.beamM ?? null,
          mmsi
        )
    );
  }

  // Update hourly station stats
  const hourBucket = nowIso.slice(0, 13);
  const existingHour = await db
    .prepare(
      'SELECT messages_ok, messages_dropped, unique_mmsis_json, max_range_nm FROM network_station_hourly WHERE station_id = ? AND hour_bucket = ?'
    )
    .bind(stationId, hourBucket)
    .first<{
      messages_ok: number;
      messages_dropped: number;
      unique_mmsis_json: string;
      max_range_nm: number;
    }>();

  const hourlySet = new Set<string>();
  if (existingHour?.unique_mmsis_json) {
    try {
      const arr = JSON.parse(existingHour.unique_mmsis_json) as unknown;
      if (Array.isArray(arr)) {
        for (const x of arr) if (typeof x === 'string') hourlySet.add(x);
      }
    } catch {
      // ignore
    }
  }
  for (const mmsi of aggregatedPositions.keys()) hourlySet.add(mmsi);
  for (const mmsi of staticByMmsi.keys()) hourlySet.add(mmsi);
  const acceptedMessagesCount = decoded.messages.length - implausibleCount;

  batchStmts.push(
    db
      .prepare(
        `INSERT INTO network_station_hourly (station_id, hour_bucket, messages_ok, messages_dropped, unique_mmsis_json, max_range_nm)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(station_id, hour_bucket) DO UPDATE SET
           messages_ok = network_station_hourly.messages_ok + excluded.messages_ok,
           messages_dropped = network_station_hourly.messages_dropped + excluded.messages_dropped,
           unique_mmsis_json = excluded.unique_mmsis_json,
           max_range_nm = MAX(network_station_hourly.max_range_nm, excluded.max_range_nm)`
      )
      .bind(
        stationId,
        hourBucket,
        Math.max(0, acceptedMessagesCount),
        totalDropped,
        JSON.stringify(Array.from(hourlySet).slice(0, 500)),
        maxBatchRangeNm
      )
  );

  if (batchStmts.length > 0) {
    await db.batch(batchStmts);
  }

  // Evaluate Contributor Programme 7-day threshold & update station counters
  const proEval = await evaluateContributorProStatus(db, stationId, nowMs);
  await db
    .prepare(
      `UPDATE network_stations
          SET implausible_streak = ?,
              total_messages = total_messages + ?,
              total_dropped = total_dropped + ?,
              max_range_nm = MAX(max_range_nm, ?),
              lat_rounded = COALESCE(?, lat_rounded),
              lon_rounded = COALESCE(?, lon_rounded),
              pro_unlocked = ?,
              pro_evaluated_utc = ?,
              last_batch_seq = ?,
              last_seen_utc = ?
        WHERE id = ?`
    )
    .bind(
      quarantineCheck.nextStreak,
      Math.max(0, acceptedMessagesCount),
      totalDropped,
      maxBatchRangeNm,
      updatedLatRounded,
      updatedLonRounded,
      proEval.pro_unlocked ? 1 : 0,
      nowIso,
      seq,
      nowIso,
      stationId
    )
    .run();

  // Push into Task 02 AIS router hot cache
  if (hotPositions.length > 0) {
    upsertHotCaelusNetworkPositions(hotPositions, nowMs);
  }

  // Forward decoded positions & static IMO facts to Task 05 Sea Memory (capped per batch for D1 free plan)
  let seaMemoryFactsWritten = 0;
  for (const v of Array.from(aggregatedPositions.values()).slice(0, 12)) {
    const res = await writeFact(
      db,
      {
        subject_kind: 'vessel',
        subject_id: v.imo ?? v.mmsi,
        predicate: 'vessel_position',
        value: {
          mmsi: v.mmsi,
          imo: v.imo,
          name: v.name,
          lat: v.lat,
          lon: v.lon,
          sog_kn: v.sogKn,
          cog_deg: v.cogDeg,
          heading_deg: v.headingDeg,
          station_id: stationId,
          minute_bucket: minuteBucket,
        },
        unit: null,
        source_id: 'caelus-network',
        source_url: CAELUS_NETWORK_COVERAGE_URL,
        observed_utc: v.reportedUtc,
        fetched_utc: nowIso,
        ttl_s: TRAFFIC_AIS_TTL_S,
        confidence: 0.6,
        agent_id: 'traffic',
      },
      nowMs
    ).catch(() => ({ inserted: false }));
    if (res.inserted) seaMemoryFactsWritten += 1;

    if (v.imo && verifyImoCheckDigit(v.imo).valid && v.name) {
      const idRes = await writeFact(
        db,
        {
          subject_kind: 'vessel',
          subject_id: v.imo,
          predicate: 'vessel_identity',
          value: {
            imo: v.imo,
            name: v.name,
            mmsi: Number(v.mmsi),
            callSign: v.callSign,
            flagIso2: null,
            flagName: null,
            shipClass: v.shipType != null ? `AIS_TYPE_${v.shipType}` : null,
            buildYear: null,
            grossTonnage: null,
            loaM: v.lengthM,
            beamM: v.beamM,
            draftM: v.draughtM,
          },
          unit: null,
          source_id: 'caelus-network',
          source_url: CAELUS_NETWORK_COVERAGE_URL,
          observed_utc: v.reportedUtc,
          fetched_utc: nowIso,
          ttl_s: VESSEL_IDENTITY_TTL_S,
          confidence: 0.6,
          agent_id: 'vessel-identity',
        },
        nowMs
      ).catch(() => ({ inserted: false }));
      if (idRes.inserted) seaMemoryFactsWritten += 1;
    }
  }

  return jsonResponse({
    ok: true,
    station_id: stationId,
    seq,
    quarantined: false,
    sentences_received: sentences.length,
    decoded_messages: decoded.messages.length,
    accepted_positions: aggregatedPositions.size,
    aggregated_skipped_same_minute: aggregatedSkippedSameMinute,
    static_records: staticByMmsi.size,
    dropped: totalDropped,
    checksum_failed: decoded.checksumFailedCount,
    malformed: decoded.malformedCount,
    unsupported_types: decoded.unsupportedTypeCount,
    drop_reasons: dropReasons,
    max_range_nm: maxBatchRangeNm,
    sea_memory_facts_written: seaMemoryFactsWritten,
    d1_batch_writes: batchStmts.length,
    contributor_pro: proEval,
    duration_ms: Date.now() - startedMs,
    received_utc: nowIso,
  });
}
