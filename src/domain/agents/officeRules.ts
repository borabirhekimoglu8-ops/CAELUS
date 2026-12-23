/**
 * Which business listings are shipping offices, and what their own name says they do.
 *
 * The listings come from Overture Maps places (docs/data-sources.md), whose categories do not know
 * "ship agency": a small agency in Mersin is filed under party planning. So the name decides, in the
 * words agencies use around the world, and the category only removes what is clearly something else.
 * Nothing here says that a firm is licensed or working today; the page shows the date of each listing.
 */

/** `agent`: the name says ship agency. `maritime`: a shipping company. `supply`: ship chandler, stevedore. */
export type OfficeRole = 'agent' | 'maritime' | 'supply';

export interface OfficeListing {
  readonly id: string;
  readonly name: string;
  readonly kind: string | null;
  readonly lat: number;
  readonly lon: number;
  readonly web: string | null;
  readonly tel: string | null;
  readonly street: string | null;
  readonly town: string | null;
  readonly country: string | null;
  readonly confidence: number;
  readonly dataset: string | null;
  /** Day the source last confirmed the listing. */
  readonly seen: string | null;
}

/** One office as shipped to the browser. */
export interface Office {
  readonly id: string;
  readonly name: string;
  readonly role: OfficeRole;
  readonly lat: number;
  readonly lon: number;
  readonly web?: string;
  readonly tel?: string;
  readonly address?: string;
  /** ISO 3166 code from the listing's address. */
  readonly country?: string;
  readonly seen?: string;
  /** Overture gives the listing less than an even chance of being a real, open place. */
  readonly unsure?: true;
}

/** Lower case, no accents, Turkish dotless i folded, so one pattern fits every spelling. */
export const foldFirm = (name: string): string =>
  name.replace(/[İIı]/g, 'i').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/đ/g, 'd').replace(/ł/g, 'l').replace(/ø/g, 'o').replace(/æ/g, 'ae').replace(/\s+/g, ' ').trim();

const any = (...parts: string[]) => new RegExp(parts.join('|'), 'u');

const AGENT = any(
  'gemi acent', 'deniz acent', 'denizcilik acent',
  "\\bship(ping)?s?'?s? ?agen(t|c)", '\\b(port|vessel|liner|maritime|marine|husbandry) agen(t|c)', '\\bport services? agen(t|c)', 'agency? maritime',
  'agencias? (maritima|naviera|de navegacao|de naves|de vapores|portuaria)', 'agenciamentos? (e servicos )?(maritim|portuari)', '\\bconsignatari[oa]s?( de (buques|naves)| maritim)', '\\bconsignataria\\b',
  'agenzi[ae] marittim', 'raccomandatari', 'agences? maritime', 'consignataire', 'consignation maritime',
  'schiffsmakler', 'schiffsagentur', 'cargadoor', 'scheepsagent', 'skipsagentur', 'skipsmegler', 'skeppsmaklar', 'skibsmaegl', 'laivanselv', 'laivameklari',
  'agencja (morska|zeglugowa)', 'makler\\w* okretow', 'maklerstwo okretowe', 'pomorska agencija', 'agentie (maritima|navala)',
  'ναυτικ\\p{L}* πρακτορ', 'πρακτορει\\p{L}* πλοι', 'морск\\p{L}* агент', 'морск\\p{L}* агенс', 'морськ\\p{L}* агент', 'судов\\p{L}* агент',
  '船舶代理', '船代', '船務代理', '船务代理', '外輪代理', '外轮代理', '海運代理', '海运代理', '선박대리', '해운대리',
  '(توكيل|وكال)\\p{L}* (ال)?(ملاح|بحر)', 'keagenan kapal', 'dai ly (tau|hang hai)', 'סוכנות אוני'
);

const SUPPLY = any('\\bship ?(suppl|chandl|stores)', 'marine suppl(y|ier)', 'stevedor', '\\bestiba(dor|\\b)', 'gemi (kumanya|malzeme|tedarik)', 'pemasok kapal', 'provveditori', 'schiffsausrust', 'scheepsbenodigd');

const MARITIME = any(
  '\\bshipping\\b', 'denizcilik', 'gemicilik', 'gemi isletme', '\\bnavier[oa]s?\\b', '\\bnavegacao\\b', '\\bnavegacion\\b', '\\bnavigation (co|company|ltd|sa|limited)\\b', '\\bnavigazione\\b',
  'scheepvaart', 'reederei', '\\brederij?\\b', 'schiff?fahrt', 'ship ?brok', '\\bchartering\\b', 'ship ?management',
  '\\bmaritime (service|transport|co\\b|compan|group|logist|ltd|limited|sa\\b)', '\\bservicios maritimos\\b', '\\bservicos maritimos\\b', '\\btransportes? maritim', '\\bmarittima\\b', 'pelayaran',
  '海运', '海運', '船务', '船務', '해운', 'ναυτιλιακ', 'naftiliak', 'судоход', '(ال|لل)ملاح', 'van tai bien', '\\bhang hai\\b(?! san)', 'zegluga'
);

