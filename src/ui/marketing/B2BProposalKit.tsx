/**
 * CAELUS OS — Görev 18: B2B Acente & Kurumsal Teklif Kiti Sihirbazı (`B2BProposalKit.tsx`)
 *
 * Seçili acente veya tur operatörüne özel kontenjan, komisyon ve sezonluk sefer
 * teklifini 30 saniyede logolu PDF/HTML + hazır e-posta ve WhatsApp metnine dönüştürür.
 */

import React, { useMemo, useState } from 'react';
import { Briefcase, Copy, Download } from 'lucide-react';
import {
  BUILTIN_BRAND_THEMES,
  buildWhiteLabelReportHeaderHtml,
  type BrandThemeSpec,
} from '../personalization/BrandThemeEngine';
import { useI18n } from '../../i18n';

export interface B2BProposalInput {
  agencyName: string;
  contactPerson: string;
  corridorLabel: string;
  vesselName: string;
  seasonLabel: string;
  operatingWeeks: number;
  weeklyAllotmentSeats: number;
  rackOneWayFareEur: number;
  commissionPct: number;
  earlySettlementBonusPct: number;
  theme?: BrandThemeSpec;
}

export interface B2BProposalEconomics {
  totalSeasonSeats: number;
  grossTicketVolumeEur: number;
  effectiveDiscountPct: number;
  netRatePerSeatEur: number;
  agencyCommissionTotalEur: number;
  operatorNetRevenueEur: number;
}

export function computeB2BProposalEconomics(input: B2BProposalInput): B2BProposalEconomics {
  const totalSeasonSeats = Math.max(0, Math.round(input.operatingWeeks * input.weeklyAllotmentSeats));
  const effectiveDiscountPct = Number(
    Math.min(35, Math.max(0, input.commissionPct + input.earlySettlementBonusPct)).toFixed(1)
  );
  const netRatePerSeatEur = Number(
    (input.rackOneWayFareEur * (1 - effectiveDiscountPct / 100)).toFixed(2)
  );
  const grossTicketVolumeEur = Math.round(totalSeasonSeats * input.rackOneWayFareEur);
  const operatorNetRevenueEur = Math.round(totalSeasonSeats * netRatePerSeatEur);
  const agencyCommissionTotalEur = grossTicketVolumeEur - operatorNetRevenueEur;

  return {
    totalSeasonSeats,
    grossTicketVolumeEur,
    effectiveDiscountPct,
    netRatePerSeatEur,
    agencyCommissionTotalEur,
    operatorNetRevenueEur,
  };
}

export function buildB2BShareCopy(input: B2BProposalInput, econ: B2BProposalEconomics): {
  emailSubject: string;
  emailBody: string;
  whatsappText: string;
} {
  const emailSubject = `${input.seasonLabel} B2B Kontenjan ve Komisyon Teklifi — ${input.corridorLabel} (${input.agencyName})`;
  const emailBody =
    `Sayın ${input.contactPerson} (${input.agencyName}),\n\n` +
    `${input.seasonLabel} boyunca ${input.corridorLabel} hattımızda ${input.vesselName} gemisi için kurumunuza özel haftalık ${input.weeklyAllotmentSeats} koltuk garantili kontenjan (toplam ${econ.totalSeasonSeats.toLocaleString('tr-TR')} koltuk) tahsis etmekten memnuniyet duyarız.\n\n` +
    `- Liste Tek Yön Bilet: ${input.rackOneWayFareEur} €\n` +
    `- Acente Komisyonu + Erken Ödeme Primi: %${input.commissionPct} + %${input.earlySettlementBonusPct} (Toplam %${econ.effectiveDiscountPct})\n` +
    `- Acente Net Koltuk Fiyatı: ${econ.netRatePerSeatEur.toFixed(2)} €\n` +
    `- Tahmini Acente Sezonluk Geliri: ${econ.agencyCommissionTotalEur.toLocaleString('tr-TR')} €\n\n` +
    `Onayınız halinde kontenjan sözleşmesi ve portal erişim kodunuzu aynı gün içinde aktif ediyoruz.\n\nSaygılarımızla,\nTicari Satış ve Acente İlişkileri`;

  const whatsappText =
    `Merhaba ${input.contactPerson}, ${input.corridorLabel} (${input.seasonLabel}) için ${input.agencyName} özel B2B teklifimiz hazır: ` +
    `Haftalık ${input.weeklyAllotmentSeats} koltuk kontenjan, %${econ.effectiveDiscountPct} toplam komisyon ile net ${econ.netRatePerSeatEur.toFixed(2)} €/koltuk ` +
    `(sezonluk acente kazancı ~${econ.agencyCommissionTotalEur.toLocaleString('tr-TR')} €). Detaylı PDF teklifi paylaşıyorum.`;

  return { emailSubject, emailBody, whatsappText };
}

