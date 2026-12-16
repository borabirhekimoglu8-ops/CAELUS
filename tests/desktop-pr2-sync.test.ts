// @vitest-environment node
/**
 * Masaüstü PR 2: cihazda şifreli depo + CRDT, D1 üzerinden cihazlar arası eşitleme.
 *
 * Rust tarafı (`apps/desktop/src-tauri`: şifreli SQLite, Automerge birleştirme, iki cihazın aynı köke
 * varması) kendi `cargo test`leriyle sınanır. Burada sınanan: bulut ucu (`/api/v1/desktop/sync`),
 * arayüzün eşitleme akışı ve veri erişim katmanının yerel uca gövdeyi taşıması.
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { handleCompanyApi } from '../functions/api/v1/company/router';
import { DESKTOP_SYNC_SCHEMA_SQL } from '../functions/api/v1/desktop/_schema';
import { MAX_DEVICES_PER_USER, onRequestPost as desktopSyncPost } from '../functions/api/v1/desktop/sync';
import { crdtSyncLabel } from '../src/components/GBrainCorporateTab';
import { VesselOfficeReplica } from '../src/domain/sync/crdt-vessel-office';
import { createDataAccessFetch, type LocalApiRequestPayload } from '../src/platform/dataAccess';
import {
  applyConvergedEntries,
  namespaceForKey,
  replicaEntries,
  syncReplicaOnDesktop,
  type CrdtNamespace,
  type SyncEntry,
  type SyncPacket,
} from '../src/platform/desktopSync';
import { createD1 } from './helpers/d1Sqlite';

const ORIGIN = 'https://app.caelusmaritime.dev';
const REPO_ROOT = path.resolve(__dirname, '..');

async function signUp(env: Record<string, unknown>, email: string): Promise<string> {
  const res = (await handleCompanyApi(
    new Request(`${ORIGIN}/api/v1/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: 'correct horse battery', display_name: 'Kaptan' }),
    }),
    env as never,
    '/api/v1/auth/register'
  ))!;
  expect(res.status).toBe(201);
  return res.headers.get('Set-Cookie')!.split(';')[0];
}

async function cloudSync(env: Record<string, unknown>, cookie: string | null, body: unknown, origin = ORIGIN) {
  const res = await desktopSyncPost({
    request: new Request(`${ORIGIN}/api/v1/desktop/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: origin, ...(cookie ? { Cookie: cookie } : {}) },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
    env,
  } as never);
  return { status: res.status, body: (await res.json()) as any };
}

function entry(recordKey: string, value: unknown, hlcMs: number, author = 'desk-a'): [CrdtNamespace, SyncEntry] {
  return [namespaceForKey(recordKey), { recordKey, payloadJson: JSON.stringify(value), hlcMs, authorPierId: author }];
}

/**
 * Cihazdaki Rust ucunun (`POST /api/v1/crdt/sync`) davranışını taklit eder: kayıt başına son yazan
 * kazanır (hlc, sonra yazar, sonra içerik), durum cihaz başına saklanır. Asıl Automerge birleştirmesi
 * Rust testlerinde sınanır; burada akışın doğru paketleri doğru sırayla taşıdığı sınanır.
 */
function fakeDevice(deviceId: string) {
  const state = new Map<string, [CrdtNamespace, SyncEntry]>();
  const wins = (a: SyncEntry, b: SyncEntry) =>
    a.hlcMs !== b.hlcMs
      ? a.hlcMs > b.hlcMs
      : a.authorPierId !== b.authorPierId
        ? a.authorPierId > b.authorPierId
        : a.payloadJson > b.payloadJson;
  const merge = (entries: SyncPacket['entries_snapshot']) => {
    let updated = 0;
    for (const [ns, e] of entries) {
      const cur = state.get(e.recordKey);
      if (!cur || wins(e, cur[1])) {
        state.set(e.recordKey, [ns, e]);
        updated++;
      }
    }
    return updated;
  };
  return {
    deviceId,
    state,
    handle(body: SyncPacket & { remote_packets?: SyncPacket[] }) {
      let updated = merge(body.entries_snapshot);
      for (const p of body.remote_packets ?? []) updated += merge(p.entries_snapshot);
      const snapshot = [...state.values()].sort(([, a], [, b]) => a.recordKey.localeCompare(b.recordKey));
      return {
        updatedEntries: updated,
        crdtRootBlake3: JSON.stringify(snapshot),
        syncPacket: { origin_pier_id: deviceId, automerge_save_bytes: [], entries_snapshot: snapshot },
        deviceId,
        savedAtUtc: '2026-12-16T09:00:00.000Z',
        answered_by: 'cihazda',
      };
    },
  };
}

