/**
 * CAELUS masaüstü cihaz eşitlemesi (`POST /api/v1/desktop/sync`).
 *
 * Masaüstü uygulaması kayıtlarını cihazdaki şifreli depoda, daemon ile aynı CRDT koduyla
 * (`crates/caelus_pier_crdt`) tutar. Çevrimiçiyken bu uca son paketini gönderir; uç paketi
 * kullanıcının o cihazına ait satıra yazar ve aynı kullanıcının diğer cihazlarının son paketlerini
 * döndürür. Birleştirme sunucuda değil cihazda yapılır, bu yüzden sıra ve tekrar önemsizdir.
 *
 * Kapsam: oturum açmış kullanıcının kendi cihazları. Şirket çapında paylaşım ayrı bir adımdır.
 */
import { jsonResponse, type D1DatabaseLike, type PagesContext } from '../../_shared';
import { assertSameOrigin, HttpError, requireDb, requireUser, sha256Hex } from '../company/_auth';
import { ensureDesktopSyncSchema } from './_schema';

export const MAX_SYNC_BODY_BYTES = 2 * 1024 * 1024;
export const MAX_SYNC_ENTRIES = 10_000;
export const MAX_DEVICES_PER_USER = 20;
const MAX_RECORD_KEY_CHARS = 256;
const MAX_PAYLOAD_CHARS = 64 * 1024;
const MAX_PIER_ID_CHARS = 128;
const DEVICE_ID_RE = /^[A-Za-z0-9_-]{4,64}$/;
const NAMESPACES = new Set(['M15_CAPTAIN_MEMOS', 'M32_AGENCY_RECORDS', 'M42_DECISION_NOTES']);

export interface DesktopSyncEntry {
  recordKey: string;
  payloadJson: string;
  hlcMs: number;
  authorPierId: string;
}

export interface DesktopSyncPacket {
  origin_pier_id: string;
  automerge_save_bytes: [];
  entries_snapshot: Array<[string, DesktopSyncEntry]>;
}

function isBoundedString(v: unknown, max: number): v is string {
  return typeof v === 'string' && v.length > 0 && v.length <= max;
}

/** Gövdedeki paketi doğrular ve yalnız bilinen alanlarla yeniden kurar. */
export function normalizePacket(raw: unknown): DesktopSyncPacket {
  if (!raw || typeof raw !== 'object') throw new HttpError(422, 'PACKET_REQUIRED');
  const p = raw as Record<string, unknown>;
  if (!isBoundedString(p.origin_pier_id, MAX_PIER_ID_CHARS)) throw new HttpError(422, 'PACKET_ORIGIN_INVALID');
  if (!Array.isArray(p.entries_snapshot)) throw new HttpError(422, 'PACKET_ENTRIES_INVALID');
  if (p.entries_snapshot.length > MAX_SYNC_ENTRIES) {
    throw new HttpError(413, 'PACKET_TOO_MANY_ENTRIES', { max_entries: MAX_SYNC_ENTRIES });
  }
  const entries: Array<[string, DesktopSyncEntry]> = [];
  for (const item of p.entries_snapshot) {
    if (!Array.isArray(item) || item.length !== 2) throw new HttpError(422, 'PACKET_ENTRY_INVALID');
    const [ns, e] = item as [unknown, Record<string, unknown> | null];
    if (typeof ns !== 'string' || !NAMESPACES.has(ns) || !e || typeof e !== 'object') {
      throw new HttpError(422, 'PACKET_ENTRY_INVALID');
    }
    const { recordKey, payloadJson, hlcMs, authorPierId } = e;
    if (
      !isBoundedString(recordKey, MAX_RECORD_KEY_CHARS) ||
      typeof payloadJson !== 'string' ||
      payloadJson.length > MAX_PAYLOAD_CHARS ||
      typeof hlcMs !== 'number' ||
      !Number.isSafeInteger(hlcMs) ||
      hlcMs < 0 ||
      !isBoundedString(authorPierId, MAX_PIER_ID_CHARS)
    ) {
      throw new HttpError(422, 'PACKET_ENTRY_INVALID');
    }
    entries.push([ns, { recordKey, payloadJson, hlcMs, authorPierId }]);
  }
  return { origin_pier_id: p.origin_pier_id, automerge_save_bytes: [], entries_snapshot: entries };
}