export function buildB2BProposalHtml(input: B2BProposalInput, econ: B2BProposalEconomics): string {
  const theme = input.theme ?? BUILTIN_BRAND_THEMES[0];
  const header = buildWhiteLabelReportHeaderHtml(theme, `B2B ACENTE TEKLİF KİTİ • ${input.seasonLabel}`);
  return `<!doctype html><html lang="tr"><head><meta charset="utf-8" /><title>B2B Teklif — ${input.agencyName}</title><style>body{font-family:'Segoe UI',Arial,sans-serif;color:#0B1926;margin:0;padding:28px;font-variant-numeric:tabular-nums;}table{width:100%;border-collapse:collapse;margin-top:14px;}th,td{padding:9px 10px;border-bottom:1px solid #CBD5E1;text-align:left;}th{background:#F1F5F9;}</style></head><body>${header}<h2>${input.agencyName} — ${input.corridorLabel}</h2><p>Yetkili: ${input.contactPerson} • Gemi: ${input.vesselName} • Sezon: ${input.seasonLabel}</p><table><tbody><tr><th>Haftalık Garantili Kontenjan</th><td>${input.weeklyAllotmentSeats} koltuk / hafta (${econ.totalSeasonSeats.toLocaleString('tr-TR')} sezonluk)</td></tr><tr><th>Liste Tek Yön Bilet</th><td>${input.rackOneWayFareEur} €</td></tr><tr><th>Toplam Komisyon &amp; Erken Ödeme</th><td>%${econ.effectiveDiscountPct} (%${input.commissionPct} + %${input.earlySettlementBonusPct})</td></tr><tr><th>Acente Net Koltuk Fiyatı</th><td><strong>${econ.netRatePerSeatEur.toFixed(2)} €</strong></td></tr><tr><th>Tahmini Acente Komisyon Kazancı</th><td><strong>${econ.agencyCommissionTotalEur.toLocaleString('tr-TR')} €</strong></td></tr><tr><th>Operatör Net Sezonluk Geliri</th><td><strong>${econ.operatorNetRevenueEur.toLocaleString('tr-TR')} €</strong></td></tr></tbody></table></body></html>`;
}