/** Bir cihazın `fetch`'i: yerel uç taklide, bulut ucu gerçek Worker koduna (D1 = node:sqlite). */
function deviceFetch(device: ReturnType<typeof fakeDevice>, env: Record<string, unknown>, cookie: string | null, online = true) {
  const calls: string[] = [];
  const impl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const p = String(input);
    calls.push(p);
    const body = JSON.parse(String(init?.body ?? 'null'));
    if (p === '/api/v1/crdt/sync') {
      return new Response(JSON.stringify(device.handle(body)), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    if (p === '/api/v1/desktop/sync') {
      if (!online) throw new TypeError('Failed to fetch');
      const r = await cloudSync(env, cookie, body);
      return new Response(JSON.stringify(r.body), { status: r.status, headers: { 'content-type': 'application/json' } });
    }
    throw new Error(`unexpected ${p}`);
  }) as typeof fetch;
  return { impl, calls };
}

describe('desktop PR 2 — D1 device sync endpoint', () => {
  it('keeps the worker schema identical to the D1 migration file', () => {
    const file = fs
      .readFileSync(path.join(REPO_ROOT, 'db/d1/0009_desktop_device_sync.sql'), 'utf8')
      .replace(/\r\n/g, '\n');
    expect(DESKTOP_SYNC_SCHEMA_SQL).toBe(file);
  });

  it('is wired into the deployed worker and the local dev server', () => {
    const worker = fs.readFileSync(path.join(REPO_ROOT, 'deploy/cloudflare/worker-app.ts'), 'utf8');
    expect(worker).toContain("pathname === '/api/v1/desktop/sync'");
    const dev = fs.readFileSync(path.join(REPO_ROOT, 'scripts/serve-cloudflare-pages.mjs'), 'utf8');
    expect(dev).toContain("['/api/v1/desktop/sync', 'functions/api/v1/desktop/sync.ts']");
  });

  it('answers 503 without D1 and 401 when signed out, never fake data', async () => {
    expect((await cloudSync({}, null, { device_id: 'desk-0001', packet: {} })).status).toBe(503);
    const env = { DB: createD1() };
    const r = await cloudSync(env, null, { device_id: 'desk-0001', packet: { origin_pier_id: 'x', entries_snapshot: [] } });
    expect(r.status).toBe(401);
    expect(r.body.ok).toBe(false);
  });

  it('rejects cross-site writes, bad JSON, bad device ids and malformed packets', async () => {
    const env = { DB: createD1() };
    const cookie = await signUp(env, 'a@x.dev');
    const ok = { origin_pier_id: 'desk-a', entries_snapshot: [entry('memo:1', { t: 'a' }, 1)] };
    expect((await cloudSync(env, cookie, { device_id: 'desk-0001', packet: ok }, 'https://evil.example')).status).toBe(403);
    // The desktop webview's own origins are accepted (see functions/api/_desktop_origin.ts).
    for (const appOrigin of ['tauri://localhost', 'http://tauri.localhost']) {
      expect((await cloudSync(env, cookie, { device_id: 'desk-0001', packet: ok }, appOrigin)).status).toBe(200);
    }
    expect((await cloudSync(env, cookie, '{not json')).status).toBe(400);
    expect((await cloudSync(env, cookie, { device_id: 'a b', packet: ok })).body.error).toBe('DEVICE_ID_INVALID');
    const bad = [
      { origin_pier_id: '', entries_snapshot: [] },
      { origin_pier_id: 'd', entries_snapshot: [['UNKNOWN_NS', ok.entries_snapshot[0][1]]] },
      { origin_pier_id: 'd', entries_snapshot: [['M15_CAPTAIN_MEMOS', { ...ok.entries_snapshot[0][1], hlcMs: -1 }]] },
      { origin_pier_id: 'd', entries_snapshot: [['M15_CAPTAIN_MEMOS', { ...ok.entries_snapshot[0][1], payloadJson: 'x'.repeat(64 * 1024 + 1) }]] },
    ];
    for (const packet of bad) {
      expect((await cloudSync(env, cookie, { device_id: 'desk-0001', packet })).status).toBe(422);
    }
  });

  it('stores one packet per device, returns only the other devices of the same user, and caps devices', async () => {
    const env = { DB: createD1() };
    const alice = await signUp(env, 'alice@x.dev');
    const bob = await signUp(env, 'bob@x.dev');
    const pkt = (id: string) => ({ origin_pier_id: id, entries_snapshot: [entry(`memo:${id}`, { from: id }, 10, id)] });

    const first = await cloudSync(env, alice, { device_id: 'desk-a1', packet: pkt('desk-a1') });
    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({ ok: true, device_count: 1, stored_entries: 1, packets: [] });

    await cloudSync(env, bob, { device_id: 'desk-b1', packet: pkt('desk-b1') });
    const second = await cloudSync(env, alice, { device_id: 'desk-a2', packet: pkt('desk-a2') });
    expect(second.body.device_count).toBe(2);
    expect(second.body.packets).toHaveLength(1);
    expect(second.body.packets[0].origin_pier_id).toBe('desk-a1');
    expect(second.body.devices.map((d: { device_id: string }) => d.device_id)).toEqual(['desk-a1']);

    // Same device again replaces its row instead of adding one.
    const again = await cloudSync(env, alice, { device_id: 'desk-a1', packet: pkt('desk-a1') });
    expect(again.body.device_count).toBe(2);

    for (let i = 3; i <= MAX_DEVICES_PER_USER; i++) {
      expect((await cloudSync(env, alice, { device_id: `desk-a${i}`, packet: pkt('x') })).status).toBe(200);
    }
    const over = await cloudSync(env, alice, { device_id: 'desk-a99', packet: pkt('x') });
    expect(over.status).toBe(409);
    expect(over.body.error).toBe('DEVICE_LIMIT_REACHED');
  });
});

