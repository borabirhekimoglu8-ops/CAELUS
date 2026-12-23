/**
 * Port-entry requirements engine (pure, deterministic; shared by the Worker endpoint and the UI tests).
 *
 * Given what is actually known about one ship (by IMO) and one port of call, it lists the statutory
 * certificates, documents, notifications and crew qualifications that the published applicability
 * rules of IMO / ILO conventions and of the port's regional and national law attach to that ship.
 *
 * Rules:
 *  - Every item cites its legal basis and an official source URL.
 *  - A rule whose input is unknown (for example the gross tonnage is not in any public record) is
 *    returned as `unknown` with the missing field named; it is never guessed.
 *  - Items that depend on facts no public record holds (cargo carried, trading area) are `conditional`.
 *  - National requirements beyond those coded here are not invented: the caller links to the
 *    national authority instead.
 *
 * Main reference list: IMO FAL.2/Circ.131 – MEPC.1/Circ.873 – MSC.1/Circ.1586 – LEG.2/Circ.3,
 * "List of certificates and documents required to be carried on board ships" (2017), plus the
 * conventions' own application articles where that list states no threshold.
 */

export type ShipCategory =
  | 'passenger'
  | 'oil_tanker'
  | 'chemical_tanker'
  | 'gas_carrier'
  /** Tanker whose cargo (oil / chemical / gas) no source states, e.g. AIS type 80–89. */
  | 'tanker'
  | 'bulk_carrier'
  | 'container'
  | 'general_cargo'
  | 'ro_ro_cargo'
  | 'offshore'
  | 'other_cargo'
  | 'unknown';

export type RequirementStatus = 'required' | 'conditional' | 'upcoming' | 'not_required' | 'unknown';
export type RequirementScope = 'IMO' | 'ILO' | 'WHO' | 'REGIONAL' | 'NATIONAL';
export type RequirementGroup = 'certificate' | 'document' | 'notification' | 'crew' | 'insurance' | 'operational';
export type FactSource = 'official' | 'manual' | 'none';

export interface VesselFacts {
  imo: string;
  name: string | null;
  flagIso2: string | null;
  grossTonnage: number | null;
  lengthMeters: number | null;
  buildYear: number | null;
  category: ShipCategory;
}

export interface PortFacts {
  unlocode: string;
  name: string | null;
  countryIso2: string;
  lat: number | null;
  lon: number | null;
}

export interface Bilingual {
  tr: string;
  en: string;
}

export interface RequirementItem {
  id: string;
  group: RequirementGroup;
  scope: RequirementScope;
  title: Bilingual;
  basis: string;
  status: RequirementStatus;
  reason: Bilingual;
  missing: Array<'grossTonnage' | 'lengthMeters' | 'category' | 'buildYear' | 'flagIso2' | 'coordinates'>;
  effectiveFrom: string | null;
  sourceUrl: string;
}

export interface EcaVerdict {
  inside: boolean | null;
  area: string | null;
  sulphurLimitFrom: string | null;
  method: string;
}

export const EU27 = new Set([
  'AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR', 'HU', 'IE',
  'IT', 'LV', 'LT', 'LU', 'MT', 'NL', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE',
]);

export const RULE_SOURCE_URLS = {
  falList: 'https://wwwcdn.imo.org/localresources/en/OurWork/IIIS/Documents/FAL.2-CIRC.131-CORR.1.pdf',
  solas: 'https://www.imo.org/en/About/Conventions/Pages/International-Convention-for-the-Safety-of-Life-at-Sea-(SOLAS),-1974.aspx',
  ism: 'https://www.imo.org/en/OurWork/HumanElement/Pages/ISMCode.aspx',
  isps: 'https://www.imo.org/en/OurWork/Security/Pages/SOLAS-XI-2%20ISPS%20Code.aspx',
  marpol: 'https://www.imo.org/en/About/Conventions/Pages/International-Convention-for-the-Prevention-of-Pollution-from-Ships-(MARPOL).aspx',
  annexVI: 'https://www.imo.org/en/OurWork/Environment/Pages/Air-Pollution.aspx',
  eca: 'https://www.imo.org/en/OurWork/Environment/Pages/Emission-Control-Areas-(ECAs)-designated-under-regulation-13-of-MARPOL-Annex-VI-(NOx-emission-control).aspx',
  dcs: 'https://www.imo.org/en/OurWork/Environment/Pages/Data-Collection-System.aspx',
  loadLines: 'https://www.imo.org/en/About/Conventions/Pages/International-Convention-on-Load-Lines.aspx',
  tonnage: 'https://www.imo.org/en/About/Conventions/Pages/International-Convention-on-Tonnage-Measurement-of-Ships.aspx',
  afs: 'https://www.imo.org/en/About/Conventions/Pages/International-Convention-on-the-Control-of-Harmful-Anti-fouling-Systems-on-Ships-(AFS).aspx',
  bwm: 'https://www.imo.org/en/About/Conventions/Pages/International-Convention-for-the-Control-and-Management-of-Ships%27-Ballast-Water-and-Sediments-(BWM).aspx',
  bunkers: 'https://www.imo.org/en/About/Conventions/Pages/International-Convention-on-Civil-Liability-for-Bunker-Oil-Pollution-Damage-(BUNKER).aspx',
  wreck: 'https://www.imo.org/en/About/Conventions/Pages/Nairobi-International-Convention-on-the-Removal-of-Wrecks.aspx',
  clc: 'https://www.imo.org/en/About/Conventions/Pages/International-Convention-on-Civil-Liability-for-Oil-Pollution-Damage-(CLC).aspx',
  athens: 'https://www.imo.org/en/About/Conventions/Pages/Athens-Convention-relating-to-the-Carriage-of-Passengers-and-their-Luggage-by-Sea-(PAL).aspx',
  stcw: 'https://www.imo.org/en/OurWork/HumanElement/Pages/STCW-Convention.aspx',
  mlc: 'https://www.ilo.org/international-labour-standards/maritime-labour-convention-2006',
  fal: 'https://www.imo.org/en/OurWork/Facilitation/Pages/FALConvention-Default.aspx',
  ihr: 'https://www.who.int/publications/i/item/9789241580496',
  lrit: 'https://www.imo.org/en/OurWork/Safety/Pages/LRIT.aspx',
  ibc: 'https://www.imo.org/en/OurWork/Environment/Pages/ChemicalPollution-Default.aspx',
  igc: 'https://www.imo.org/en/OurWork/Safety/Pages/IGC-Code.aspx',
  euMrv: 'https://eur-lex.europa.eu/eli/reg/2015/757/oj',
  euEts: 'https://climate.ec.europa.eu/eu-action/transport-decarbonisation/reducing-emissions-shipping-sector/faq-maritime-transport-eu-emissions-trading-system-ets_en',
  fuelEu: 'https://eur-lex.europa.eu/eli/reg/2023/1805/oj',
  euWaste: 'https://eur-lex.europa.eu/eli/dir/2019/883/oj',
  euPsc: 'https://eur-lex.europa.eu/eli/dir/2009/16/oj',
  euVts: 'https://eur-lex.europa.eu/eli/dir/2002/59/oj',
  euSulphur: 'https://eur-lex.europa.eu/eli/dir/2016/802/oj',
  euSrr: 'https://eur-lex.europa.eu/eli/reg/2013/1257/oj',
  usNoa: 'https://www.ecfr.gov/current/title-33/chapter-I/subchapter-H/part-160/subpart-C',
  usCofr: 'https://www.ecfr.gov/current/title-33/chapter-I/subchapter-M/part-138',
  usVrp: 'https://www.ecfr.gov/current/title-33/chapter-I/subchapter-O/part-155/subpart-D',
  usBallast: 'https://www.ecfr.gov/current/title-33/chapter-I/subchapter-O/part-151/subpart-D',
  trStraits: 'https://www.kiyiemniyeti.gov.tr',
} as const;

