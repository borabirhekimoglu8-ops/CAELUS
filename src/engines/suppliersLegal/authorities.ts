/**
 * Liman Otoriteleri Dizini: TR ve GR'de makam ayrıntısı, diğer ülkelerde ulusal denizcilik idaresi
 * ya da liman devleti kontrolü üyeliği (141 ülke, kaynak ve tarihleriyle).
 * İlke: Telefon, e-posta veya sokak adresi UYDURULMAZ ("Doğrulanacak" bırakılır);
 * yalnızca bilinen resmi kurum adları, görev alanları ve resmi kurumsal alan adları listelenir.
 */

import { getActiveIntlLocale, pickLocaleText } from '../../i18n/activeLocale';
import { COUNTRY_AUTHORITIES, COUNTRY_AUTHORITIES_AS_OF } from '../../domain/regulations/countryAuthorities';
import { PSC_ALL_COUNTRIES, PSC_UPDATED_UTC, lookupPscByIso2 } from '../../domain/regulations/pscRegimes';

export interface PortAuthorityEntry {
  id: string;
  /** ISO 3166-1 alpha-2. */
  country: string;
  nameTr: string;
  localName: string;
  roleTr: string;
  notificationTriggerTr: string;
  officialDomain: string;
  /** Local branch contact info is never fabricated. */
  contactNoteTr: string;
  asOfIso: string;
}

interface LocalizedAuthoritySpec {
  id: string;
  /** ISO 3166-1 alpha-2. */
  country: string;
  name: { tr: string; en: string };
  localName: { tr: string; en: string };
  role: { tr: string; en: string };
  trigger: { tr: string; en: string };
  officialDomain: string;
  contactNote: { tr: string; en: string };
  asOfIso: string;
}

const AUTHORITY_SEARCH_ALIASES = new Map<string, string>();

function makeAuthority(spec: LocalizedAuthoritySpec): PortAuthorityEntry {
  AUTHORITY_SEARCH_ALIASES.set(
    spec.id,
    [
      spec.name.tr,
      spec.name.en,
      spec.localName.tr,
      spec.localName.en,
      spec.role.tr,
      spec.role.en,
      spec.officialDomain,
    ].join(' ')
  );
  return {
    id: spec.id,
    country: spec.country,
    get nameTr() {
      return pickLocaleText(spec.name);
    },
    get localName() {
      return pickLocaleText(spec.localName);
    },
    get roleTr() {
      return pickLocaleText(spec.role);
    },
    get notificationTriggerTr() {
      return pickLocaleText(spec.trigger);
    },
    officialDomain: spec.officialDomain,
    get contactNoteTr() {
      return pickLocaleText(spec.contactNote);
    },
    asOfIso: spec.asOfIso,
  };
}

