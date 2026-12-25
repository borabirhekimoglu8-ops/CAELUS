// @vitest-environment node
import { describe, expect, it } from 'vitest';
import worker from '../../deploy/cloudflare/worker-app';
import { ensureD1Schema } from '../../functions/api/_d1_migrate';
import type { PagesContext } from '../../functions/api/_shared';
import { createSession, sha256Hex } from '../../functions/api/v1/company/_auth';
import { onRequestPost as desktopStationRegisterPost } from '../../functions/api/v1/desktop/station/register';
import {
  buildRegisterSignMessage,
  bytesToHex,
  deriveStationId,
} from '../../functions/api/v1/network/_crypto';
import { onRequestGet as myStationsGet } from '../../functions/api/v1/network/my-stations';
import { createD1 } from '../helpers/d1Sqlite';

const ORIGIN = 'https://app.caelusmaritime.dev';

async function createEd25519StationKey() {
  const kp = (await crypto.subtle.generateKey({ name: 'Ed25519' }, true, [
    'sign',
    'verify',
  ])) as CryptoKeyPair;
  const rawPub = new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey));
  const pubkeyHex = bytesToHex(rawPub);
  const stationId = await deriveStationId(pubkeyHex);
  const signHex = async (msg: string): Promise<string> => {
    const sig = new Uint8Array(
      await crypto.subtle.sign('Ed25519', kp.privateKey, new TextEncoder().encode(msg))
    );
    return bytesToHex(sig);
  };
  return { pubkeyHex, stationId, signHex };
}

async function seedCompaniesFixture() {
  const db = createD1();
  await ensureD1Schema(db);
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();

  db.raw
    .prepare(
      `INSERT INTO users (id, email, display_name, pw_hash, pw_salt, pw_iter, created_at)
       VALUES
         ('user_a', 'ops@company-a.test', 'Company A Ops', 'hash_a', 'salt_a', 1, ?),
         ('user_b', 'ops@company-b.test', 'Company B Ops', 'hash_b', 'salt_b', 1, ?),
         ('user_nomem', 'solo@no-company.test', 'No Company', 'hash_n', 'salt_n', 1, ?)`
    )
    .run(nowIso, nowIso, nowIso);

  db.raw
    .prepare(
      `INSERT INTO companies (id, legal_name, home_port_unlocode, country_iso2, created_by, created_at, updated_at)
       VALUES
         ('company_a', 'Alpha Aegean Shipping', 'GRPIR', 'GR', 'user_a', ?, ?),
         ('company_b', 'Beta Levant Lines', 'TRIST', 'TR', 'user_b', ?, ?)`
    )
    .run(nowIso, nowIso, nowIso, nowIso);

  db.raw
    .prepare(
      `INSERT INTO memberships (company_id, user_id, role, created_at)
       VALUES
         ('company_a', 'user_a', 'owner', ?),
         ('company_b', 'user_b', 'owner', ?)`
    )
    .run(nowIso, nowIso);

  const sidA = await createSession(db, 'user_a');
  const sidB = await createSession(db, 'user_b');
  const sidNoMem = await createSession(db, 'user_nomem');

  const expiredSidA = 'expired_desktop_station_token_1234567890abcdef';
  db.raw
    .prepare('INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)')
    .run(await sha256Hex(expiredSidA), 'user_a', new Date(nowMs - 60_000).toISOString(), nowIso);

  return { db, nowMs, nowIso, sidA, sidB, sidNoMem, expiredSidA };
}

function makeRegisterCtx(
  db: ReturnType<typeof createD1>,
  body: Record<string, unknown>,
  opts: { sid?: string; origin?: string } = {}
): PagesContext {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (opts.sid) headers.Cookie = `caelus_sid=${opts.sid}`;
  if (opts.origin) headers.Origin = opts.origin;
  return {
    request: new Request(`${ORIGIN}/api/v1/desktop/station/register`, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    }),
    env: { DB: db },
    params: {},
  };
}