const CARGO: ReadonlySet<ShipCategory> = new Set([
  'oil_tanker', 'chemical_tanker', 'gas_carrier', 'tanker', 'bulk_carrier', 'container', 'general_cargo', 'ro_ro_cargo', 'offshore', 'other_cargo',
]);

/** Maps a public registry ship-type label (Wikidata P31, AIS type text) to a category; unknown stays unknown. */
export function categorizeShipType(label: string | null | undefined): ShipCategory {
  const s = (label || '').toLowerCase();
  if (!s.trim()) return 'unknown';
  if (/(cruise|passenger|ferry|ro-?pax|yolcu)/.test(s)) return 'passenger';
  if (/(lng|lpg|gas carrier|gas tanker|liquefied)/.test(s)) return 'gas_carrier';
  if (/(chemical)/.test(s)) return 'chemical_tanker';
  if (/(oil tanker|crude|product tanker|vlcc|aframax|suezmax)/.test(s)) return 'oil_tanker';
  if (/(tanker)/.test(s)) return 'tanker';
  if (/(bulk|ore carrier|dökme)/.test(s)) return 'bulk_carrier';
  if (/(container)/.test(s)) return 'container';
  if (/(ro-?ro|vehicle carrier|car carrier|pctc)/.test(s)) return 'ro_ro_cargo';
  if (/(offshore|supply vessel|anchor handling|platform supply|drillship)/.test(s)) return 'offshore';
  if (/(general cargo|cargo ship|multipurpose|reefer|refrigerated)/.test(s)) return 'general_cargo';
  return 'unknown';
}

type Tri = boolean | null;
const gte = (v: number | null, t: number): Tri => (v == null ? null : v >= t);
const gt = (v: number | null, t: number): Tri => (v == null ? null : v > t);
const or = (...xs: Tri[]): Tri => (xs.some((x) => x === true) ? true : xs.every((x) => x === false) ? false : null);
const and = (...xs: Tri[]): Tri => (xs.some((x) => x === false) ? false : xs.every((x) => x === true) ? true : null);

const TANKERS: ShipCategory[] = ['oil_tanker', 'chemical_tanker', 'gas_carrier'];

function catIs(cat: ShipCategory, ...set: ShipCategory[]): Tri {
  if (cat === 'unknown') return null;
  if (cat === 'tanker' && !set.includes('tanker')) {
    const n = TANKERS.filter((t) => set.includes(t)).length;
    return n === TANKERS.length ? true : n === 0 ? false : null;
  }
  return set.includes(cat);
}

/** AIS ship-and-cargo type (ITU-R M.1371) to category: 6x passenger, 7x cargo, 8x tanker. */
export function categorizeAisType(code: number | null | undefined): ShipCategory {
  if (code == null || !Number.isFinite(code)) return 'unknown';
  if (code >= 60 && code <= 69) return 'passenger';
  if (code >= 70 && code <= 79) return 'other_cargo';
  if (code >= 80 && code <= 89) return 'tanker';
  return 'unknown';
}
function isCargo(cat: ShipCategory): Tri {
  if (cat === 'unknown') return null;
  return CARGO.has(cat);
}

const T = (tr: string, en: string): Bilingual => ({ tr, en });

/**
 * ECA position check against MARPOL Annex VI Appendix VII areas, using the port's UN/LOCODE
 * coordinates. Boundaries are approximated by coastal boxes; ports near a boundary return null.
 */
