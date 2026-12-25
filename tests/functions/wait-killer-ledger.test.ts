// @vitest-environment node
import { beforeAll, describe, expect, it } from 'vitest';
import worker from '../../deploy/cloudflare/worker-app';
import { handleCompanyApi } from '../../functions/api/v1/company/router';
import { handleWaitKillerApi } from '../../functions/api/v1/wait-killer/router';
import { adviceHash, buildWaitKillerAdvice, type WaitKillerAdvice } from '../../src/domain/waitKiller/advice';
import type { WaitKillerAppendReply, WaitKillerLedgerReply } from '../../src/domain/waitKiller/api';
import { createD1, createKv } from '../helpers/d1Sqlite';
import { NOW_MS, H, input, iso } from '../waitKiller/fixture';

const ORIGIN = 'https://app.caelusmaritime.dev';
const SECRET_CHARTER_PROSE = 'CONFIDENTIAL-CHARTER-PARTY-CLAUSE-99-NEVER-LEAK';

let freeAdvice: WaitKillerAdvice;
let consentAdvice: WaitKillerAdvice;

beforeAll(async () => {
  const charter = input().charter;
  const a = await buildWaitKillerAdvice(input());
  const b = await buildWaitKillerAdvice(
    input({ charter: { ...charter, confirmation: { ...charter.confirmation!, present: false } } }),
  );
  if (a.status !== 'advice' || b.status !== 'advice') throw new Error('fixture failed');
  freeAdvice = a.advice;
  consentAdvice = b.advice;
}, 60_000);

function makeClient(env: Record<string, unknown>, clock: () => number) {
  let cookie = '';
  return async (method: string, pathname: string, body?: unknown, headers: Record<string, string> = {}) => {
    const req = new Request(ORIGIN + pathname, {
      method,
      headers: { ...(cookie ? { Cookie: cookie } : {}), ...headers },
      body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
    });
    const res = pathname.startsWith('/api/v1/wait-killer/')
      ? (await handleWaitKillerApi(req, env as never, pathname, { nowMs: clock() }))!
      : (await handleCompanyApi(req, env as never, pathname))!;
    const set = res.headers.get('Set-Cookie');
    if (set) cookie = set.split(';')[0]!;
    const text = await res.text();
    return { status: res.status, text, body: text ? JSON.parse(text) : null };
  };
}

async function setup() {
  let nowMs = NOW_MS + 60_000;
  const db = createD1();
  const kv = createKv();
  const env: Record<string, unknown> = { DB: db, SHIP_PHOTOS: kv };
  const mk = () => makeClient(env, () => nowMs);
  const [owner, viewer, rival, stranger] = [mk(), mk(), mk(), mk()];

  await owner('POST', '/api/v1/auth/register', {
    email: 'wk-owner@x.dev',
    password: 'correct horse battery',
    display_name: 'Owner One',
  });
  const cid = (await owner('POST', '/api/v1/companies', { legal_name: 'Alpha Maritime' })).body.company.id as string;

  const inv = await owner('POST', `/api/v1/companies/${cid}/invites`, { role: 'viewer', note: '' });
  await viewer('POST', '/api/v1/auth/register', {
    email: 'wk-viewer@x.dev',
    password: 'viewer password long',
    display_name: 'Viewer One',
  });
  await viewer('POST', '/api/v1/invites/accept', { code: inv.body.invite.code });

  await rival('POST', '/api/v1/auth/register', {
    email: 'wk-rival@x.dev',
    password: 'rival password long',
    display_name: 'Rival One',
  });
  const rivalCid = (await rival('POST', '/api/v1/companies', { legal_name: 'Rival Lines' })).body.company.id as string;

  return {
    db,
    kv,
    env,
    owner,
    viewer,
    rival,
    stranger,
    cid,
    rivalCid,
    path: `/api/v1/wait-killer/companies/${cid}/ledger`,
    setNowMs: (t: number) => {
      nowMs = t;
    },
  };
}