const DETAILED_AUTHORITIES: readonly PortAuthorityEntry[] = [
  makeAuthority({
    id: 'tr-liman-baskanligi',
    country: 'TR',
    name: {
      tr: 'Bölge Liman Başkanlığı (UAB Denizcilik GM)',
      en: 'Regional Harbour Master (MoTI Maritime Directorate)',
    },
    localName: {
      tr: 'Ulaştırma ve Altyapı Bakanlığı — Liman Başkanlığı',
      en: 'Ministry of Transport & Infrastructure — Regional Port Authority',
    },
    role: {
      tr: 'Liman giriş/çıkış izni (ordino), gemi sörvey/PSC ve rıhtım denetimi',
      en: 'Port entry/clearance permits, statutory surveys/PSC, and berth oversight',
    },
    trigger: {
      tr: 'Varıştan en az 24 saat önce ön bildirim + FAL 1–7 beyanları',
      en: 'At least 24 hours pre-arrival notice + IMO FAL 1–7 declarations',
    },
    officialDomain: 'denizcilik.uab.gov.tr',
    contactNote: {
      tr: 'Doğrulanacak — ilgili ilçe Liman Başkanlığı rehberinden ekleyin',
      en: 'To be verified — enter contact from the local Harbour Master directory',
    },
    asOfIso: '2026-11-01T00:00:00Z',
  }),
  makeAuthority({
    id: 'tr-kiyi-emniyeti',
    country: 'TR',
    name: {
      tr: 'Kıyı Emniyeti Genel Müdürlüğü (KEGM)',
      en: 'Directorate General of Coastal Safety (KEGM)',
    },
    localName: {
      tr: 'Kıyı Emniyeti Genel Müdürlüğü — GTH / VTS',
      en: 'Directorate General of Coastal Safety — VTS / Pilotage',
    },
    role: {
      tr: 'Kılavuzluk, römorkaj, seyir yardımcıları, arama-kurtarma ve GTH (VTS)',
      en: 'Pilotage, towage, aids to navigation, SAR, and Vessel Traffic Services (VTS)',
    },
    trigger: {
      tr: 'Boğaz/liman yaklaşımında VHF GTH çağrısı ve kılavuzluk talebi',
      en: 'VHF VTS check-in and pilotage request on strait/port approach',
    },
    officialDomain: 'kiyiemniyeti.gov.tr',
    contactNote: {
      tr: 'Doğrulanacak — bölge kılavuzluk istasyonu numarasını SMS planından ekleyin',
      en: 'To be verified — add regional pilot station contact from SMS plan',
    },
    asOfIso: '2026-11-01T00:00:00Z',
  }),
  makeAuthority({
    id: 'tr-sahil-guvenlik',
    country: 'TR',
    name: {
      tr: 'Sahil Güvenlik Komutanlığı',
      en: 'Turkish Coast Guard Command',
    },
    localName: {
      tr: 'T.C. İçişleri Bakanlığı Sahil Güvenlik Komutanlığı',
      en: 'Ministry of Interior — Coast Guard Command (TR)',
    },
    role: {
      tr: 'Deniz emniyeti, arama-kurtarma (SAR) ve deniz kirliliği müdahalesi',
      en: 'Maritime safety, search and rescue (SAR), and marine pollution response',
    },
    trigger: {
      tr: 'Acil durum (SAR / çatma / kirlilik) ve güvenlik olayları — anında',
      en: 'Emergency (SAR / collision / pollution) and security incidents — immediate',
    },
    officialDomain: 'sg.gov.tr',
    contactNote: {
      tr: 'Doğrulanacak — yerel komutanlık hattını acil planınızdan ekleyin',
      en: 'To be verified — add regional command hotline from emergency plan',
    },
    asOfIso: '2026-11-01T00:00:00Z',
  }),
  makeAuthority({
    id: 'tr-gumruk',
    country: 'TR',
    name: {
      tr: 'Gümrük Müdürlüğü ve Gümrük Muhafaza',
      en: 'Customs Directorate & Customs Enforcement (TR)',
    },
    localName: {
      tr: 'T.C. Ticaret Bakanlığı — Gümrükler Genel Müdürlüğü',
      en: 'Ministry of Trade — General Directorate of Customs (TR)',
    },
    role: {
      tr: 'Yolcu/araç/yük gümrük işlemleri, kumanya ve duty-free denetimi',
      en: 'Passenger, vehicle, and cargo customs clearance, ship stores, and duty-free oversight',
    },
    trigger: {
      tr: 'Varış öncesi elektronik özet beyan ve yolcu/araç manifestosu',
      en: 'Pre-arrival electronic summary declaration and passenger/vehicle manifest',
    },
    officialDomain: 'ticaret.gov.tr',
    contactNote: {
      tr: 'Doğrulanacak — liman gümrük müdürlüğü iletişimini ekleyin',
      en: 'To be verified — add port customs office contact details',
    },
    asOfIso: '2026-11-01T00:00:00Z',
  }),
  makeAuthority({
    id: 'tr-pasaport-goc',
    country: 'TR',
    name: {
      tr: 'Deniz Hudut Kapısı Pasaport Bürosu',
      en: 'Maritime Border Gate Passport Office (TR)',
    },
    localName: {
      tr: 'Emniyet Genel Müdürlüğü / Göç İdaresi Başkanlığı',
      en: 'General Directorate of Security / Presidency of Migration Management (TR)',
    },
    role: {
      tr: 'Uluslararası yolcu/mürettebat pasaport giriş-çıkış kontrolü',
      en: 'International passenger and crew entry/exit passport control',
    },
    trigger: {
      tr: 'Sefer öncesi FAL 5 (Mürettebat) ve FAL 6 (Yolcu) listesi',
      en: 'Pre-departure FAL 5 (Crew List) and FAL 6 (Passenger List)',
    },
    officialDomain: 'goc.gov.tr',
    contactNote: {
      tr: 'Doğrulanacak — hudut kapısı şube numarasını ekleyin',
      en: 'To be verified — add maritime border checkpoint office contact',
    },
    asOfIso: '2026-11-01T00:00:00Z',
  }),
  makeAuthority({
    id: 'tr-liman-saglik',
    country: 'TR',
    name: {
      tr: 'Türkiye Hudut ve Sahiller Sağlık GM',
      en: 'Directorate General of Border & Coastal Health (TR)',
    },
    localName: {
      tr: 'Sağlık Bakanlığı — Sahil Sağlık Denetleme Merkezi',
      en: 'Ministry of Health — Coastal Health Inspection Center (TR)',
    },
    role: {
      tr: 'Deniz Sağlık Bildirimi (MDH), gemi sağlık sertifikası (SSCEC/SSCC)',
      en: 'Maritime Declaration of Health (MDH) and Ship Sanitation Certificates (SSCEC/SSCC)',
    },
    trigger: {
      tr: 'Uluslararası varış öncesi Deniz Sağlık Bildirimi (MDH)',
      en: 'Pre-arrival Maritime Declaration of Health (MDH) for international calls',
    },
    officialDomain: 'hssgm.gov.tr',
    contactNote: {
      tr: 'Doğrulanacak — liman sağlık denetleme merkezi numarasını ekleyin',
      en: 'To be verified — add port health inspection office contact',
    },
    asOfIso: '2026-11-01T00:00:00Z',
  }),
  makeAuthority({
    id: 'gr-limeniko',
    country: 'GR',
    name: {
      tr: 'Yunanistan Sahil Güvenliği / Liman Başkanlığı',
      en: 'Hellenic Coast Guard / Port Authority (Limenarcheio)',
    },
    localName: {
      tr: 'Λιμενικό Σώμα — Ελληνική Ακτοφυλακή (Limenarcheio)',
      en: 'Λιμενικό Σώμα — Ελληνική Ακτοφυλακή (Limenarcheio)',
    },
    role: {
      tr: 'Yunan limanlarında giriş/çıkış izni, rıhtım tahsisi, PSC ve SAR',
      en: 'Port entry/clearance permits, berth allocation, PSC, and SAR in Greek ports',
    },
    trigger: {
      tr: 'Varıştan 24 saat önce EMSWe / FAL 1–7 bildirimi',
      en: 'EMSWe / IMO FAL 1–7 pre-arrival filing 24 hours prior to arrival',
    },
    officialDomain: 'hcg.gr',
    contactNote: {
      tr: 'Doğrulanacak — ada Limenarcheio iletişimini yerel acenteden teyit edin',
      en: 'To be verified — confirm island Limenarcheio contact via local agent',
    },
    asOfIso: '2026-11-01T00:00:00Z',
  }),
  makeAuthority({
    id: 'gr-ynanp',
    country: 'GR',
    name: {
      tr: 'Yunanistan Denizcilik ve Ada Politikası Bakanlığı',
      en: 'Ministry of Maritime Affairs & Insular Policy (Greece)',
    },
    localName: {
      tr: 'Υπουργείο Ναυτιλίας και Νησιωτικής Πολιτικής (ΥΝΑΝΠ)',
      en: 'Υπουργείο Ναυτιλίας και Νησιωτικής Πολιτικής (ΥΝΑΝΠ)',
    },
    role: {
      tr: 'Hat izinleri, kabotaj ve yolcu gemisi mevzuat düzenlemeleri',
      en: 'Route permits, cabotage, and passenger ship regulatory compliance',
    },
    trigger: {
      tr: 'Sezonluk hat başvurusu ve tarife değişiklik bildirimleri',
      en: 'Seasonal route filings and schedule/tariff amendment notices',
    },
    officialDomain: 'ynanp.gr',
    contactNote: {
      tr: 'Doğrulanacak — resmi bakanlık iletişim kanallarından teyit edin',
      en: 'To be verified — confirm through official ministry channels',
    },
    asOfIso: '2026-11-01T00:00:00Z',
  }),
  makeAuthority({
    id: 'gr-customs-aade',
    country: 'GR',
    name: {
      tr: 'Yunanistan Gümrük İdaresi (AADE)',
      en: 'Independent Authority for Public Revenue — Greek Customs (AADE)',
    },
    localName: {
      tr: 'Ανεξάρτητη Αρχή Δημοσίων Εσόδων — Τελωνείο (ΑΑΔΕ)',
      en: 'Ανεξάρτητη Αρχή Δημοσίων Εσόδων — Τελωνείο (ΑΑΔΕ)',
    },
    role: {
      tr: 'AB dışı gelişlerde gümrük, araç ve gemi kumanya kontrolü',
      en: 'Customs, vehicle, and ship stores control for non-EU arrivals',
    },
    trigger: {
      tr: 'Varış öncesi FAL 2/3/4 ve gümrük beyanı',
      en: 'Pre-arrival FAL 2/3/4 and customs declaration',
    },
    officialDomain: 'aade.gr',
    contactNote: {
      tr: 'Doğrulanacak — ilgili ada gümrük ofisini acenteden teyit edin',
      en: 'To be verified — confirm island customs office via local agent',
    },
    asOfIso: '2026-11-01T00:00:00Z',
  }),
  makeAuthority({
    id: 'gr-border-police',
    country: 'GR',
    name: {
      tr: 'Yunanistan Sınır Polisi (Schengen / Kapıda Vize)',
      en: 'Hellenic Border Police (Schengen / Visa on Arrival)',
    },
    localName: {
      tr: 'Ελληνική Αστυνομία — Έλεγχος Διαβατηρίων',
      en: 'Ελληνική Αστυνομία — Έλεγχος Διαβατηρίων',
    },
    role: {
      tr: 'Schengen sınır geçiş kontrolü ve Doğu Ege kapıda vize işlemleri',
      en: 'Schengen border control and Eastern Aegean visa-on-arrival processing',
    },
    trigger: {
      tr: 'Yolcu manifestosu (FAL 6) ve kapıda vize ön başvuru dosyaları (≥24–48 saat önce)',
      en: 'Passenger manifest (FAL 6) and visa-on-arrival pre-submission files (≥24–48 h prior)',
    },
    officialDomain: 'astynomia.gr',
    contactNote: {
      tr: 'Doğrulanacak — ada pasaport kontrol bürosunu yerel acenteden teyit edin',
      en: 'To be verified — confirm island passport control desk via local agent',
    },
    asOfIso: '2026-11-01T00:00:00Z',
  }),
];

