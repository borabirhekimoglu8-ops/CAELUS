/**
 * CAELUS OS — Görev 17: Uygulama İçi Kampanya & Sefer Afişi Üreticisi (`CampaignPosterBuilder.tsx`)
 *
 * Gerçek sefer saati, bilet fiyatı ve gemi verisiyle tek tıkla:
 *   1) A4 Gişe Posteri (Baskı / PDF)
 *   2) WhatsApp / LinkedIn Duyuru Görseli (SVG / PNG)
 *   3) Acente Tarife Kartı
 * üretir. Sıfır neon, yüksek kontrast (AAA), tabular-nums.
 */

import React, { useMemo, useState } from 'react';
import { Download, FileImage, Printer } from 'lucide-react';
import { BUILTIN_BRAND_THEMES, type BrandThemeSpec } from '../personalization/BrandThemeEngine';
import { useI18n } from '../../i18n';

export type PosterFormatId = 'a4_poster' | 'whatsapp_square' | 'linkedin_banner' | 'agency_card';

export interface CampaignPosterInput {
  format: PosterFormatId;
  corridorTitle: string;
  originCode: string;
  destinationCode: string;
  vesselName: string;
  crossingMinutes: number;
  departureTimes: string[];
  oneWayFareEur: number;
  sameDayReturnEur: number;
  campaignHeadline: string;
  callToAction: string;
  validUntilDate: string;
  theme?: BrandThemeSpec;
}

const FORMAT_DIMENSIONS: Record<PosterFormatId, { width: number; height: number; labelTr: string }> = {
  a4_poster: { width: 595, height: 842, labelTr: 'A4 Gişe Posteri (Baskı / PDF)' },
  whatsapp_square: { width: 800, height: 800, labelTr: 'WhatsApp Duyuru Görseli (1:1)' },
  linkedin_banner: { width: 960, height: 504, labelTr: 'LinkedIn Kurumsal Duyuru' },
  agency_card: { width: 720, height: 460, labelTr: 'Acente Tarife Kartı' },
};

function escXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function buildCampaignPosterSvg(input: CampaignPosterInput): string {
  const theme = input.theme ?? BUILTIN_BRAND_THEMES[0];
  const dim = FORMAT_DIMENSIONS[input.format];
  const timesText = input.departureTimes.join('  •  ');
  const headlineY = Math.round(dim.height * 0.34);
  const priceY = Math.round(dim.height * 0.62);
  const footerY = dim.height - 40;

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${dim.width} ${dim.height}" width="${dim.width}" height="${dim.height}" role="img" aria-label="${escXml(input.corridorTitle)}">
  <rect width="${dim.width}" height="${dim.height}" fill="${theme.bgPrimary}" />
  <rect x="24" y="24" width="${dim.width - 48}" height="${dim.height - 48}" rx="12" fill="${theme.bgSurface}" stroke="${theme.accentSecondary}" stroke-width="2" />
  <rect x="24" y="24" width="${dim.width - 48}" height="10" fill="${theme.accentPrimary}" />
  <text x="54" y="82" font-family="Georgia, serif" font-size="24" font-weight="700" letter-spacing="3" fill="${theme.textPrimary}">${escXml(theme.companyName)}</text>
  <text x="${dim.width - 54}" y="82" text-anchor="end" font-family="monospace" font-size="14" font-weight="700" fill="${theme.accentSecondary}">${escXml(input.originCode)} → ${escXml(input.destinationCode)}</text>
  <line x1="54" y1="104" x2="${dim.width - 54}" y2="104" stroke="${theme.borderColor}" stroke-width="1" />
  <text x="54" y="${headlineY - 38}" font-family="sans-serif" font-size="15" font-weight="700" fill="${theme.accentSecondary}">${escXml(input.campaignHeadline.toUpperCase())}</text>
  <text x="54" y="${headlineY + 6}" font-family="Georgia, serif" font-size="34" font-weight="700" fill="${theme.textPrimary}">${escXml(input.corridorTitle)}</text>
  <text x="54" y="${headlineY + 42}" font-family="sans-serif" font-size="16" fill="${theme.textSecondary}">${escXml(input.vesselName)} • Geçiş Süresi: ${input.crossingMinutes} dk</text>
  <text x="54" y="${headlineY + 74}" font-family="monospace" font-size="16" font-weight="700" fill="${theme.textPrimary}">Kalkış Saatleri: ${escXml(timesText)}</text>
  <rect x="54" y="${priceY - 38}" width="${Math.round((dim.width - 128) / 2)}" height="96" rx="8" fill="${theme.bgPrimary}" stroke="${theme.accentPrimary}" stroke-width="2" />
  <text x="74" y="${priceY - 10}" font-family="sans-serif" font-size="13" fill="${theme.textSecondary}">TEK YÖN YETİŞKİN</text>
  <text x="74" y="${priceY + 34}" font-family="monospace" font-size="34" font-weight="700" fill="${theme.textPrimary}">${input.oneWayFareEur} €</text>
  <rect x="${74 + Math.round((dim.width - 128) / 2)}" y="${priceY - 38}" width="${Math.round((dim.width - 128) / 2)}" height="96" rx="8" fill="${theme.bgPrimary}" stroke="${theme.accentSecondary}" stroke-width="2" />
  <text x="${94 + Math.round((dim.width - 128) / 2)}" y="${priceY - 10}" font-family="sans-serif" font-size="13" fill="${theme.textSecondary}">GÜNÜBİRLİK GİDİŞ-DÖNÜŞ</text>
  <text x="${94 + Math.round((dim.width - 128) / 2)}" y="${priceY + 34}" font-family="monospace" font-size="34" font-weight="700" fill="${theme.accentSecondary}">${input.sameDayReturnEur} €</text>
  <text x="54" y="${footerY - 16}" font-family="sans-serif" font-size="14" font-weight="700" fill="${theme.textPrimary}">${escXml(input.callToAction)}</text>
  <text x="${dim.width - 54}" y="${footerY - 16}" text-anchor="end" font-family="monospace" font-size="12" fill="${theme.textSecondary}">Geçerlilik: ${escXml(input.validUntilDate)}</text>
</svg>`;
}

export function buildCampaignPosterPrintHtml(input: CampaignPosterInput): string {
  const svg = buildCampaignPosterSvg(input);
  return `<!doctype html><html lang="tr"><head><meta charset="utf-8" /><title>${escXml(input.corridorTitle)} — Afiş</title><style>body{margin:0;padding:24px;background:#ffffff;display:flex;justify-content:center;}svg{max-width:100%;height:auto;}@media print{body{padding:0;}}</style></head><body>${svg}</body></html>`;
}

interface CampaignPosterBuilderProps {
  corridorTitle?: string;
  originCode?: string;
  destinationCode?: string;
  vesselName?: string;
  crossingMinutes?: number;
  oneWayFareEur?: number;
  theme?: BrandThemeSpec;
}

export const CampaignPosterBuilder: React.FC<CampaignPosterBuilderProps> = ({
  corridorTitle = 'Sığacık (Seferihisar) – Samos',
  originCode = 'TRSEF',
  destinationCode = 'GRSMI',
  vesselName = 'M/V İDO EGE',
  crossingMinutes = 60,
  oneWayFareEur = 38,
  theme = BUILTIN_BRAND_THEMES[0],
}) => {
  const { t } = useI18n();
  const [format, setFormat] = useState<PosterFormatId>('a4_poster');
  const [fare, setFare] = useState<number>(oneWayFareEur);
  const [returnFare, setReturnFare] = useState<number>(Math.round(oneWayFareEur * 1.28));
  const [headline, setHeadline] = useState<string>('2026 Yaz Sezonu Doğrudan Hızlı Seferler');
  const [timesStr, setTimesStr] = useState<string>('08:00, 17:30');
  const [exportStatus, setExportStatus] = useState<string>('');

  const posterInput = useMemo<CampaignPosterInput>(
    () => ({
      format,
      corridorTitle,
      originCode,
      destinationCode,
      vesselName,
      crossingMinutes,
      departureTimes: timesStr
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      oneWayFareEur: fare,
      sameDayReturnEur: returnFare,
      campaignHeadline: headline,
      callToAction: 'Doğrudan Bilet & Kapıda Vize Başvurusu — Yetkili Gişeler ve Web',
      validUntilDate: '2026-10-31',
      theme,
    }),
    [format, corridorTitle, originCode, destinationCode, vesselName, crossingMinutes, timesStr, fare, returnFare, headline, theme]
  );

  const svgMarkup = useMemo(() => buildCampaignPosterSvg(posterInput), [posterInput]);

  const handleDownloadSvg = () => {
    const blob = new Blob([svgMarkup], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `CAELUS_Afis_${originCode}_${destinationCode}_${format}.svg`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    setExportStatus(`${FORMAT_DIMENSIONS[format].labelTr} indirildi.`);
  };

  const handleDownloadPrintHtml = () => {
    const html = buildCampaignPosterPrintHtml(posterInput);
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `CAELUS_Baski_PDF_${originCode}_${destinationCode}_${format}.html`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    setExportStatus('Baskıya hazır A4/PDF HTML dosyası indirildi.');
  };

  return (
    <section
      data-testid="campaign-poster-builder"
      style={{
        background: 'rgba(15, 25, 45, 0.72)',
        backdropFilter: 'blur(12px)',
        color: '#F1F5F9',
        border: '1px solid rgba(148, 179, 214, 0.16)',
        borderRadius: '10px',
        padding: '16px',
        fontVariantNumeric: 'tabular-nums',
        display: 'flex',
        flexDirection: 'column',
        gap: '12px',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <FileImage size={18} color="#38BDF8" />
          <div>
            <h3 style={{ margin: 0, fontSize: '15px', color: '#F1F5F9' }}>
              {t('ui.campaignPosterTitle')}
            </h3>
            <div style={{ fontSize: '11.5px', color: '#94A3B8' }}>
              {t('ui.campaignPosterSubtitle')}
            </div>
          </div>
        </div>
        <div style={{ display: 'flex', gap: '6px' }}>
          <button
            type="button"
            data-testid="poster-export-svg-btn"
            onClick={handleDownloadSvg}
            style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', background: 'var(--caelus-accent-btn-gradient)', color: '#F8FAFC', border: '1px solid rgba(56, 189, 248, 0.45)', borderRadius: '6px', padding: '7px 10px', fontSize: '11.5px', fontWeight: 700, cursor: 'pointer' }}
          >
            <Download size={13} /> {t('ui.visualSvgBtn')}
          </button>
          <button
            type="button"
            data-testid="poster-export-pdf-btn"
            onClick={handleDownloadPrintHtml}
            style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', background: 'rgba(11, 20, 38, 0.84)', color: '#CBD5E1', border: '1px solid rgba(148, 179, 214, 0.22)', borderRadius: '6px', padding: '7px 10px', fontSize: '11.5px', fontWeight: 700, cursor: 'pointer' }}
          >
            <Printer size={13} /> {t('ui.printPdfBtn')}
          </button>
        </div>
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
        {(Object.keys(FORMAT_DIMENSIONS) as PosterFormatId[]).map((f) => (
          <button
            key={f}
            type="button"
            data-testid={`poster-fmt-${f}`}
            onClick={() => setFormat(f)}
            style={{
              padding: '5px 9px',
              borderRadius: '6px',
              border: format === f ? '1px solid rgba(56, 189, 248, 0.45)' : '1px solid rgba(148, 179, 214, 0.22)',
              background: format === f ? 'var(--caelus-accent-btn-gradient)' : 'rgba(11, 20, 38, 0.84)',
              color: format === f ? '#F8FAFC' : '#CBD5E1',
              fontSize: '11px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            {FORMAT_DIMENSIONS[f].labelTr}
          </button>
        ))}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 1fr 1fr', gap: '8px' }}>
        <input
          type="text"
          value={headline}
          onChange={(e) => setHeadline(e.target.value)}
          aria-label={t('ui.campaignTitleAria')}
          style={{ background: 'rgba(7, 13, 25, 0.88)', color: '#F1F5F9', border: '1px solid rgba(148, 179, 214, 0.22)', borderRadius: '6px', padding: '6px 8px', fontSize: '12px' }}
        />
        <input
          type="text"
          value={timesStr}
          onChange={(e) => setTimesStr(e.target.value)}
          aria-label={t('ui.departureTimesAria')}
          style={{ background: 'rgba(7, 13, 25, 0.88)', color: '#F1F5F9', border: '1px solid rgba(148, 179, 214, 0.22)', borderRadius: '6px', padding: '6px 8px', fontSize: '12px' }}
        />
        <input
          type="number"
          value={fare}
          onChange={(e) => setFare(Number(e.target.value) || 15)}
          aria-label={t('ui.oneWayEurAria')}
          style={{ background: 'rgba(7, 13, 25, 0.88)', color: '#F1F5F9', border: '1px solid rgba(148, 179, 214, 0.22)', borderRadius: '6px', padding: '6px 8px', fontSize: '12px' }}
        />
        <input
          type="number"
          value={returnFare}
          onChange={(e) => setReturnFare(Number(e.target.value) || 25)}
          aria-label={t('ui.sameDayReturnEurAria')}
          style={{ background: 'rgba(7, 13, 25, 0.88)', color: '#F1F5F9', border: '1px solid rgba(148, 179, 214, 0.22)', borderRadius: '6px', padding: '6px 8px', fontSize: '12px' }}
        />
      </div>

      <div
        data-testid="poster-preview-canvas"
        style={{ background: 'rgba(11, 20, 38, 0.84)', border: '1px solid rgba(148, 179, 214, 0.16)', borderRadius: '8px', padding: '12px', textAlign: 'center', maxHeight: '320px', overflow: 'auto' }}
        dangerouslySetInnerHTML={{ __html: svgMarkup }}
      />

      {exportStatus && <div style={{ fontSize: '11.5px', color: '#34D399' }}>{exportStatus}</div>}
    </section>
  );
};