async function readBody(request: Request): Promise<Record<string, unknown>> {
  const declared = Number(request.headers.get('Content-Length') ?? '0');
  if (declared > MAX_SYNC_BODY_BYTES) throw new HttpError(413, 'SYNC_BODY_TOO_LARGE');
  const text = await request.text();
  if (new TextEncoder().encode(text).byteLength > MAX_SYNC_BODY_BYTES) {
    throw new HttpError(413, 'SYNC_BODY_TOO_LARGE');
  }
  try {
    const v = JSON.parse(text) as unknown;
    if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error('not an object');
    return v as Record<string, unknown>;
  } catch {
    throw new HttpError(400, 'INVALID_JSON');
  }
}

async function storePacket(
  db: D1DatabaseLike,
  userId: string,
  deviceId: string,
  packet: DesktopSyncPacket,
  nowIso: string
): Promise<number> {
  const existing = await db
    .prepare('SELECT device_id FROM desktop_sync_packets WHERE user_id = ?')
    .bind(userId)
    .all<{ device_id: string }>();
  const devices = existing.results.map((r) => r.device_id);
  if (!devices.includes(deviceId) && devices.length >= MAX_DEVICES_PER_USER) {
    throw new HttpError(409, 'DEVICE_LIMIT_REACHED', { max_devices: MAX_DEVICES_PER_USER });
  }
  const json = JSON.stringify(packet);
  await db
    .prepare(
      `INSERT INTO desktop_sync_packets (user_id, device_id, packet_json, entry_count, packet_sha256, updated_utc)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id, device_id) DO UPDATE SET packet_json = excluded.packet_json,
         entry_count = excluded.entry_count, packet_sha256 = excluded.packet_sha256,
         updated_utc = excluded.updated_utc`
    )
    .bind(userId, deviceId, json, packet.entries_snapshot.length, await sha256Hex(json), nowIso)
    .run();
  return devices.includes(deviceId) ? devices.length : devices.length + 1;
}

export async function onRequestPost(
  context: PagesContext,
  opts: { nowFn?: () => number } = {}
): Promise<Response> {
  const nowIso = new Date((opts.nowFn ?? Date.now)()).toISOString();
  try {
    const { request, env } = context;
    assertSameOrigin(request);
    const db = await requireDb(env);
    const user = await requireUser(db, request);
    await ensureDesktopSyncSchema(db);
    const body = await readBody(request);
    const deviceId = body.device_id;
    if (typeof deviceId !== 'string' || !DEVICE_ID_RE.test(deviceId)) {
      throw new HttpError(422, 'DEVICE_ID_INVALID');
    }
    const packet = normalizePacket(body.packet);
    const deviceCount = await storePacket(db, user.id, deviceId, packet, nowIso);
    const others = await db
      .prepare(
        'SELECT device_id, packet_json, updated_utc FROM desktop_sync_packets WHERE user_id = ? AND device_id != ? ORDER BY updated_utc DESC'
      )
      .bind(user.id, deviceId)
      .all<{ device_id: string; packet_json: string; updated_utc: string }>();
    return jsonResponse({
      ok: true,
      device_id: deviceId,
      device_count: deviceCount,
      stored_entries: packet.entries_snapshot.length,
      packets: others.results.map((r) => JSON.parse(r.packet_json) as DesktopSyncPacket),
      devices: others.results.map((r) => ({ device_id: r.device_id, updated_utc: r.updated_utc })),
      synced_at_utc: nowIso,
    });
  } catch (err) {
    if (err instanceof HttpError) {
      return jsonResponse({ ok: false, error: err.code, ...err.details }, err.status);
    }
    throw err;
  }
}