describe('desktop PR 2 — UI sync flow', () => {
  it('maps keys to the daemon namespaces and packs live registers with their HLC time', () => {
    expect(namespaceForKey('agency:9074729')).toBe('M32_AGENCY_RECORDS');
    expect(namespaceForKey('memo:1')).toBe('M15_CAPTAIN_MEMOS');
    expect(namespaceForKey('decision:1')).toBe('M42_DECISION_NOTES');

    const r = new VesselOfficeReplica('desk-a', { wallClock: () => 1_000 });
    r.setRegister('memo:1', { text: 'Pilot 06:00' });
    const [[ns, e]] = replicaEntries(r);
    expect(ns).toBe('M15_CAPTAIN_MEMOS');
    expect(e).toEqual({ recordKey: 'memo:1', payloadJson: '{"text":"Pilot 06:00"}', hlcMs: 1_000, authorPierId: 'desk-a' });
  });

  it('applies only newer, different converged values', () => {
    const r = new VesselOfficeReplica('desk-a', { wallClock: () => 5_000 });
    r.setRegister('memo:1', 'local');
    expect(applyConvergedEntries(r, [entry('memo:1', 'older', 4_000, 'desk-b')])).toBe(0);
    expect(applyConvergedEntries(r, [entry('memo:1', 'local', 9_000, 'desk-b')])).toBe(0);
    expect(applyConvergedEntries(r, [entry('memo:1', 'newer', 9_000, 'desk-b'), entry('memo:2', 'new', 1, 'desk-b')])).toBe(2);
    expect(r.getRegister('memo:1')).toBe('newer');
    expect(r.getRegister('memo:2')).toBe('new');
  });

  it('two devices of one user converge through D1, and offline work stays on the device', async () => {
    const env = { DB: createD1() };
    const cookie = await signUp(env, 'kaptan@x.dev');
    const devA = fakeDevice('desk-aaaa');
    const devB = fakeDevice('desk-bbbb');

    const a = new VesselOfficeReplica('desk-aaaa', { wallClock: () => 1_000 });
    a.setRegister('memo:1', 'A yazdı');
    a.setRegister('agency:9074729', { agent: 'Pendik' });
    const b = new VesselOfficeReplica('desk-bbbb', { wallClock: () => 2_000 });
    b.setRegister('memo:1', 'B daha sonra yazdı');

    // A offline: saved on the device, cloud says offline.
    const offline = deviceFetch(devA, env, cookie, false);
    const rA0 = await syncReplicaOnDesktop(a, { fetchImpl: offline.impl });
    expect(rA0).toMatchObject({ synced: true, mode: 'desktop_device', cloud: 'offline', deviceId: 'desk-aaaa' });
    expect(devA.state.size).toBe(2);

    // A online, then B: B receives A's packet and keeps its newer memo.
    const rA1 = await syncReplicaOnDesktop(a, { fetchImpl: deviceFetch(devA, env, cookie).impl });
    expect(rA1).toMatchObject({ cloud: 'synced', otherDevices: 0 });
    const fb = deviceFetch(devB, env, cookie);
    const rB = await syncReplicaOnDesktop(b, { fetchImpl: fb.impl });
    expect(rB).toMatchObject({ cloud: 'synced', otherDevices: 1 });
    expect(fb.calls).toEqual(['/api/v1/crdt/sync', '/api/v1/desktop/sync', '/api/v1/crdt/sync']);
    expect(b.getRegister('agency:9074729')).toEqual({ agent: 'Pendik' });
    expect(b.getRegister('memo:1')).toBe('B daha sonra yazdı');

    // A syncs again and picks up B's newer memo: both devices hold the same state.
    await syncReplicaOnDesktop(a, { fetchImpl: deviceFetch(devA, env, cookie).impl });
    expect(a.getRegister('memo:1')).toBe('B daha sonra yazdı');
    expect(devA.handle({ origin_pier_id: 'x', automerge_save_bytes: [], entries_snapshot: [] }).crdtRootBlake3).toBe(
      devB.handle({ origin_pier_id: 'x', automerge_save_bytes: [], entries_snapshot: [] }).crdtRootBlake3
    );
  });

  it('reports signed_out on 401 and still keeps the device copy', async () => {
    const env = { DB: createD1() };
    const dev = fakeDevice('desk-cccc');
    const r = new VesselOfficeReplica('desk-cccc', { wallClock: () => 1 });
    r.setRegister('memo:1', 'x');
    const res = await syncReplicaOnDesktop(r, { fetchImpl: deviceFetch(dev, env, null).impl });
    expect(res.cloud).toBe('signed_out');
    expect(dev.state.size).toBe(1);
  });

  it('labels the result by where it was saved', () => {
    const ui = {
      crdtDaemonSynced: 'daemon',
      crdtDeviceSynced: 'device',
      crdtDeviceCloudSynced: 'device+cloud',
      crdtLocalSynced: 'local',
    } as never;
    const base = { synced: true, updatedEntries: 0, crdtRootBlake3: '', syncedAtIso: '', watermark: {} };
    expect(crdtSyncLabel({ ...base, mode: 'carbon_daemon' } as never, ui)).toBe('daemon');
    expect(crdtSyncLabel({ ...base, mode: 'desktop_device', cloud: 'synced' } as never, ui)).toBe('device+cloud');
    expect(crdtSyncLabel({ ...base, mode: 'desktop_device', cloud: 'offline' } as never, ui)).toBe('device');
    expect(crdtSyncLabel({ ...base, mode: 'local_offline_crdt' } as never, ui)).toBe('local');
  });
});

describe('desktop PR 2 — data access carries the body to the device', () => {
  it('passes JSON bodies of local POST routes to invokeLocal and leaves GET bodies out', async () => {
    const seen: LocalApiRequestPayload[] = [];
    const invokeLocal = vi.fn(async (req: LocalApiRequestPayload) => {
      seen.push(req);
      return { status: 200, body: { ok: true } };
    });
    const never = (() => {
      throw new Error('should stay local');
    }) as unknown as typeof fetch;
    const f = createDataAccessFetch(
      { invokeLocal, liveFetch: never, nativeFetch: never, appBaseUrl: 'tauri://localhost/' },
      new Set(['POST /api/v1/crdt/sync', 'GET /api/v1/health'])
    );
    const res = await f('/api/v1/crdt/sync', { method: 'POST', body: JSON.stringify({ a: 1 }) });
    expect(res.headers.get('x-caelus-answered-by')).toBe('cihazda');
    await f('/api/v1/health');
    expect(seen).toEqual([
      { method: 'POST', path: '/api/v1/crdt/sync', body: { a: 1 } },
      { method: 'GET', path: '/api/v1/health' },
    ]);
  });
});
