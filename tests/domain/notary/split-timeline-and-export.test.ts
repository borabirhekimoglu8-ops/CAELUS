// @vitest-environment node
import { webcrypto } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { nodeFontLoader } from '../../../src/exports/pdfFontsNode';
import { exportNotaryJson, exportNotaryPdf } from '../../../src/domain/notary/exportNotary';
import { calculateTwoSidedLaytime } from '../../../src/domain/notary/laytime';
import { localToUtc, offsetMinutesAt, resolvePortClock } from '../../../src/domain/notary/portClock';
import { buildNotaryRecord } from '../../../src/domain/notary/record';
import { checkSealedFile, notaryKeyId, sealRecord, type NotaryPublicKey } from '../../../src/domain/notary/seal';
import { buildSplitTimelineModel, inspectSplitMinute } from '../../../src/domain/notary/splitTimeline';
import { eventsFromAisTrack } from '../../../src/domain/notary/timeline';
import { position, read, twoSidedCase } from './fixtures';

const CONFIDENTIAL_CLAUSE_PROSE = 'STRICTLY-CONFIDENTIAL-CHARTER-RIDER-CLAUSE-88-TEXT';

let pubKey: NotaryPublicKey;
let signFn: (m: Uint8Array<ArrayBuffer>) => Promise<Uint8Array>;

beforeAll(async () => {
  const pair = (await webcrypto.subtle.generateKey('Ed25519', true, ['sign', 'verify'])) as CryptoKeyPair;
  const hex = Buffer.from(await webcrypto.subtle.exportKey('raw', pair.publicKey)).toString('hex');
  pubKey = {
    key_id: notaryKeyId(hex),
    public_key_hex: hex,
    valid_from_utc: '2026-01-01T00:00:00.000Z',
    valid_until_utc: null,
    compromised: false,
  };
  signFn = async (m) => new Uint8Array(await webcrypto.subtle.sign('Ed25519', pair.privateKey, m));
});

async function extractPdfText(pdfBytes: Uint8Array): Promise<string> {
  const doc = await getDocument({ data: pdfBytes, useSystemFonts: true }).promise;
  const pages: string[] = [];
  for (let p = 1; p <= doc.numPages; p += 1) {
    const page = await doc.getPage(p);
    const content = await page.getTextContent();
    pages.push(content.items.map((item) => ('str' in item ? item.str : '')).join(' '));
  }
  return pages.join('\n');
}

