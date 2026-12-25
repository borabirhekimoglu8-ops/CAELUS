/**
 * CAELUS K7 Phase 8.3 — Model-Free Deterministic Resolver & Question-Shape Layout Cache.
 *
 * - Normalizes maritime operator questions into canonical subject-abstracted shapes (`<PORT>`, `<IMO>`,
 *   `<STRAIT>`, `<NUM>`), hashes the shape with SHA-256, and caches the validated `SelfDrawingLayoutSpec`.
 * - Because `SelfDrawingLayoutSpec` holds ZERO numbers and ZERO concrete port/ship literals (only
 *   `{ $ref: "tool.field" }` pointers), two questions of the same shape (e.g. Rotterdam weather vs
 *   Piraeus weather) hit the exact same cached layout spec while binding fresh live tool data.
 * - Optional `modelPlanner` hook allows plugging a model for novel questions while enforcing the
 *   exact same closed Phase 8.1 Zod schema and Phase 8.2 fail-closed reference binder.
 * - Zero live AI calls are ever made in unit tests or CI.
 */
import { sha256HexSync } from '../../core/provenance';
import type { CaelusLocale } from '../../i18n';
import {
  bindSelfDrawingLayout,
  type SelfDrawingBindOutcome,
  type ToolResultBag,
} from './binder';
import {
  SELF_DRAWING_SCHEMA_VERSION,
  parseSelfDrawingLayoutSpec,
  type SelfDrawingLayoutSpec,
  type SelfDrawingParseOutcome,
  type SelfDrawingScreenKind,
} from './schema';

export interface ExtractedMaritimeSubjects {
  readonly portUnlocodes: readonly string[];
  readonly imo: string | null;
  readonly straitId: string | null;
  readonly fuelTonnes: number | null;
  readonly fuelKind: 'MDO_MGO' | 'HFO' | 'LFO' | 'LNG' | null;
  readonly distanceNm: number | null;
  readonly capacityTonnes: number | null;
  readonly draftMeters: number | null;
  readonly speedKnots: number | null;
  readonly shipCategoryHint:
    | 'bulk_carrier'
    | 'tanker'
    | 'container'
    | 'general_cargo'
    | 'ro_ro_passenger'
    | 'cruise_passenger'
    | null;
  readonly asksUnmeasuredRetailTicketPrice: boolean;
}

export type SelfDrawingRequiredToolId =
  | 'port_lookup'
  | 'port_entry_check'
  | 'marine_weather'
  | 'voyage_eta'
  | 'port_cost_benchmark'
  | 'fuel_emissions_calc'
  | 'port_agents'
  | 'strait_watch'
  | 'vessel_lookup'
  | 'route_safety_ukc'
  | 'corridor_compare';

const PORT_LEXICON: ReadonlyArray<{ readonly unlocode: string; readonly aliases: readonly string[] }> = [
  { unlocode: 'NLRTM', aliases: ['rotterdam', 'europoort', 'nlrtm'] },
  { unlocode: 'SGSIN', aliases: ['singapur', 'singapore', 'sgsin'] },
  { unlocode: 'USHOU', aliases: ['houston', 'ushou'] },
  { unlocode: 'GRPIR', aliases: ['pire', 'piraeus', 'grpir', 'πειραιας', 'πειραιάς'] },
  { unlocode: 'TRMER', aliases: ['mersin', 'trmer'] },
  { unlocode: 'BRSSZ', aliases: ['santos', 'brssz'] },
  { unlocode: 'DEHAM', aliases: ['hamburg', 'deham'] },
  { unlocode: 'CNSHA', aliases: ['sanghay', 'shanghai', 'cnsha'] },
  { unlocode: 'AEJEA', aliases: ['jebel ali', 'cebel ali', 'dubai', 'aejea'] },
  { unlocode: 'EGPSD', aliases: ['port said', 'egpsd'] },
  { unlocode: 'PAONX', aliases: ['colon', 'colón', 'paonx'] },
  { unlocode: 'JPYOK', aliases: ['yokohama', 'jpyok'] },
  { unlocode: 'KRPUS', aliases: ['busan', 'krpus'] },
  { unlocode: 'MAPTM', aliases: ['tanger med', 'tangier', 'tanger', 'maptm'] },
  { unlocode: 'ZACPT', aliases: ['cape town', 'zacpt'] },
  { unlocode: 'USLAX', aliases: ['los angeles', 'uslax'] },
  { unlocode: 'USNYC', aliases: ['new york', 'usnyc'] },
  { unlocode: 'TRIST', aliases: ['istanbul liman', 'haydarpasa', 'ambarli', 'trist'] },
  { unlocode: 'TRIZM', aliases: ['izmir', 'alsancak', 'trizm'] },
  { unlocode: 'TRCES', aliases: ['cesme', 'trces'] },
  { unlocode: 'GRJKH', aliases: ['sakiz', 'chios', 'grjkh'] },
  { unlocode: 'TRSEF', aliases: ['sigacik', 'seferihisar', 'trsef'] },
  { unlocode: 'GRSMI', aliases: ['samos', 'vathy', 'grsmi'] },
  { unlocode: 'TRKUS', aliases: ['kusadasi', 'trkus'] },
  { unlocode: 'TRBXN', aliases: ['bodrum', 'trbxn'] },
  { unlocode: 'GRKGS', aliases: ['istankoy', 'kos', 'grkgs'] },
  { unlocode: 'GRRHO', aliases: ['rodos', 'rhodes', 'grrho'] },
  { unlocode: 'TRAYV', aliases: ['ayvalik', 'trayv'] },
  { unlocode: 'GRMYT', aliases: ['midilli', 'mytilene', 'lesbos', 'grmyt'] },
  { unlocode: 'NZTRG', aliases: ['tauranga', 'nztrg'] },
];

const STRAIT_LEXICON: ReadonlyArray<{ readonly id: string; readonly aliases: readonly string[] }> = [
  { id: 'istanbul_strait', aliases: ['istanbul bogazi', 'bosphorus', 'bosporus', 'bogaz trafigi'] },
  { id: 'canakkale_strait', aliases: ['canakkale bogazi', 'dardanelles', 'canakkale gecisi'] },
  { id: 'suez_canal', aliases: ['suveys kanali', 'suveys', 'suez canal', 'suez'] },
  { id: 'panama_canal', aliases: ['panama kanali', 'panama canal', 'panama gecisi'] },
  { id: 'malacca_strait', aliases: ['malakka bogazi', 'malakka', 'malacca strait', 'strait of malacca'] },
  { id: 'hormuz_strait', aliases: ['hurmuz bogazi', 'hurmuz', 'hormuz strait', 'strait of hormuz'] },
  { id: 'gibraltar_strait', aliases: ['cebelitarik bogazi', 'cebelitarik', 'gibraltar strait', 'strait of gibraltar'] },
  { id: 'bab_el_mandeb', aliases: ['bab el mandeb', 'babulmendep', 'bab-el-mandeb'] },
  { id: 'dover_strait', aliases: ['dover bogazi', 'dover strait', 'strait of dover'] },
];

