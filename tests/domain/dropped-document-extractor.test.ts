import { describe, expect, it } from 'vitest';
import { detectDroppedDocumentKind, extractDroppedDocument, findDate } from '../../src/domain/documents/droppedDocumentExtractor';

const SOF = `STATEMENT OF FACTS
Vessel: EGE KARA   IMO No: 9074729
Port: Piraeus
End of sea passage (EOSP) 14.01.2027 06:10 LT
NOR tendered 14.01.2027 06:30 LT
Pilot on board 14.01.2027 09:05 LT
All fast 2027-01-14 10:20 UTC
Commenced discharging 14.01.2027 11:00 LT
Stopped due to rain 14.01.2027 15:00 LT
Resumed discharging 14.01.2027 16:30 LT
Completed discharging 15.01.2027 08:45 LT
Sailed 15.01.2027 10:10 LT`;

const CERT = `REPUBLIC OF TÜRKİYE
INTERNATIONAL LOAD LINE CERTIFICATE (1966)
Name of ship: EGE KARA
IMO Number: 9074729
Certificate No: LL-2024/0331
Issued by: Türk Loydu
This certificate is valid until 12 March 2029
Issued at Istanbul on
Date of issue: 13.03.2024`;

const CP = `GENCON 1994 Uniform General Charter
Place and date: Istanbul, 2 December 2026
Owners: Ege Denizcilik A.S.
Charterers: Aegean Grain Trading Ltd
Vessel: EGE KARA IMO 9074729
Laycan: 10-15 January 2027
Laytime: 72 hours SHINC
Demurrage: USD 12,500 per day pro rata
Despatch: half demurrage, USD 6,250 per day
1. Shipowners' Responsibility Clause
2. Deviation Clause
3. Payment of Freight
19. General Average and New Jason Clause`;

describe('Prompt 23.5: dropped document reader', () => {
  it('reads dates in the forms documents use', () => {
    expect(findDate('valid until 12 March 2029')).toBe('2029-03-12');
    expect(findDate('13.03.2024')).toBe('2024-03-13');
    expect(findDate('March 12, 2029')).toBe('2029-03-12');
    expect(findDate('12 Mart 2029')).toBe('2029-03-12');
    expect(findDate('31.02.2029')).toBeNull();
  });

  it('tells a SOF, a certificate and a charter party apart and ignores other files', () => {
    expect(detectDroppedDocumentKind('x.pdf', SOF)).toBe('sof');
    expect(detectDroppedDocumentKind('x.pdf', CERT)).toBe('certificate');
    expect(detectDroppedDocumentKind('x.pdf', CP)).toBe('charter_party');
    expect(detectDroppedDocumentKind('notes.txt', 'Toplantı notları, Pazartesi')).toBeNull();
  });

  it('pulls SOF events in time order with their source lines and marks local times', () => {
    const r = extractDroppedDocument('sof.pdf', SOF);
    if (r?.kind !== 'sof') throw new Error('not sof');
    expect(r.imo?.value).toBe('9074729');
    expect(r.unlocode?.value).toBe('GRPIR');
    expect(r.events.map((e) => e.code)).toEqual([
      'EOSP', 'NOR_TENDERED', 'PILOT_ON_BOARD', 'ALL_FAST', 'OPS_COMMENCED', 'OPS_SUSPENDED_WEATHER', 'OPS_RESUMED', 'OPS_COMPLETED', 'COSP',
    ]);
    const allFast = r.events.find((e) => e.code === 'ALL_FAST')!;
    expect(allFast).toMatchObject({ utc: '2027-01-14T10:20:00.000Z', localTime: false });
    expect(r.events[0]).toMatchObject({ utc: '2027-01-14T06:10:00.000Z', localTime: true });
    expect(r.events[0].line).toContain('EOSP');
  });

  it('pulls a certificate kind, number, issuer and dates', () => {
    const r = extractDroppedDocument('cert.pdf', CERT);
    if (r?.kind !== 'certificate') throw new Error('not certificate');
    expect(r.certificateKind?.value).toBe('load-line');
    expect(r.imo?.value).toBe('9074729');
    expect(r.vesselName?.value).toBe('EGE KARA');
    expect(r.number?.value).toBe('LL-2024/0331');
    expect(r.issuedBy?.value).toBe('Türk Loydu');
    expect(r.expiresOn?.value).toBe('2029-03-12');
    expect(r.issuedOn?.value).toBe('2024-03-13');
  });

  it('pulls charter party terms and clause headings, leaving unstated terms empty', () => {
    const r = extractDroppedDocument('cp.pdf', CP);
    if (r?.kind !== 'charter_party') throw new Error('not cp');
    expect(r.form?.value).toBe('GENCON 1994');
    expect(r.cpDate?.value).toBe('2026-12-02');
    expect(r.laycanFrom?.value).toBe('2027-01-10');
    expect(r.laycanTo?.value).toBe('2027-01-15');
    expect(r.demurrage?.value).toEqual({ amount: 12500, currency: 'USD', per: 'day' });
    expect(r.despatch?.value).toEqual({ amount: 6250, currency: 'USD', per: 'day' });
    expect(r.laytime?.value).toBe('72 hours SHINC');
    expect(r.owners?.value).toBe('Ege Denizcilik A.S.');
    expect(r.charterers?.value).toBe('Aegean Grain Trading Ltd');
    expect(r.clauses.map((c) => c.number)).toEqual(['1', '2', '3', '19']);

    const bare = extractDroppedDocument('cp.txt', 'Charter party between the parties');
    if (bare?.kind !== 'charter_party') throw new Error('not cp');
    expect(bare.demurrage).toBeNull();
    expect(bare.laycanFrom).toBeNull();
  });
});
