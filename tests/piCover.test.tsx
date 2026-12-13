import { beforeEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach } from 'vitest';
import { readCertificateText, findDates } from '../src/engines/classFleet/certificateReader';
import { buildPiCoverBoard, nextIgRenewalIso } from '../src/engines/classFleet/piCover';
import { buildCertificate, type ShipCertificate } from '../src/domain/portEntry/certificateTracker';
import { loadShipCertificates } from '../src/data/browserCertificateStore';
import { PiScreen } from '../src/screens/classFleet/PiScreen';
import { CertsScreen } from '../src/screens/classFleet/CertsScreen';
import { vaultExpiryOverrides } from '../src/engines/classFleet/classVault';
import { buildFirstNotice, evidenceChecklist } from '../src/engines/classFleet/incidentLog';
import { CLASS_FLEET_GROUP } from '../src/screens/classFleet';
import { findForbiddenJargon } from '../src/utils/jargonGuard';
import { WithCaelus } from './helpers/caelusTestContext';

// Test girdileri: kurgusal belge metinleri (gerçek gemi ya da poliçe değildir).
const COE_TEXT = [
  'Gard AS',
  'CERTIFICATE OF ENTRY',
  'Certificate No: GA-2026-123456',
  'Name of Ship: TEST VESSEL    IMO No. 9208679',
  'Period of entry: from noon GMT 20 February 2026 to noon GMT 20 February 2027',
].join('\n');

const BUNKER_TEXT = [
  'NorthStandard Limited',
  'BLUE CARD',
  'Issued in accordance with the International Convention on Civil Liability for Bunker Oil Pollution Damage 2001',
  'IMO Number 9208679',
  'Valid from 20.02.2026 until 20.02.2027',
].join('\n');

const cert = (kind: string, draft: Partial<ShipCertificate>): ShipCertificate =>
  buildCertificate(
    '9208679',
    { kind, number: draft.number ?? null, issuedBy: draft.issuedBy ?? null, issuedOn: draft.issuedOn ?? null, expiresOn: draft.expiresOn ?? null },
    `${kind}-id`,
    '2026-12-01T00:00:00Z'
  );

describe('sertifika okuyucu', () => {
  it('P&I giriş belgesinden tür, numara, kulüp, dönem ve IMO okur', () => {
    const r = readCertificateText(COE_TEXT);
    expect(r.kind).toBe('pi-coe');
    expect(r.number).toBe('GA-2026-123456');
    expect(r.issuedBy).toBe('Gard');
    expect(r.issuedOn).toBe('2026-02-20');
    expect(r.expiresOn).toBe('2027-02-20');
    expect(r.imo).toBe('9208679');
    expect(r.evidence.map((e) => e.field)).toEqual(expect.arrayContaining(['kind', 'number', 'issuedBy', 'issuedOn', 'expiresOn', 'imo']));
  });

  it('Bunker mavi kartını tanır ve sayısal tarihleri gün/ay okur', () => {
    const r = readCertificateText(BUNKER_TEXT);
    expect(r.kind).toBe('bunkers');
    expect(r.issuedBy).toBe('NorthStandard');
    expect(r.issuedOn).toBe('2026-02-20');
    expect(r.expiresOn).toBe('2027-02-20');
    expect(r.notes).toContain('numeric_dates_read_day_first');
  });

  it('uydurmaz: boş metin ve geçersiz IMO alan doldurmaz', () => {
    expect(readCertificateText('   ').notes).toEqual(['no_text']);
    const r = readCertificateText('Some letter\nIMO 1234568\nregarding the vessel');
    expect(r.imo).toBeNull();
    expect(r.issuedBy).toBeNull();
    expect(r.kind).toBeNull();
    expect(r.expiresOn).toBeNull();
  });

  it('Türkçe ay adlarını ve geçersiz tarihleri ayırır', () => {
    expect(findDates('20 subat 2027').map((d) => d.iso)).toEqual(['2027-02-20']);
    expect(findDates('31.02.2027')).toEqual([]);
  });
});

