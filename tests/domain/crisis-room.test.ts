import { describe, expect, it } from 'vitest';
import {
  addContact,
  addTimelineEntry,
  CRISIS_STORAGE_KEY,
  loadIncidents,
  nearestSeaports,
  openIncident,
  parsePosition,
  telHref,
  toggleAffectedShip,
  updateIncident,
} from '../../src/domain/crisis/crisisRoom';

function memory() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), raw: m };
}

describe('Prompt 27 B.3 (24.5): crisis room', () => {
  it('keeps the incident, its ships, contacts and timeline in browser storage only', () => {
    const store = memory();
    const inc = openIncident({ kind: 'storm', title: 'Meltem at Samos', nowUtc: '2026-12-21T18:00:00Z' }, store);
    updateIncident(inc.id, (i) => toggleAffectedShip(i, '9074729'), store);
    updateIncident(inc.id, (i) => addContact(i, { name: 'DPA Ayşe', role: 'DPA', phone: '+90 532 000 00 00', email: '' }), store);
    updateIncident(inc.id, (i) => addTimelineEntry(i, 'Ship anchored off Vathy.', '2026-12-21T18:10:00Z'), store);
    updateIncident(inc.id, (i) => addTimelineEntry(i, '   ', '2026-12-21T18:11:00Z'), store);
    const [saved] = loadIncidents(store);
    expect(saved.affectedShipImos).toEqual(['9074729']);
    expect(saved.contacts[0]).toMatchObject({ name: 'DPA Ayşe', role: 'DPA' });
    expect(saved.timeline.map((t) => t.text)).toEqual(['Ship anchored off Vathy.']);
    expect(store.raw.has(CRISIS_STORAGE_KEY)).toBe(true);
    expect(loadIncidents({ getItem: () => 'not json', setItem: () => undefined })).toEqual([]);
  });

  it('accepts only a real latitude and longitude, and makes tel: links only from phone-like text', () => {
    expect(parsePosition('37,75', '26.98', 'typed', null)).toMatchObject({ lat: 37.75, lon: 26.98 });
    expect(parsePosition('95', '20', 'typed', null)).toBeNull();
    expect(parsePosition('', '20', 'typed', null)).toBeNull();
    expect(telHref('+90 (532) 000-00-00')).toBe('tel:+905320000000');
    expect(telHref('javascript:alert(1)')).toBeNull();
  });

  it('lists the nearest seaports by great-circle distance and skips non-port locations', () => {
    const ports = [
      { unlocode: 'GRSMI', name: 'Samos', country: 'GR', lat: 37.75, lon: 26.98, functionCode: '1-------' },
      { unlocode: 'TRKUS', name: 'Kuşadası', country: 'TR', lat: 37.8667, lon: 27.25, functionCode: '1-3-----' },
      { unlocode: 'TRIZM', name: 'İzmir', country: 'TR', lat: 38.4333, lon: 27.15, functionCode: '1234----' },
      { unlocode: 'TRXXX', name: 'Inland', country: 'TR', lat: 37.76, lon: 26.99, functionCode: '--3-----' },
    ];
    const near = nearestSeaports({ lat: 37.76, lon: 27.0 }, ports, 2);
    expect(near.map((p) => p.unlocode)).toEqual(['GRSMI', 'TRKUS']);
    expect(near[0].distanceNm).toBeLessThan(2);
  });
});
