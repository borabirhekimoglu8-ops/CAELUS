/**
 * CAELUS OS — Task 18: B2B Agency & Corporate Proposal Kit Wizard (`B2BProposalKit.tsx`)
 *
 * Converts custom allotment, commission, and seasonal sailing terms for a target agency
 * or tour operator into a branded HTML/PDF proposal plus ready-to-send email & WhatsApp copy.
 */

import React, { useMemo, useState } from 'react';
import { Briefcase, Copy, Download } from 'lucide-react';
import {
  BUILTIN_BRAND_THEMES,
  buildWhiteLabelReportHeaderHtml,
  type BrandThemeSpec,
} from '../personalization/BrandThemeEngine';
import {
  getActiveIntlLocale,
  getActiveLocale,
  pickLocaleText,
  useI18n,
} from '../../i18n';
import type { ActiveLocaleCode } from '../../i18n/activeLocale';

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

export function buildB2BShareCopy(
  input: B2BProposalInput,
  econ: B2BProposalEconomics,
  locale?: ActiveLocaleCode
): {
  emailSubject: string;
  emailBody: string;
  whatsappText: string;
} {
  const loc = locale ?? getActiveLocale();
  const intlLoc = getActiveIntlLocale(loc);
  const seatsFmt = econ.totalSeasonSeats.toLocaleString(intlLoc);
  const commFmt = econ.agencyCommissionTotalEur.toLocaleString(intlLoc);

  const emailSubject = pickLocaleText(
    {
      tr: `${input.seasonLabel} B2B Kontenjan ve Komisyon Teklifi — ${input.corridorLabel} (${input.agencyName})`,
      en: `${input.seasonLabel} B2B Allotment & Commission Proposal — ${input.corridorLabel} (${input.agencyName})`,
      el: `${input.seasonLabel} Πρόταση B2B Διάθεσης & Προμήθειας — ${input.corridorLabel} (${input.agencyName})`,
      fr: `${input.seasonLabel} Offre B2B Allotement & Commission — ${input.corridorLabel} (${input.agencyName})`,
    },
    loc
  );

  const emailBody = pickLocaleText(
    {
      tr:
        `Sayın ${input.contactPerson} (${input.agencyName}),\n\n` +
        `${input.seasonLabel} boyunca ${input.corridorLabel} hattımızda ${input.vesselName} gemisi için kurumunuza özel haftalık ${input.weeklyAllotmentSeats} koltuk garantili kontenjan (toplam ${seatsFmt} koltuk) tahsis etmekten memnuniyet duyarız.\n\n` +
        `- Liste Tek Yön Bilet: ${input.rackOneWayFareEur} €\n` +
        `- Acente Komisyonu + Erken Ödeme Primi: %${input.commissionPct} + %${input.earlySettlementBonusPct} (Toplam %${econ.effectiveDiscountPct})\n` +
        `- Acente Net Koltuk Fiyatı: ${econ.netRatePerSeatEur.toFixed(2)} €\n` +
        `- Tahmini Acente Sezonluk Geliri: ${commFmt} €\n\n` +
        `Onayınız halinde kontenjan sözleşmesi ve portal erişim kodunuzu aynı gün içinde aktif ediyoruz.\n\nSaygılarımızla,\nTicari Satış ve Acente İlişkileri`,
      en:
        `Dear ${input.contactPerson} (${input.agencyName}),\n\n` +
        `We are pleased to allocate a dedicated weekly allotment of ${input.weeklyAllotmentSeats} guaranteed seats (${seatsFmt} seats across the season) aboard ${input.vesselName} on our ${input.corridorLabel} corridor for ${input.seasonLabel}.\n\n` +
        `- Rack One-Way Fare: ${input.rackOneWayFareEur} €\n` +
        `- Agency Commission + Early Settlement Bonus: ${input.commissionPct}% + ${input.earlySettlementBonusPct}% (Total ${econ.effectiveDiscountPct}%)\n` +
        `- Agency Net Seat Rate: ${econ.netRatePerSeatEur.toFixed(2)} €\n` +
        `- Estimated Seasonal Agency Earnings: ${commFmt} €\n\n` +
        `Upon confirmation, we will activate your allotment agreement and portal booking code the same day.\n\nBest regards,\nCommercial Sales & Agency Relations`,
      el:
        `Αξιότιμε/η ${input.contactPerson} (${input.agencyName}),\n\n` +
        `Με χαρά δεσμεύουμε εβδομαδιαία διάθεση ${input.weeklyAllotmentSeats} εγγυημένων θέσεων (${seatsFmt} θέσεις εποχικά) στο ${input.vesselName} στη γραμμή ${input.corridorLabel} για ${input.seasonLabel}.\n\n` +
        `- Τιμή Καταλόγου Μονής Διαδρομής: ${input.rackOneWayFareEur} €\n` +
        `- Προμήθεια Πρακτορείου + Πριμ Έγκαιρης Εξόφλησης: ${input.commissionPct}% + ${input.earlySettlementBonusPct}% (Σύνολο ${econ.effectiveDiscountPct}%)\n` +
        `- Καθαρή Τιμή Θέσης Πρακτορείου: ${econ.netRatePerSeatEur.toFixed(2)} €\n` +
        `- Εκτιμώμενα Εποχικά Κέρδη Πρακτορείου: ${commFmt} €\n\n` +
        `Με την επιβεβαίωσή σας ενεργοποιούμε τη σύμβαση και τον κωδικό πύλης αυθημερόν.\n\nΜε εκτίμηση,\nΕμπορικές Πωλήσεις & Σχέσεις Πρακτορείων`,
      fr:
        `Bonjour ${input.contactPerson} (${input.agencyName}),\n\n` +
        `Nous avons le plaisir de réserver un allotement hebdomadaire garanti de ${input.weeklyAllotmentSeats} sièges (${seatsFmt} sièges sur la saison) à bord de ${input.vesselName} sur la ligne ${input.corridorLabel} pour ${input.seasonLabel}.\n\n` +
        `- Tarif public aller simple : ${input.rackOneWayFareEur} €\n` +
        `- Commission agence + bonus règlement anticipé : ${input.commissionPct}% + ${input.earlySettlementBonusPct}% (Total ${econ.effectiveDiscountPct}%)\n` +
        `- Tarif net siège agence : ${econ.netRatePerSeatEur.toFixed(2)} €\n` +
        `- Revenu saisonnier estimé agence : ${commFmt} €\n\n` +
        `Dès votre accord, nous activons le contrat d’allotement et votre accès portail le jour même.\n\nCordialement,\nVentes Commerciales & Relations Agences`,
    },
    loc
  );

  const whatsappText = pickLocaleText(
    {
      tr:
        `Merhaba ${input.contactPerson}, ${input.corridorLabel} (${input.seasonLabel}) için ${input.agencyName} özel B2B teklifimiz hazır: ` +
        `Haftalık ${input.weeklyAllotmentSeats} koltuk kontenjan, %${econ.effectiveDiscountPct} toplam komisyon ile net ${econ.netRatePerSeatEur.toFixed(2)} €/koltuk ` +
        `(sezonluk acente kazancı ~${commFmt} €). Detaylı PDF teklifi paylaşıyorum.`,
      en:
        `Hello ${input.contactPerson}, our dedicated B2B proposal for ${input.agencyName} on ${input.corridorLabel} (${input.seasonLabel}) is ready: ` +
        `${input.weeklyAllotmentSeats} guaranteed seats/week at ${econ.effectiveDiscountPct}% total commission, net ${econ.netRatePerSeatEur.toFixed(2)} €/seat ` +
        `(est. seasonal agency earnings ~${commFmt} €). Sharing the detailed PDF quote.`,
      el:
        `Γεια σας ${input.contactPerson}, η ειδική πρόταση B2B για ${input.agencyName} στη γραμμή ${input.corridorLabel} (${input.seasonLabel}) είναι έτοιμη: ` +
        `${input.weeklyAllotmentSeats} θέσεις/εβδομάδα, συνολική προμήθεια ${econ.effectiveDiscountPct}%, καθαρά ${econ.netRatePerSeatEur.toFixed(2)} €/θέση ` +
        `(εκτ. εποχικό κέρδος ~${commFmt} €). Μοιράζομαι την αναλυτική προσφορά PDF.`,
      fr:
        `Bonjour ${input.contactPerson}, notre offre B2B dédiée pour ${input.agencyName} sur ${input.corridorLabel} (${input.seasonLabel}) est prête : ` +
        `${input.weeklyAllotmentSeats} sièges/semaine, commission totale ${econ.effectiveDiscountPct}%, net ${econ.netRatePerSeatEur.toFixed(2)} €/siège ` +
        `(gain saisonnier estimé ~${commFmt} €). Je vous transmets le devis PDF détaillé.`,
    },
    loc
  );

  return { emailSubject, emailBody, whatsappText };
}