describe('P&I teminat panosu', () => {
  it('IG yenileme tarihi 20 Şubat', () => {
    expect(nextIgRenewalIso('2026-12-13')).toBe('2027-02-20');
    expect(nextIgRenewalIso('2027-02-20')).toBe('2027-02-20');
    expect(nextIgRenewalIso('2027-02-21')).toBe('2028-02-20');
  });

  it('klas düşünce P&I riski, mavi kart çelişkilerini gösterir', () => {
    const board = buildPiCoverBoard({
      today: '2026-12-13',
      ship: { passenger: true, tanker: false },
      certificates: [
        cert('class-hull', { expiresOn: '2026-11-01', issuedBy: 'Türk Loydu' }),
        cert('pi-coe', { expiresOn: '2027-02-20', issuedBy: 'Gard' }),
        cert('bunkers', { expiresOn: '2027-03-01', issuedBy: 'NorthStandard' }),
      ],
    });
    const ids = board.alerts.map((a) => a.id);
    expect(ids[0]).toBe('class_lapsed');
    expect(ids).toEqual(expect.arrayContaining(['blue_card_outlives_entry', 'blue_card_other_issuer', 'blue_card_missing']));
    expect(board.rows.find((r) => r.line === 'clc')).toBeUndefined();
    expect(board.rows.find((r) => r.line === 'athens')?.state).toBe('missing');
    expect(board.renewal).toEqual({ iso: '2027-02-20', daysTo: 69 });
    expect(board.readiness.required).toBe(5);
  });

  it('boş kasada hiçbir belge geçerli sayılmaz', () => {
    const board = buildPiCoverBoard({ today: '2026-12-13', ship: { passenger: null, tanker: null }, certificates: [] });
    expect(board.readiness.ready).toBe(0);
    expect(board.rows.every((r) => r.certificate === null)).toBe(true);
    expect(board.alerts.map((a) => a.id)).toEqual(expect.arrayContaining(['class_not_entered', 'coe_not_entered']));
  });
});

describe('P&I ekranı', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => cleanup());

  it('Klas & Filo modülünde P&I sekmesi var', () => {
    const ids = CLASS_FLEET_GROUP.modules[0].screens.map((s) => s.id);
    expect(ids).toContain('pi');
  });

  it('metni okur, onayla kasaya yazar ve panoyu günceller', () => {
    const { container } = render(
      <WithCaelus>
        <PiScreen />
      </WithCaelus>
    );
    expect(findForbiddenJargon(container.textContent ?? '')).toEqual([]);
    const imo = (screen.getByTestId('pi-imo') as HTMLInputElement).value;
    expect(imo).toMatch(/^\d{7}$/);
    expect(screen.getByTestId('pi-state-pi-coe').textContent).toBe('Missing');

    fireEvent.change(screen.getByTestId('pi-text'), { target: { value: COE_TEXT } });
    fireEvent.click(screen.getByTestId('pi-read'));
    expect((screen.getByTestId('pi-form-kind') as HTMLSelectElement).value).toBe('pi-coe');
    expect((screen.getByTestId('pi-form-expiresOn') as HTMLInputElement).value).toBe('2027-02-20');
    expect((screen.getByTestId('pi-form-issuedBy') as HTMLInputElement).value).toBe('Gard');

    fireEvent.click(screen.getByTestId('pi-save'));
    expect(loadShipCertificates(imo).map((c) => c.kind)).toEqual(['pi-coe']);
    expect(screen.getByTestId('pi-state-pi-coe').textContent).toBe('Valid');
    expect(screen.getByTestId('pi-message').textContent).toContain('saved');
  });

  it('risk ön elemesi eksik alanla çalışmaz, tam girdide puan verir', () => {
    render(
      <WithCaelus>
        <PiScreen />
      </WithCaelus>
    );
    const button = screen.getByTestId('pi-risk-compute') as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    const setv = (id: string, value: string) => fireEvent.change(screen.getByTestId(`pi-risk-${id}`), { target: { value } });
    setv('type', 'hsc');
    setv('yearBuilt', '2005');
    setv('grossTonnage', '500');
    setv('classIacs', 'yes');
    setv('flag', 'white');
    setv('pscInspections', '2');
    setv('pscDetentions', '0');
    setv('pscDeficiencies', '3');
    setv('tradingArea', 'coastal');
    setv('warRisk', 'no');
    setv('stcwPct', '100');
    setv('ismNc', '0');
    expect(button.disabled).toBe(false);
    fireEvent.click(button);
    expect(screen.getByTestId('pi-risk-result')).toBeInTheDocument();
    expect(screen.getByTestId('pi-risk-drivers').children.length).toBeGreaterThan(0);
  });
});

