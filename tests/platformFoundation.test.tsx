import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import React from 'react';
import { buildTestContext, WithCaelus, TEST_NOW } from './helpers/caelusTestContext';
import {
  computeConfidence,
  formatFreshnessTr,
  formatAgeTr,
  modelProvenance,
} from '../src/platform/freshness';
import { DataTable, FreshnessBadge } from '../src/ui/primitives';
import { CaelusPdf } from '../src/exports/pdfKit';
import { nodeFontLoader } from '../src/exports/pdfFontsNode';
import { PDFDocument, PDFName, PDFDict } from 'pdf-lib';

describe('Platform temeli: tazelik, kanıt, tablo, PDF çatısı', () => {
  it('tazelik biçimi "Tür · X dk önce · N/100 Güven" ve deterministik güven puanı üretir', () => {
    const p = {
      kind: 'live' as const,
      sourceTr: 'AIS akışı',
      asOfIso: new Date(TEST_NOW.getTime() - 3 * 60000).toISOString(),
      reliability: 95,
    };
    expect(formatFreshnessTr(p, TEST_NOW)).toBe('Canlı · 3 dk önce · 94/100 Güven');
    expect(computeConfidence({ ...p, asOfIso: 'bozuk' }, TEST_NOW)).toBe(0);
    expect(formatAgeTr(125)).toBe('2 sa önce');
  });

  it('rozet tıklanınca hesaplama kanıtı açılır; sayısal sütunlar tabular-nums sınıfı taşır', () => {
    const rows = [{ id: 'a', n: 1234.5 }];
    render(
      <WithCaelus>
        <DataTable
          columns={[
            { key: 'id', headerTr: 'Kayıt', render: (r) => r.id },
            { key: 'n', headerTr: 'Değer', numeric: true, render: (r) => r.n },
          ]}
          rows={rows}
          rowKey={(r) => r.id}
          rowProvenance={() => modelProvenance('Test', TEST_NOW, 90)}
        />
      </WithCaelus>
    );
    expect(screen.getByTestId('freshness-badge').textContent).toMatch(/Hesap · az önce · 90\/100 Güven/);
    expect(document.querySelectorAll('td.num').length).toBe(1);
    fireEvent.click(screen.getByText('Hesabı göster'));
    expect(screen.getByText('Güven puanı nasıl hesaplandı?')).toBeInTheDocument();
  });

  it('FreshnessBadge bağlam olmadan da çalışır', () => {
    render(
      <FreshnessBadge provenance={modelProvenance('X', new Date(), 80)} />
    );
    expect(screen.getByTestId('freshness-badge')).toBeInTheDocument();
  });

  it('test bağlamı gerçek rota ve gemi ile kurulur', () => {
    const ctx = buildTestContext();
    expect(ctx.route.totalDistanceNm).toBeGreaterThan(0);
    expect(ctx.vessel?.imo).toBe('8607933');
    expect(ctx.commercial.channels).toHaveLength(6);
  });

  it('PDF çatısı: logo her sayfada, Türkçe/Yunanca/Fransızca karakterler gömülür', async () => {
    const pdf = await CaelusPdf.create({
      titleTr: 'Sınama Belgesi',
      fontLoader: nodeFontLoader,
      now: TEST_NOW,
    });
    pdf.title('Şeref Günü — ĞÜŞİÖÇ ığüşöç', 'Καλημέρα κόσμε · Café déjà vu');
    for (let i = 0; i < 70; i++) pdf.paragraph(`Satır ${i} — Liman İşletmesi çıktı.`);
    const bytes = await pdf.save();
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBeGreaterThan(1);
    for (const page of doc.getPages()) {
      const res = page.node.Resources();
      const xobj = res?.lookup(PDFName.of('XObject'), PDFDict);
      expect(xobj?.keys().length ?? 0).toBeGreaterThanOrEqual(1);
    }
  });
});
