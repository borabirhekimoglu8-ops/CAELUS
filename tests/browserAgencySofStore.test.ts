import { describe, expect, it } from 'vitest';
import {
  buildSofRecord,
  canonicalJson,
  computeAgencyScorecard,
  exportSofRecord,
} from '../src/data/browserAgencySofStore';
import type { GlobalAgencyRecord } from '../src/data/globalAgencySofClient';

const NOW = '2026-12-10T20:00:00.000Z';

describe('browser BIMCO SOF store (daemon rules)', () => {
  it('computes turnaround from NOR to ATD, sums deductible events and seals the record', async () => {
    const rec = await buildSofRecord(
      {
        vessel_imo: '9074729',
        unlocode: 'nlrtm',
        nor_tendered_utc: '2026-12-01T06:00:00Z',
        all_fast_utc: '2026-12-01T09:30:00Z',
        atd_utc: '2026-12-02T18:00:00Z',
        deductible_delay_minutes: 999,
        events: [
          { event_code: 'rain', timestamp_utc: '2026-12-01T14:00:00Z', duration_minutes: 90, is_deductible: true },
          { event_code: 'shift', timestamp_utc: '2026-12-01T12:00:00Z', duration_minutes: 30, is_deductible: false },
        ],
      },
      NOW
    );
    expect(rec.unlocode).toBe('NLRTM');
    expect(rec.total_turnaround_minutes).toBe(36 * 60);
    expect(rec.deductible_delay_minutes).toBe(90);
    expect(rec.net_laytime_minutes).toBe(36 * 60 - 90);
    expect(rec.events.map((e) => e.event_code)).toEqual(['SHIFT', 'RAIN']);
    expect(rec.sha256_seal).toMatch(/^[a-f0-9]{64}$/);
    const { sha256_seal: _s, ...body } = rec;
    const again = await buildSofRecord({ ...body, events: rec.events, sof_id: rec.sof_id }, NOW);
    expect(again.sha256_seal).toBe(rec.sha256_seal);
  });

  it('uses the manual deductible without deductible events and leaves turnaround null without ATD', async () => {
    const rec = await buildSofRecord({ vessel_imo: '9074729', unlocode: 'TRMER', nor_tendered_utc: '2026-12-01T06:00:00Z', deductible_delay_minutes: 45 }, NOW);
    expect(rec.deductible_delay_minutes).toBe(45);
    expect(rec.total_turnaround_minutes).toBeNull();
    expect(rec.net_laytime_minutes).toBeNull();
  });

  it('rejects ATD before NOR and bad identifiers', async () => {
    await expect(
      buildSofRecord({ vessel_imo: '9074729', unlocode: 'TRMER', nor_tendered_utc: '2026-12-02T06:00:00Z', atd_utc: '2026-12-01T06:00:00Z' }, NOW)
    ).rejects.toThrow(/NEGATIVE_TURNAROUND/);
    await expect(buildSofRecord({ vessel_imo: '12', unlocode: 'TRMER' }, NOW)).rejects.toThrow(/INVALID_IMO/);
  });

  it('exports RFC 4180 CSV with one row per event and canonical JSON', async () => {
    const rec = await buildSofRecord(
      { vessel_imo: '9074729', unlocode: 'NLRTM', berth_or_terminal: 'Berth "7", North', events: [{ event_code: 'NOR', timestamp_utc: '2026-12-01T06:00:00Z' }] },
      NOW
    );
    const csv = exportSofRecord(rec, 'csv').body.split('\r\n');
    expect(csv[0].startsWith('sof_id,vessel_imo,unlocode')).toBe(true);
    expect(csv[1]).toContain('"Berth ""7"", North"');
    expect(csv.filter(Boolean)).toHaveLength(2);
    expect(canonicalJson({ b: 1, a: [null, 'x'] })).toBe('{"a":[null,"x"],"b":1}');
  });
});

describe('browser agency scorecard', () => {
  const agency: GlobalAgencyRecord = {
    agency_id: '11111111-1111-4111-8111-111111111111',
    legal_name: 'Port Agent',
    iso_country_code: 'NL',
    headquarters_unlocode: null,
    imo_company_number: null,
    website_url: null,
    ops_email: null,
    ops_phone_24_7: null,
    accreditations: [],
    port_coverage: [{ unlocode: 'NLRTM', services: ['PORT_AGENCY'], is_branch_office: false, local_ops_email: null, local_ops_phone_24_7: null }],
    source_url: 'https://www.openstreetmap.org/node/1',
    verified_at_utc: NOW,
    sha256_provenance: 'a'.repeat(64),
  };

  it('leaves axes without evidence null and adds reliability only from SOFs for this agency', async () => {
    const empty = await computeAgencyScorecard(agency, undefined, [], NOW);
    expect(empty.accreditation_score).toBeNull();
    expect(empty.operational_reliability_score).toBeNull();
    expect(empty.service_breadth_score).toBe(12.5);
    expect(empty.composite_score).not.toBeNull();

    const sof = await buildSofRecord(
      { vessel_imo: '9074729', unlocode: 'NLRTM', agency_id: agency.agency_id, nor_tendered_utc: '2026-12-01T00:00:00Z', atd_utc: '2026-12-01T10:00:00Z', deductible_delay_minutes: 60 },
      NOW
    );
    const card = await computeAgencyScorecard(agency, 'NLRTM', [sof], NOW);
    expect(card.operational_reliability_score).toBe(90);
    expect(card.source_provenance).toContain(sof.sha256_seal);
  });
});