const CONTACT_NOTE = {
  tr: 'İletişim bilgisi kurumun kendi sitesindedir',
  en: 'Contact details are on the institution’s own site',
};

const domainOf = (url: string) => new URL(url).hostname.replace(/^www\./, '');

/** One entry per country not covered above: its maritime administration, else its port state control regime. */
function worldAuthorities(): PortAuthorityEntry[] {
  const detailed = new Set(DETAILED_AUTHORITIES.map((a) => a.country));
  const countries = new Map(PSC_ALL_COUNTRIES.map((c) => [c.iso2, c.countryName]));
  for (const [iso2, meta] of Object.entries(COUNTRY_AUTHORITIES)) countries.set(iso2, meta.countryName);

  return [...countries]
    .filter(([iso2]) => !detailed.has(iso2))
    .sort((a, b) => a[1].localeCompare(b[1], 'en'))
    .map(([iso2, countryName]) => {
      const administration = COUNTRY_AUTHORITIES[iso2];
      const psc = lookupPscByIso2(iso2);
      const regime = psc?.regimeLabel ?? '';
      const localName = administration ? countryName : `${countryName} · ${regime}`;
      return makeAuthority({
        id: `world-${iso2.toLowerCase()}`,
        country: iso2,
        name: administration
          ? { tr: administration.authorityName, en: administration.authorityName }
          : { tr: `${countryName}: liman devleti kontrolü üyesi`, en: `${countryName}: port state control member` },
        localName: { tr: localName, en: localName },
        role: administration
          ? { tr: 'Ulusal denizcilik idaresi', en: 'National maritime administration' }
          : { tr: 'Liman devleti kontrolü', en: 'Port state control' },
        trigger: regime
          ? { tr: `Liman devleti kontrolü: ${regime}`, en: `Port state control: ${regime}` }
          : { tr: 'Liman devleti kontrolü rejimi bilinmiyor', en: 'Port state control regime not known' },
        officialDomain: domainOf(administration?.portalUrl ?? psc?.sourceUrl ?? 'https://www.imo.org'),
        contactNote: CONTACT_NOTE,
        asOfIso: administration ? `${COUNTRY_AUTHORITIES_AS_OF}T00:00:00Z` : PSC_UPDATED_UTC,
      });
    });
}

export const PORT_AUTHORITIES: readonly PortAuthorityEntry[] = [...DETAILED_AUTHORITIES, ...worldAuthorities()];

export const AUTHORITY_COUNTRIES: readonly string[] = [...new Set(PORT_AUTHORITIES.map((a) => a.country))];

export function filterAuthorities(params: {
  country: string;
  query: string;
}): PortAuthorityEntry[] {
  const intl = getActiveIntlLocale();
  const q = params.query.trim().toLocaleLowerCase(intl);
  return PORT_AUTHORITIES.filter((a) => {
    if (params.country !== 'ALL' && a.country !== params.country) return false;
    if (!q) return true;
    const hay = `${a.nameTr} ${a.localName} ${a.roleTr} ${a.officialDomain} ${AUTHORITY_SEARCH_ALIASES.get(a.id) ?? ''}`.toLocaleLowerCase(intl);
    return hay.includes(q);
  });
}
