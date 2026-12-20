import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { I18nProvider } from '../../src/i18n';
import { DroppedDocumentReview } from '../../src/components/documents/DroppedDocumentReview';
import { extractDroppedDocument } from '../../src/domain/documents/droppedDocumentExtractor';
import { loadAllShipCertificates } from '../../src/data/browserCertificateStore';
import { loadCharterParties } from '../../src/data/browserCharterPartyStore';
import { ingestDroppedFileUniversal } from '../../src/ingestion/universalDocumentIngestor';

const CERT = `INTERNATIONAL LOAD LINE CERTIFICATE (1966)
Name of ship: EGE KARA
IMO Number: 9074729
Certificate No: LL-2024/0331
Issued by: Türk Loydu
This certificate is valid until 12 March 2029
Date of issue: 13.03.2024`;

const CP = `GENCON 1994
Vessel: EGE KARA IMO 9074729
Laycan: 10-15 January 2027
Demurrage: USD 12,500 per day pro rata`;

function mount(text: string, filename: string, onDone = vi.fn()) {
  const extraction = extractDroppedDocument(filename, text)!;
  render(
    React.createElement(I18nProvider, {
      initialLocale: 'tr',
      children: React.createElement(DroppedDocumentReview, { filename, extraction, onDone, onCancel: vi.fn() }),
    })
  );
  return onDone;
}

describe('Prompt 23.5: review card before anything is saved', () => {
  it('shows each value with its source line and saves the certificate only on confirm', () => {
    window.localStorage.clear();
    const onDone = mount(CERT, 'cert.pdf');
    expect(loadAllShipCertificates()).toHaveLength(0);
    expect(screen.getByTestId('dropped-document-review').textContent).toContain('Belgede: “Certificate No: LL-2024/0331”');
    fireEvent.change(screen.getByTestId('review-field-issuedBy'), { target: { value: 'Türk Loydu Vakfı' } });
    fireEvent.click(screen.getByTestId('review-save'));
    const certs = loadAllShipCertificates();
    expect(certs).toHaveLength(1);
    expect(certs[0]).toMatchObject({ imo: '9074729', kind: 'load-line', number: 'LL-2024/0331', issuedBy: 'Türk Loydu Vakfı', expiresOn: '2029-03-12' });
    expect(onDone).toHaveBeenCalled();
  });

  it('refuses to save without an IMO', () => {
    window.localStorage.clear();
    mount(CERT, 'cert.pdf');
    fireEvent.change(screen.getByTestId('review-field-imo'), { target: { value: '' } });
    fireEvent.click(screen.getByTestId('review-save'));
    expect(screen.getByTestId('review-error').textContent).toContain('IMO');
    expect(loadAllShipCertificates()).toHaveLength(0);
  });

  it('saves confirmed charter terms', () => {
    window.localStorage.clear();
    mount(CP, 'cp.pdf');
    fireEvent.click(screen.getByTestId('review-save'));
    expect(loadCharterParties()[0]).toMatchObject({ imo: '9074729', form: 'GENCON 1994', laycanFrom: '2027-01-10', demurrage: { amount: 12500, currency: 'USD', per: 'day' } });
  });

  it('the drop pipeline hands a charter party to the review card', async () => {
    const file = new File([CP], 'cp.txt', { type: 'text/plain' });
    const on = await ingestDroppedFileUniversal({ file, activeVessel: null, activeRoute: null, reviewDocuments: true });
    expect(on.documentReview?.extraction.kind).toBe('charter_party');
    expect(on.targetAction).toBe('document_review');
  });
});
