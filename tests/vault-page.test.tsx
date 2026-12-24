import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import App from '../src/App';
import { resetCorporateMemoryForTests } from '../src/corporate/gbrainPgliteStore';
import { byExpiry, daysLeft } from '../src/domain/vault/expiry';
import { I18nProvider } from '../src/i18n';
import { VaultPage } from '../src/screens/horizon/VaultPage';
import { VAULT_COPY } from '../src/screens/horizon/vaultCopy';

const tr = VAULT_COPY.tr;
const inDays = (n: number) => {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const doc = (doc_title: string, valid_until: string) => ({ doc_title, doc_type: 'CLASS_CERT', vessel_imo: '9444247', valid_until });
const show = (onVerify = () => {}) =>
  render(<I18nProvider initialLocale="tr"><VaultPage place={null} onVerify={onVerify} onBack={() => {}} /></I18nProvider>);
const type = (id: string, value: string) => fireEvent.change(screen.getByTestId(id), { target: { value } });
const title = () => screen.getByTestId('work-page-title');

beforeEach(() => {
  localStorage.clear();
  resetCorporateMemoryForTests();
});
afterEach(cleanup);

describe('how long a document holds', () => {
  it('counts whole days and takes no date that does not exist', () => {
    const now = new Date(2026, 11, 24, 23, 50);
    expect(['2026-12-24', '2026-12-25', '2026-12-20', '2027-02-31', '', 'UNVERIFIED_EXPIRY'].map((d) => daysLeft(d, now))).toEqual([0, 1, -4, null, null, null]);
    expect(byExpiry([doc('a', ''), doc('b', '2027-01-01'), doc('c', '2026-12-01')], now).map((x) => x.document.doc_title)).toEqual(['c', 'b', 'a']);
  });
});

describe('the vault page', () => {
  it('starts empty with nothing filled in, and names the document that ends first', async () => {
    show();
    expect(title()).toHaveTextContent(tr.question);
    expect(await screen.findByText(tr.empty)).toBeInTheDocument();
    for (const id of ['gbrain-doc-title-input', 'vault-doc-imo', 'vault-doc-until']) expect(screen.getByTestId(id)).toHaveValue('');
    type('gbrain-doc-title-input', 'Klas sertifikası 2026');
    type('vault-doc-imo', '9444248');
    expect(screen.getByRole('alert')).toHaveTextContent(tr.badImo);
    expect(screen.getByTestId('gbrain-add-doc-btn')).toBeDisabled();
    type('vault-doc-imo', '');
    type('vault-doc-until', inDays(12));
    fireEvent.click(screen.getByTestId('gbrain-add-doc-btn'));
    await waitFor(() => expect(title()).toHaveTextContent('İlk belge 12 gün sonra bitiyor'));
    expect(screen.getByTestId('vault-documents')).toHaveTextContent('12 gün kaldı');
    // Without an IMO number none is shown, and no placeholder of the store leaks out.
    expect(screen.getByTestId('vault-documents')).not.toHaveTextContent(/IMO|UN/);
  });

  it('keeps what is typed while the one before it is being saved', async () => {
    show();
    await screen.findByText(tr.empty);
    type('gbrain-doc-title-input', 'Birinci');
    fireEvent.click(screen.getByTestId('gbrain-add-doc-btn'));
    type('gbrain-doc-title-input', 'İkinci');
    expect(await screen.findByTestId('vault-documents')).toHaveTextContent('Birinci');
    expect(screen.getByTestId('gbrain-doc-title-input')).toHaveValue('İkinci');
  });

  it('puts what has run out first', async () => {
    resetCorporateMemoryForTests({ documents: [doc('Uzun', inDays(400)), doc('Eski', inDays(-3))] });
    show();
    await waitFor(() => expect(title()).toHaveTextContent('Bir belgenin süresi doldu'));
    expect(screen.getByTestId('vault-documents').querySelectorAll('li')[0]).toHaveTextContent('3 gün önce doldu');
  });

  it('keeps a decision with its ground, finds it, and tells what is sealed', async () => {
    show();
    await screen.findByText(tr.empty);
    type('vault-decision-title', 'İkinci sefer');
    expect(screen.getByTestId('vault-decision-add')).toBeDisabled();
    type('vault-decision-ground', 'Kurul raporu');
    type('vault-decision-target', '420.000');
    fireEvent.click(screen.getByTestId('vault-decision-add'));
    expect(await screen.findByTestId('vault-decisions')).toHaveTextContent('Kurul raporu · 420.000 €');
    type('gbrain-semantic-search-input', 'ikinci sefer');
    expect(screen.getByTestId('gbrain-semantic-search-results')).toHaveTextContent('İkinci sefer');
    expect(await screen.findByText(tr.whole(1))).toBeInTheDocument();
  });

  it('says that no station is connected, and leads to the verification', async () => {
    const onVerify = vi.fn();
    show(onVerify);
    fireEvent.click(screen.getByTestId('gbrain-crdt-sync-btn'));
    expect(await screen.findByTestId('gbrain-crdt-sync-status')).toHaveTextContent(tr.noStation);
    fireEvent.click(screen.getByTestId('vault-verify'));
    expect(onVerify).toHaveBeenCalledOnce();
  });

  it('opens from the menu of the frame, and the verification stays where it was', async () => {
    window.history.replaceState({}, '', '/?flags=horizon_frame,-ocean_intro#/work/local_vault');
    render(<I18nProvider initialLocale="tr"><App /></I18nProvider>);
    fireEvent.click(await screen.findByTestId('vault-verify', undefined, { timeout: 8000 }));
    expect(await screen.findByTestId('gbrain-corporate-tab', undefined, { timeout: 8000 })).toBeInTheDocument();
    expect(screen.queryByTestId('vault-page')).toBeNull();
  }, 20000);
});