describe('Phase 6 edge cases: time zones, overlaps, and exclusions', () => {
  it('handles fractional time zones (+05:30, +05:45, -03:30, +10:30/+11:00) and DST shifts deterministically', () => {
    expect(offsetMinutesAt(Date.parse('2026-02-15T00:00:00.000Z'), 'Asia/Kolkata')).toBe(330);
    expect(offsetMinutesAt(Date.parse('2026-02-15T00:00:00.000Z'), 'Asia/Kathmandu')).toBe(345);
    expect(offsetMinutesAt(Date.parse('2026-01-15T00:00:00.000Z'), 'America/St_Johns')).toBe(-210);
    // Lord Howe Island shifts by 30 minutes (+11:00 to +10:30) in April.
    const lh = resolvePortClock('2026-04-03T00:00:00.000Z', '2026-04-07T00:00:00.000Z', 'Australia/Lord_Howe');
    expect(lh).toMatchObject({ ok: false, reason: 'CLOCKS_CHANGE', before: 660, after: 630 });
    expect(localToUtc('2026-03-08T02:15', 'America/St_Johns')).toMatchObject({ ok: false, reason: 'SKIPPED_HOUR' });

    // Running the same port-local laytime in Kathmandu (+345) preserves minute conservation.
    const kathmandu = calculateTwoSidedLaytime(twoSidedCase({ utc_offset_minutes: 345 }));
    expect(kathmandu.questions).toEqual([]);
    expect(kathmandu.calculation.comparison?.parts_at_utc).toBe('2026-03-03T06:00:00.000Z');
  });

  it('never double-deducts overlapping interruptions and enforces SHEX EIU vs SHEX UU exclusions', () => {
    // Rain (06:00–16:00, 600 min) overlaps strike (10:00–18:00, 480 min) -> union is 06:00–18:00 = 720 min, not 1080 min!
    const overlapping = twoSidedCase({
      interruptions: [
        { id: 'rain', kind: 'weather', from_utc: '2026-03-03T06:00:00.000Z', to_utc: '2026-03-03T16:00:00.000Z', event_ids: [] },
        { id: 'strike', kind: 'strike', from_utc: '2026-03-03T10:00:00.000Z', to_utc: '2026-03-03T18:00:00.000Z', event_ids: [] },
      ],
      owner: position({
        interruptions: [
          { interruption_id: 'rain', stops_laytime: false, stops_demurrage: false, clause_id: null },
          { interruption_id: 'strike', stops_laytime: false, stops_demurrage: false, clause_id: null },
        ],
      }),
      charterer: position({
        interruptions: [
          { interruption_id: 'rain', stops_laytime: true, stops_demurrage: false, clause_id: 'c8' },
          { interruption_id: 'strike', stops_laytime: true, stops_demurrage: false, clause_id: 'c8' },
        ],
      }),
    });
    const ov = calculateTwoSidedLaytime(overlapping).calculation;
    expect(ov.owner!.demurrage_minutes - ov.charterer!.demurrage_minutes).toBe(720);

    // SHEX UU (unless_used: true) vs SHEX EIU (unless_used: false) on Sunday 2026-03-08 (UTC+0) with 6 hours worked.
    const sundayWindow = [{ from_dow: 0, from_time: '00:00', to_dow: 1, to_time: '00:00' }];
    const workedSunday = [{ from_utc: '2026-03-08T08:00:00.000Z', to_utc: '2026-03-08T14:00:00.000Z' }];
    const shexCase = twoSidedCase({
      utc_offset_minutes: 0,
      interruptions: [],
      owner: position({
        nor_tendered_utc: read('2026-03-07T00:00:00.000Z'),
        completed_utc: read('2026-03-09T12:00:00.000Z'),
        commencement: read({ kind: 'immediate' }),
        allowance: read({ kind: 'fixed', minutes: 4 * 1440 }),
        basis: read({ kind: 'SHEX', unless_used: true, windows: sundayWindow }, 'c6'),
        holidays: read([]),
        worked_in_excepted: read(workedSunday),
        interruptions: [],
      }),
      charterer: position({
        nor_tendered_utc: read('2026-03-07T00:00:00.000Z'),
        completed_utc: read('2026-03-09T12:00:00.000Z'),
        commencement: read({ kind: 'immediate' }),
        allowance: read({ kind: 'fixed', minutes: 4 * 1440 }),
        basis: read({ kind: 'SHEX', unless_used: false, windows: sundayWindow }, 'c6'),
        holidays: read([]),
        worked_in_excepted: read([]),
        interruptions: [],
      }),
    });
    const shex = calculateTwoSidedLaytime(shexCase).calculation;
    // Owner (UU) counts the 360 worked Sunday minutes; Charterer (EIU) excludes the entire Sunday.
    expect(shex.owner!.used_minutes - shex.charterer!.used_minutes).toBe(360);
    expect(shex.comparison?.parts_at_utc).toBe('2026-03-08T08:00:00.000Z');
  });
});

describe('Phase 6.3 split timeline model', () => {
  it('stays a single unified line up to partsAtUtc, then parts with exact gap slices and inspects minutes', () => {
    const built = buildNotaryRecord({
      vessel: { name: 'SYNTHETIC CARRIER', imo: null, mmsi: null },
      port: { name: 'Synthetic Harbour', unlocode: null, time_zone: 'Europe/Istanbul' },
      events: eventsFromAisTrack([], {
        fromUtc: '2026-03-02T05:00:00.000Z',
        toUtc: '2026-03-02T09:00:00.000Z',
        timeZone: 'Europe/Istanbul',
      }),
      laytime: twoSidedCase(),
      corrects_sha256: null,
    });
    if (!built.ok) throw new Error('failed to build');

    const model = buildSplitTimelineModel(built.record);
    expect(model.mode).toBe('two_sided');
    expect(model.partsAtUtc).toBe('2026-03-03T06:00:00.000Z');
    expect(model.unifiedPoints.length).toBeGreaterThanOrEqual(2);
    // Unified line ends at the exact minute & counted total where both parted lines begin.
    const splitAnchor = model.unifiedPoints[model.unifiedPoints.length - 1]!;
    expect(splitAnchor.utc).toBe('2026-03-03T06:00:00.000Z');
    expect(model.ownerAfterPartPoints[0]).toEqual(splitAnchor);
    expect(model.chartererAfterPartPoints[0]).toEqual(splitAnchor);
    expect(model.gapSlices.length).toBeGreaterThan(0);
    expect(model.eventMarkers.some((e) => e.isGap)).toBe(true);

    // Before parting: zero gap. After 10h rain stops charterer clock: 600 min gap.
    const beforePart = inspectSplitMinute(model, splitAnchor.minuteOffset - 30)!;
    expect(beforePart.partedYet).toBe(false);
    expect(beforePart.gapMinutes).toBe(0);

    const afterRain = inspectSplitMinute(model, splitAnchor.minuteOffset + 600)!;
    expect(afterRain.partedYet).toBe(true);
    expect(afterRain.gapMinutes).toBe(600);
  });

  it('produces zero gold gap slices and no parted lines when both sides clocks agree everywhere', () => {
    const agreed = buildNotaryRecord({
      vessel: { name: 'AGREED VESSEL', imo: null, mmsi: null },
      port: { name: 'Agreed Port', unlocode: null, time_zone: 'UTC' },
      events: [],
      laytime: twoSidedCase({
        charterer: position({ demurrage_cents_per_day: read(1_000_000, 'c7') }),
      }),
      corrects_sha256: null,
    });
    if (!agreed.ok) throw new Error('failed to build');
    const model = buildSplitTimelineModel(agreed.record);
    expect(model.partsAtUtc).toBeNull();
    expect(model.ownerAfterPartPoints).toEqual([]);
    expect(model.chartererAfterPartPoints).toEqual([]);
    expect(model.gapSlices).toEqual([]);
    expect(model.unifiedPoints.length).toBeGreaterThan(1);
  });
});

