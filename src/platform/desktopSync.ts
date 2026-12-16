/**
 * Masaüstü uygulamasında Gemi–Ofis CRDT eşitlemesi.
 *
 * Web sürümünde `syncReplicaWithCarbonDaemon` kayıtları yerel CARBON daemon'una gönderir. Masaüstünde
 * aynı paket önce cihazdaki Rust çekirdeğine gider (`POST /api/v1/crdt/sync`, `local_api.rs`): orada
 * daemon'un kullandığı Automerge düğümüyle birleştirilir ve şifreli SQLite deposuna yazılır. Ağ
 * varsa ve kullanıcı oturum açmışsa paket buluta (`POST /api/v1/desktop/sync`, D1) gönderilir, aynı
 * kullanıcının diğer cihazlarının paketleri geri alınıp yine cihazda birleştirilir. Ağ yoksa iş
 * cihazda biter; kayıtlar kaybolmaz.
 *
 * İstekler `fetch` ile yapılır; masaüstünde bu `src/platform/dataAccess.ts` üzerinden geçer: yerel
 * uç Rust'a, `/api/v1/desktop/sync` canlı API'ye gider.
 */
import type { DaemonCrdtSyncResult, VesselOfficeReplica } from '../domain/sync/crdt-vessel-office';

export type CrdtNamespace = 'M15_CAPTAIN_MEMOS' | 'M32_AGENCY_RECORDS' | 'M42_DECISION_NOTES';

export interface SyncEntry {
  recordKey: string;
  payloadJson: string;
  hlcMs: number;
  authorPierId: string;
}

export interface SyncPacket {
  origin_pier_id: string;
  automerge_save_bytes: number[];
  entries_snapshot: Array<[CrdtNamespace, SyncEntry]>;
}

export type CloudSyncState = 'synced' | 'signed_out' | 'offline' | 'error';

interface LocalSyncResponse {
  updatedEntries: number;
  crdtRootBlake3: string;
  syncPacket: SyncPacket;
  deviceId: string;
  savedAtUtc: string | null;
}

interface CloudSyncResponse {
  ok: boolean;
  packets?: SyncPacket[];
  device_count?: number;
}

export function namespaceForKey(key: string): CrdtNamespace {
  if (key.startsWith('agency:')) return 'M32_AGENCY_RECORDS';
  if (key.startsWith('memo:')) return 'M15_CAPTAIN_MEMOS';
  return 'M42_DECISION_NOTES';
}

/** Silinmemiş her kaydı kendi HLC zamanıyla pakete koyar (son yazan kazanır, kayıt başına). */
export function replicaEntries(replica: VesselOfficeReplica): Array<[CrdtNamespace, SyncEntry]> {
  const { registers } = replica.exportDelta({});
  return Object.entries(registers)
    .filter(([, e]) => !e.tombstoned)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([recordKey, e]) => [
      namespaceForKey(recordKey),
      {
        recordKey,
        payloadJson: JSON.stringify(e.value),
        hlcMs: e.stamp.wallMs,
        authorPierId: replica.nodeId,
      },
    ]);
}

/**
 * Yakınsamış kayıtları arayüz çoğaltmasına uygular: cihazdaki kazanan kayıt yerelden daha yeniyse ve
 * değeri farklıysa yazılır. Değeri aynı olan kayda dokunulmaz.
 */
export function applyConvergedEntries(replica: VesselOfficeReplica, entries: SyncPacket['entries_snapshot']): number {
  const { registers } = replica.exportDelta({});
  let applied = 0;
  for (const [, entry] of entries) {
    let value: unknown;
    try {
      value = JSON.parse(entry.payloadJson);
    } catch {
      continue;
    }
    const cur = registers[entry.recordKey];
    if (cur && !cur.tombstoned && entry.hlcMs <= cur.stamp.wallMs) continue;
    if (cur && JSON.stringify(cur.value) === entry.payloadJson) continue;
    replica.setRegister(entry.recordKey, value);
    applied++;
  }
  return applied;
}

async function postJson<T>(fetchImpl: typeof fetch, path: string, body: unknown): Promise<{ status: number; data: T | null }> {
  const res = await fetchImpl(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const ct = (res.headers.get('content-type') || '').toLowerCase();
  const data = ct.includes('json') ? ((await res.json()) as T) : null;
  return { status: res.status, data };
}

export interface DesktopSyncDeps {
  fetchImpl?: typeof fetch;
  nowIso?: () => string;
}

export interface DesktopSyncResult extends DaemonCrdtSyncResult {
  cloud: CloudSyncState;
  deviceId: string | null;
  otherDevices: number;
  savedAtUtc: string | null;
}

/** Masaüstünde eşitleme: önce cihaz, sonra (varsa) bulut, sonra yine cihaz. */
export async function syncReplicaOnDesktop(
  replica: VesselOfficeReplica,
  deps: DesktopSyncDeps = {}
): Promise<DesktopSyncResult> {
  const fetchImpl = deps.fetchImpl ?? fetch;
  const syncedAtIso = (deps.nowIso ?? (() => new Date().toISOString()))();
  const outbound: SyncPacket = {
    origin_pier_id: replica.nodeId,
    automerge_save_bytes: [],
    entries_snapshot: replicaEntries(replica),
  };

  const first = await postJson<LocalSyncResponse>(fetchImpl, '/api/v1/crdt/sync', outbound);
  if (first.status !== 200 || !first.data) {
    throw new Error(`DESKTOP_CRDT_SYNC_${first.status}`);
  }
  let local = first.data;
  let updated = local.updatedEntries;
  let cloud: CloudSyncState = 'offline';
  let otherDevices = 0;

  try {
    const res = await postJson<CloudSyncResponse>(fetchImpl, '/api/v1/desktop/sync', {
      device_id: local.deviceId,
      packet: {
        origin_pier_id: local.deviceId,
        entries_snapshot: local.syncPacket.entries_snapshot,
      },
    });
    if (res.status === 401) {
      cloud = 'signed_out';
    } else if (res.status === 200 && res.data?.ok) {
      cloud = 'synced';
      const packets = res.data.packets ?? [];
      otherDevices = packets.length;
      if (packets.length > 0) {
        const merged = await postJson<LocalSyncResponse>(fetchImpl, '/api/v1/crdt/sync', {
          origin_pier_id: replica.nodeId,
          automerge_save_bytes: [],
          entries_snapshot: [],
          remote_packets: packets.map((p) => ({ ...p, automerge_save_bytes: [] })),
        });
        if (merged.status !== 200 || !merged.data) throw new Error(`DESKTOP_CRDT_MERGE_${merged.status}`);
        local = merged.data;
        updated += local.updatedEntries;
      }
    } else {
      cloud = 'error';
    }
  } catch {
    // Ağ yok ya da bulut yanıt vermedi: kayıtlar cihazda güvende, sonraki eşitlemede gider.
    if (cloud === 'synced') cloud = 'error';
  }

  applyConvergedEntries(replica, local.syncPacket.entries_snapshot);
  return {
    synced: true,
    mode: 'desktop_device',
    updatedEntries: updated,
    crdtRootBlake3: local.crdtRootBlake3,
    syncedAtIso,
    watermark: replica.getSyncWatermark(),
    cloud,
    deviceId: local.deviceId,
    otherDevices,
    savedAtUtc: local.savedAtUtc,
  };
}
