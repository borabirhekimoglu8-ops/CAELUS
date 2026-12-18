import { CaelusPdf, type FontLoader, type PdfFonts } from './pdfKit';
import { certificateKind, certificateState, type CertificateState, type ShipCertificate } from '../domain/portEntry/certificateTracker';

/**
 * Prompt 23 backlog: printable one-page ship card. Everything on it is what the company entered
 * for the ship (and the certificates kept on this device); empty key fields print as "bilinmiyor",
 * nothing is filled in from elsewhere.
 */
export type ShipCardLocale = 'tr' | 'en';

export interface ShipCardInput {
  ship: Record<string, unknown>;
  /** Field labels in the reader's language, keyed like the ship record (loa_m, flag_iso2…). */
  fieldLabels: Record<string, string>;
  certificates: ShipCertificate[];
  companyName?: string | null;
  today: string;
  locale: ShipCardLocale;
}

const GROUPS: Array<{ tr: string; en: string; fields: string[]; key?: boolean }> = [
  { tr: 'Kimlik ve sicil', en: 'Identity and registry', fields: ['imo', 'mmsi', 'call_sign', 'flag_iso2', 'port_of_registry', 'ship_type', 'class_society', 'build_year', 'builder'], key: true },
  { tr: 'Boyutlar ve tonaj', en: 'Dimensions and tonnage', fields: ['loa_m', 'beam_m', 'draft_m', 'air_draft_m', 'gross_tonnage', 'net_tonnage', 'deadweight_t'], key: true },
  { tr: 'Kapasite ve makine', en: 'Capacity and machinery', fields: ['teu', 'passengers', 'cars', 'lane_meters', 'main_engine', 'engine_power_kw', 'service_speed_kn'] },
  { tr: 'Sahiplik', en: 'Ownership', fields: ['registered_owner', 'ship_manager', 'pi_club'] },
];

const UNITS: Record<string, string> = { loa_m: 'm', beam_m: 'm', draft_m: 'm', air_draft_m: 'm', deadweight_t: 't', engine_power_kw: 'kW', service_speed_kn: 'kn', lane_meters: 'm' };

const STATE_TEXT: Record<CertificateState, { tr: string; en: string }> = {
  expired: { tr: 'Süresi dolmuş', en: 'Expired' },
  expires_before_arrival: { tr: 'Varıştan önce bitiyor', en: 'Expires before arrival' },
  expires_soon: { tr: '30 gün içinde bitiyor', en: 'Expires within 30 days' },
  no_expiry_date: { tr: 'Bitiş tarihi girilmemiş', en: 'No expiry date entered' },
  valid: { tr: 'Geçerli', en: 'Valid' },
  missing: { tr: 'Eksik', en: 'Missing' },
  not_entered: { tr: 'Girilmemiş', en: 'Not entered' },
};

function hasValue(v: unknown): boolean {
  return typeof v === 'number' ? Number.isFinite(v) && v > 0 : typeof v === 'string' ? v.trim() !== '' : false;
}

/** The rows the card prints, so tests can check them without reading the PDF. */
export function shipCardRows(input: ShipCardInput): Array<{ heading: string; rows: Array<{ label: string; value: string }> }> {
  const unknown = input.locale === 'tr' ? 'bilinmiyor' : 'unknown';
  return GROUPS.map((g) => {
    const rows = g.fields
      .filter((f) => g.key || hasValue(input.ship[f]))
      .map((f) => {
        const v = input.ship[f];
        const value = hasValue(v) ? `${String(v)}${UNITS[f] ? ` ${UNITS[f]}` : ''}` : unknown;
        return { label: input.fieldLabels[f] ?? f, value };
      });
    return { heading: g[input.locale], rows };
  }).filter((g) => g.rows.length > 0);
}

export async function buildShipCardPdf(
  input: ShipCardInput,
  opts: { fonts?: PdfFonts; fontLoader?: FontLoader; now?: Date } = {}
): Promise<Uint8Array> {
  const tr = input.locale === 'tr';
  const name = String(input.ship.name ?? '');
  const imo = String(input.ship.imo ?? '');
  const title = `${name} · IMO ${imo}`;
  const pdf = await CaelusPdf.create({
    titleTr: title,
    subtitleTr: input.companyName ?? undefined,
    footerTr: tr ? 'CAELUS · Şirketin girdiği gemi kaydı' : 'CAELUS · Ship record as entered by the company',
    fonts: opts.fonts,
    fontLoader: opts.fontLoader,
    now: opts.now,
  });
  pdf.title(title, input.companyName ?? undefined);
  for (const g of shipCardRows(input)) {
    pdf.heading(g.heading);
    pdf.keyValues(g.rows.map((r) => ({ labelTr: r.label, valueText: r.value })));
  }

  pdf.heading(tr ? 'Sertifikalar' : 'Certificates');
  const certs = input.certificates.filter((c) => c.imo === imo);
  if (certs.length === 0) {
    pdf.paragraph(tr ? 'Bu cihazda bu gemi için sertifika girilmemiş.' : 'No certificates entered for this ship on this device.', { muted: true });
  } else {
    pdf.table({
      headers: tr ? ['Belge', 'No', 'Bitiş', 'Durum'] : ['Certificate', 'No', 'Expires', 'Status'],
      rows: certs.map((c) => {
        const kind = certificateKind(c.kind);
        const st = certificateState(c, kind, input.today, null).state;
        const certTitle = c.kind === 'other' && c.customTitle ? c.customTitle : kind ? kind.title[input.locale] : c.kind;
        return [certTitle, c.number ?? '—', c.expiresOn ?? '—', STATE_TEXT[st][input.locale]];
      }),
      widths: [0.46, 0.18, 0.14, 0.22],
    });
  }
  pdf.paragraph(
    tr
      ? `Kaynak: şirketin CAELUS'a girdiği kayıt (resmi kayıttan gelen alanlar ayrı işaretlidir) · ${input.today}`
      : `Source: the record the company entered in CAELUS (fields from official records are marked there) · ${input.today}`,
    { muted: true, size: 8 }
  );
  return pdf.save();
}
