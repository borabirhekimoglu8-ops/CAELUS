// @vitest-environment node
import { webcrypto } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import { canonicalizeRfc8785Jcs, computeJcsSha256 } from '../../../src/core/rfc8785Jcs';
import { buildNotaryRecord, findRecordProblems } from '../../../src/domain/notary/record';
import { checkSealedFile, notaryKeyId, sealMessage, sealRecord, type NotaryPublicKey } from '../../../src/domain/notary/seal';
import { NotaryRecordSchema, type NotaryRecord } from '../../../src/domain/notary/schema';
import { eventsFromAisTrack } from '../../../src/domain/notary/timeline';
import { position, twoSidedCase } from './fixtures';

const bytes = (s: string) => new TextEncoder().encode(s);
const SEALED_AT = '2026-04-01T08:00:00.123Z';

async function newKey(over: Partial<NotaryPublicKey> = {}) {
  const pair = (await webcrypto.subtle.generateKey('Ed25519', true, ['sign', 'verify'])) as CryptoKeyPair;
  const hex = Buffer.from(await webcrypto.subtle.exportKey('raw', pair.publicKey)).toString('hex');
  const pub: NotaryPublicKey = { key_id: notaryKeyId(hex), public_key_hex: hex, valid_from_utc: '2026-01-01T00:00:00.000Z', valid_until_utc: null, compromised: false, ...over };
  const sign = async (m: Uint8Array<ArrayBuffer>) => new Uint8Array(await webcrypto.subtle.sign('Ed25519', pair.privateKey, m));
  return { pub, sign };
}

function record(): NotaryRecord {
  const window = { fromUtc: '2026-03-02T00:00:00.000Z', toUtc: '2026-03-03T00:00:00.000Z', timeZone: 'Europe/Istanbul' };
  const built = buildNotaryRecord({
    vessel: { name: 'TEST ŞİLEBİ', imo: null, mmsi: null },
    port: { name: 'Synthetic port', unlocode: null, time_zone: 'Europe/Istanbul' },
    events: eventsFromAisTrack([], window),
    laytime: twoSidedCase(),
    corrects_sha256: null,
  });
  if (!built.ok) throw new Error(JSON.stringify(built));
  return built.record;
}

describe('seal', () => {
  let key: Awaited<ReturnType<typeof newKey>>;
  let text: string;
  beforeAll(async () => {
    key = await newKey();
    ({ text } = await sealRecord(record(), { sealedAtUtc: SEALED_AT, keyId: key.pub.key_id, sign: key.sign }));
  });

  it('verifies, and the amounts come out the same again', async () => {
    expect(await checkSealedFile(bytes(text), [key.pub])).toMatchObject({ status: 'valid', calculation: 'reproduced' });
  });

  it('breaks when any one byte is changed, added or removed', async () => {
    const good = bytes(text);
    const step = Math.max(1, Math.floor(good.length / 400));
    for (let i = 0; i < good.length; i += step) {
      const changed = good.slice();
      changed[i] ^= 1;
      const added = new Uint8Array([...good.slice(0, i), 0x20, ...good.slice(i)]);
      const removed = new Uint8Array([...good.slice(0, i), ...good.slice(i + 1)]);
      for (const bad of [changed, added, removed]) expect((await checkSealedFile(bad, [key.pub])).status).toBe('broken');
    }
    expect((await checkSealedFile(new Uint8Array([0xef, 0xbb, 0xbf, ...good]), [key.pub])).status).toBe('broken');
    expect((await checkSealedFile(bytes(`${text}\n`), [key.pub])).status).toBe('broken');
  });

  it('breaks when a changed record is given a fresh hash but not a new signature, or another time', async () => {
    const f = JSON.parse(text);
    f.record.vessel.name = 'OTHER';
    f.seal.record_sha256 = computeJcsSha256(f.record).sha256Hex;
    expect(await checkSealedFile(bytes(canonicalizeRfc8785Jcs(f)), [key.pub])).toEqual({ status: 'broken', reason: 'SIGNATURE_WRONG' });
    const g = JSON.parse(text);
    g.seal.sealed_at_utc = '2026-03-01T08:00:00.123Z';
    expect(await checkSealedFile(bytes(canonicalizeRfc8785Jcs(g)), [key.pub])).toEqual({ status: 'broken', reason: 'SIGNATURE_WRONG' });
  });

  it('keeps old seals valid after a key change, and trusts neither unknown, expired nor leaked keys', async () => {
    const next = await newKey({ valid_from_utc: '2026-05-01T00:00:00.000Z' });
    const old = { ...key.pub, valid_until_utc: '2026-05-01T00:00:00.000Z' };
    expect((await checkSealedFile(bytes(text), [next.pub, old])).status).toBe('valid');
    expect(await checkSealedFile(bytes(text), [next.pub])).toMatchObject({ reason: 'KEY_NOT_PUBLISHED' });
    expect(await checkSealedFile(bytes(text), [{ ...next.pub, key_id: key.pub.key_id }])).toMatchObject({ reason: 'KEY_NOT_PUBLISHED' });
    expect(await checkSealedFile(bytes(text), [{ ...old, valid_until_utc: '2026-02-01T00:00:00.000Z' }])).toMatchObject({ reason: 'KEY_NOT_VALID_THEN' });
    expect(await checkSealedFile(bytes(text), [{ ...old, compromised: true }])).toMatchObject({ reason: 'KEY_COMPROMISED' });
  });

  it('says so when a validly sealed amount is not what the inputs give', async () => {
    const wrong = structuredClone(record());
    wrong.laytime!.calculation.owner!.demurrage_cents += 1;
    const sealed = await sealRecord(wrong, { sealedAtUtc: SEALED_AT, keyId: key.pub.key_id, sign: key.sign });
    expect(await checkSealedFile(bytes(sealed.text), [key.pub])).toMatchObject({ status: 'valid', calculation: 'differs' });
  });

  it('signs a fixed text, so another program can check it too', () => {
    expect(new TextDecoder().decode(sealMessage('ab', SEALED_AT, 'cnk_1'))).toBe(`CAELUS-NOTARY-SEAL-V1\ncnk_1\n${SEALED_AT}\nab`);
  });
});

describe('record', () => {
  it('is not finished while a question is open', () => {
    const r = buildNotaryRecord({ ...record(), laytime: twoSidedCase({ owner: position({ basis: { state: 'unread' } }) }) });
    // An unread basis also leaves open whether holidays and work in excepted periods matter; both are read here.
    expect(r).toMatchObject({ ok: false, questions: [{ about: 'basis', reason: 'UNREAD' }] });
  });

  it('finds references to things that are not in it, and refuses text without a UTF-8 form', () => {
    const r = structuredClone(record());
    r.laytime!.case.interruptions[0].event_ids = ['nowhere'];
    r.laytime!.case.clauses = r.laytime!.case.clauses.filter((c) => c.id !== 'c8');
    r.laytime!.calculation.owner = null;
    expect(findRecordProblems(r).sort()).toEqual(['POSITION_WITHOUT_CALCULATION', 'UNKNOWN_CLAUSE', 'UNKNOWN_EVENT']);
    const lone = { ...record(), vessel: { name: 'A\ud800', imo: null, mmsi: null } };
    expect(NotaryRecordSchema.safeParse(lone).success).toBe(false);
    expect(NotaryRecordSchema.safeParse({ ...record(), extra: 1 }).success).toBe(false);
  });
});