describe('C1.2 — POST /api/v1/desktop/station/register (Signed-In Company Station Registration)', () => {
  it('rejects unauthenticated and expired-session callers with 401 AUTH_REQUIRED', async () => {
    const { db, nowMs, nowIso, expiredSidA } = await seedCompaniesFixture();
    const key = await createEd25519StationKey();
    const sig = await key.signHex(buildRegisterSignMessage(key.pubkeyHex, nowIso));
    const payload = {
      station_id: key.stationId,
      pubkey_hex: key.pubkeyHex,
      timestamp_utc: nowIso,
      signature_hex: sig,
      label: 'Desk AIS',
      station_kind: 'desktop',
    };

    const unauthRes = await desktopStationRegisterPost(makeRegisterCtx(db, payload), {
      nowFn: () => nowMs,
    });
    expect(unauthRes.status).toBe(401);
    expect(unauthRes.headers.get('Vary')).toBe('Cookie');
    expect(unauthRes.headers.get('Cache-Control')).toBe('no-store');
    expect(await unauthRes.json()).toEqual({ ok: false, error: 'AUTH_REQUIRED' });

    const expiredRes = await desktopStationRegisterPost(
      makeRegisterCtx(db, payload, { sid: expiredSidA }),
      { nowFn: () => nowMs }
    );
    expect(expiredRes.status).toBe(401);
    expect(await expiredRes.json()).toEqual({ ok: false, error: 'AUTH_REQUIRED' });
  });

  it('rejects invalid Ed25519 signature, stale timestamp, and mismatched station_id', async () => {
    const { db, nowMs, nowIso, sidA } = await seedCompaniesFixture();
    const key = await createEd25519StationKey();
    const validSig = await key.signHex(buildRegisterSignMessage(key.pubkeyHex, nowIso));

    const badSigRes = await desktopStationRegisterPost(
      makeRegisterCtx(
        db,
        {
          station_id: key.stationId,
          pubkey_hex: key.pubkeyHex,
          timestamp_utc: nowIso,
          signature_hex: '00'.repeat(64),
          station_kind: 'desktop',
        },
        { sid: sidA }
      ),
      { nowFn: () => nowMs }
    );
    expect(badSigRes.status).toBe(401);
    expect(await badSigRes.json()).toEqual({ ok: false, error: 'INVALID_SIGNATURE' });

    const staleIso = new Date(nowMs - 10 * 60_000).toISOString();
    const staleSig = await key.signHex(buildRegisterSignMessage(key.pubkeyHex, staleIso));
    const staleRes = await desktopStationRegisterPost(
      makeRegisterCtx(
        db,
        {
          pubkey_hex: key.pubkeyHex,
          timestamp_utc: staleIso,
          signature_hex: staleSig,
        },
        { sid: sidA }
      ),
      { nowFn: () => nowMs }
    );
    expect(staleRes.status).toBe(401);
    expect(await staleRes.json()).toEqual({ ok: false, error: 'CLOCK_SKEW_EXCEEDED' });

    const mismatchRes = await desktopStationRegisterPost(
      makeRegisterCtx(
        db,
        {
          station_id: 'stn_000000000000000000000000',
          pubkey_hex: key.pubkeyHex,
          timestamp_utc: nowIso,
          signature_hex: validSig,
        },
        { sid: sidA }
      ),
      { nowFn: () => nowMs }
    );
    expect(mismatchRes.status).toBe(400);
    expect(await mismatchRes.json()).toEqual({ ok: false, error: 'STATION_ID_MISMATCH' });
  });

  it('links station to signed-in Company A (fixing S4), lists it in my-stations, and blocks Company B hijack with 409', async () => {
    const { db, nowMs, nowIso, sidA, sidB, sidNoMem } = await seedCompaniesFixture();
    const key = await createEd25519StationKey();
    const sig = await key.signHex(buildRegisterSignMessage(key.pubkeyHex, nowIso));

    // User with no membership fails closed (403).
    const noMemRes = await desktopStationRegisterPost(
      makeRegisterCtx(
        db,
        {
          station_id: key.stationId,
          pubkey_hex: key.pubkeyHex,
          timestamp_utc: nowIso,
          signature_hex: sig,
        },
        { sid: sidNoMem }
      ),
      { nowFn: () => nowMs }
    );
    expect(noMemRes.status).toBe(403);
    expect(await noMemRes.json()).toEqual({ ok: false, error: 'COMPANY_MEMBERSHIP_REQUIRED' });

    // Company A user specifying Company B's company_id fails closed (403).
    const wrongCompanyRes = await desktopStationRegisterPost(
      makeRegisterCtx(
        db,
        {
          station_id: key.stationId,
          pubkey_hex: key.pubkeyHex,
          timestamp_utc: nowIso,
          signature_hex: sig,
          company_id: 'company_b',
        },
        { sid: sidA }
      ),
      { nowFn: () => nowMs }
    );
    expect(wrongCompanyRes.status).toBe(403);
    expect(await wrongCompanyRes.json()).toEqual({ ok: false, error: 'COMPANY_MEMBERSHIP_REQUIRED' });

    // Company A registers from the desktop Tauri origin -> 200 OK, linked_company: true, company_id: company_a.
    const regRes = await desktopStationRegisterPost(
      makeRegisterCtx(
        db,
        {
          station_id: key.stationId,
          pubkey_hex: key.pubkeyHex,
          timestamp_utc: nowIso,
          signature_hex: sig,
          label: 'Piraeus Office Receiver',
          station_kind: 'desktop',
          lat: 37.9422,
          lon: 23.6418,
          location_opt_in: false,
        },
        { sid: sidA, origin: 'http://tauri.localhost' }
      ),
      { nowFn: () => nowMs }
    );
    expect(regRes.status).toBe(200);
    expect(regRes.headers.get('Vary')).toBe('Cookie');
    expect(regRes.headers.get('Cache-Control')).toBe('no-store');
    const regJson = (await regRes.json()) as Record<string, unknown>;
    expect(regJson).toMatchObject({
      ok: true,
      station_id: key.stationId,
      pubkey_hex: key.pubkeyHex,
      station_kind: 'desktop',
      company_id: 'company_a',
      linked_company: true,
      public_lat: 37.9,
      public_lon: 23.6,
      location_opt_in: false,
      status: 'active',
    });

    // GET /api/v1/network/my-stations immediately lists the station under Company A.
    const myStationsCtx: PagesContext = {
      request: new Request(`${ORIGIN}/api/v1/network/my-stations`, {
        method: 'GET',
        headers: { Cookie: `caelus_sid=${sidA}` },
      }),
      env: { DB: db },
      params: {},
    };
    const listRes = await myStationsGet(myStationsCtx, { nowFn: () => nowMs });
    expect(listRes.status).toBe(200);
    const listJson = (await listRes.json()) as {
      ok: boolean;
      signed_in: boolean;
      company_pro_unlocked: boolean;
      stations: Array<{ station_id: string; label: string; linked_to_company: boolean }>;
    };
    expect(listJson.ok).toBe(true);
    expect(listJson.signed_in).toBe(true);
    expect(listJson.stations).toHaveLength(1);
    expect(listJson.stations[0]).toMatchObject({
      station_id: key.stationId,
      label: 'Piraeus Office Receiver',
      linked_to_company: true,
    });

    // Once active contributor threshold unlocks pro_unlocked on the station, company_pro_unlocked becomes true.
    db.raw
      .prepare('UPDATE network_stations SET pro_unlocked = 1 WHERE id = ?')
      .run(key.stationId);
    const proRes = await myStationsGet(myStationsCtx, { nowFn: () => nowMs });
    const proJson = (await proRes.json()) as { company_pro_unlocked: boolean };
    expect(proJson.company_pro_unlocked).toBe(true);

    // Company B attempting to re-register Company A's station_id is blocked with 409.
    const hijackRes = await desktopStationRegisterPost(
      makeRegisterCtx(
        db,
        {
          station_id: key.stationId,
          pubkey_hex: key.pubkeyHex,
          timestamp_utc: nowIso,
          signature_hex: sig,
          label: 'Hijack Attempt',
          station_kind: 'desktop',
        },
        { sid: sidB }
      ),
      { nowFn: () => nowMs }
    );
    expect(hijackRes.status).toBe(409);
    expect(await hijackRes.json()).toEqual({
      ok: false,
      error: 'STATION_OWNED_BY_OTHER_COMPANY',
    });

    // Confirm Company A's ownership in D1 was never modified.
    const row = db.raw
      .prepare('SELECT company_id, label FROM network_stations WHERE id = ?')
      .get(key.stationId) as { company_id: string; label: string };
    expect(row).toEqual({
      company_id: 'company_a',
      label: 'Piraeus Office Receiver',
    });
  });

  it('rejects foreign web Origin (CSRF) and returns 405 with Vary/no-store for non-POST via Worker', async () => {
    const { db, nowMs, nowIso, sidA } = await seedCompaniesFixture();
    const key = await createEd25519StationKey();
    const sig = await key.signHex(buildRegisterSignMessage(key.pubkeyHex, nowIso));

    const csrfRes = await desktopStationRegisterPost(
      makeRegisterCtx(
        db,
        {
          station_id: key.stationId,
          pubkey_hex: key.pubkeyHex,
          timestamp_utc: nowIso,
          signature_hex: sig,
        },
        { sid: sidA, origin: 'https://evil.example' }
      ),
      { nowFn: () => nowMs }
    );
    expect(csrfRes.status).toBe(403);
    expect(await csrfRes.json()).toEqual({ ok: false, error: 'CROSS_ORIGIN_WRITE_REJECTED' });

    const env = {
      DB: db,
      ASSETS: { fetch: async () => new Response('not found', { status: 404 }) },
    };
    const ctx = { waitUntil: () => undefined };
    const methodRes = await worker.fetch(
      new Request(`${ORIGIN}/api/v1/desktop/station/register`, { method: 'GET' }),
      env as unknown as Parameters<typeof worker.fetch>[1],
      ctx as unknown as Parameters<typeof worker.fetch>[2]
    );
    expect(methodRes.status).toBe(405);
    expect(methodRes.headers.get('Vary')).toBe('Cookie');
    expect(methodRes.headers.get('Cache-Control')).toBe('no-store');
  });
});