describe('Phase 6.6 canonical JSON & PDF exports', () => {
  it('exports canonical JSON that verifies byte-for-byte, and PDF with legal limits and confidential clause protection', async () => {
    const laytime = twoSidedCase();
    laytime.clauses[2]!.text = CONFIDENTIAL_CLAUSE_PROSE;
    const built = buildNotaryRecord({
      vessel: { name: 'EXPORT TEST VESSEL', imo: null, mmsi: null },
      port: { name: 'Rotterdam', unlocode: 'NLRTM', time_zone: 'Europe/Amsterdam' },
      events: eventsFromAisTrack([], {
        fromUtc: '2026-03-02T05:00:00.000Z',
        toUtc: '2026-03-02T08:00:00.000Z',
        timeZone: 'Europe/Amsterdam',
      }),
      laytime,
      corrects_sha256: null,
    });
    if (!built.ok) throw new Error('failed to build');

    const { file } = await sealRecord(built.record, {
      sealedAtUtc: '2026-12-24T10:00:00.000Z',
      keyId: pubKey.key_id,
      sign: signFn,
    });

    const jsonOut = exportNotaryJson(file);
    expect(jsonOut.isSealed).toBe(true);
    expect(await checkSealedFile(jsonOut.bytes, [pubKey])).toMatchObject({
      status: 'valid',
      calculation: 'reproduced',
    });

    // 1 single altered byte breaks verification immediately.
    const tampered = jsonOut.bytes.slice();
    tampered[tampered.length - 2] ^= 1;
    expect((await checkSealedFile(tampered, [pubKey])).status).toBe('broken');

    // PDF export (default: omits confidential clause prose, prints mandatory limits).
    const pdfEn = await exportNotaryPdf(file, { locale: 'en', fontLoader: nodeFontLoader });
    expect(new TextDecoder('ascii').decode(pdfEn.bytes.slice(0, 5))).toBe('%PDF-');
    expect(pdfEn.pageCount).toBeGreaterThanOrEqual(1);
    const textEn = await extractPdfText(pdfEn.bytes);
    expect(textEn).toContain('EXPORT TEST VESSEL');
    expect(textEn.replace(/\s+/g, '')).toContain(built.sha256);
    expect(textEn).toMatch(/not legal advice/i);
    expect(textEn).toMatch(/arbitral award/i);
    expect(textEn).toMatch(/single byte/i);
    expect(textEn).not.toContain(CONFIDENTIAL_CLAUSE_PROSE);

    const pdfTr = await exportNotaryPdf(file, { locale: 'tr', fontLoader: nodeFontLoader });
    const textTr = await extractPdfText(pdfTr.bytes);
    expect(textTr).toMatch(/hukuki mütalaa|hukuki tavsiye/i);
    expect(textTr).toMatch(/hakem kararı değildir/i);
    expect(textTr).not.toContain(CONFIDENTIAL_CLAUSE_PROSE);
  }, 30_000);
});