export function buildB2BProposalHtml(
  input: B2BProposalInput,
  econ: B2BProposalEconomics,
  locale?: ActiveLocaleCode
): string {
  const loc = locale ?? getActiveLocale();
  const intlLoc = getActiveIntlLocale(loc);
  const theme = input.theme ?? BUILTIN_BRAND_THEMES[0];
  const headerTag = pickLocaleText(
    {
      tr: `B2B ACENTE TEKLİF KİTİ • ${input.seasonLabel}`,
      en: `B2B AGENCY PROPOSAL KIT • ${input.seasonLabel}`,
      el: `ΠΑΚΕΤΟ ΠΡΟΤΑΣΗΣ B2B ΠΡΑΚΤΟΡΕΙΟΥ • ${input.seasonLabel}`,
      fr: `DOSSIER D’OFFRE AGENCE B2B • ${input.seasonLabel}`,
    },
    loc
  );
  const header = buildWhiteLabelReportHeaderHtml(theme, headerTag);
  const docTitle = pickLocaleText(
    {
      tr: `B2B Teklif — ${input.agencyName}`,
      en: `B2B Proposal — ${input.agencyName}`,
      el: `Πρόταση B2B — ${input.agencyName}`,
      fr: `Offre B2B — ${input.agencyName}`,
    },
    loc
  );
  const lblContact = pickLocaleText({ tr: 'Yetkili', en: 'Contact', el: 'Υπεύθυνος', fr: 'Contact' }, loc);
  const lblVessel = pickLocaleText({ tr: 'Gemi', en: 'Vessel', el: 'Πλοίο', fr: 'Navire' }, loc);
  const lblSeason = pickLocaleText({ tr: 'Sezon', en: 'Season', el: 'Σεζόν', fr: 'Saison' }, loc);
  const rAllotment = pickLocaleText(
    { tr: 'Haftalık Garantili Kontenjan', en: 'Weekly Guaranteed Allotment', el: 'Εβδομαδιαία Εγγυημένη Διάθεση', fr: 'Allotement hebdomadaire garanti' },
    loc
  );
  const rAllotmentVal = pickLocaleText(
    {
      tr: `${input.weeklyAllotmentSeats} koltuk / hafta (${econ.totalSeasonSeats.toLocaleString(intlLoc)} sezonluk)`,
      en: `${input.weeklyAllotmentSeats} seats / week (${econ.totalSeasonSeats.toLocaleString(intlLoc)} seasonal)`,
      el: `${input.weeklyAllotmentSeats} θέσεις / εβδ. (${econ.totalSeasonSeats.toLocaleString(intlLoc)} εποχικά)`,
      fr: `${input.weeklyAllotmentSeats} sièges / sem. (${econ.totalSeasonSeats.toLocaleString(intlLoc)} saison)`,
    },
    loc
  );
  const rRack = pickLocaleText(
    { tr: 'Liste Tek Yön Bilet', en: 'Rack One-Way Fare', el: 'Τιμή Καταλόγου Μονής Διαδρομής', fr: 'Tarif public aller simple' },
    loc
  );
  const rComm = pickLocaleText(
    { tr: 'Toplam Komisyon &amp; Erken Ödeme', en: 'Total Commission &amp; Early Settlement', el: 'Συνολική Προμήθεια &amp; Πριμ', fr: 'Commission totale &amp; règlement anticipé' },
    loc
  );
  const rCommVal =
    loc === 'tr'
      ? `%${econ.effectiveDiscountPct} (%${input.commissionPct} + %${input.earlySettlementBonusPct})`
      : `${econ.effectiveDiscountPct}% (${input.commissionPct}% + ${input.earlySettlementBonusPct}%)`;
  const rNetSeat = pickLocaleText(
    { tr: 'Acente Net Koltuk Fiyatı', en: 'Agency Net Seat Price', el: 'Καθαρή Τιμή Θέσης Πρακτορείου', fr: 'Tarif net siège agence' },
    loc
  );
  const rAgencyEarn = pickLocaleText(
    { tr: 'Tahmini Acente Komisyon Kazancı', en: 'Estimated Agency Commission Earnings', el: 'Εκτιμώμενα Κέρδη Προμήθειας Πρακτορείου', fr: 'Gain estimé commission agence' },
    loc
  );
  const rOpNet = pickLocaleText(
    { tr: 'Operatör Net Sezonluk Geliri', en: 'Operator Net Seasonal Revenue', el: 'Καθαρά Εποχικά Έσοδα Φορέα', fr: 'Revenu net saisonnier opérateur' },
    loc
  );

  return `<!doctype html><html lang="${loc}"><head><meta charset="utf-8" /><title>${docTitle}</title><style>body{font-family:'Segoe UI',Arial,sans-serif;color:#0B1926;margin:0;padding:28px;font-variant-numeric:tabular-nums;}table{width:100%;border-collapse:collapse;margin-top:14px;}th,td{padding:9px 10px;border-bottom:1px solid #CBD5E1;text-align:left;}th{background:#F1F5F9;}</style></head><body>${header}<h2>${input.agencyName} — ${input.corridorLabel}</h2><p>${lblContact}: ${input.contactPerson} • ${lblVessel}: ${input.vesselName} • ${lblSeason}: ${input.seasonLabel}</p><table><tbody><tr><th>${rAllotment}</th><td>${rAllotmentVal}</td></tr><tr><th>${rRack}</th><td>${input.rackOneWayFareEur} €</td></tr><tr><th>${rComm}</th><td>${rCommVal}</td></tr><tr><th>${rNetSeat}</th><td><strong>${econ.netRatePerSeatEur.toFixed(2)} €</strong></td></tr><tr><th>${rAgencyEarn}</th><td><strong>${econ.agencyCommissionTotalEur.toLocaleString(intlLoc)} €</strong></td></tr><tr><th>${rOpNet}</th><td><strong>${econ.operatorNetRevenueEur.toLocaleString(intlLoc)} €</strong></td></tr></tbody></table></body></html>`;
}