export function foldMaritimeText(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/ı/g, 'i')
    .replace(/İ/g, 'i')
    .replace(/ğ/g, 'g')
    .replace(/ü/g, 'u')
    .replace(/ş/g, 's')
    .replace(/ö/g, 'o')
    .replace(/ç/g, 'c')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function extractMaritimeSubjects(question: string): ExtractedMaritimeSubjects {
  const folded = foldMaritimeText(question);

  // 1. Extract ports in order of appearance
  const portHits: Array<{ idx: number; code: string }> = [];
  for (const entry of PORT_LEXICON) {
    let bestIdx = Infinity;
    for (const alias of entry.aliases) {
      const re = new RegExp(`(^|[^a-z0-9])${alias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z0-9]|$)`, 'i');
      const m = re.exec(folded);
      if (m && m.index < bestIdx) bestIdx = m.index;
    }
    if (bestIdx < Infinity) {
      portHits.push({ idx: bestIdx, code: entry.unlocode });
    }
  }
  // Also catch explicit 5-letter UN/LOCODE tokens like "UN/LOCODE NLRTM" or "(BEANR)"
  for (const m of question.matchAll(/\b([A-Z]{2}[A-Z0-9]{3})\b/g)) {
    const token = m[1]!;
    if (!/^(SOLAS|MARPO|STCW\d|ISPS\d|LOCAL|CARGO|SPEED|DRAFT|DEPTH|SHIPS|PORTS|TOTAL)$/i.test(token)) {
      if (!portHits.some((p) => p.code === token) && PORT_LEXICON.some((p) => p.unlocode === token)) {
        portHits.push({ idx: m.index ?? 0, code: token });
      }
    }
  }
  portHits.sort((a, b) => a.idx - b.idx);
  const portUnlocodes = Array.from(new Set(portHits.map((h) => h.code)));

  // 2. Extract 7-digit IMO (note: we do NOT invent or fall back to any IMO)
  const imoMatch = /(?:imo\s*[:#-]?\s*)?(\b\d{7}\b)/i.exec(question);
  const imo = imoMatch ? imoMatch[1]! : null;

  // 3. Extract strait/chokepoint
  let straitId: string | null = null;
  for (const st of STRAIT_LEXICON) {
    if (st.aliases.some((a) => folded.includes(a))) {
      straitId = st.id;
      break;
    }
  }

  // 4. Extract user-typed numeric measurements (never defaulted if omitted!)
  const numFrom = (re: RegExp): number | null => {
    const m = re.exec(folded);
    if (!m?.[1]) return null;
    const val = Number(m[1].replace(',', '.'));
    return Number.isFinite(val) && val > 0 ? val : null;
  };

  const fuelTonnes = numFrom(/(\d+(?:[.,]\d+)?)\s*(?:ton|tonnes|mt|t)\s*(?:mgo|mdo|hfo|lfo|lng|yakit|fuel|bunker)/i)
    ?? numFrom(/(?:mgo|mdo|hfo|lfo|lng|yakit|fuel|bunker)\s*(\d+(?:[.,]\d+)?)\s*(?:ton|tonnes|mt|t)/i);

  const fuelKind: ExtractedMaritimeSubjects['fuelKind'] = /\blng\b/i.test(folded)
    ? 'LNG'
    : /\bhfo\b/i.test(folded)
      ? 'HFO'
      : /\blfo\b/i.test(folded)
        ? 'LFO'
        : fuelTonnes !== null || /\b(mgo|mdo)\b/i.test(folded)
          ? 'MDO_MGO'
          : null;

  const distanceNm = numFrom(/(\d+(?:[.,]\d+)?)\s*(?:nm|deniz mili|nautical miles?)/i);
  const capacityTonnes = numFrom(/(\d+(?:[.,]\d+)?)\s*(?:dwt|gt|gros\s*ton|deadweight)/i);
  const draftMeters =
    numFrom(/(?:draft|su cekimi|cekimi|karina)\s*(?:[:=]?\s*)?(\d+(?:[.,]\d+)?)\s*(?:m|metre|meters?)\b/i) ??
    numFrom(/(\d+(?:[.,]\d+)?)\s*(?:m|metre|meters?)\s*(?:draft|su cekimi)/i);
  const speedKnots = numFrom(/(\d+(?:[.,]\d+)?)\s*(?:kn|kt|knot|knots)\b/i);

  const shipCategoryHint: ExtractedMaritimeSubjects['shipCategoryHint'] =
    /(dokme|bulk\s*carrier|bulker)/i.test(folded)
      ? 'bulk_carrier'
      : /(tanker)/i.test(folded)
        ? 'tanker'
        : /(konteyner|container)/i.test(folded)
          ? 'container'
          : /(yolcu|feribot|ropax|ferry)/i.test(folded)
            ? 'ro_ro_passenger'
            : /(kruvaziyer|cruise)/i.test(folded)
              ? 'cruise_passenger'
              : /(genel yuk|general cargo)/i.test(folded)
                ? 'general_cargo'
                : null;

  const asksUnmeasuredRetailTicketPrice =
    /(feribot bileti|bilet fiyati|yolcu bileti|ferry ticket|ticket fare|kaç tl|kac tl|how much is a ticket)/i.test(
      folded
    );

  return {
    portUnlocodes,
    imo,
    straitId,
    fuelTonnes,
    fuelKind,
    distanceNm,
    capacityTonnes,
    draftMeters,
    speedKnots,
    shipCategoryHint,
    asksUnmeasuredRetailTicketPrice,
  };
}

/**
 * Normalizes a free-text question into an abstract shape signature by replacing concrete ports,
 * straits, IMOs, and numbers with canonical placeholders (`<PORT>`, `<STRAIT>`, `<IMO>`, `<NUM>`).
 */
export function normalizeQuestionShape(question: string): string {
  let s = foldMaritimeText(question);
  s = s.replace(/\b\d{7}\b/g, '<imo>');
  for (const st of STRAIT_LEXICON) {
    for (const alias of st.aliases) {
      const re = new RegExp(`(^|[^a-z0-9])${alias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z0-9]|$)`, 'gi');
      s = s.replace(re, '$1<strait>$2');
    }
  }
  for (const p of PORT_LEXICON) {
    for (const alias of p.aliases) {
      const re = new RegExp(`(^|[^a-z0-9])${alias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z0-9]|$)`, 'gi');
      s = s.replace(re, '$1<port>$2');
    }
  }
  s = s.replace(/\b\d+(?:[.,]\d+)?\b/g, '<num>');
  s = s.replace(/[^\w<>]+/g, ' ').replace(/\s+/g, ' ').trim();
  return s;
}

export function classifyMaritimeArchetype(
  question: string,
  subjects: ExtractedMaritimeSubjects = extractMaritimeSubjects(question)
): SelfDrawingScreenKind | null {
  const folded = foldMaritimeText(question);

  // 1. Strait / canal watch
  if (
    subjects.straitId !== null ||
    /(bogaz|strait|chokepoint|kanal gecis|canal transit|transit queue|gecis sirasi)/i.test(folded)
  ) {
    if (/(karsilastir|compare|alternatif|alternative|ümit burnu|cape of good hope)/i.test(folded) && subjects.portUnlocodes.length >= 2) {
      return 'corridor_compare_screen';
    }
    return 'strait_watch_screen';
  }

  // 2. Fuel, CO2 & IMO CII emissions
  if (/(emisyon|karbon|cii\b|mepc|bunker tuketim|yakit tuketim|fuel burn|emissions|carbon intensity)/i.test(folded)) {
    return 'fuel_emissions_screen';
  }

  // 3. Under-keel clearance (UKC), squat, berth/channel depth safety
  if (/(ukc\b|karina|under[\s-]*keel|squat|sig su|su cekimi emniyet|derinlik emniyet|channel depth|berth depth)/i.test(folded)) {
    return 'route_safety_screen';
  }

  // 4. Port cost, Proforma DA benchmark, Final DA variance
  if (
    /(proforma|\bda\b|disbursement|liman maliyet|ugrak maliyet|port cost|port dues|pilotage cost|kilavuzluk maliyet|emsal maliyet|feribot bileti|bilet fiyati|ticket fare|kaç tl|kac tl)/i.test(
      folded
    )
  ) {
    return 'port_cost_screen';
  }

  // 5. Port agents & maritime service directory
  if (/(acente|acenteler|ship agent|port agent|husbandry agent|consignatario)/i.test(folded)) {
    return 'port_agents_screen';
  }

  // 6. Two-route / corridor comparison
  if (
    (subjects.portUnlocodes.length >= 2 &&
      /(karsilastir|compare|alternatif rota|alternative route|iki rota|two routes|koridor kiyas)/i.test(folded)) ||
    /(koridor karsilastir|compare corridors)/i.test(folded)
  ) {
    return 'corridor_compare_screen';
  }

  // 7. Port-entry certificates, statutory requirements, PSC & Z3 allowance
  if (
    /(belge|evrak|sertifika|giris sart|liman giris|limana gir|port entry|entry requirement|statutory cert|clearance|psc\b|mou\b)/i.test(
      folded
    )
  ) {
    return 'port_entry_screen';
  }

  // 8. Voyage ETA, ship position & arrival time
  if (
    /(ne zaman varir|varis saati|\beta\b|nerede|konumu|kac mil kaldi|distance to|when will .* arrive|arrival time|where is)/i.test(
      folded
    )
  ) {
    return 'voyage_eta_screen';
  }

  // 9. Sea state, wind, waves & weather window
  if (
    /(\bhava\b|dalga|ruzgar|firtina|olu dalga|swell|weather|sea\s*state|\bwaves?\b|\bwinds?\b|berthing\s*window|yanasma\s*penceresi)/i.test(
      folded
    )
  ) {
    return 'sea_weather_screen';
  }

  // 10. Official vessel particulars / ship lookup
  if (
    subjects.imo !== null ||
    /(bayragi|bayrak|gros ton|gross tonnage|boyu|loa\b|yapim yili|build year|gemi kimlik|ship particulars|vessel info)/i.test(
      folded
    )
  ) {
    return 'vessel_brief_screen';
  }

  return null;
}

export function computeQuestionShapeKey(
  question: string,
  locale: CaelusLocale,
  archetype?: SelfDrawingScreenKind | null
): string {
  const normalized = normalizeQuestionShape(question);
  const kind = archetype ?? classifyMaritimeArchetype(question) ?? 'unclassified';
  return `shape_${kind}_${locale}_${sha256HexSync(`${kind}|${locale}|${normalized}`).slice(0, 16)}`;
}

/**
 * Bounded LRU cache of validated `SelfDrawingLayoutSpec`s indexed by question-shape hash.
 * Stores ONLY reference-bound layout specs (zero numbers, zero live values).
 */
export class QuestionShapeLayoutCache {
  private readonly store = new Map<string, SelfDrawingLayoutSpec>();
  public hits = 0;
  public misses = 0;

  constructor(private readonly maxEntries = 128) {}

  get size(): number {
    return this.store.size;
  }

  get(shapeKey: string): SelfDrawingLayoutSpec | null {
    const found = this.store.get(shapeKey);
    if (!found) {
      this.misses += 1;
      return null;
    }
    this.hits += 1;
    // Refresh LRU order
    this.store.delete(shapeKey);
    this.store.set(shapeKey, found);
    return found;
  }

  set(shapeKey: string, spec: SelfDrawingLayoutSpec): SelfDrawingLayoutSpec {
    const check = parseSelfDrawingLayoutSpec(spec);
    if (!check.ok) {
      throw new Error(`Cannot cache invalid SelfDrawingLayoutSpec: ${check.errorCode}`);
    }
    if (this.store.has(shapeKey)) {
      this.store.delete(shapeKey);
    } else if (this.store.size >= this.maxEntries) {
      const oldest = this.store.keys().next().value;
      if (oldest !== undefined) this.store.delete(oldest);
    }
    this.store.set(shapeKey, check.spec);
    return check.spec;
  }

  clear(): void {
    this.store.clear();
    this.hits = 0;
    this.misses = 0;
  }
}

interface CopyPair {
  readonly tr: string;
  readonly en: string;
  readonly el?: string;
  readonly fr?: string;
}

function L(locale: CaelusLocale, copy: CopyPair): string {
  if (locale === 'tr') return copy.tr;
  if (locale === 'el') return copy.el ?? copy.en;
  if (locale === 'fr') return copy.fr ?? copy.en;
  return copy.en;
}

export function requiredToolsForArchetype(kind: SelfDrawingScreenKind): readonly SelfDrawingRequiredToolId[] {
  switch (kind) {
    case 'port_entry_screen':
      return ['port_lookup', 'port_entry_check'];
    case 'sea_weather_screen':
      return ['port_lookup', 'marine_weather'];
    case 'voyage_eta_screen':
      return ['port_lookup', 'voyage_eta'];
    case 'port_cost_screen':
      return ['port_lookup', 'port_cost_benchmark'];
    case 'fuel_emissions_screen':
      return ['fuel_emissions_calc'];
    case 'port_agents_screen':
      return ['port_lookup', 'port_agents'];
    case 'strait_watch_screen':
      return ['strait_watch'];
    case 'vessel_brief_screen':
      return ['vessel_lookup'];
    case 'route_safety_screen':
      return ['port_lookup', 'route_safety_ukc'];
    case 'corridor_compare_screen':
      return ['corridor_compare'];
  }
}

/**
 * Builds the deterministic reference-only layout spec (`world + panels + 2 scenarios + 1 decision`)
 * for each of the 10 maritime operator screen archetypes. Zero numbers exist anywhere in this spec.
 */
export function buildDeterministicArchetypeSpec(
  kind: SelfDrawingScreenKind,
  locale: CaelusLocale
): SelfDrawingLayoutSpec {
  const ref = ($ref: string) => ({ $ref });

  switch (kind) {
    case 'port_entry_screen':
      return {
        schemaVersion: SELF_DRAWING_SCHEMA_VERSION,
        screenKind: 'port_entry_screen',
        headline: L(locale, {
          tr: 'Liman Giriş Belgeleri ve Uygunluk Denetimi',
          en: 'Port-Entry Requirements and Allowance Check',
          el: 'Έλεγχος Εγγράφων Εισόδου Λιμένα',
          fr: 'Contrôle des Documents d’Entrée au Port',
        }),
        world: {
          component: 'world_viewport',
          focusKind: 'port',
          title: L(locale, { tr: 'Varış Limanı ve Gemi Odağı', en: 'Destination Port and Vessel Focus' }),
          primaryLabelRef: ref('port_lookup.name'),
          secondaryLabelRef: ref('port_entry_check.vessel_name'),
          latitudeRef: ref('port_lookup.lat'),
          longitudeRef: ref('port_lookup.lon'),
          metrics: [
            { key: 'port_code', label: L(locale, { tr: 'Liman Kodu', en: 'Port Code' }), valueRef: ref('port_lookup.unlocode'), format: 'unlocode' },
            { key: 'ship_imo', label: L(locale, { tr: 'Gemi Numarası', en: 'Ship Number' }), valueRef: ref('port_entry_check.imo'), format: 'imo' },
            { key: 'required_docs', label: L(locale, { tr: 'Zorunlu Belge', en: 'Required Papers' }), valueRef: ref('port_entry_check.required_count'), format: 'integer' },
          ],
        },
        panels: [
          {
            component: 'port_entry_checklist',
            title: L(locale, { tr: 'Bayrak ve Liman Devleti Kontrol Listesi', en: 'Flag and Port State Control Checklist' }),
            metrics: [
              { key: 'required_total', label: L(locale, { tr: 'Zorunlu Belge Sayısı', en: 'Mandatory Documents' }), valueRef: ref('port_entry_check.required_count'), format: 'integer' },
              { key: 'conditional_total', label: L(locale, { tr: 'Koşullu Kural Sayısı', en: 'Conditional Rules' }), valueRef: ref('port_entry_check.conditional_count'), format: 'integer' },
              { key: 'psc_regime', label: L(locale, { tr: 'Denetim Rejimi', en: 'Inspection Regime' }), valueRef: ref('port_entry_check.psc_regime'), format: 'text' },
              { key: 'eca_zone', label: L(locale, { tr: 'Emisyon Bölgesi', en: 'Emission Control Zone' }), valueRef: ref('port_entry_check.eca_label'), format: 'text' },
            ],
            list: {
              rowsRef: ref('port_entry_check.top_requirements'),
              columns: [
                { field: 'title', label: L(locale, { tr: 'Belge', en: 'Document' }), format: 'text' },
                { field: 'basis', label: L(locale, { tr: 'Hukuki Dayanak', en: 'Legal Basis' }), format: 'text' },
                { field: 'status', label: L(locale, { tr: 'Durum', en: 'Status' }), format: 'text' },
              ],
            },
          },
        ],
        scenarios: [
          {
            component: 'scenario_comparison_pair',
            scenarioKey: 'alpha',
            title: L(locale, { tr: 'Mevcut Belge Beyanı', en: 'Current Declared Papers' }),
            summary: L(locale, { tr: 'Tarayıcı kasasında kayıtlı sertifikalarla giriş kontrolü', en: 'Clearance check using certificates recorded in this browser' }),
            metrics: [
              { key: 'missing_now', label: L(locale, { tr: 'Doğrulanmamış Belge', en: 'Unverified Papers' }), valueRef: ref('port_entry_check.unverified_count'), format: 'integer' },
              { key: 'required_now', label: L(locale, { tr: 'Zorunlu Toplam', en: 'Mandatory Total' }), valueRef: ref('port_entry_check.required_count'), format: 'integer' },
            ],
          },
          {
            component: 'scenario_comparison_pair',
            scenarioKey: 'beta',
            title: L(locale, { tr: 'Tam Ön Bildirim Dosyası', en: 'Complete Pre-Arrival Dossier' }),
            summary: L(locale, { tr: 'Zorunlu belgeler yüklendiğinde kalan koşullu kontroller', en: 'Remaining conditional checks once mandatory papers are uploaded' }),
            metrics: [
              { key: 'remaining_after', label: L(locale, { tr: 'Koşullu İnceleme', en: 'Conditional Review' }), valueRef: ref('port_entry_check.conditional_count'), format: 'integer' },
              { key: 'unknown_specs', label: L(locale, { tr: 'Eksik Gemi Ölçüsü', en: 'Missing Vessel Specs' }), valueRef: ref('port_entry_check.unknown_count'), format: 'integer' },
            ],
          },
        ],
        decision: {
          component: 'single_decision_action',
          title: L(locale, { tr: 'Liman Giriş Kararı', en: 'Port-Entry Decision' }),
          verdictRef: ref('port_entry_check.verdict_label'),
          rationale: L(locale, { tr: 'Varış öncesi zorunlu sertifika ve otorite bildirim dosyasını açın', en: 'Open the statutory certificate and authority pre-arrival dossier' }),
          actionId: 'open_port_entry',
          actionLabel: L(locale, { tr: 'Liman Giriş Dosyasını Aç', en: 'Open Port-Entry Dossier' }),
          targetRef: ref('port_lookup.unlocode'),
        },
      };

    case 'sea_weather_screen':
      return {
        schemaVersion: SELF_DRAWING_SCHEMA_VERSION,
        screenKind: 'sea_weather_screen',
        headline: L(locale, {
          tr: 'Canlı Deniz Durumu ve Yanaşma Penceresi',
          en: 'Live Sea State and Berthing Window',
          el: 'Ζωντανή Κατάσταση Θάλασσας',
          fr: 'État de la Mer en Direct et Fenêtre d’Accostage',
        }),
        world: {
          component: 'world_viewport',
          focusKind: 'port',
          title: L(locale, { tr: 'Deniz ve Liman Gözlem Noktası', en: 'Sea and Port Observation Point' }),
          primaryLabelRef: ref('port_lookup.name'),
          secondaryLabelRef: ref('marine_weather.wind_compass'),
          latitudeRef: ref('port_lookup.lat'),
          longitudeRef: ref('port_lookup.lon'),
          metrics: [
            { key: 'port_code', label: L(locale, { tr: 'Liman Kodu', en: 'Port Code' }), valueRef: ref('port_lookup.unlocode'), format: 'unlocode' },
            { key: 'wave_now', label: L(locale, { tr: 'Anlamlı Dalga', en: 'Significant Wave' }), valueRef: ref('marine_weather.wave_height_m'), format: 'meters' },
            { key: 'wind_now', label: L(locale, { tr: 'Rüzgar Hızı', en: 'Wind Speed' }), valueRef: ref('marine_weather.wind_speed_kn'), format: 'knots' },
          ],
        },
        panels: [
          {
            component: 'marine_weather_window',
            title: L(locale, { tr: 'Dalga ve Rüzgar Ölçümleri', en: 'Wave and Wind Measurements' }),
            metrics: [
              { key: 'sig_wave', label: L(locale, { tr: 'Dalga Yüksekliği', en: 'Wave Height' }), valueRef: ref('marine_weather.wave_height_m'), format: 'meters' },
              { key: 'wave_period', label: L(locale, { tr: 'Dalga Periyodu', en: 'Wave Period' }), valueRef: ref('marine_weather.wave_period_s'), format: 'decimal_one' },
              { key: 'wind_kn', label: L(locale, { tr: 'Rüzgar', en: 'Wind' }), valueRef: ref('marine_weather.wind_speed_kn'), format: 'knots' },
              { key: 'wind_dir', label: L(locale, { tr: 'Rüzgar Yönü', en: 'Wind Direction' }), valueRef: ref('marine_weather.wind_compass'), format: 'text' },
              { key: 'observed_at', label: L(locale, { tr: 'Ölçüm Zamanı', en: 'Observed Time' }), valueRef: ref('marine_weather.observed_utc'), format: 'utc_time' },
            ],
          },
        ],
        scenarios: [
          {
            component: 'scenario_comparison_pair',
            scenarioKey: 'alpha',
            title: L(locale, { tr: 'Anlık Yanaşma Penceresi', en: 'Immediate Berthing Window' }),
            summary: L(locale, { tr: 'Şu anki canlı rüzgar ve dalga altında liman yaklaşması', en: 'Harbour approach under current live wind and wave height' }),
            metrics: [
              { key: 'now_wave', label: L(locale, { tr: 'Anlık Dalga', en: 'Current Wave' }), valueRef: ref('marine_weather.wave_height_m'), format: 'meters' },
              { key: 'now_wind', label: L(locale, { tr: 'Anlık Rüzgar', en: 'Current Wind' }), valueRef: ref('marine_weather.wind_speed_kn'), format: 'knots' },
            ],
          },
          {
            component: 'scenario_comparison_pair',
            scenarioKey: 'beta',
            title: L(locale, { tr: 'İleri Saat Tahmin Penceresi', en: 'Next Forecast Window' }),
            summary: L(locale, { tr: 'İleri tahmin diliminde beklenen tepe dalga ve rüzgar', en: 'Peak wave and wind in the upcoming forecast horizon' }),
            metrics: [
              { key: 'next_wave', label: L(locale, { tr: 'Tahmin Dalga', en: 'Forecast Wave' }), valueRef: ref('marine_weather.next_window_wave_m'), format: 'meters' },
              { key: 'next_wind', label: L(locale, { tr: 'Tahmin Rüzgar', en: 'Forecast Wind' }), valueRef: ref('marine_weather.next_window_wind_kn'), format: 'knots' },
            ],
          },
        ],
        decision: {
          component: 'single_decision_action',
          title: L(locale, { tr: 'Deniz Penceresi Kararı', en: 'Sea Window Decision' }),
          verdictRef: ref('marine_weather.window_verdict'),
          rationale: L(locale, { tr: 'Liman yaklaşma ve seyir haritasında canlı hava katmanını inceleyin', en: 'Inspect the harbour approach and live weather layer on the route map' }),
          actionId: 'open_route',
          actionLabel: L(locale, { tr: 'Harita ve Rotayı Aç', en: 'Open Route and Sea Map' }),
          targetRef: ref('port_lookup.unlocode'),
        },
      };

    case 'voyage_eta_screen':
      return {
        schemaVersion: SELF_DRAWING_SCHEMA_VERSION,
        screenKind: 'voyage_eta_screen',
        headline: L(locale, {
          tr: 'Gemi Konumu, Mesafe ve Varış Zamanı',
          en: 'Ship Position, Sea Distance and Arrival Time',
        }),
        world: {
          component: 'world_viewport',
          focusKind: 'route',
          title: L(locale, { tr: 'Canlı Gemi Konumu ve Varış Hattı', en: 'Live Ship Position and Arrival Track' }),
          primaryLabelRef: ref('voyage_eta.vessel_name'),
          secondaryLabelRef: ref('port_lookup.name'),
          latitudeRef: ref('voyage_eta.ship_lat'),
          longitudeRef: ref('voyage_eta.ship_lon'),
          metrics: [
            { key: 'dest_code', label: L(locale, { tr: 'Varış Limanı', en: 'Destination' }), valueRef: ref('port_lookup.unlocode'), format: 'unlocode' },
            { key: 'remaining_nm', label: L(locale, { tr: 'Kalan Deniz Yolu', en: 'Remaining Distance' }), valueRef: ref('voyage_eta.distance_nm'), format: 'nautical_miles' },
            { key: 'sog_kn', label: L(locale, { tr: 'Gözlenen Hız', en: 'Observed Speed' }), valueRef: ref('voyage_eta.speed_kn'), format: 'knots' },
          ],
        },
        panels: [
          {
            component: 'voyage_eta_speed',
            title: L(locale, { tr: 'Seyir Süresi ve Varış Tahmini', en: 'Transit Duration and Arrival Window' }),
            metrics: [
              { key: 'ship_imo', label: L(locale, { tr: 'Gemi Numarası', en: 'Ship Number' }), valueRef: ref('voyage_eta.imo'), format: 'imo' },
              { key: 'sea_nm', label: L(locale, { tr: 'Deniz Yolu Mesafesi', en: 'Sea-Lane Distance' }), valueRef: ref('voyage_eta.distance_nm'), format: 'nautical_miles' },
              { key: 'transit_h', label: L(locale, { tr: 'Tahmini Seyir Süresi', en: 'Estimated Transit' }), valueRef: ref('voyage_eta.transit_hours'), format: 'hours' },
              { key: 'eta_utc', label: L(locale, { tr: 'Varış Zamanı', en: 'Estimated Arrival' }), valueRef: ref('voyage_eta.eta_utc'), format: 'utc_time' },
              { key: 'arrival_wave', label: L(locale, { tr: 'Varışta Dalga', en: 'Wave on Arrival' }), valueRef: ref('voyage_eta.arrival_wave_m'), format: 'meters' },
            ],
          },
        ],
        scenarios: [
          {
            component: 'scenario_comparison_pair',
            scenarioKey: 'alpha',
            title: L(locale, { tr: 'Mevcut Seyir Hızı', en: 'Current Transit Speed' }),
            summary: L(locale, { tr: 'Son gözlenen hız korunarak doğrudan varış', en: 'Direct arrival maintaining last observed speed over ground' }),
            metrics: [
              { key: 'cur_speed', label: L(locale, { tr: 'Seyir Hızı', en: 'Transit Speed' }), valueRef: ref('voyage_eta.speed_kn'), format: 'knots' },
              { key: 'cur_hours', label: L(locale, { tr: 'Varış Süresi', en: 'Time to Port' }), valueRef: ref('voyage_eta.transit_hours'), format: 'hours' },
            ],
          },
          {
            component: 'scenario_comparison_pair',
            scenarioKey: 'beta',
            title: L(locale, { tr: 'Ekonomik Düşük Hız', en: 'Slow-Steaming Speed' }),
            summary: L(locale, { tr: 'Rıhtım beklemesini azaltmak için düşürülmüş seyir hızı', en: 'Reduced transit speed to trim anchorage waiting time' }),
            metrics: [
              { key: 'eco_speed', label: L(locale, { tr: 'Ekonomik Hız', en: 'Reduced Speed' }), valueRef: ref('voyage_eta.eco_speed_kn'), format: 'knots' },
              { key: 'eco_hours', label: L(locale, { tr: 'Ekonomik Süre', en: 'Extended Time' }), valueRef: ref('voyage_eta.eco_transit_hours'), format: 'hours' },
            ],
          },
        ],
        decision: {
          component: 'single_decision_action',
          title: L(locale, { tr: 'Varış Planı Kararı', en: 'Arrival Plan Decision' }),
          verdictRef: ref('voyage_eta.eta_verdict'),
          rationale: L(locale, { tr: 'Sefer haritasında gemi izini ve varış hava penceresini açın', en: 'Open the ship track and arrival weather window on the route map' }),
          actionId: 'open_route',
          actionLabel: L(locale, { tr: 'Sefer Haritasında Göster', en: 'Show on Voyage Map' }),
          targetRef: ref('port_lookup.unlocode'),
        },
      };

    case 'port_cost_screen':
      return {
        schemaVersion: SELF_DRAWING_SCHEMA_VERSION,
        screenKind: 'port_cost_screen',
        headline: L(locale, {
          tr: 'Liman Uğrak Maliyet Emsali ve Proforma Karşılaştırması',
          en: 'Port-Call Disbursement Benchmark and Proforma Range',
        }),
        world: {
          component: 'world_viewport',
          focusKind: 'port',
          title: L(locale, { tr: 'Hedef Liman Maliyet Odağı', en: 'Target Port Cost Focus' }),
          primaryLabelRef: ref('port_lookup.name'),
          secondaryLabelRef: ref('port_cost_benchmark.currency'),
          latitudeRef: ref('port_lookup.lat'),
          longitudeRef: ref('port_lookup.lon'),
          metrics: [
            { key: 'port_code', label: L(locale, { tr: 'Liman Kodu', en: 'Port Code' }), valueRef: ref('port_lookup.unlocode'), format: 'unlocode' },
            { key: 'sample_count', label: L(locale, { tr: 'Onaylı Örnek', en: 'Consented Samples' }), valueRef: ref('port_cost_benchmark.sample_count'), format: 'integer' },
            { key: 'median_da', label: L(locale, { tr: 'Medyan Uğrak', en: 'Median Call Cost' }), valueRef: ref('port_cost_benchmark.median_total'), format: 'currency', currencyRef: ref('port_cost_benchmark.currency') },
          ],
        },
        panels: [
          {
            component: 'port_cost_da_benchmark',
            title: L(locale, { tr: 'Anonim Onaylı Liman Kalem Medyanları', en: 'Consented Anonymised Port Line Medians' }),
            metrics: [
              { key: 'med_total', label: L(locale, { tr: 'Medyan Toplam', en: 'Median Total' }), valueRef: ref('port_cost_benchmark.median_total'), format: 'currency', currencyRef: ref('port_cost_benchmark.currency') },
              { key: 'low_q', label: L(locale, { tr: 'Alt Çeyrek', en: 'Lower Quartile' }), valueRef: ref('port_cost_benchmark.lower_quartile_total'), format: 'currency', currencyRef: ref('port_cost_benchmark.currency') },
              { key: 'high_q', label: L(locale, { tr: 'Üst Çeyrek', en: 'Upper Quartile' }), valueRef: ref('port_cost_benchmark.upper_quartile_total'), format: 'currency', currencyRef: ref('port_cost_benchmark.currency') },
              { key: 'min_req', label: L(locale, { tr: 'Asgari Örnek Eşiği', en: 'Minimum Sample Gate' }), valueRef: ref('port_cost_benchmark.min_samples_required'), format: 'integer' },
            ],
          },
        ],
        scenarios: [
          {
            component: 'scenario_comparison_pair',
            scenarioKey: 'alpha',
            title: L(locale, { tr: 'Alt Çeyrek Teklif Bandı', en: 'Lower Quartile Offer Band' }),
            summary: L(locale, { tr: 'Rekabetçi çoklu acente ihalesinde gözlenen alt çeyrek toplamı', en: 'Lower quartile disbursement total across consented port calls' }),
            metrics: [
              { key: 'alpha_total', label: L(locale, { tr: 'Alt Çeyrek Toplam', en: 'Lower Quartile Total' }), valueRef: ref('port_cost_benchmark.lower_quartile_total'), format: 'currency', currencyRef: ref('port_cost_benchmark.currency') },
              { key: 'alpha_samples', label: L(locale, { tr: 'Örnek Sayısı', en: 'Sample Count' }), valueRef: ref('port_cost_benchmark.sample_count'), format: 'integer' },
            ],
          },
          {
            component: 'scenario_comparison_pair',
            scenarioKey: 'beta',
            title: L(locale, { tr: 'Üst Çeyrek Teklif Bandı', en: 'Upper Quartile Offer Band' }),
            summary: L(locale, { tr: 'Yoğun dönem veya ek römorkör hizmetlerinde üst çeyrek toplamı', en: 'Upper quartile disbursement total under peak towage or berth stay' }),
            metrics: [
              { key: 'beta_total', label: L(locale, { tr: 'Üst Çeyrek Toplam', en: 'Upper Quartile Total' }), valueRef: ref('port_cost_benchmark.upper_quartile_total'), format: 'currency', currencyRef: ref('port_cost_benchmark.currency') },
              { key: 'beta_median', label: L(locale, { tr: 'Medyan Karşılaştırma', en: 'Median Reference' }), valueRef: ref('port_cost_benchmark.median_total'), format: 'currency', currencyRef: ref('port_cost_benchmark.currency') },
            ],
          },
        ],
        decision: {
          component: 'single_decision_action',
          title: L(locale, { tr: 'Teklif Toplama Kararı', en: 'Proforma Sourcing Decision' }),
          verdictRef: ref('port_cost_benchmark.benchmark_verdict'),
          rationale: L(locale, { tr: 'Doğrulanmış acentelerden kalem bazlı proforma teklif isteyin', en: 'Request structured proforma disbursement quotes from verified port agents' }),
          actionId: 'open_marketplace_rfq',
          actionLabel: L(locale, { tr: 'Uğrak Pazaryerini Aç', en: 'Open Port-Call Marketplace' }),
          targetRef: ref('port_lookup.unlocode'),
        },
      };

    case 'fuel_emissions_screen':
      return {
        schemaVersion: SELF_DRAWING_SCHEMA_VERSION,
        screenKind: 'fuel_emissions_screen',
        headline: L(locale, {
          tr: 'Yakıt Tüketimi, Karbon Emisyonu ve Yoğunluk Derecesi',
          en: 'Fuel Burn, Carbon Emissions and Intensity Rating',
        }),
        world: {
          component: 'world_viewport',
          focusKind: 'vessel',
          title: L(locale, { tr: 'Sefer Yakıt ve Emisyon Özeti', en: 'Voyage Fuel and Emissions Scope' }),
          primaryLabelRef: ref('fuel_emissions_calc.fuel_label'),
          secondaryLabelRef: ref('fuel_emissions_calc.grade'),
          metrics: [
            { key: 'burned_t', label: L(locale, { tr: 'Yakılan Yakıt', en: 'Fuel Burned' }), valueRef: ref('fuel_emissions_calc.total_fuel_tonnes'), format: 'tonnes' },
            { key: 'carbon_t', label: L(locale, { tr: 'Karbon Salımı', en: 'Carbon Emitted' }), valueRef: ref('fuel_emissions_calc.total_carbon_tonnes'), format: 'tonnes' },
            { key: 'sailed_nm', label: L(locale, { tr: 'Seyir Mesafesi', en: 'Distance Sailed' }), valueRef: ref('fuel_emissions_calc.distance_nm'), format: 'nautical_miles' },
          ],
        },
        panels: [
          {
            component: 'fuel_emissions_cii',
            title: L(locale, { tr: 'Uluslararası Denizcilik Örgütü Emisyon Hesabı', en: 'IMO Carbon Factor and Intensity Calculation' }),
            metrics: [
              { key: 'fuel_total', label: L(locale, { tr: 'Toplam Yakıt', en: 'Total Fuel' }), valueRef: ref('fuel_emissions_calc.total_fuel_tonnes'), format: 'tonnes' },
              { key: 'carbon_total', label: L(locale, { tr: 'Karbon Eşdeğeri', en: 'Carbon Dioxide' }), valueRef: ref('fuel_emissions_calc.total_carbon_tonnes'), format: 'tonnes' },
              { key: 'attained_val', label: L(locale, { tr: 'Gerçekleşen Yoğunluk', en: 'Attained Intensity' }), valueRef: ref('fuel_emissions_calc.attained_cii'), format: 'decimal_two' },
              { key: 'required_val', label: L(locale, { tr: 'Yıllık Sınır Değer', en: 'Required Limit' }), valueRef: ref('fuel_emissions_calc.required_cii'), format: 'decimal_two' },
              { key: 'cii_grade', label: L(locale, { tr: 'Performans Sınıfı', en: 'Rating Grade' }), valueRef: ref('fuel_emissions_calc.grade'), format: 'text' },
            ],
          },
        ],
        scenarios: [
          {
            component: 'scenario_comparison_pair',
            scenarioKey: 'alpha',
            title: L(locale, { tr: 'Beyan Edilen Tüketim', en: 'Declared Fuel Burn' }),
            summary: L(locale, { tr: 'Girilen yakıt miktarı ve mesafe üzerinden gerçekleşen karbon yoğunluğu', en: 'Attained carbon intensity from the user-supplied fuel burn and distance' }),
            metrics: [
              { key: 'decl_carbon', label: L(locale, { tr: 'Karbon Çıktısı', en: 'Carbon Output' }), valueRef: ref('fuel_emissions_calc.total_carbon_tonnes'), format: 'tonnes' },
              { key: 'decl_grade', label: L(locale, { tr: 'Sınıf', en: 'Grade' }), valueRef: ref('fuel_emissions_calc.grade'), format: 'text' },
            ],
          },
          {
            component: 'scenario_comparison_pair',
            scenarioKey: 'beta',
            title: L(locale, { tr: 'Azaltılmış Tüketim Senaryosu', en: 'Reduced Burn Scenario' }),
            summary: L(locale, { tr: 'Yavaş seyirle yüzde on daha az yakıt yakıldığında oluşan yoğunluk', en: 'Intensity achieved under a ten-percent slow-steaming fuel reduction' }),
            metrics: [
              { key: 'red_carbon', label: L(locale, { tr: 'Azaltılmış Karbon', en: 'Reduced Carbon' }), valueRef: ref('fuel_emissions_calc.reduced_carbon_tonnes'), format: 'tonnes' },
              { key: 'red_grade', label: L(locale, { tr: 'Azaltılmış Sınıf', en: 'Reduced Grade' }), valueRef: ref('fuel_emissions_calc.reduced_grade'), format: 'text' },
            ],
          },
        ],
        decision: {
          component: 'single_decision_action',
          title: L(locale, { tr: 'Emisyon Uyum Kararı', en: 'Emissions Compliance Decision' }),
          verdictRef: ref('fuel_emissions_calc.cii_verdict'),
          rationale: L(locale, { tr: 'Tam yakıt kalemlerini ve yıllık yoğunluk eğrisini emisyon ekranında açın', en: 'Open full fuel breakdown and annual CII trajectory in the emissions workspace' }),
          actionId: 'open_fuel_emissions',
          actionLabel: L(locale, { tr: 'Yakıt ve Emisyon Ekranını Aç', en: 'Open Fuel and Emissions' }),
        },
      };

    case 'port_agents_screen':
      return {
        schemaVersion: SELF_DRAWING_SCHEMA_VERSION,
        screenKind: 'port_agents_screen',
        headline: L(locale, {
          tr: 'Açık Kayıtlardaki Gemi Acenteleri ve Liman Otoritesi',
          en: 'Open-Registry Port Agents and Maritime Authority',
        }),
        world: {
          component: 'world_viewport',
          focusKind: 'port',
          title: L(locale, { tr: 'Liman Acente ve Otorite Kapsamı', en: 'Port Agency and Authority Scope' }),
          primaryLabelRef: ref('port_lookup.name'),
          secondaryLabelRef: ref('port_agents.authority_name'),
          latitudeRef: ref('port_lookup.lat'),
          longitudeRef: ref('port_lookup.lon'),
          metrics: [
            { key: 'port_code', label: L(locale, { tr: 'Liman Kodu', en: 'Port Code' }), valueRef: ref('port_lookup.unlocode'), format: 'unlocode' },
            { key: 'agent_total', label: L(locale, { tr: 'Bulunan Firma', en: 'Listed Firms' }), valueRef: ref('port_agents.total_found'), format: 'integer' },
          ],
        },
        panels: [
          {
            component: 'port_agents_directory',
            title: L(locale, { tr: 'Kayıtlı Gemi Acenteleri ve Hizmet Firmaları', en: 'Registered Ship Agents and Maritime Firms' }),
            metrics: [
              { key: 'firms_count', label: L(locale, { tr: 'Açık Kayıt Firması', en: 'Open-Registry Firms' }), valueRef: ref('port_agents.total_found'), format: 'integer' },
              { key: 'authority', label: L(locale, { tr: 'Denizcilik Otoritesi', en: 'Maritime Authority' }), valueRef: ref('port_agents.authority_name'), format: 'text' },
            ],
            list: {
              rowsRef: ref('port_agents.agents'),
              columns: [
                { field: 'name', label: L(locale, { tr: 'Firma Adı', en: 'Firm Name' }), format: 'text' },
                { field: 'activity', label: L(locale, { tr: 'Faaliyet', en: 'Activity' }), format: 'text' },
                { field: 'contact', label: L(locale, { tr: 'İletişim', en: 'Contact' }), format: 'text' },
              ],
            },
          },
        ],
        scenarios: [
          {
            component: 'scenario_comparison_pair',
            scenarioKey: 'alpha',
            title: L(locale, { tr: 'Doğrudan Acente Ataması', en: 'Direct Agent Nomination' }),
            summary: L(locale, { tr: 'Açık sicilde doğrulanmış tek acenteyle hızlı uğrak bildirimi', en: 'Single-agent nomination from open registry records' }),
            metrics: [
              { key: 'direct_firms', label: L(locale, { tr: 'Aday Havuzu', en: 'Candidate Pool' }), valueRef: ref('port_agents.total_found'), format: 'integer' },
            ],
          },
          {
            component: 'scenario_comparison_pair',
            scenarioKey: 'beta',
            title: L(locale, { tr: 'Çoklu Proforma Teklif Çağrısı', en: 'Competitive Proforma Request' }),
            summary: L(locale, { tr: 'Pazaryeri üzerinden birden fazla doğrulanmış acenteden kalem bazlı teklif', en: 'Line-by-line proforma bids across verified port agents' }),
            metrics: [
              { key: 'rfq_firms', label: L(locale, { tr: 'Kapsanan Liman', en: 'Covered Port' }), valueRef: ref('port_lookup.unlocode'), format: 'unlocode' },
            ],
          },
        ],
        decision: {
          component: 'single_decision_action',
          title: L(locale, { tr: 'Acente Talebi Kararı', en: 'Agency Request Decision' }),
          verdictRef: ref('port_agents.directory_verdict'),
          rationale: L(locale, { tr: 'Bu liman için acente talebi formunu hazırlayın; siz onaylamadan gönderilmez', en: 'Prepare an agency request for this port; nothing is sent until you publish' }),
          actionId: 'open_marketplace_rfq',
          actionLabel: L(locale, { tr: 'Acente Talebi Hazırla', en: 'Prepare Agency Request' }),
          targetRef: ref('port_lookup.unlocode'),
        },
      };

    case 'strait_watch_screen':
      return {
        schemaVersion: SELF_DRAWING_SCHEMA_VERSION,
        screenKind: 'strait_watch_screen',
        headline: L(locale, {
          tr: 'Boğaz ve Su Yolu Geçiş Trafiği',
          en: 'Strait and Chokepoint Transit Watch',
        }),
        world: {
          component: 'world_viewport',
          focusKind: 'strait',
          title: L(locale, { tr: 'Su Yolu Gözlem Koridoru', en: 'Waterway Observation Corridor' }),
          primaryLabelRef: ref('strait_watch.name'),
          secondaryLabelRef: ref('strait_watch.region_label'),
          latitudeRef: ref('strait_watch.lat'),
          longitudeRef: ref('strait_watch.lon'),
          metrics: [
            { key: 'active_ships', label: L(locale, { tr: 'Geçişteki Gemi', en: 'Ships in Transit' }), valueRef: ref('strait_watch.active_vessels'), format: 'integer' },
            { key: 'waiting_ships', label: L(locale, { tr: 'Bekleyen Gemi', en: 'Waiting Vessels' }), valueRef: ref('strait_watch.waiting_vessels'), format: 'integer' },
            { key: 'wait_hours', label: L(locale, { tr: 'Tahmini Bekleme', en: 'Estimated Wait' }), valueRef: ref('strait_watch.wait_hours'), format: 'hours' },
          ],
        },
        panels: [
          {
            component: 'strait_chokepoint_watch',
            title: L(locale, { tr: 'Canlı Geçiş Yoğunluğu ve Akıntı Durumu', en: 'Live Transit Density and Waterway State' }),
            metrics: [
              { key: 'in_corridor', label: L(locale, { tr: 'Koridordaki Gemi', en: 'Vessels in Corridor' }), valueRef: ref('strait_watch.active_vessels'), format: 'integer' },
              { key: 'at_anchorage', label: L(locale, { tr: 'Demirde Bekleyen', en: 'Anchored Queue' }), valueRef: ref('strait_watch.waiting_vessels'), format: 'integer' },
              { key: 'queue_wait', label: L(locale, { tr: 'Sıra Bekleme Süresi', en: 'Queue Hold Time' }), valueRef: ref('strait_watch.wait_hours'), format: 'hours' },
              { key: 'wind_strait', label: L(locale, { tr: 'Bölge Rüzgarı', en: 'Corridor Wind' }), valueRef: ref('strait_watch.wind_kn'), format: 'knots' },
            ],
          },
        ],
        scenarios: [
          {
            component: 'scenario_comparison_pair',
            scenarioKey: 'alpha',
            title: L(locale, { tr: 'Mevcut Sıraya Varış', en: 'Direct Queue Arrival' }),
            summary: L(locale, { tr: 'Mevcut hızla demir yerine varıp geçiş sırasını bekleme', en: 'Arrive at current speed and hold at anchorage for transit slot' }),
            metrics: [
              { key: 'hold_wait', label: L(locale, { tr: 'Demir Beklemesi', en: 'Anchorage Wait' }), valueRef: ref('strait_watch.wait_hours'), format: 'hours' },
              { key: 'queue_len', label: L(locale, { tr: 'Öndeki Gemi', en: 'Ships Ahead' }), valueRef: ref('strait_watch.waiting_vessels'), format: 'integer' },
            ],
          },
          {
            component: 'scenario_comparison_pair',
            scenarioKey: 'beta',
            title: L(locale, { tr: 'Zamanlanmış Yavaş Yaklaşma', en: 'Paced Slot Approach' }),
            summary: L(locale, { tr: 'Bekleme süresini seyirde eriterek demir süresini kısaltma', en: 'Absorb queue wait underway via slow-steaming approach' }),
            metrics: [
              { key: 'paced_wait', label: L(locale, { tr: 'Hedef Demir Süresi', en: 'Target Hold Time' }), valueRef: ref('strait_watch.paced_hold_hours'), format: 'hours' },
              { key: 'active_flow', label: L(locale, { tr: 'Aktif Akış', en: 'Active Flow' }), valueRef: ref('strait_watch.active_vessels'), format: 'integer' },
            ],
          },
        ],
        decision: {
          component: 'single_decision_action',
          title: L(locale, { tr: 'Geçiş Planlama Kararı', en: 'Strait Transit Decision' }),
          verdictRef: ref('strait_watch.transit_verdict'),
          rationale: L(locale, { tr: 'Boğaz izleme ekranında canlı geçiş sırasını ve uyarıları açın', en: 'Open live transit queue and navigation warnings on the Straits screen' }),
          actionId: 'open_straits',
          actionLabel: L(locale, { tr: 'Boğaz İzleme Ekranını Aç', en: 'Open Straits Monitor' }),
          targetRef: ref('strait_watch.id'),
        },
      };

    case 'vessel_brief_screen':
      return {
        schemaVersion: SELF_DRAWING_SCHEMA_VERSION,
        screenKind: 'vessel_brief_screen',
        headline: L(locale, {
          tr: 'Resmi Gemi Sicil Bilgileri ve Teknik Ölçüler',
          en: 'Official Ship Registry Particulars and Dimensions',
        }),
        world: {
          component: 'world_viewport',
          focusKind: 'vessel',
          title: L(locale, { tr: 'Gemi Kimlik ve Sicil Özeti', en: 'Ship Identity and Registry Focus' }),
          primaryLabelRef: ref('vessel_lookup.name'),
          secondaryLabelRef: ref('vessel_lookup.flag_state'),
          metrics: [
            { key: 'imo_num', label: L(locale, { tr: 'Gemi Numarası', en: 'Ship Number' }), valueRef: ref('vessel_lookup.imo'), format: 'imo' },
            { key: 'flag_code', label: L(locale, { tr: 'Bayrak Devleti', en: 'Flag State' }), valueRef: ref('vessel_lookup.flag_state'), format: 'text' },
            { key: 'gt_val', label: L(locale, { tr: 'Gros Tonaj', en: 'Gross Tonnage' }), valueRef: ref('vessel_lookup.gross_tonnage'), format: 'integer' },
          ],
        },
        panels: [
          {
            component: 'vessel_particulars_card',
            title: L(locale, { tr: 'Doğrulanmış Gemi Karakteristikleri', en: 'Verified Vessel Particulars' }),
            metrics: [
              { key: 'ship_name', label: L(locale, { tr: 'Gemi Adı', en: 'Vessel Name' }), valueRef: ref('vessel_lookup.name'), format: 'text' },
              { key: 'ship_type', label: L(locale, { tr: 'Gemi Tipi', en: 'Ship Type' }), valueRef: ref('vessel_lookup.ship_type'), format: 'text' },
              { key: 'loa_m', label: L(locale, { tr: 'Tam Boy', en: 'Length Overall' }), valueRef: ref('vessel_lookup.loa_m'), format: 'meters' },
              { key: 'beam_m', label: L(locale, { tr: 'Genişlik', en: 'Beam' }), valueRef: ref('vessel_lookup.beam_m'), format: 'meters' },
              { key: 'build_yr', label: L(locale, { tr: 'Yapım Yılı', en: 'Build Year' }), valueRef: ref('vessel_lookup.build_year'), format: 'integer' },
            ],
          },
        ],
        scenarios: [
          {
            component: 'scenario_comparison_pair',
            scenarioKey: 'alpha',
            title: L(locale, { tr: 'Açık Sicil Doğrulaması', en: 'Public Registry Record' }),
            summary: L(locale, { tr: 'Resmi ve açık denizcilik sicillerinden doğrulanan boyutlar', en: 'Dimensions verified from public maritime registries' }),
            metrics: [
              { key: 'reg_loa', label: L(locale, { tr: 'Kayıtlı Tam Boy', en: 'Registered Length' }), valueRef: ref('vessel_lookup.loa_m'), format: 'meters' },
              { key: 'reg_gt', label: L(locale, { tr: 'Kayıtlı Tonaj', en: 'Registered Tonnage' }), valueRef: ref('vessel_lookup.gross_tonnage'), format: 'integer' },
            ],
          },
          {
            component: 'scenario_comparison_pair',
            scenarioKey: 'beta',
            title: L(locale, { tr: 'Filo Stüdyosu Dijital İkizi', en: 'Fleet Studio Digital Profile' }),
            summary: L(locale, { tr: 'Sertifika takibi ve fotoğraf tabanlı gövde doğrulaması', en: 'Certificate tracking and photo-backed hull verification in Fleet Studio' }),
            metrics: [
              { key: 'twin_beam', label: L(locale, { tr: 'Kayıtlı Genişlik', en: 'Registered Beam' }), valueRef: ref('vessel_lookup.beam_m'), format: 'meters' },
              { key: 'twin_sources', label: L(locale, { tr: 'Doğrulayan Kaynak', en: 'Verifying Sources' }), valueRef: ref('vessel_lookup.source_count'), format: 'integer' },
            ],
          },
        ],
        decision: {
          component: 'single_decision_action',
          title: L(locale, { tr: 'Filo Stüdyosu Kararı', en: 'Fleet Studio Decision' }),
          verdictRef: ref('vessel_lookup.registry_verdict'),
          rationale: L(locale, { tr: 'Gemiyi Filo Stüdyosunda açıp sertifika ve sefer hazırlığını inceleyin', en: 'Open this ship in Fleet Studio to manage certificates and voyage readiness' }),
          actionId: 'open_fleet_vessel',
          actionLabel: L(locale, { tr: 'Filo Stüdyosunda Aç', en: 'Open in Fleet Studio' }),
          targetRef: ref('vessel_lookup.imo'),
        },
      };

    case 'route_safety_screen':
      return {
        schemaVersion: SELF_DRAWING_SCHEMA_VERSION,
        screenKind: 'route_safety_screen',
        headline: L(locale, {
          tr: 'Karina Altı Su Payı ve Rıhtım Derinlik Denetimi',
          en: 'Under-Keel Clearance and Berth Depth Safety Check',
        }),
        world: {
          component: 'world_viewport',
          focusKind: 'port',
          title: L(locale, { tr: 'Rıhtım Derinliği ve Su Çekimi Dengesi', en: 'Berth Depth and Vessel Draft Balance' }),
          primaryLabelRef: ref('port_lookup.name'),
          secondaryLabelRef: ref('route_safety_ukc.safety_status'),
          latitudeRef: ref('port_lookup.lat'),
          longitudeRef: ref('port_lookup.lon'),
          metrics: [
            { key: 'port_code', label: L(locale, { tr: 'Liman Kodu', en: 'Port Code' }), valueRef: ref('port_lookup.unlocode'), format: 'unlocode' },
            { key: 'berth_depth', label: L(locale, { tr: 'Kayıtlı Derinlik', en: 'Recorded Depth' }), valueRef: ref('route_safety_ukc.charted_depth_m'), format: 'meters' },
            { key: 'net_ukc', label: L(locale, { tr: 'Net Karina Payı', en: 'Net Under-Keel' }), valueRef: ref('route_safety_ukc.effective_ukc_m'), format: 'meters' },
          ],
        },
        panels: [
          {
            component: 'port_entry_checklist',
            title: L(locale, { tr: 'Statik Su Çekimi, Çökme ve Dalga Payı', en: 'Static Draft, Squat and Wave Allowance' }),
            metrics: [
              { key: 'charted_d', label: L(locale, { tr: 'Liman Derinliği', en: 'Port Depth' }), valueRef: ref('route_safety_ukc.charted_depth_m'), format: 'meters' },
              { key: 'static_draft', label: L(locale, { tr: 'Gemi Su Çekimi', en: 'Vessel Draft' }), valueRef: ref('route_safety_ukc.vessel_draft_m'), format: 'meters' },
              { key: 'squat_m', label: L(locale, { tr: 'Hız Çökme Payı', en: 'Dynamic Squat' }), valueRef: ref('route_safety_ukc.squat_m'), format: 'meters' },
              { key: 'min_req_ukc', label: L(locale, { tr: 'Asgari Emniyet Payı', en: 'Minimum Safety Margin' }), valueRef: ref('route_safety_ukc.required_ukc_m'), format: 'meters' },
            ],
          },
        ],
        scenarios: [
          {
            component: 'scenario_comparison_pair',
            scenarioKey: 'alpha',
            title: L(locale, { tr: 'Normal Yaklaşma Hızı', en: 'Standard Approach Speed' }),
            summary: L(locale, { tr: 'Normal kanal yaklaşma hızında çökme dahil net su payı', en: 'Net under-keel clearance including squat at standard approach speed' }),
            metrics: [
              { key: 'std_squat', label: L(locale, { tr: 'Çökme Payı', en: 'Squat Allowance' }), valueRef: ref('route_safety_ukc.squat_m'), format: 'meters' },
              { key: 'std_ukc', label: L(locale, { tr: 'Net Su Payı', en: 'Net Clearance' }), valueRef: ref('route_safety_ukc.effective_ukc_m'), format: 'meters' },
            ],
          },
          {
            component: 'scenario_comparison_pair',
            scenarioKey: 'beta',
            title: L(locale, { tr: 'Düşük Yaklaşma Hızı', en: 'Dead-Slow Harbour Entry' }),
            summary: L(locale, { tr: 'Yaklaşma hızı düşürülerek kazanılan ilave karina altı emniyet payı', en: 'Additional under-keel margin gained by dead-slow harbour approach' }),
            metrics: [
              { key: 'slow_squat', label: L(locale, { tr: 'Düşük Hız Çökme', en: 'Reduced Squat' }), valueRef: ref('route_safety_ukc.slow_squat_m'), format: 'meters' },
              { key: 'slow_ukc', label: L(locale, { tr: 'Artırılmış Su Payı', en: 'Improved Clearance' }), valueRef: ref('route_safety_ukc.slow_effective_ukc_m'), format: 'meters' },
            ],
          },
        ],
        decision: {
          component: 'single_decision_action',
          title: L(locale, { tr: 'Derinlik Emniyeti Kararı', en: 'Depth Safety Decision' }),
          verdictRef: ref('route_safety_ukc.ukc_verdict'),
          rationale: L(locale, { tr: 'Rota ve derinlik senaryoları ekranında tam omurga kesitini inceleyin', en: 'Inspect full bathymetry and keel profile on the Route Safety screen' }),
          actionId: 'open_route',
          actionLabel: L(locale, { tr: 'Derinlik Senaryolarını Aç', en: 'Open Depth Scenarios' }),
          targetRef: ref('port_lookup.unlocode'),
        },
      };

    case 'corridor_compare_screen':
      return {
        schemaVersion: SELF_DRAWING_SCHEMA_VERSION,
        screenKind: 'corridor_compare_screen',
        headline: L(locale, {
          tr: 'İki Deniz Rotası ve Seyir Seçeneği Karşılaştırması',
          en: 'Two-Corridor Sea Route and Transit Comparison',
        }),
        world: {
          component: 'world_viewport',
          focusKind: 'route',
          title: L(locale, { tr: 'Karşılaştırılan Deniz Koridoru', en: 'Compared Maritime Corridor' }),
          primaryLabelRef: ref('corridor_compare.corridor_label'),
          secondaryLabelRef: ref('corridor_compare.speed_basis_label'),
          latitudeRef: ref('corridor_compare.origin_lat'),
          longitudeRef: ref('corridor_compare.origin_lon'),
          metrics: [
            { key: 'orig_code', label: L(locale, { tr: 'Kalkış', en: 'Origin' }), valueRef: ref('corridor_compare.origin_unlocode'), format: 'unlocode' },
            { key: 'dest_code', label: L(locale, { tr: 'Varış', en: 'Destination' }), valueRef: ref('corridor_compare.destination_unlocode'), format: 'unlocode' },
            { key: 'primary_nm', label: L(locale, { tr: 'Ana Deniz Yolu', en: 'Primary Sea Distance' }), valueRef: ref('corridor_compare.alpha_distance_nm'), format: 'nautical_miles' },
          ],
        },
        panels: [
          {
            component: 'voyage_eta_speed',
            title: L(locale, { tr: 'Mesafe, Süre ve Geçit Farkları', en: 'Distance, Duration and Passage Delta' }),
            metrics: [
              { key: 'alpha_nm', label: L(locale, { tr: 'Doğrudan Rota Mesafesi', en: 'Direct Route Distance' }), valueRef: ref('corridor_compare.alpha_distance_nm'), format: 'nautical_miles' },
              { key: 'alpha_h', label: L(locale, { tr: 'Doğrudan Seyir Süresi', en: 'Direct Transit Hours' }), valueRef: ref('corridor_compare.alpha_hours'), format: 'hours' },
              { key: 'beta_nm', label: L(locale, { tr: 'Alternatif Rota Mesafesi', en: 'Alternative Route Distance' }), valueRef: ref('corridor_compare.beta_distance_nm'), format: 'nautical_miles' },
              { key: 'beta_h', label: L(locale, { tr: 'Alternatif Seyir Süresi', en: 'Alternative Transit Hours' }), valueRef: ref('corridor_compare.beta_hours'), format: 'hours' },
            ],
          },
        ],
        scenarios: [
          {
            component: 'scenario_comparison_pair',
            scenarioKey: 'alpha',
            title: L(locale, { tr: 'Doğrudan Deniz Koridoru', en: 'Direct Maritime Corridor' }),
            summary: L(locale, { tr: 'En kısa onaylı deniz şeridi üzerinden standart geçiş', en: 'Shortest charted sea-lane passage between departure and arrival ports' }),
            metrics: [
              { key: 'sc_a_nm', label: L(locale, { tr: 'Mesafe', en: 'Distance' }), valueRef: ref('corridor_compare.alpha_distance_nm'), format: 'nautical_miles' },
              { key: 'sc_a_h', label: L(locale, { tr: 'Süre', en: 'Duration' }), valueRef: ref('corridor_compare.alpha_hours'), format: 'hours' },
            ],
          },
          {
            component: 'scenario_comparison_pair',
            scenarioKey: 'beta',
            title: L(locale, { tr: 'Alternatif Koridor veya Bekleme', en: 'Alternative Diversion Corridor' }),
            summary: L(locale, { tr: 'Kanal kapanması veya ağır hava durumunda sapma rotası', en: 'Diversion passage avoiding strait congestion or heavy weather' }),
            metrics: [
              { key: 'sc_b_nm', label: L(locale, { tr: 'Sapma Mesafesi', en: 'Diversion Distance' }), valueRef: ref('corridor_compare.beta_distance_nm'), format: 'nautical_miles' },
              { key: 'sc_b_h', label: L(locale, { tr: 'Sapma Süresi', en: 'Diversion Duration' }), valueRef: ref('corridor_compare.beta_hours'), format: 'hours' },
            ],
          },
        ],
        decision: {
          component: 'single_decision_action',
          title: L(locale, { tr: 'Koridor Seçim Kararı', en: 'Corridor Selection Decision' }),
          verdictRef: ref('corridor_compare.compare_verdict'),
          rationale: L(locale, { tr: 'Harita üzerinde her iki rotanın derinlik ve hava kesitini karşılaştırın', en: 'Compare bathymetry and weather cross-sections of both routes on the map' }),
          actionId: 'open_route',
          actionLabel: L(locale, { tr: 'Rota Seçeneklerini Aç', en: 'Open Route Options' }),
          targetRef: ref('corridor_compare.destination_unlocode'),
        },
      };
  }
}

export interface ModelFreeResolveOutcome {
  readonly matched: boolean;
  readonly resolutionMode: 'model_free_cached' | 'model_free_fresh' | 'unmatched';
  readonly shapeKey: string;
  readonly cacheHit: boolean;
  readonly archetype: SelfDrawingScreenKind | null;
  readonly subjects: ExtractedMaritimeSubjects;
  readonly requiredTools: readonly SelfDrawingRequiredToolId[];
  readonly spec: SelfDrawingLayoutSpec | null;
}

const defaultSharedShapeCache = new QuestionShapeLayoutCache(128);

export function getSharedQuestionShapeCache(): QuestionShapeLayoutCache {
  return defaultSharedShapeCache;
}

/**
 * Resolves common maritime operator questions deterministically with zero LLM calls,
 * reusing the validated `SelfDrawingLayoutSpec` from `QuestionShapeLayoutCache` on shape hits.
 */
export function resolveModelFreeSelfDrawing(
  question: string,
  locale: CaelusLocale = 'en',
  cache: QuestionShapeLayoutCache = defaultSharedShapeCache
): ModelFreeResolveOutcome {
  const subjects = extractMaritimeSubjects(question);
  const archetype = classifyMaritimeArchetype(question, subjects);
  const shapeKey = computeQuestionShapeKey(question, locale, archetype);

  if (!archetype) {
    return {
      matched: false,
      resolutionMode: 'unmatched',
      shapeKey,
      cacheHit: false,
      archetype: null,
      subjects,
      requiredTools: [],
      spec: null,
    };
  }

  const requiredTools = requiredToolsForArchetype(archetype);
  const cached = cache.get(shapeKey);
  if (cached) {
    return {
      matched: true,
      resolutionMode: 'model_free_cached',
      shapeKey,
      cacheHit: true,
      archetype,
      subjects,
      requiredTools,
      spec: cached,
    };
  }

  const freshSpec = buildDeterministicArchetypeSpec(archetype, locale);
  const validated = parseSelfDrawingLayoutSpec(freshSpec);
  if (!validated.ok) {
    throw new Error(`Internal deterministic spec failed closed Zod schema (${archetype}): ${validated.errorCode}`);
  }
  const storedSpec = cache.set(shapeKey, validated.spec);

  return {
    matched: true,
    resolutionMode: 'model_free_fresh',
    shapeKey,
    cacheHit: false,
    archetype,
    subjects,
    requiredTools,
    spec: storedSpec,
  };
}

export type SelfDrawingToolRunner = (params: {
  readonly question: string;
  readonly locale: CaelusLocale;
  readonly archetype: SelfDrawingScreenKind;
  readonly subjects: ExtractedMaritimeSubjects;
  readonly requiredTools: readonly SelfDrawingRequiredToolId[];
}) => Promise<ToolResultBag>;

export type SelfDrawingModelPlanner = (params: {
  readonly question: string;
  readonly locale: CaelusLocale;
  readonly subjects: ExtractedMaritimeSubjects;
}) => Promise<{
  readonly candidateSpec: unknown;
  readonly requiredTools: readonly SelfDrawingRequiredToolId[];
}>;

export interface ExecuteSelfDrawingResult {
  readonly question: string;
  readonly locale: CaelusLocale;
  readonly shapeKey: string;
  readonly cacheHit: boolean;
  readonly resolutionMode: 'model_free_cached' | 'model_free_fresh' | 'model_validated' | 'rejected_schema' | 'unmatched';
  readonly schemaValidation: SelfDrawingParseOutcome | null;
  readonly spec: SelfDrawingLayoutSpec | null;
  readonly subjects: ExtractedMaritimeSubjects;
  readonly toolBag: ToolResultBag;
  readonly bindOutcome: SelfDrawingBindOutcome;
}

/**
 * Full Phase 8 execution pipeline:
 *  1. Model-free deterministic resolver + shape cache first (`8.3`).
 *  2. Optional injected `modelPlanner` fallback for novel questions, gated strictly by `parseSelfDrawingLayoutSpec` (`8.1`).
 *  3. Tool execution via injected `toolRunner`.
 *  4. Fail-closed reference binding via `bindSelfDrawingLayout` (`8.2`).
 */
export async function executeSelfDrawingQuestion(params: {
  readonly question: string;
  readonly locale?: CaelusLocale;
  readonly toolRunner: SelfDrawingToolRunner;
  readonly cache?: QuestionShapeLayoutCache;
  readonly modelPlanner?: SelfDrawingModelPlanner;
}): Promise<ExecuteSelfDrawingResult> {
  const locale = params.locale ?? 'en';
  const cache = params.cache ?? defaultSharedShapeCache;
  const resolved = resolveModelFreeSelfDrawing(params.question, locale, cache);

  let activeSpec: SelfDrawingLayoutSpec | null = resolved.spec;
  let activeArchetype: SelfDrawingScreenKind | null = resolved.archetype;
  let requiredTools: readonly SelfDrawingRequiredToolId[] = resolved.requiredTools;
  let resolutionMode: ExecuteSelfDrawingResult['resolutionMode'] = resolved.resolutionMode;
  let schemaValidation: SelfDrawingParseOutcome | null = activeSpec ? { ok: true, spec: activeSpec } : null;

  if (!activeSpec && params.modelPlanner) {
    const planned = await params.modelPlanner({
      question: params.question,
      locale,
      subjects: resolved.subjects,
    });
    const parsed = parseSelfDrawingLayoutSpec(planned.candidateSpec);
    schemaValidation = parsed;
    if (!parsed.ok) {
      const rejectedMsg =
        locale === 'tr'
          ? 'Önerilen ekran şeması kapalı güvenlik doğrulamasından geçemedi (onaysız bileşen veya ham sayı tespit edildi).'
          : 'The proposed screen layout failed closed schema validation (unapproved component, markup, or raw number rejected).';
      return {
        question: params.question,
        locale,
        shapeKey: resolved.shapeKey,
        cacheHit: false,
        resolutionMode: 'rejected_schema',
        schemaValidation: parsed,
        spec: null,
        subjects: resolved.subjects,
        toolBag: {},
        bindOutcome: {
          status: 'suppressed',
          suppressed: true,
          layout: null,
          unresolvedRefs: [],
          honestMessage: rejectedMsg,
          sources: [],
        },
      };
    }
    activeSpec = parsed.spec;
    activeArchetype = parsed.spec.screenKind;
    requiredTools = planned.requiredTools;
    resolutionMode = 'model_validated';
    cache.set(resolved.shapeKey, parsed.spec);
  }

  if (!activeSpec || !activeArchetype) {
    const unmatchedMsg =
      locale === 'tr'
        ? 'Bu soru için doğrulanmış bir denizcilik ekran şablonu veya canlı araç verisi bulunamadı. Liman adı, UN/LOCODE, gemi IMO numarası veya boğaz adı belirterek sorabilirsiniz.'
        : 'No verified maritime layout or live tool source matched this question. Specify a port name, UN/LOCODE, 7-digit ship IMO, or strait name.';
    return {
      question: params.question,
      locale,
      shapeKey: resolved.shapeKey,
      cacheHit: false,
      resolutionMode: 'unmatched',
      schemaValidation,
      spec: null,
      subjects: resolved.subjects,
      toolBag: {},
      bindOutcome: {
        status: 'suppressed',
        suppressed: true,
        layout: null,
        unresolvedRefs: [],
        honestMessage: unmatchedMsg,
        sources: [],
      },
    };
  }

  const toolBag = await params.toolRunner({
    question: params.question,
    locale,
    archetype: activeArchetype,
    subjects: resolved.subjects,
    requiredTools,
  });

  const bindOutcome = bindSelfDrawingLayout(activeSpec, toolBag, locale);

  return {
    question: params.question,
    locale,
    shapeKey: resolved.shapeKey,
    cacheHit: resolved.cacheHit,
    resolutionMode,
    schemaValidation,
    spec: activeSpec,
    subjects: resolved.subjects,
    toolBag,
    bindOutcome,
  };
}