/** Parcel counters, schools, museums, state offices and the like that share a word with shipping. */
const OTHER = any(
  '\\b(ups|fedex|usps|dhl|vinted|mail ?box(es)?|mailbox|amazon|u-haul)\\b', 'authorized shipping', 'alliance shipping', 'shipping (center|centre|outlet|provider|point|container|supplies|station|store)', '(pack|print|mail|copy|postal|parcel|gift)\\w* ?(&|and|n|\\+|\\/)? ?ship', 'ship(ping)? (&|and|n|\\+) (pack|print|mail|copy|more)',
  '\\b(car|auto|vehicle|boat|horse|pet) shipping', 'free shipping', '\\b(lisesi|okulu|yuksekokulu|fakultesi|fakulte|kursu|universite|university|academy|akademi|school|college|museum|muze|institute|church|restaurant|cafe|coffee|bakery|hotel|bar|verein|aeropuertos?)\\b', 'nha hang', 'schiffahrtsamt', 'schifffahrtsamt', 'schifffahrtsmuseum', 'ministry|ministerio|mudurlu', 'embassy|πρεσβεια', 'yachting|yacht charter|\\btekne turu\\b'
);

/** Categories that are never a shipping office unless the name says "ship agency" outright. */
const OTHER_KIND = /restaurant|cafe|coffee|bar$|school|college|university|education|campus|worship|museum|sport|gym|fitness|automotive|auto_|motorcycle|post_office|courier|vehicle_shipping|shipping_or_delivery|boat_(tour|rental|dealer|parts|storage|service)|boating|marina|beach|hotel|lodging|resort|food|grocer|clothing|jewel|beauty|salon|health|medical|dentist|funeral|pet_|government|embassy|police|military|moving|mover|storage|landmark|historic|park$|pawn|liquor|hardware|furniture|real_estate_agent|apartment|passport|tour_operator|social_or_community/;

/** Where "shipping" in a shop name usually means parcels: there the category has to agree. */
const PARCEL_COUNTRIES = new Set(['US', 'CA', 'PR', 'JM', 'CR', 'DO', 'GT', 'HN', 'SV', 'NI', 'PA', 'TT', 'BS', 'GY']);
const FREIGHT_KIND = /freight|corporate|professional_service|b2b|transport/;
const PLAIN_SHIPPING = /\bshipping\b/;

export function officeRole(listing: Pick<OfficeListing, 'name' | 'kind' | 'country'>): OfficeRole | null {
  const name = foldFirm(listing.name);
  const kind = listing.kind ?? '';
  if (OTHER.test(name)) return null;
  if (AGENT.test(name)) return 'agent';
  // In North America "marine supply" is a boat shop.
  if (SUPPLY.test(name) && !kind.startsWith('boat')) return /marine suppl/.test(name) && PARCEL_COUNTRIES.has(listing.country ?? '') ? null : 'supply';
  if (OTHER_KIND.test(kind)) return null;
  if (!MARITIME.test(name)) return null;
  if (PLAIN_SHIPPING.test(name) && PARCEL_COUNTRIES.has(listing.country ?? '') && !FREIGHT_KIND.test(kind)) return null;
  return 'maritime';
}

/** Words that differ between two listings of the same firm. */
const LEGAL = /\b(a ?s|as|anonim|sirketi|sti|ltd|limited|tic(aret)?|san(ayi)?|ve|and|co|company|corp|inc|llc|gmbh|kg|bv|b v|nv|n v|sa|s a|srl|s r l|spa|s p a|sl|slu|ltda|lda|oy|ab|aps|pte|pty|plc|jsc|ooo|ae|epe|me|eireli|epp)\b/g;

/** The same firm under its different spellings gets the same key. */
export const firmKey = (name: string): string => {
  const plain = foldFirm(name).replace(/[^\p{L}\p{N}]+/gu, ' ').replace(/\s+/g, ' ').trim();
  return plain.replace(LEGAL, ' ').replace(/\s+/g, ' ').trim() || plain;
};

export const OFFICE_CELL_DEG = 5;

/** The file that holds a position: south-west corner of its 5-degree square. */
export const officeCell = (lat: number, lon: number): string => {
  const down = (v: number) => Math.floor(v / OFFICE_CELL_DEG) * OFFICE_CELL_DEG;
  return `${down(lat)}_${down(lon)}`;
};

/** Every file that can hold an office within `km` of a point. */
export function officeCellsAround(lat: number, lon: number, km: number): string[] {
  const dLat = km / 111;
  const dLon = dLat / Math.max(0.05, Math.cos((lat * Math.PI) / 180));
  const wrap = (v: number) => (v < -180 ? v + 360 : v >= 180 ? v - 360 : v);
  const cells = new Set<string>();
  for (const la of [lat - dLat, lat + dLat]) for (const lo of [lon - dLon, lon + dLon]) cells.add(officeCell(la, wrap(lo)));
  return [...cells];
}