export const B2BProposalKit: React.FC<{ theme?: BrandThemeSpec }> = ({
  theme = BUILTIN_BRAND_THEMES[0],
}) => {
  const { t, locale, intlLocale } = useI18n();
  const defaultAgencyName = pickLocaleText(
    {
      tr: 'Meander & Ege Turizm A.Ş.',
      en: 'Aegean Maritime Travel Ltd.',
      el: 'Aegean Maritime Travel Ltd.',
      fr: 'Aegean Maritime Travel SAS',
    },
    locale
  );
  const defaultContact = pickLocaleText(
    { tr: 'Selin Aydın', en: 'Elena Vance', el: 'Elena Vance', fr: 'Claire Laurent' },
    locale
  );
  const [customAgency, setCustomAgency] = useState<string | null>(null);
  const [customContact, setCustomContact] = useState<string | null>(null);
  const agencyName = customAgency ?? defaultAgencyName;
  const contactPerson = customContact ?? defaultContact;

  const [weeklySeats, setWeeklySeats] = useState(140);
  const [commissionPct, setCommissionPct] = useState(14);
  const [rackFare, setRackFare] = useState(38);
  const [copyMsg, setCopyMsg] = useState('');

  const input = useMemo<B2BProposalInput>(
    () => ({
      agencyName,
      contactPerson,
      corridorLabel: pickLocaleText(
        {
          tr: 'Sığacık (TRSEF) – Samos (GRSMI)',
          en: 'Sigacik (TRSEF) – Samos (GRSMI)',
          el: 'Sigacik (TRSEF) – Samos (GRSMI)',
          fr: 'Sigacik (TRSEF) – Samos (GRSMI)',
        },
        locale
      ),
      vesselName: pickLocaleText(
        {
          tr: 'M/V İDO EGE',
          en: 'M/V AEGEAN EXPRESS',
          el: 'M/V AEGEAN EXPRESS',
          fr: 'M/V AEGEAN EXPRESS',
        },
        locale
      ),
      seasonLabel: pickLocaleText(
        {
          tr: '2026 Yaz Sezonu (20 Hafta)',
          en: '2026 Summer Season (20 Weeks)',
          el: 'Θερινή Σεζόν 2026 (20 Εβδομάδες)',
          fr: 'Saison Été 2026 (20 Semaines)',
        },
        locale
      ),
      operatingWeeks: 20,
      weeklyAllotmentSeats: weeklySeats,
      rackOneWayFareEur: rackFare,
      commissionPct,
      earlySettlementBonusPct: 2,
      theme,
    }),
    [agencyName, contactPerson, weeklySeats, rackFare, commissionPct, theme, locale]
  );

  const econ = useMemo(() => computeB2BProposalEconomics(input), [input]);
  const copy = useMemo(() => buildB2BShareCopy(input, econ, locale), [input, econ, locale]);

  const handleDownloadHtml = () => {
    const html = buildB2BProposalHtml(input, econ, locale);
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `CAELUS_B2B_${locale === 'tr' ? 'Teklif' : 'Proposal'}_${agencyName.replace(/\s+/g, '_')}.html`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    setCopyMsg(
      pickLocaleText(
        {
          tr: 'Logolu B2B teklif kiti (HTML/PDF) indirildi.',
          en: 'Branded B2B proposal kit (HTML/PDF) downloaded.',
          el: 'Το επώνυμο πακέτο πρότασης B2B (HTML/PDF) λήφθηκε.',
          fr: 'Dossier d’offre B2B personnalisé (HTML/PDF) téléchargé.',
        },
        locale
      )
    );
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
        <input value={agencyName} onChange={(e) => setCustomAgency(e.target.value)} aria-label={t('ui.agencyNameAria')} style={{ background: 'rgba(7, 13, 25, 0.88)', color: '#F1F5F9', border: '1px solid rgba(148, 179, 214, 0.22)', borderRadius: '6px', padding: '6px 8px', fontSize: '12px' }} />
        <input value={contactPerson} onChange={(e) => setCustomContact(e.target.value)} aria-label={t('ui.contactPersonAria')} style={{ background: 'rgba(7, 13, 25, 0.88)', color: '#F1F5F9', border: '1px solid rgba(148, 179, 214, 0.22)', borderRadius: '6px', padding: '6px 8px', fontSize: '12px' }} />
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
            {econ.agencyCommissionTotalEur.toLocaleString(intlLocale)} €
          </div>
          <div style={{ fontSize: '10.5px', color: '#CBD5E1' }}>{econ.totalSeasonSeats.toLocaleString(intlLocale)} {t('ui.seatsLowerUnit')}</div>
        </div>
        <div style={{ background: 'rgba(11, 20, 38, 0.84)', padding: '10px', borderRadius: '7px', borderTop: '3px solid #34D399' }}>
          <div style={{ fontSize: '11px', color: '#94A3B8' }}>{t('ui.operatorNetRevenue')}</div>
          <div style={{ fontSize: '18px', fontWeight: 700, color: '#34D399', marginTop: '3px' }}>
            {econ.operatorNetRevenueEur.toLocaleString(intlLocale)} €
          </div>
          <div style={{ fontSize: '10.5px', color: '#CBD5E1' }}>{t('ui.grossLabel')} {econ.grossTicketVolumeEur.toLocaleString(intlLocale)} €</div>
        </div>
      </div>

      <div style={{ background: 'rgba(11, 20, 38, 0.84)', border: '1px solid rgba(148, 179, 214, 0.16)', borderRadius: '8px', padding: '10px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
          <strong style={{ fontSize: '11.5px', color: '#38BDF8' }}>{t('ui.readyWhatsappEmailText')}</strong>
          <button
            type="button"
            onClick={() => {
              navigator.clipboard?.writeText?.(copy.whatsappText).catch(() => {});
              setCopyMsg(
                pickLocaleText(
                  {
                    tr: 'WhatsApp teklif metni kopyalandı.',
                    en: 'WhatsApp proposal copy copied to clipboard.',
                    el: 'Το κείμενο προσφοράς WhatsApp αντιγράφηκε.',
                    fr: 'Texte d’offre WhatsApp copié.',
                  },
                  locale
                )
              );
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