describe('Wait Killer company-scoped immutable savings ledger API (Phase 7.6)', () => {
  it('persists advice, decision, and actual outcomes including times CAELUS was wrong and negative savings', async () => {
    const { owner, viewer, path, setNowMs } = await setup();
    const shaFree = adviceHash(freeAdvice);
    const shaConsent = adviceHash(consentAdvice);

    // 1. Append first advice + accept + record outcome where CAELUS was WRONG (too_late AND burnt more fuel!).
    expect((await owner('POST', path, { item: { kind: 'advice', body: freeAdvice } })).status).toBe(201);
    setNowMs(NOW_MS + 0.5 * H);
    expect(
      (
        await owner('POST', path, {
          item: {
            kind: 'decision',
            body: { adviceSha256: shaFree, choice: 'accepted', decidedBy: 'Master A', consent: null },
          },
        })
      ).status,
    ).toBe(201);

    setNowMs(NOW_MS + 20 * H);
    // Ship arrived at +15h, berth actually opened earlier at +14h -> too_late! Burnt 11,500 kg vs keep 10,834 kg -> -666 kg!
    const wrongOut = await owner('POST', path, {
      item: {
        kind: 'outcome',
        body: {
          adviceSha256: shaFree,
          actualArrivalUtc: iso(15),
          actualStartUtc: iso(14),
          seaFuelUsedKg: 11_500,
          source: 'deck_log_verified',
          corrects: null,
        },
      },
    });
    expect(wrongOut.status).toBe(201);
    const firstOutcomeSha = (wrongOut.body as WaitKillerAppendReply).entry.sha256;

    // Attempting a second primary outcome to overwrite the failure is rejected with 422 OUTCOME_EXISTS.
    setNowMs(NOW_MS + 21 * H);
    const overwriteAttempt = await owner('POST', path, {
      item: {
        kind: 'outcome',
        body: {
          adviceSha256: shaFree,
          actualArrivalUtc: iso(15),
          actualStartUtc: iso(16),
          seaFuelUsedKg: 6000,
          source: 'beautified',
          corrects: null,
        },
      },
    });
    expect([overwriteAttempt.status, overwriteAttempt.body.error]).toEqual([422, 'OUTCOME_EXISTS']);

    // Appending a correction records beside it while keeping the original `tooLate: 1` score intact!
    const corr = await owner('POST', path, {
      item: {
        kind: 'outcome',
        body: {
          adviceSha256: shaFree,
          actualArrivalUtc: iso(15),
          actualStartUtc: iso(16),
          seaFuelUsedKg: 6200,
          source: 'sof_recheck',
          corrects: { entrySha256: firstOutcomeSha, reason: 'berth clock typo noted' },
        },
      },
    });
    expect(corr.status).toBe(201);

    // 2. Append consent-gated advice: accepting without counterparty consent is rejected!
    const freshConsentAdvice: WaitKillerAdvice = {
      ...consentAdvice,
      madeAtUtc: new Date(NOW_MS + 21 * H).toISOString(),
      validUntilUtc: new Date(NOW_MS + 23 * H).toISOString(),
    };
    const freshSha = adviceHash(freshConsentAdvice);
    setNowMs(NOW_MS + 21.1 * H);
    expect((await owner('POST', path, { item: { kind: 'advice', body: freshConsentAdvice } })).status).toBe(201);

    const noConsent = await owner('POST', path, {
      item: {
        kind: 'decision',
        body: { adviceSha256: freshSha, choice: 'accepted', decidedBy: 'Master A', consent: null },
      },
    });
    expect([noConsent.status, noConsent.body.error]).toEqual([422, 'CONSENT_REQUIRED']);

    const withConsent = await owner('POST', path, {
      item: {
        kind: 'decision',
        body: {
          adviceSha256: freshSha,
          choice: 'accepted',
          decidedBy: 'Master A',
          consent: {
            adviceSha256: freshSha,
            party: 'Charterer Ops',
            givenBy: 'Chartering Desk',
            givenAtUtc: new Date(NOW_MS + 21.05 * H).toISOString(),
            evidence: 'MSG-2026-0041',
          },
        },
      },
    });
    expect(withConsent.status).toBe(201);
    void shaConsent;

    // Viewer can read and verify the full company ledger.
    const readRes = await viewer('GET', path);
    expect(readRes.status).toBe(200);
    const ledger = readRes.body as WaitKillerLedgerReply;
    expect(ledger.verified).toBe(true);
    expect(ledger.summary).toMatchObject({
      accepted: 2,
      tooLate: 1,
      right: 0,
      corrected: 1,
      seaFuelSavedKg: 10_834 - 11_500,
    });
  });

  it('rejects PUT, PATCH, and DELETE with 405 LEDGER_IMMUTABLE_APPEND_ONLY (including through deployed Worker)', async () => {
    const { owner, path } = await setup();
    for (const method of ['PUT', 'PATCH', 'DELETE'] as const) {
      const r1 = await owner(method, path, method === 'DELETE' ? undefined : {});
      expect([r1.status, r1.body.error]).toEqual([405, 'LEDGER_IMMUTABLE_APPEND_ONLY']);
      const r2 = await owner(method, `${path}/0`, method === 'DELETE' ? undefined : {});
      expect([r2.status, r2.body.error]).toEqual([405, 'LEDGER_IMMUTABLE_APPEND_ONLY']);
    }

    const workerDel = await worker.fetch(
      new Request(`${ORIGIN}${path}`, { method: 'DELETE' }),
      {} as never,
      { waitUntil: () => undefined } as never,
    );
    expect(workerDel.status).toBe(405);
    expect(await workerDel.json()).toEqual({ ok: false, error: 'LEDGER_IMMUTABLE_APPEND_ONLY' });
  });

  it('enforces cross-company 404 parity, viewer 403 on writes, CSRF protection, and zero clause-text smuggling', async () => {
    const { owner, viewer, rival, stranger, path } = await setup();
    await owner('POST', path, { item: { kind: 'advice', body: freeAdvice } });

    const missing = await rival('GET', '/api/v1/wait-killer/companies/cmp_doesnotexist/ledger');
    expect(missing.status).toBe(404);
    for (const r of [
      await rival('GET', path),
      await rival('POST', path, { item: { kind: 'advice', body: freeAdvice } }),
    ]) {
      expect(r.status).toBe(404);
      expect(r.text).toBe(missing.text);
    }

    expect((await stranger('GET', path)).status).toBe(401);
    expect((await viewer('POST', path, { item: { kind: 'advice', body: freeAdvice } })).status).toBe(403);
    expect(
      (
        await owner(
          'POST',
          path,
          { item: { kind: 'advice', body: freeAdvice } },
          { Origin: 'https://evil.example' },
        )
      ).body.error,
    ).toBe('CROSS_ORIGIN_WRITE_REJECTED');

    // Attempt to smuggle confidential charter clause text inside advice.contract: strict schema rejects without echoing text!
    const smuggled = {
      item: {
        kind: 'advice',
        body: {
          ...freeAdvice,
          contract: { ...freeAdvice.contract, rawClauseText: SECRET_CHARTER_PROSE },
        },
      },
    };
    const rejected = await owner('POST', path, smuggled);
    expect([rejected.status, rejected.body.error]).toEqual([422, 'INVALID_LEDGER_ITEM']);
    expect(rejected.text).not.toContain(SECRET_CHARTER_PROSE);
  });

  it('detects direct storage tampering or tail truncation via independent head anchor', async () => {
    const { db, owner, path, cid, setNowMs } = await setup();
    await owner('POST', path, { item: { kind: 'advice', body: freeAdvice } });
    setNowMs(NOW_MS + 0.4 * H);
    await owner('POST', path, {
      item: {
        kind: 'decision',
        body: { adviceSha256: adviceHash(freeAdvice), choice: 'declined', decidedBy: 'Master A', consent: null },
      },
    });

    // Simulate an attacker deleting the newest row directly from the `events` table (tail truncation).
    db.raw.prepare('DELETE FROM events WHERE id = ?').run(`wk_${cid}_00000001`);
    const readAfterTruncate = await owner('GET', path);
    expect(readAfterTruncate.status).toBe(500);
    expect(readAfterTruncate.body).toMatchObject({
      ok: false,
      error: 'LEDGER_INTEGRITY_BROKEN',
      reason: 'HEAD_MISMATCH',
    });
  });
});