export function ecaForPort(port: PortFacts): EcaVerdict {
  const method = 'UN/LOCODE coordinates vs MARPOL Annex VI Appendix VII areas (coastal approximation)';
  const { lat, lon, countryIso2: c } = port;
  if (lat == null || lon == null) return { inside: null, area: null, sulphurLimitFrom: null, method };
  // North American ECA (US & Canada coasts incl. main Hawaiian islands) and US Caribbean ECA.
  if (c === 'PR' || c === 'VI') return { inside: true, area: 'United States Caribbean Sea ECA', sulphurLimitFrom: '2014-01-01', method };
  if (c === 'US' || c === 'CA') {
    const greatLakes = (lat > 41 && lat < 49.5 && lon > -93 && lon < -75.5) || (lat > 45 && lat < 48.5 && lon >= -75.5 && lon < -69);
    if (greatLakes) return { inside: null, area: null, sulphurLimitFrom: null, method };
    if (lat >= 60) return { inside: null, area: null, sulphurLimitFrom: null, method };
    return { inside: true, area: 'North American ECA', sulphurLimitFrom: '2012-08-01', method };
  }
  // Baltic Sea and North Sea (incl. English Channel east of 5°W).
  const baltic = lat >= 53.5 && lat <= 66 && lon >= 9.8 && lon <= 30.5 && !(c === 'DE' && lat < 54);
  const northSea =
    (lat >= 50.5 && lat <= 62 && lon >= -2.5 && lon <= 12.5 && !(c === 'GB' && lon < -2 && lat > 54.8)) ||
    (lat >= 48.5 && lat < 51.2 && lon >= -5 && lon <= 2.6 && (c === 'GB' || c === 'FR' || c === 'BE' || c === 'GG' || c === 'JE'));
  if (baltic) return { inside: true, area: 'Baltic Sea ECA', sulphurLimitFrom: '2015-01-01', method };
  if (northSea && c !== 'IE') return { inside: true, area: 'North Sea ECA', sulphurLimitFrom: '2015-01-01', method };
  // Mediterranean Sea SOx ECA (excludes the Sea of Marmara / Black Sea and the Red Sea).
  const medBox = lat >= 30.0 && lat <= 46 && lon >= -5.6 && lon <= 36.5;
  const atlanticSpainFrance = lon < 3 && lat > 42.5;
  const marmaraBlack = lon > 26.2 && lat > 40.0 && lon < 42;
  const redSea = lon > 32.3 && lat < 31.1;
  const atlanticMorocco = lon < -5.4 && lat < 35.8;
  if (medBox && !atlanticSpainFrance && !marmaraBlack && !redSea && !atlanticMorocco) {
    return { inside: true, area: 'Mediterranean Sea ECA (SOx)', sulphurLimitFrom: '2025-05-01', method };
  }
  // Norwegian Sea ECA (in force 2026-03-01, 0.10% S from 2027-03-01).
  if (c === 'NO' && lat > 62) return { inside: true, area: 'Norwegian Sea ECA', sulphurLimitFrom: '2027-03-01', method };
  // North-East Atlantic ECA (MEPC.407(84); in force 2027-09-01, 0.10% S from 2028-09-01).
  if (['IE', 'IS', 'FO', 'GL', 'PT', 'GB', 'FR', 'ES'].includes(c)) {
    const islands = (c === 'PT' && lon < -12) || (c === 'ES' && lat < 30);
    if (!islands) return { inside: true, area: 'North-East Atlantic ECA', sulphurLimitFrom: '2028-09-01', method };
  }
  return { inside: false, area: null, sulphurLimitFrom: null, method };
}

function statusOf(applies: Tri, upcomingFrom: string | null, today: string): RequirementStatus {
  if (applies === null) return 'unknown';
  if (!applies) return 'not_required';
  if (upcomingFrom && upcomingFrom > today) return 'upcoming';
  return 'required';
}

export interface EvaluateInput {
  vessel: VesselFacts;
  port: PortFacts;
  /** 'YYYY-MM-DD' — supplied by the caller so results are reproducible. */
  today: string;
}

export interface EvaluateOutput {
  items: RequirementItem[];
  eca: EcaVerdict;
  internationalVoyage: boolean | null;
  notes: Bilingual[];
}

