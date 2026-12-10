import { describe, expect, it, beforeEach } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import {
  assessCertificates,
  buildCertificate,
  certificateState,
  certificateKind,
  type ShipCertificate,
} from '../src/domain/portEntry/certificateTracker';
import { evaluatePortEntryRequirements } from '../src/domain/portEntry/requirementsEngine';
import { addShipCertificate, loadShipCertificates, removeShipCertificate } from '../src/data/browserCertificateStore';
import { CertificateTracker } from '../src/views/PortEntry/CertificateTracker';

const TODAY = '2026-12-10';
const IMO = '9074729';

const reqs = evaluatePortEntryRequirements({
  vessel: { imo: IMO, name: 'X', flagIso2: 'MT', grossTonnage: 30000, lengthMeters: 190, buildYear: 2010, category: 'bulk_carrier' },
  port: { unlocode: 'NLRTM', name: 'Rotterdam', countryIso2: 'NL', lat: 51.9, lon: 4.4 },
  today: TODAY,
}).items;

const cert = (kind: string, expiresOn: string | null, n = kind): ShipCertificate =>
  buildCertificate(IMO, { kind, expiresOn, number: n }, `id-${n}`, '2026-12-10T00:00:00Z');

class MemStore {
  m = new Map<string, string>();
  getItem(k: string) {
    return this.m.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.m.set(k, v);
  }
}

describe('certificate tracker rules', () => {
  it('classifies expiry against today and arrival', () => {
    const k = certificateKind('load-line');
    expect(certificateState({ expiresOn: '2026-12-01' }, k, TODAY, '2027-01-10').state).toBe('expired');
    expect(certificateState({ expiresOn: '2027-01-05' }, k, TODAY, '2027-01-10').state).toBe('expires_before_arrival');
    expect(certificateState({ expiresOn: '2027-02-01' }, k, TODAY, '2027-01-10')).toEqual({ state: 'expires_soon', daysLeft: 22 });
    expect(certificateState({ expiresOn: '2028-02-01' }, k, TODAY, '2027-01-10').state).toBe('valid');
    expect(certificateState({ expiresOn: null }, k, TODAY, null).state).toBe('no_expiry_date');
    expect(certificateState({ expiresOn: null }, certificateKind('itc'), TODAY, null).state).toBe('valid');
  });

  it('marks required but not entered certificates as missing and never invents entries', () => {
    const a = assessCertificates({ requirements: reqs, certificates: [], today: TODAY, arrival: null });
    const ll = a.checks.find((c) => c.requirementId === 'load-line');
    expect(ll?.state).toBe('missing');
    expect(ll?.kinds[0].certificate).toBeNull();
    // DG document of compliance is conditional: not a warning when absent.
    expect(a.checks.find((c) => c.requirementId === 'dg-doc')?.state).toBe('not_entered');
    // SMC + DOC both behind one requirement.
    expect(a.checks.find((c) => c.requirementId === 'smc-doc')?.kinds.map((k) => k.kind.id)).toEqual(['smc', 'doc']);
    // A bulk carrier does not need a Passenger Ship Safety Certificate.
    expect(a.checks.find((c) => c.requirementId === 'pssc')).toBeUndefined();
  });

  it('uses the latest renewal, reports the worst state per requirement and lists extras', () => {
    const a = assessCertificates({
      requirements: reqs,
      certificates: [cert('load-line', '2026-11-01', 'old'), cert('load-line', '2031-05-01', 'new'), cert('smc', '2030-01-01'), cert('doc', '2027-01-03'), cert('class-hull', '2026-12-20')],
      today: TODAY,
      arrival: '2027-01-10',
    });
    const ll = a.checks.find((c) => c.requirementId === 'load-line');
    expect(ll?.state).toBe('valid');
    expect(ll?.kinds[0].certificate?.number).toBe('new');
    expect(a.checks.find((c) => c.requirementId === 'smc-doc')?.state).toBe('expires_before_arrival');
    expect(a.other.map((o) => [o.certificate.kind, o.state])).toEqual([['class-hull', 'expires_before_arrival']]);
    expect(a.referenceDate).toBe('2027-01-10');
  });

  it('rejects bad input', () => {
    expect(() => buildCertificate('123', { kind: 'iopp' }, 'x', TODAY)).toThrow(/IMO/);
    expect(() => buildCertificate(IMO, { kind: 'nope' }, 'x', TODAY)).toThrow(/type/);
    expect(() => buildCertificate(IMO, { kind: 'other' }, 'x', TODAY)).toThrow(/name/);
    expect(() => buildCertificate(IMO, { kind: 'iopp', expiresOn: '2026-02-30' }, 'x', TODAY)).toThrow(/expiry/);
    expect(() => buildCertificate(IMO, { kind: 'iopp', issuedOn: '2027-01-01', expiresOn: '2026-01-01' }, 'x', TODAY)).toThrow(/before/);
  });

  it('stores certificates per IMO in the browser store', () => {
    const s = new MemStore();
    addShipCertificate(IMO, { kind: 'iopp', expiresOn: '2028-01-01' }, s);
    addShipCertificate('9999999', { kind: 'mlc', expiresOn: '2027-01-01' }, s);
    const mine = loadShipCertificates(IMO, s);
    expect(mine.map((c) => c.kind)).toEqual(['iopp']);
    removeShipCertificate(mine[0].id, s);
    expect(loadShipCertificates(IMO, s)).toEqual([]);
    expect(loadShipCertificates('9999999', s)).toHaveLength(1);
  });
});

describe('CertificateTracker UI', () => {
  beforeEach(() => localStorage.clear());

  it('adds a certificate and warns when it expires before arrival', () => {
    render(<CertificateTracker imo={IMO} requirements={reqs} lang="tr" today={TODAY} />);
    expect(screen.getByText(/Henüz sertifika girilmedi/)).toBeTruthy();
    fireEvent.change(screen.getByTestId('cert-arrival'), { target: { value: '2027-01-10' } });
    fireEvent.click(screen.getByTestId('cert-add-open'));
    const form = screen.getByTestId('cert-form');
    fireEvent.change(within(form).getByLabelText('Sertifika türü'), { target: { value: 'iopp' } });
    fireEvent.change(within(form).getByLabelText('Bitiş tarihi'), { target: { value: '2027-01-02' } });
    fireEvent.click(screen.getByTestId('cert-save'));
    const warnings = screen.getAllByTestId('cert-warning');
    expect(warnings.some((w) => w.dataset.state === 'expires_before_arrival' && /IOPP/.test(w.textContent ?? ''))).toBe(true);
    expect(warnings.some((w) => w.dataset.state === 'missing')).toBe(true);
    expect(loadShipCertificates(IMO)).toHaveLength(1);
  });
});
