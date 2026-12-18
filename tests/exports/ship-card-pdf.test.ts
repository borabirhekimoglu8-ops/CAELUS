import { describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import { buildShipCardPdf, shipCardRows } from '../../src/exports/shipCardPdf';
import { nodeFontLoader } from '../../src/exports/pdfFontsNode';
import type { ShipCertificate } from '../../src/domain/portEntry/certificateTracker';

const labels = { imo: 'IMO no', flag_iso2: 'Bayrak (ISO)', ship_type: 'Gemi tipi', loa_m: 'Tam boy (LOA)', draft_m: 'Su çekimi', gross_tonnage: 'Gros ton (GT)', passengers: 'Yolcu' };
const ship = { imo: '9074729', name: 'Test Express', flag_iso2: 'MT', ship_type: 'Ro-Pax', loa_m: 140, draft_m: 0, gross_tonnage: 12000, passengers: 800, teu: null };
const cert: ShipCertificate = {
  id: 'c1', imo: '9074729', kind: 'load-line', customTitle: null, number: 'LL-1', issuedBy: null, issuedOn: '2022-01-01', expiresOn: '2026-12-01', createdAtUtc: '2026-01-01T00:00:00Z',
};

describe('Prompt 23: printable one-page ship card', () => {
  it('prints entered values with units and "bilinmiyor" for empty key fields, never invented ones', () => {
    const groups = shipCardRows({ ship, fieldLabels: labels, certificates: [], today: '2026-12-18', locale: 'tr' });
    const all = groups.flatMap((g) => g.rows);
    expect(all).toContainEqual({ label: 'Tam boy (LOA)', value: '140 m' });
    expect(all).toContainEqual({ label: 'Su çekimi', value: 'bilinmiyor' });
    expect(all).toContainEqual({ label: 'Yolcu', value: '800' });
    // Optional groups print only what was entered.
    expect(all.some((r) => r.label === 'teu')).toBe(false);
  });

  it('builds a one-page PDF with the certificates of this ship', async () => {
    const bytes = await buildShipCardPdf(
      { ship, fieldLabels: labels, certificates: [cert, { ...cert, id: 'c2', imo: '1111111' }], today: '2026-12-18', locale: 'tr' },
      { fontLoader: nodeFontLoader, now: new Date('2026-12-18T09:00:00Z') }
    );
    expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe('%PDF-');
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBe(1);
  });
});