describe('Klas takvimi ile belge kasası', () => {
  beforeEach(() => localStorage.clear());

  it('kasadaki en güncel bitiş tarihini klas satırına eşler', () => {
    const certs: ShipCertificate[] = [
      buildCertificate('8607933', { kind: 'class-hull', expiresOn: '2027-03-01' }, 'a', '2026-12-01T00:00:00Z'),
      buildCertificate('8607933', { kind: 'class-hull', expiresOn: '2028-03-01' }, 'b', '2026-12-01T00:00:00Z'),
      buildCertificate('8607933', { kind: 'bwm', expiresOn: '2029-01-01' }, 'c', '2026-12-01T00:00:00Z'),
    ];
    expect(vaultExpiryOverrides(certs)).toEqual({ class: '2028-03-01' });
  });

  it('takvimde değiştirilen tarih kasaya kaydedilir ve yeniden açılınca kalır', () => {
    const first = render(
      <WithCaelus>
        <CertsScreen />
      </WithCaelus>
    );
    expect(screen.getByTestId('cert-vault-note').textContent).toContain('IMO 8607933');
    expect(screen.queryByTestId('cert-save-class')).toBeNull();
    fireEvent.change(screen.getByTestId('cert-date-class'), { target: { value: '2027-05-15' } });
    fireEvent.click(screen.getByTestId('cert-save-class'));
    const saved = loadShipCertificates('8607933').filter((c) => c.kind === 'class-hull');
    expect(saved.map((c) => c.expiresOn)).toEqual(['2027-05-15']);
    first.unmount();

    render(
      <WithCaelus>
        <CertsScreen />
      </WithCaelus>
    );
    expect((screen.getByTestId('cert-date-class') as HTMLInputElement).value).toBe('2027-05-15');
    expect(screen.queryByTestId('cert-save-class')).toBeNull();
  });
});

describe('P&I olay defteri', () => {
  beforeEach(() => localStorage.clear());

  it('ilk bildirim taslağı yalnızca girilen bilgiyi kullanır, boş alanı uydurmaz', () => {
    const n = buildFirstNotice(
      {
        imo: '8607933',
        category: 'contact',
        occurredAt: '2026-11-30T22:00',
        place: '',
        description: 'Kurgusal test olayı',
        peopleInvolved: '',
        actionsTaken: '',
      },
      { shipName: null, club: null, coeNumber: null },
      'en'
    );
    expect(n.subject).toContain('IMO 8607933');
    expect(n.body).toContain('Certificate of entry no: not stated');
    expect(n.body).toContain('Place / position: not stated');
    expect(n.body).toContain('Kurgusal test olayı');
    expect(evidenceChecklist('contact').length).toBe(8);
    expect(evidenceChecklist('other').length).toBe(5);
  });

  it('olay deftere yazılır, kanıt işaretlenir, kulüp bilgisi kasadan gelir', () => {
    localStorage.setItem(
      'caelus.ship-certificates.v1',
      JSON.stringify([
        buildCertificate(
          '8607933',
          { kind: 'pi-coe', issuedBy: 'Test Club', number: 'TC-1', expiresOn: '2027-02-20' },
          'coe',
          '2026-12-01T00:00:00Z'
        ),
      ])
    );
    render(
      <WithCaelus>
        <PiScreen />
      </WithCaelus>
    );
    expect(screen.getByTestId('pi-inc-empty')).toBeInTheDocument();
    expect((screen.getByTestId('pi-inc-add') as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByTestId('pi-inc-category'), { target: { value: 'collision' } });
    fireEvent.change(screen.getByTestId('pi-inc-occurredAt'), { target: { value: '2026-11-30T22:00' } });
    fireEvent.change(screen.getByTestId('pi-inc-description'), { target: { value: 'Kurgusal test olayı' } });
    fireEvent.click(screen.getByTestId('pi-inc-add'));

    const progress = screen.getAllByTestId(/^pi-inc-progress-/)[0];
    expect(progress.textContent).toBe('Evidence 0/8');
    const id = progress.getAttribute('data-testid')!.replace('pi-inc-progress-', '');
    fireEvent.click(screen.getByTestId(`pi-inc-ev-${id}-0`));
    expect(screen.getByTestId(`pi-inc-progress-${id}`).textContent).toBe('Evidence 1/8');

    const notice = screen.getByTestId(`pi-inc-notice-${id}`).textContent ?? '';
    expect(notice).toContain('Dear Test Club');
    expect(notice).toContain('Certificate of entry no: TC-1');
    expect(notice).toContain('IMO 8607933');
  });
});