export const B2BProposalKit: React.FC<{ theme?: BrandThemeSpec }> = ({
  theme = BUILTIN_BRAND_THEMES[0],
}) => {
  const { t } = useI18n();
  const [agencyName, setAgencyName] = useState('Meander & Ege Turizm A.Ş.');
  const [contactPerson, setContactPerson] = useState('Selin Aydın');
  const [weeklySeats, setWeeklySeats] = useState(140);
  const [commissionPct, setCommissionPct] = useState(14);
  const [rackFare, setRackFare] = useState(38);
  const [copyMsg, setCopyMsg] = useState('');

  const input = useMemo<B2BProposalInput>(
    () => ({
      agencyName,
      contactPerson,
      corridorLabel: 'Sığacık (TRSEF) – Samos (GRSMI)',
      vesselName: 'M/V İDO EGE',
      seasonLabel: '2026 Yaz Sezonu (20 Hafta)',
      operatingWeeks: 20,
      weeklyAllotmentSeats: weeklySeats,
      rackOneWayFareEur: rackFare,
      commissionPct,
      earlySettlementBonusPct: 2,
      theme,
    }),
    [agencyName, contactPerson, weeklySeats, rackFare, commissionPct, theme]
  );

  const econ = useMemo(() => computeB2BProposalEconomics(input), [input]);
  const copy = useMemo(() => buildB2BShareCopy(input, econ), [input, econ]);

  const handleDownloadHtml = () => {
    const html = buildB2BProposalHtml(input, econ);
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `CAELUS_B2B_Teklif_${agencyName.replace(/\s+/g, '_')}.html`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    setCopyMsg('Logolu B2B teklif kiti (HTML/PDF) indirildi.');
  };

  return (
    <section
      data-testid="b2b-proposal-kit"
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
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <Briefcase size={18} color="#38BDF8" />
          <div>
            <h3 style={{ margin: 0, fontSize: '15px', color: '#F1F5F9' }}>
              {t('ui.b2bProposalKitTitle')}
            </h3>
            <div style={{ fontSize: '11.5px', color: '#94A3B8' }}>
              {t('ui.b2bProposalSubtitle')}
            </div>
          </div>
        </div>
        <button
          type="button"
          data-testid="b2b-export-btn"
          onClick={handleDownloadHtml}
          style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', background: 'var(--caelus-accent-btn-gradient)', color: '#F8FAFC', border: '1px solid rgba(56, 189, 248, 0.45)', borderRadius: '6px', padding: '7px 11px', fontSize: '11.5px', fontWeight: 700, cursor: 'pointer' }}
        >
          <Download size={13} /> {t('ui.proposalPdfHtmlBtn')}
        </button>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '2fr 1.5fr 1fr 1fr 1fr', gap: '8px' }}>
        <input value={agencyName} onChange={(e) => setAgencyName(e.target.value)} aria-label={t('ui.agencyNameAria')} style={{ background: 'rgba(7, 13, 25, 0.88)', color: '#F1F5F9', border: '1px solid rgba(148, 179, 214, 0.22)', borderRadius: '6px', padding: '6px 8px', fontSize: '12px' }} />
        <input value={contactPerson} onChange={(e) => setContactPerson(e.target.value)} aria-label={t('ui.contactPersonAria')} style={{ background: 'rgba(7, 13, 25, 0.88)', color: '#F1F5F9', border: '1px solid rgba(148, 179, 214, 0.22)', borderRadius: '6px', padding: '6px 8px', fontSize: '12px' }} />
        <input type="number" value={weeklySeats} onChange={(e) => setWeeklySeats(Number(e.target.value) || 0)} aria-label={t('ui.weeklySeatsAria')} style={{ background: 'rgba(7, 13, 25, 0.88)', color: '#F1F5F9', border: '1px solid rgba(148, 179, 214, 0.22)', borderRadius: '6px', padding: '6px 8px', fontSize: '12px' }} />
        <input type="number" value={commissionPct} onChange={(e) => setCommissionPct(Number(e.target.value) || 0)} aria-label={t('ui.commissionPctAria')} style={{ background: 'rgba(7, 13, 25, 0.88)', color: '#F1F5F9', border: '1px solid rgba(148, 179, 214, 0.22)', borderRadius: '6px', padding: '6px 8px', fontSize: '12px' }} />
        <input type="number" value={rackFare} onChange={(e) => setRackFare(Number(e.target.value) || 15)} aria-label={t('ui.listPriceEurAria')} style={{ background: 'rgba(7, 13, 25, 0.88)', color: '#F1F5F9', border: '1px solid rgba(148, 179, 214, 0.22)', borderRadius: '6px', padding: '6px 8px', fontSize: '12px' }} />
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '10px' }}>
        <div style={{ background: 'rgba(11, 20, 38, 0.84)', padding: '10px', borderRadius: '7px', borderTop: '3px solid #38BDF8' }}>
          <div style={{ fontSize: '11px', color: '#94A3B8' }}>{t('ui.agencyNetSeatPrice')}</div>
          <div data-testid="b2b-net-rate" style={{ fontSize: '18px', fontWeight: 700, color: '#F1F5F9', marginTop: '3px' }}>
            {econ.netRatePerSeatEur.toFixed(2)} €
          </div>
          <div style={{ fontSize: '10.5px', color: '#CBD5E1' }}>{t('ui.totalDiscountPctLabel')}{econ.effectiveDiscountPct}</div>
        </div>
        <div style={{ background: 'rgba(11, 20, 38, 0.84)', padding: '10px', borderRadius: '7px', borderTop: '3px solid #6366F1' }}>
          <div style={{ fontSize: '11px', color: '#94A3B8' }}>{t('ui.agencySeasonEarnings')}</div>
          <div style={{ fontSize: '18px', fontWeight: 700, color: '#38BDF8', marginTop: '3px' }}>
            {econ.agencyCommissionTotalEur.toLocaleString('tr-TR')} €
          </div>
          <div style={{ fontSize: '10.5px', color: '#CBD5E1' }}>{econ.totalSeasonSeats.toLocaleString('tr-TR')} {t('ui.seatsLowerUnit')}</div>
        </div>
        <div style={{ background: 'rgba(11, 20, 38, 0.84)', padding: '10px', borderRadius: '7px', borderTop: '3px solid #34D399' }}>
          <div style={{ fontSize: '11px', color: '#94A3B8' }}>{t('ui.operatorNetRevenue')}</div>
          <div style={{ fontSize: '18px', fontWeight: 700, color: '#34D399', marginTop: '3px' }}>
            {econ.operatorNetRevenueEur.toLocaleString('tr-TR')} €
          </div>
          <div style={{ fontSize: '10.5px', color: '#CBD5E1' }}>{t('ui.grossLabel')} {econ.grossTicketVolumeEur.toLocaleString('tr-TR')} €</div>
        </div>
      </div>

      <div style={{ background: 'rgba(11, 20, 38, 0.84)', border: '1px solid rgba(148, 179, 214, 0.16)', borderRadius: '8px', padding: '10px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
          <strong style={{ fontSize: '11.5px', color: '#38BDF8' }}>{t('ui.readyWhatsappEmailText')}</strong>
          <button
            type="button"
            onClick={() => {
              navigator.clipboard?.writeText?.(copy.whatsappText).catch(() => {});
              setCopyMsg('WhatsApp teklif metni kopyalandı.');
            }}
            style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', background: 'rgba(15, 25, 45, 0.88)', color: '#F1F5F9', border: '1px solid rgba(148, 179, 214, 0.22)', borderRadius: '5px', padding: '4px 8px', fontSize: '10.5px', cursor: 'pointer' }}
          >
            <Copy size={11} /> {t('ui.copyBtn')}
          </button>
        </div>
        <div data-testid="b2b-whatsapp-preview" style={{ fontSize: '11.5px', color: '#CBD5E1', lineHeight: 1.45 }}>
          {copy.whatsappText}
        </div>
      </div>
      {copyMsg && <div style={{ fontSize: '11px', color: '#34D399' }}>{copyMsg}</div>}
    </section>
  );
};