export function evaluatePortEntryRequirements({ vessel, port, today }: EvaluateInput): EvaluateOutput {
  const g = vessel.grossTonnage;
  const L = vessel.lengthMeters;
  const cat = vessel.category;
  const items: RequirementItem[] = [];
  const notes: Bilingual[] = [];

  const missingFor = (needs: RequirementItem['missing']) =>
    needs.filter((k) =>
      k === 'grossTonnage' ? g == null : k === 'lengthMeters' ? L == null : k === 'category' ? cat === 'unknown' : k === 'buildYear' ? vessel.buildYear == null : k === 'flagIso2' ? !vessel.flagIso2 : port.lat == null
    );

  const add = (
    p: Omit<RequirementItem, 'status' | 'missing' | 'effectiveFrom'> & {
      applies: Tri;
      needs: RequirementItem['missing'];
      conditional?: boolean;
      effectiveFrom?: string | null;
    }
  ) => {
    const effectiveFrom = p.effectiveFrom ?? null;
    let status = statusOf(p.applies, effectiveFrom, today);
    if (p.conditional && status === 'required') status = 'conditional';
    const { applies: _a, needs, conditional: _c, ...rest } = p;
    items.push({ ...rest, status, missing: status === 'unknown' ? missingFor(needs) : [], effectiveFrom });
  };

  const passenger = catIs(cat, 'passenger');
  const cargo = isCargo(cat);
  const oilTanker = catIs(cat, 'oil_tanker');
  const solasCh1 = or(passenger, and(cargo, gte(g, 500)));
  const international = vessel.flagIso2 ? vessel.flagIso2 !== port.countryIso2 : null;
  if (international === false) {
    notes.push(
      T(
        'Bayrak ülkesi ile liman ülkesi aynı: sefer yurt içi (kabotaj) ise uluslararası sözleşme sertifikalarının yerine ulusal kurallar geçerli olabilir.',
        'Flag and port country are the same: on a domestic voyage national rules may replace the convention certificates.'
      )
    );
  }

  // ── IMO: construction, tonnage, load lines ───────────────────────────────────────────
  add({
    id: 'itc-1969', group: 'certificate', scope: 'IMO',
    title: T('Uluslararası Tonaj Belgesi (1969)', 'International Tonnage Certificate (1969)'),
    basis: 'Tonnage 1969, art. 3 & 7', sourceUrl: RULE_SOURCE_URLS.tonnage,
    applies: gte(L, 24), needs: ['lengthMeters'],
    reason: T('Uluslararası sefer yapan 24 m ve üzeri gemiler.', 'Ships of 24 m in length and over on international voyages.'),
  });
  add({
    id: 'load-line', group: 'certificate', scope: 'IMO',
    title: T('Uluslararası Yükleme Sınırı Belgesi', 'International Load Line Certificate'),
    basis: 'LL 1966 / LL PROT 1988, art. 4 & 16', sourceUrl: RULE_SOURCE_URLS.loadLines,
    applies: gte(L, 24), needs: ['lengthMeters'],
    reason: T('Uluslararası sefer yapan 24 m ve üzeri gemiler.', 'Ships of 24 m in length and over on international voyages.'),
  });

  // ── SOLAS safety certificates ───────────────────────────────────────────────────────
  add({
    id: 'pssc', group: 'certificate', scope: 'IMO',
    title: T('Yolcu Gemisi Emniyet Belgesi (Form P)', 'Passenger Ship Safety Certificate (Form P)'),
    basis: 'SOLAS I/12', sourceUrl: RULE_SOURCE_URLS.solas, applies: passenger, needs: ['category'],
    reason: T('Uluslararası sefer yapan tüm yolcu gemileri (12+ yolcu).', 'All passenger ships (more than 12 passengers) on international voyages.'),
  });
  add({
    id: 'csscc', group: 'certificate', scope: 'IMO',
    title: T('Yük Gemisi Emniyet İnşa Belgesi', 'Cargo Ship Safety Construction Certificate'),
    basis: 'SOLAS I/12', sourceUrl: RULE_SOURCE_URLS.solas, applies: and(cargo, gte(g, 500)), needs: ['category', 'grossTonnage'],
    reason: T('500 GT ve üzeri yük gemileri.', 'Cargo ships of 500 GT and over.'),
  });
  add({
    id: 'csse', group: 'certificate', scope: 'IMO',
    title: T('Yük Gemisi Emniyet Teçhizatı Belgesi (Form E)', 'Cargo Ship Safety Equipment Certificate (Form E)'),
    basis: 'SOLAS I/12', sourceUrl: RULE_SOURCE_URLS.solas, applies: and(cargo, gte(g, 500)), needs: ['category', 'grossTonnage'],
    reason: T('500 GT ve üzeri yük gemileri.', 'Cargo ships of 500 GT and over.'),
  });
  add({
    id: 'cssr', group: 'certificate', scope: 'IMO',
    title: T('Yük Gemisi Emniyet Telsiz Belgesi (Form R)', 'Cargo Ship Safety Radio Certificate (Form R)'),
    basis: 'SOLAS I/12, ch. IV', sourceUrl: RULE_SOURCE_URLS.solas, applies: and(cargo, gte(g, 300)), needs: ['category', 'grossTonnage'],
    reason: T('300 GT ve üzeri yük gemileri.', 'Cargo ships of 300 GT and over.'),
  });
  add({
    id: 'smc-doc', group: 'certificate', scope: 'IMO',
    title: T('Emniyet Yönetim Belgesi (SMC) + Şirket Uygunluk Belgesi (DOC) sureti', 'Safety Management Certificate (SMC) + copy of company Document of Compliance (DOC)'),
    basis: 'SOLAS IX/2 & IX/4; ISM Code para. 13', sourceUrl: RULE_SOURCE_URLS.ism, applies: solasCh1, needs: ['category', 'grossTonnage'],
    reason: T('Tüm yolcu gemileri ve 500 GT ve üzeri yük gemileri.', 'All passenger ships and cargo ships of 500 GT and over.'),
  });
  add({
    id: 'issc', group: 'certificate', scope: 'IMO',
    title: T('Uluslararası Gemi Güvenlik Belgesi (ISSC) + Gemi Güvenlik Planı', 'International Ship Security Certificate (ISSC) + Ship Security Plan'),
    basis: 'SOLAS XI-2/2 & XI-2/9; ISPS Code A/19', sourceUrl: RULE_SOURCE_URLS.isps, applies: solasCh1, needs: ['category', 'grossTonnage'],
    reason: T('Yolcu gemileri ve 500 GT ve üzeri yük gemileri.', 'Passenger ships and cargo ships of 500 GT and over.'),
  });
  add({
    id: 'csr', group: 'document', scope: 'IMO',
    title: T('Sürekli Özet Kaydı (CSR)', 'Continuous Synopsis Record (CSR)'),
    basis: 'SOLAS XI-1/5', sourceUrl: RULE_SOURCE_URLS.solas, applies: solasCh1, needs: ['category', 'grossTonnage'],
    reason: T('SOLAS Bölüm I kapsamındaki gemiler.', 'Ships to which SOLAS chapter I applies.'),
  });
  add({
    id: 'msmd', group: 'document', scope: 'IMO',
    title: T('Asgari Emniyetli Gemi Adamı Belgesi', 'Minimum Safe Manning Document'),
    basis: 'SOLAS V/14.2', sourceUrl: RULE_SOURCE_URLS.solas, applies: solasCh1, needs: ['category', 'grossTonnage'],
    reason: T('SOLAS Bölüm I kapsamındaki gemiler.', 'Ships to which SOLAS chapter I applies.'),
  });
  add({
    id: 'lrit', group: 'document', scope: 'IMO',
    title: T('LRIT Uygunluk Test Raporu', 'LRIT Conformance Test Report'),
    basis: 'SOLAS V/19-1', sourceUrl: RULE_SOURCE_URLS.lrit, applies: or(passenger, and(cargo, gte(g, 300))), needs: ['category', 'grossTonnage'],
    reason: T('Yolcu gemileri ve 300 GT ve üzeri yük gemileri.', 'Passenger ships and cargo ships of 300 GT and over.'),
  });
  add({
    id: 'dg-doc', group: 'certificate', scope: 'IMO',
    title: T('Tehlikeli Yük Taşıma Uygunluk Belgesi', 'Document of Compliance for the Carriage of Dangerous Goods'),
    basis: 'SOLAS II-2/19', sourceUrl: RULE_SOURCE_URLS.solas,
    applies: or(passenger, cargo), needs: ['category'], conditional: true,
    reason: T('Yalnızca ambalajlı veya katı dökme tehlikeli yük taşınıyorsa.', 'Only if dangerous goods in packaged form or solid bulk are carried.'),
  });

  // ── Cargo-type certificates ─────────────────────────────────────────────────────────
  add({
    id: 'ibc-cof', group: 'certificate', scope: 'IMO',
    title: T('Tehlikeli Kimyasalları Dökme Taşıma Uygunluk Belgesi (IBC) + NLS', 'International Certificate of Fitness (IBC Code) + NLS Certificate'),
    basis: 'IBC Code 1.5; MARPOL Annex II reg. 9', sourceUrl: RULE_SOURCE_URLS.ibc, applies: catIs(cat, 'chemical_tanker'), needs: ['category'],
    reason: T('Kimyasal tankerler.', 'Chemical tankers.'),
  });
  add({
    id: 'igc-cof', group: 'certificate', scope: 'IMO',
    title: T('Sıvılaştırılmış Gaz Dökme Taşıma Uygunluk Belgesi (IGC)', 'International Certificate of Fitness for Liquefied Gases (IGC Code)'),
    basis: 'IGC Code 1.4; SOLAS VII', sourceUrl: RULE_SOURCE_URLS.igc, applies: catIs(cat, 'gas_carrier'), needs: ['category'],
    reason: T('Gaz taşıyıcıları.', 'Gas carriers.'),
  });

  // ── MARPOL ─────────────────────────────────────────────────────────────────────────
  add({
    id: 'iopp', group: 'certificate', scope: 'IMO',
    title: T('Uluslararası Petrol Kirliliğini Önleme Belgesi (IOPP) + Petrol Kayıt Defteri + SOPEP', 'IOPP Certificate + Oil Record Book + SOPEP'),
    basis: 'MARPOL Annex I reg. 7, 17, 36, 37', sourceUrl: RULE_SOURCE_URLS.marpol,
    applies: or(and(oilTanker, gte(g, 150)), gte(g, 400)), needs: ['category', 'grossTonnage'],
    reason: T('150 GT ve üzeri petrol tankerleri; diğer gemilerde 400 GT ve üzeri.', 'Oil tankers of 150 GT and over; other ships of 400 GT and over.'),
  });
  add({
    id: 'ispp', group: 'certificate', scope: 'IMO',
    title: T('Uluslararası Pis Su Kirliliğini Önleme Belgesi (ISPP)', 'International Sewage Pollution Prevention Certificate (ISPP)'),
    basis: 'MARPOL Annex IV reg. 2 & 5', sourceUrl: RULE_SOURCE_URLS.marpol,
    applies: gte(g, 400) === true ? true : null, needs: ['grossTonnage'],
    reason: T('400 GT ve üzeri gemiler; daha küçükse 15 kişiden fazla taşıma belgesi olan gemiler.', 'Ships of 400 GT and over, or smaller ships certified to carry more than 15 persons.'),
  });
  add({
    id: 'garbage', group: 'document', scope: 'IMO',
    title: T('Çöp Yönetim Planı + Çöp Kayıt Defteri', 'Garbage Management Plan + Garbage Record Book'),
    basis: 'MARPOL Annex V reg. 10', sourceUrl: RULE_SOURCE_URLS.marpol,
    applies: gte(g, 100) === true ? true : null, needs: ['grossTonnage'],
    reason: T('Plan: 100 GT ve üzeri veya 15+ kişi; kayıt defteri: 400 GT ve üzeri veya 15+ kişi.', 'Plan: 100 GT and over or 15+ persons; record book: 400 GT and over or 15+ persons.'),
  });
  add({
    id: 'iapp-iee', group: 'certificate', scope: 'IMO',
    title: T('IAPP + Enerji Verimliliği (IEE) Belgeleri + SEEMP', 'IAPP Certificate + International Energy Efficiency (IEE) Certificate + SEEMP'),
    basis: 'MARPOL Annex VI reg. 6 & 26', sourceUrl: RULE_SOURCE_URLS.annexVI, applies: gte(g, 400), needs: ['grossTonnage'],
    reason: T('400 GT ve üzeri gemiler.', 'Ships of 400 GT and over.'),
  });
  add({
    id: 'dcs-cii', group: 'document', scope: 'IMO',
    title: T('IMO DCS Uygunluk Beyanı + CII derecesi (SEEMP Kısım III)', 'IMO DCS Statement of Compliance + CII rating (SEEMP Part III)'),
    basis: 'MARPOL Annex VI reg. 27 & 28', sourceUrl: RULE_SOURCE_URLS.dcs, applies: gte(g, 5000), needs: ['grossTonnage'],
    reason: T('5.000 GT ve üzeri gemiler.', 'Ships of 5,000 GT and over.'),
  });
  add({
    id: 'bdn', group: 'document', scope: 'IMO',
    title: T('Yakıt Teslim Notları (BDN) + MARPOL numunesi', 'Bunker Delivery Notes (BDN) + MARPOL sample'),
    basis: 'MARPOL Annex VI reg. 18', sourceUrl: RULE_SOURCE_URLS.annexVI, applies: gte(g, 400), needs: ['grossTonnage'],
    reason: T('400 GT ve üzeri gemilere yapılan her yakıt ikmali.', 'Every bunkering of ships of 400 GT and over.'),
  });

  // ── Anti-fouling, ballast water ────────────────────────────────────────────────────
  add({
    id: 'afs', group: 'certificate', scope: 'IMO',
    title: T('Uluslararası Zehirli Boya Sistemi (AFS) Belgesi', 'International Anti-fouling System (AFS) Certificate'),
    basis: 'AFS 2001, annex 4 reg. 2', sourceUrl: RULE_SOURCE_URLS.afs, applies: gte(g, 400), needs: ['grossTonnage'],
    reason: T('Uluslararası sefer yapan 400 GT ve üzeri gemiler (24 m+ ve 400 GT altı: AFS Beyanı).', 'Ships of 400 GT and over on international voyages (24 m+ under 400 GT: AFS Declaration).'),
  });
  add({
    id: 'bwm', group: 'certificate', scope: 'IMO',
    title: T('Balast Suyu Yönetimi Belgesi + Plan + Kayıt Defteri', 'Ballast Water Management Certificate + Plan + Record Book'),
    basis: 'BWM 2004, reg. B-1, B-2, E-2', sourceUrl: RULE_SOURCE_URLS.bwm, applies: gte(g, 400), needs: ['grossTonnage'],
    reason: T('400 GT ve üzeri gemiler (plan ve kayıt defteri balast taşıyan tüm gemiler).', 'Ships of 400 GT and over (plan and record book: every ship carrying ballast).'),
  });

  // ── Liability insurance certificates ───────────────────────────────────────────────
  add({
    id: 'bunkers-clc', group: 'insurance', scope: 'IMO',
    title: T('Yakıt Kirliliği Sorumluluk Sigorta Belgesi (Bunker)', 'Bunker Oil Pollution Liability Certificate'),
    basis: 'Bunkers 2001, art. 7', sourceUrl: RULE_SOURCE_URLS.bunkers, applies: gt(g, 1000), needs: ['grossTonnage'],
    reason: T('1.000 GT üzeri gemiler.', 'Ships over 1,000 GT.'),
  });
  add({
    id: 'wreck', group: 'insurance', scope: 'IMO',
    title: T('Batık Kaldırma Sorumluluk Sigorta Belgesi (Nairobi)', 'Wreck Removal Liability Certificate (Nairobi WRC)'),
    basis: 'Nairobi WRC 2007, art. 12', sourceUrl: RULE_SOURCE_URLS.wreck, applies: gte(g, 300), needs: ['grossTonnage'],
    reason: T('300 GT ve üzeri gemiler.', 'Ships of 300 GT and over.'),
  });
  add({
    id: 'clc', group: 'insurance', scope: 'IMO',
    title: T('Petrol Kirliliği Hukuki Sorumluluk Belgesi (CLC 1992)', 'Civil Liability for Oil Pollution Certificate (CLC 1992)'),
    basis: 'CLC 1992, art. VII', sourceUrl: RULE_SOURCE_URLS.clc, applies: oilTanker, needs: ['category'], conditional: true,
    reason: T('Yük olarak 2.000 tondan fazla dökme petrol taşıyorsa.', 'If carrying more than 2,000 t of oil in bulk as cargo.'),
  });
  add({
    id: 'athens', group: 'insurance', scope: 'IMO',
    title: T('Yolcu Sorumluluk Sigorta Belgesi (Atina 2002)', 'Passenger Liability Insurance Certificate (Athens 2002)'),
    basis: 'PAL 2002, art. 4bis', sourceUrl: RULE_SOURCE_URLS.athens, applies: passenger, needs: ['category'],
    reason: T('12\'den fazla yolcu taşıma lisanslı gemiler.', 'Ships licensed to carry more than 12 passengers.'),
  });

  // ── Crew ───────────────────────────────────────────────────────────────────────────
  add({
    id: 'stcw', group: 'crew', scope: 'IMO',
    title: T('STCW yeterlik/yetkinlik belgeleri + bayrak onayları + dinlenme saati kayıtları', 'STCW certificates of competency/proficiency + flag endorsements + hours-of-rest records'),
    basis: 'STCW 1978 reg. I/2, I/10; STCW Code A-VIII/1', sourceUrl: RULE_SOURCE_URLS.stcw, applies: true, needs: [],
    reason: T('Gemideki tüm zabitan ve tayfa.', 'All officers and ratings on board.'),
  });
  add({
    id: 'mlc', group: 'crew', scope: 'ILO',
    title: T('Denizcilik Çalışma Belgesi (MLC) + DMLC Kısım I/II', 'Maritime Labour Certificate (MLC) + DMLC Parts I/II'),
    basis: 'MLC 2006, reg. 5.1.3', sourceUrl: RULE_SOURCE_URLS.mlc, applies: gte(g, 500), needs: ['grossTonnage'],
    reason: T('Uluslararası sefer yapan 500 GT ve üzeri gemiler.', 'Ships of 500 GT and over on international voyages.'),
  });

  // ── Port clearance & health (every international call) ─────────────────────────────
  add({
    id: 'fal-forms', group: 'notification', scope: 'IMO',
    title: T('FAL formları 1–7 (Genel Bildirim, yük, kumanya, mürettebat, yolcu, tehlikeli yük) — Denizcilik Tek Pencere', 'FAL Forms 1–7 via the Maritime Single Window'),
    basis: 'FAL Convention, Std 1.1 & 2.1 (single window mandatory from 2024-01-01)', sourceUrl: RULE_SOURCE_URLS.fal, applies: true, needs: [],
    reason: T('Uluslararası her liman girişinde.', 'Every international port call.'),
  });
  add({
    id: 'isps-pai', group: 'notification', scope: 'IMO',
    title: T('ISPS varış öncesi güvenlik bildirimi (son 10 liman, güvenlik seviyesi)', 'ISPS pre-arrival security information (last 10 ports, security level)'),
    basis: 'SOLAS XI-2/9.2', sourceUrl: RULE_SOURCE_URLS.isps, applies: solasCh1, needs: ['category', 'grossTonnage'],
    reason: T('ISPS kapsamındaki gemiler, varıştan önce.', 'Ships under ISPS, before arrival.'),
  });
  add({
    id: 'ihr', group: 'document', scope: 'WHO',
    title: T('Gemi Sağlık Kontrol (Muafiyet) Belgesi + Denizcilik Sağlık Bildirimi', 'Ship Sanitation Control (Exemption) Certificate + Maritime Declaration of Health'),
    basis: 'IHR 2005, art. 37 & 39, Annex 3 & 8', sourceUrl: RULE_SOURCE_URLS.ihr, applies: true, needs: [],
    reason: T('Uluslararası sefer yapan tüm gemiler (belge 6 ay geçerli).', 'All ships on international voyages (certificate valid 6 months).'),
  });
  if (port.lat != null && Math.abs(port.lat) >= 60) {
    add({
      id: 'polar', group: 'certificate', scope: 'IMO',
      title: T('Kutup Gemisi Belgesi (Polar Code)', 'Polar Ship Certificate (Polar Code)'),
      basis: 'SOLAS XIV; Polar Code part I-A', sourceUrl: RULE_SOURCE_URLS.solas, applies: solasCh1, needs: ['category', 'grossTonnage'], conditional: true,
      reason: T('Rota Arktik/Antarktik sularından geçiyorsa.', 'If the route enters Arctic or Antarctic waters.'),
    });
  }

  // ── Emission Control Area ──────────────────────────────────────────────────────────
  const eca = ecaForPort(port);
  if (eca.inside !== false) {
    add({
      id: 'eca-sulphur', group: 'operational', scope: 'IMO',
      title: T(
        `ECA: %0,10 kükürtlü yakıt + yakıt değişim prosedürü ve kaydı${eca.area ? ` (${eca.area})` : ''}`,
        `ECA: 0.10% sulphur fuel + fuel changeover procedure and log${eca.area ? ` (${eca.area})` : ''}`
      ),
      basis: 'MARPOL Annex VI reg. 14.4 & 14.6', sourceUrl: RULE_SOURCE_URLS.eca,
      applies: eca.inside, needs: ['coordinates'], effectiveFrom: eca.sulphurLimitFrom,
      reason: eca.inside
        ? T('Liman bir Emisyon Kontrol Alanı içinde (eşdeğer scrubber kabul edilir).', 'Port lies inside an Emission Control Area (equivalent scrubbers accepted).')
        : T('Liman ECA sınırına yakın; resmi koordinatlarla kontrol edin.', 'Port is near an ECA boundary; check the official coordinates.'),
    });
  }

  // ── European Union ─────────────────────────────────────────────────────────────────
  const c = port.countryIso2;
  if (EU27.has(c)) {
    const nonEuFlag = vessel.flagIso2 ? !EU27.has(vessel.flagIso2) : null;
    add({
      id: 'eu-vts-24h', group: 'notification', scope: 'REGIONAL',
      title: T('AB varış bildirimi (en az 24 saat önce, SafeSeaNet/Ulusal Tek Pencere)', 'EU pre-arrival notification (24 h ahead, SafeSeaNet / National Single Window)'),
      basis: 'Directive 2002/59/EC art. 4; Regulation (EU) 2019/1239', sourceUrl: RULE_SOURCE_URLS.euVts, applies: gte(g, 300), needs: ['grossTonnage'],
      reason: T('300 GT ve üzeri gemiler.', 'Ships of 300 GT and over.'),
    });
    const age = vessel.buildYear != null ? Number(today.slice(0, 4)) - vessel.buildYear : null;
    add({
      id: 'eu-psc-72h', group: 'notification', scope: 'REGIONAL',
      title: T('AB liman devleti kontrolü 72 saat önceden bildirim (genişletilmiş denetime tabi gemiler)', 'EU PSC 72-hour advance notification (ships eligible for expanded inspection)'),
      basis: 'Directive 2009/16/EC art. 9 & Annex III', sourceUrl: RULE_SOURCE_URLS.euPsc,
      applies: or(catIs(cat, 'passenger', 'oil_tanker', 'chemical_tanker', 'gas_carrier', 'tanker'), and(catIs(cat, 'bulk_carrier'), age == null ? null : age > 12)),
      needs: ['category', 'buildYear'],
      reason: T('Yolcu gemileri, petrol/gaz/kimyasal tankerleri ve 12 yaşından büyük dökme yük gemileri (ayrıca yüksek riskli gemiler).', 'Passenger ships, oil/gas/chemical tankers and bulk carriers older than 12 years (and high-risk ships).'),
    });
    add({
      id: 'eu-waste', group: 'notification', scope: 'REGIONAL',
      title: T('Atık teslim ön bildirimi + atık teslim makbuzu', 'Advance waste notification + waste delivery receipt'),
      basis: 'Directive (EU) 2019/883 art. 6 & 7', sourceUrl: RULE_SOURCE_URLS.euWaste, applies: true, needs: [],
      reason: T('Balıkçı ve 12 yolcuya kadar gezi tekneleri dışındaki tüm gemiler.', 'All ships except fishing vessels and recreational craft for up to 12 passengers.'),
    });
    add({
      id: 'eu-berth-sulphur', group: 'operational', scope: 'REGIONAL',
      title: T('AB rıhtımda %0,10 kükürt sınırı (2 saatten uzun yanaşmada)', 'EU at-berth 0.10% sulphur limit (berth stays over 2 hours)'),
      basis: 'Directive (EU) 2016/802 art. 7', sourceUrl: RULE_SOURCE_URLS.euSulphur, applies: true, needs: [],
      reason: T('AB limanında rıhtımda/demirde 2 saatten uzun kalan tüm gemiler.', 'All ships at berth in EU ports for more than 2 hours.'),
    });
    add({
      id: 'eu-mrv', group: 'document', scope: 'REGIONAL',
      title: T('AB MRV izleme planı + Uygunluk Belgesi (DoC)', 'EU MRV monitoring plan + Document of Compliance'),
      basis: 'Regulation (EU) 2015/757 as amended by (EU) 2023/957', sourceUrl: RULE_SOURCE_URLS.euMrv,
      applies: or(gte(g, 5000), and(catIs(cat, 'general_cargo', 'offshore'), gte(g, 400))), needs: ['grossTonnage', 'category'],
      reason: T('5.000 GT ve üzeri gemiler; 2025\'ten itibaren 400–5.000 GT genel yük ve offshore gemileri (raporlama).', 'Ships of 5,000 GT and over; from 2025 also general cargo and offshore ships of 400–5,000 GT (reporting).'),
    });
    add({
      id: 'eu-ets', group: 'document', scope: 'REGIONAL',
      title: T('AB ETS emisyon izni teslimi (şirket hesabı)', 'EU ETS allowance surrender (company account)'),
      basis: 'Directive 2003/87/EC as amended by (EU) 2023/959', sourceUrl: RULE_SOURCE_URLS.euEts,
      applies: and(gte(g, 5000), catIs(cat, 'passenger', 'oil_tanker', 'chemical_tanker', 'gas_carrier', 'tanker', 'bulk_carrier', 'container', 'general_cargo', 'ro_ro_cargo', 'other_cargo')),
      needs: ['grossTonnage', 'category'],
      reason: T('5.000 GT ve üzeri yük/yolcu gemileri: AB içi seferlerde %100, AB dışı seferlerde %50 emisyon.', 'Cargo and passenger ships of 5,000 GT and over: 100% of intra-EU and 50% of extra-EU voyage emissions.'),
    });
    if (cat === 'offshore') {
      add({
        id: 'eu-ets-offshore', group: 'document', scope: 'REGIONAL',
        title: T('AB ETS — offshore gemileri', 'EU ETS — offshore ships'),
        basis: 'Directive 2003/87/EC art. 3ga', sourceUrl: RULE_SOURCE_URLS.euEts, applies: gte(g, 5000), needs: ['grossTonnage'], effectiveFrom: '2027-01-01',
        reason: T('5.000 GT ve üzeri offshore gemileri 2027\'den itibaren.', 'Offshore ships of 5,000 GT and over from 2027.'),
      });
    }
    add({
      id: 'fueleu', group: 'document', scope: 'REGIONAL',
      title: T('FuelEU Maritime izleme planı + FuelEU Uygunluk Belgesi', 'FuelEU Maritime monitoring plan + FuelEU Document of Compliance'),
      basis: 'Regulation (EU) 2023/1805', sourceUrl: RULE_SOURCE_URLS.fuelEu, applies: gte(g, 5000), needs: ['grossTonnage'], effectiveFrom: '2025-01-01',
      reason: T('5.000 GT ve üzeri gemiler (2025\'ten itibaren).', 'Ships of 5,000 GT and over (from 2025).'),
    });
    add({
      id: 'fueleu-ops', group: 'operational', scope: 'REGIONAL',
      title: T('Rıhtımda kara elektriği (OPS) kullanımı', 'Onshore power supply (OPS) at berth'),
      basis: 'Regulation (EU) 2023/1805 art. 6', sourceUrl: RULE_SOURCE_URLS.fuelEu,
      applies: and(gte(g, 5000), catIs(cat, 'container', 'passenger')), needs: ['grossTonnage', 'category'], effectiveFrom: '2030-01-01',
      reason: T('5.000 GT ve üzeri konteyner ve yolcu gemileri, TEN-T limanlarında 2 saatten uzun yanaşmada.', 'Container and passenger ships of 5,000 GT and over at TEN-T ports, berth stays over 2 hours.'),
    });
    add({
      id: 'eu-ihm', group: 'certificate', scope: 'REGIONAL',
      title: nonEuFlag === false
        ? T('Tehlikeli Maddeler Envanteri (IHM) Belgesi', 'Inventory of Hazardous Materials (IHM) Certificate')
        : T('Tehlikeli Maddeler Envanteri (IHM) Uygunluk Beyanı', 'Inventory of Hazardous Materials (IHM) Statement of Compliance'),
      basis: 'Regulation (EU) 1257/2013 art. 5 & 12', sourceUrl: RULE_SOURCE_URLS.euSrr, applies: gte(g, 500), needs: ['grossTonnage'],
      reason: T('AB limanına uğrayan 500 GT ve üzeri gemiler.', 'Ships of 500 GT and over calling at EU ports.'),
    });
  } else if (c === 'NO' || c === 'IS' || c === 'LI') {
    notes.push(
      T(
        'AEA ülkesi: AB ETS/MRV/FuelEU kurallarının AEA anlaşmasıyla uygulanma durumunu ulusal otoriteden doğrulayın.',
        'EEA country: confirm with the national authority how EU ETS/MRV/FuelEU apply under the EEA Agreement.'
      )
    );
  }

  // ── United States ──────────────────────────────────────────────────────────────────
  if (c === 'US' || c === 'PR' || c === 'VI' || c === 'GU') {
    add({
      id: 'us-noa', group: 'notification', scope: 'NATIONAL',
      title: T('USCG 96 saat önceden Varış Bildirimi (eNOAD)', 'USCG 96-hour Notice of Arrival (eNOAD)'),
      basis: '33 CFR 160 subpart C', sourceUrl: RULE_SOURCE_URLS.usNoa, applies: true, needs: [],
      reason: T('Yabancı limandan ABD limanına gelen gemiler.', 'Vessels arriving at a US port from a foreign port.'),
    });
    add({
      id: 'us-cofr', group: 'insurance', scope: 'NATIONAL',
      title: T('Mali Sorumluluk Belgesi (COFR)', 'Certificate of Financial Responsibility (COFR)'),
      basis: '33 CFR 138', sourceUrl: RULE_SOURCE_URLS.usCofr, applies: or(gt(g, 300), catIs(cat, 'oil_tanker', 'chemical_tanker', 'gas_carrier', 'tanker')), needs: ['grossTonnage', 'category'],
      reason: T('300 GT üzeri gemiler ve tüm tank gemileri.', 'Vessels over 300 GT and all tank vessels.'),
    });
    add({
      id: 'us-vrp', group: 'document', scope: 'NATIONAL',
      title: T('Gemi Müdahale Planı (VRP)', 'Vessel Response Plan (VRP)'),
      basis: '33 CFR 155', sourceUrl: RULE_SOURCE_URLS.usVrp,
      applies: or(catIs(cat, 'oil_tanker', 'chemical_tanker', 'gas_carrier', 'tanker'), gte(g, 400)), needs: ['grossTonnage', 'category'],
      reason: T('Tank gemileri ve 400 GT ve üzeri tank dışı gemiler.', 'Tank vessels and non-tank vessels of 400 GT and over.'),
    });
    add({
      id: 'us-ballast', group: 'notification', scope: 'NATIONAL',
      title: T('ABD balast suyu raporu (NBIC) + balast yönetimi', 'US ballast water report (NBIC) + ballast management'),
      basis: '33 CFR 151 subpart D', sourceUrl: RULE_SOURCE_URLS.usBallast, applies: true, needs: [], conditional: true,
      reason: T('Balast tankı olan ve ABD sularına giren gemiler.', 'Vessels with ballast tanks entering US waters.'),
    });
  }

  // ── Türkiye: Turkish Straits ───────────────────────────────────────────────────────
  if (c === 'TR' && port.lat != null && port.lon != null) {
    const straits = (port.lat > 40.0 && port.lat < 41.4 && port.lon > 26.1 && port.lon < 29.4);
    if (straits) {
      add({
        id: 'tr-straits', group: 'notification', scope: 'NATIONAL',
        title: T('Türk Boğazları Seyir Planı (SP-1/SP-2) — VTS', 'Turkish Straits Sailing Plan (SP-1/SP-2) — VTS'),
        basis: 'Türk Boğazları Deniz Trafik Düzeni Tüzüğü (1998)', sourceUrl: RULE_SOURCE_URLS.trStraits, applies: true, needs: [], conditional: true,
        reason: T('Liman İstanbul/Çanakkale Boğazı veya Marmara\'da; gemi Boğazlardan geçiyorsa.', 'Port is in the Turkish Straits / Marmara area; applies when the ship transits the Straits.'),
      });
    }
  }

  return { items, eca, internationalVoyage: international, notes };
}
