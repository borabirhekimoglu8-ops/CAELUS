/**
 * CAELUS Core Sea Memory Planner (`functions/api/v1/core/_planner.ts`).
 *
 * Turns CAELUS Çekirdek into a memory-first planner:
 *  1. Resolves query subjects (port UN/LOCODE, ship IMO, strait, country) from the current
 *     question and recent conversation history deterministically (< 5 ms).
 *  2. Queries D1 Sea Memory (`facts`) for fresh and stale observations.
 *  3. Serves pure fresh-memory weather / vessel-identity / nav-warning questions directly
 *     in < 2 s (typically < 150 ms, 0 LLM neurons, `tools_used: ['memory']`) with full source citations.
 *  4. Dispatches the specialist agent on demand when fresh memory is missing/stale for a
 *     pure weather query, persisting the new fact into Sea Memory + running Verifier & Watch.
 *  5. Injects compact Sea Memory context into the LLM planner prompt for multi-part questions
 *     and writes live tool results back into Sea Memory so subsequent queries are instant.
 */
import type { D1DatabaseLike, PagesContext } from '../../_shared';
import {
  findTopAttentionPort,
  findTopAttentionStrait,
  findTrackedRouteLeg,
} from '../agents/_attention';
import {
  getLatestFact,
  writeFact,
} from '../agents/_sea_memory';
import { runAgentPipeline } from '../agents/registry';
import {
  degreesToCompass,
  SEA_WEATHER_TTL_S,
  type SeaWeatherReading,
} from '../agents/seaWeather';
import {
  VESSEL_IDENTITY_TTL_S,
  type VesselIdentityFactValue,
} from '../agents/vesselIdentity';
import { REGULATION_TTL_S } from '../agents/regulation';
import type { QueriedFact, Subject } from '../agents/_types';
import { verifyImoCheckDigit } from '../fleet/imo/[imo]/harvest-and-forge';
import type { ToolResult, ToolSource } from './_chat_tools';

export type PlannerLocale = 'tr' | 'en' | 'el' | 'fr';

export interface MemoryHitSummary {
  subject_kind: string;
  subject_id: string;
  predicate: string;
  fresh: boolean;
  age_s: number;
  confidence: number;
  source_id: string;
  source_url: string;
  observed_utc: string;
}

export interface PlannedMemoryResolution {
  subjects: Subject[];
  predicates: string[];
  hits: Array<{ fact: QueriedFact; summary: MemoryHitSummary }>;
  promptContext: string;
}

export interface DirectMemoryAnswer {
  answerText: string;
  sources: ToolSource[];
  tools_used: string[];
  memory_hits: MemoryHitSummary[];
  agents_dispatched: string[];
  from_memory: boolean;
}

function foldForMatch(text: string): string {
  return text.replace(/İ/g, 'i').replace(/I/g, 'i').toLowerCase();
}

function aliasRe(inner: string): RegExp {
  return new RegExp(
    `(?<![\\p{L}\\p{N}_])(?:${inner})(?:['’]?(?:da|de|ta|te|dan|den|tan|ten|nda|nde|ndan|nden|a|e|ya|ye|nın|nin|nun|nün|ın|in|un|ün))?(?![\\p{L}\\p{N}_])`,
    'iu'
  );
}

const PORT_ALIAS_MAP: Array<{ pattern: RegExp; unlocode: string; label: string }> = [
  { pattern: aliasRe('pire|piraeus|peiraias|πειραι[άα]ς?'), unlocode: 'GRPIR', label: 'Piraeus' },
  { pattern: aliasRe('çeşme|cesme'), unlocode: 'TRCES', label: 'Cesme' },
  { pattern: aliasRe('sakız|sakiz|chios|χ[ίι]ος'), unlocode: 'GRJKH', label: 'Chios' },
  { pattern: aliasRe('izmir'), unlocode: 'TRIZM', label: 'Izmir' },
  { pattern: aliasRe('sığacık|sigacik|teos|seferihisar'), unlocode: 'TRSEF', label: 'Sigacik / Teos' },
  { pattern: aliasRe('samos|sisam|vathy'), unlocode: 'GRSMI', label: 'Samos' },
  { pattern: aliasRe('mersin'), unlocode: 'TRMER', label: 'Mersin' },
  { pattern: aliasRe('selanik|thessaloniki'), unlocode: 'GRSKG', label: 'Thessaloniki' },
  { pattern: aliasRe('rotterdam'), unlocode: 'NLRTM', label: 'Rotterdam' },
  { pattern: aliasRe('singapur|singapore'), unlocode: 'SGSIN', label: 'Singapore' },
  { pattern: aliasRe('hamburg'), unlocode: 'DEHAM', label: 'Hamburg' },
  { pattern: aliasRe('antwerp|anvers'), unlocode: 'BEANR', label: 'Antwerp' },
  { pattern: aliasRe('marsilya|marseille'), unlocode: 'FRMRS', label: 'Marseille' },
  { pattern: aliasRe('cenova|genoa'), unlocode: 'ITGOA', label: 'Genoa' },
  { pattern: aliasRe('valencia|valensiya'), unlocode: 'ESVLC', label: 'Valencia' },
  { pattern: aliasRe('shanghai|şanghay|sanghay'), unlocode: 'CNSHA', label: 'Shanghai' },
  { pattern: aliasRe('busan'), unlocode: 'KRPUS', label: 'Busan' },
  { pattern: aliasRe('jebel ali|dubai'), unlocode: 'AEJEA', label: 'Jebel Ali' },
  { pattern: aliasRe('helsinki'), unlocode: 'FIHEL', label: 'Helsinki' },
  { pattern: aliasRe('oslo'), unlocode: 'NOOSL', label: 'Oslo' },
  { pattern: aliasRe('felixstowe'), unlocode: 'GBFXT', label: 'Felixstowe' },
  { pattern: aliasRe('port said'), unlocode: 'EGPSD', label: 'Port Said' },
  { pattern: aliasRe('çanakkale|canakkale'), unlocode: 'TRCAN', label: 'Canakkale' },
];

const STRAIT_ALIAS_MAP: Array<{ pattern: RegExp; id: string; label: string }> = [
  { pattern: aliasRe('istanbul\\s+boğazı?|istanbul\\s+bogazi?|bosporus|bosphorus'), id: 'istanbul', label: 'İstanbul Boğazı' },
  { pattern: aliasRe('çanakkale\\s+boğazı?|canakkale\\s+bogazi?|dardanelles'), id: 'canakkale', label: 'Çanakkale Boğazı' },
  { pattern: aliasRe('süveyş|suveys|suez'), id: 'suez', label: 'Suez Canal' },
  { pattern: aliasRe('cebelitarık|cebelitarik|gibraltar'), id: 'gibraltar', label: 'Strait of Gibraltar' },
  { pattern: aliasRe('hürmüz|hurmuz|hormuz'), id: 'hormuz', label: 'Strait of Hormuz' },
  { pattern: aliasRe('bab[\\s-]el[\\s-]mandeb|babülmendep'), id: 'bab_el_mandeb', label: 'Bab el-Mandeb' },
  { pattern: aliasRe('malakka|malacca'), id: 'malacca', label: 'Strait of Malacca' },
  { pattern: aliasRe('panama\\s+kanalı?|panama\\s+canal'), id: 'panama', label: 'Panama Canal' },
];

const COUNTRY_ALIAS_MAP: Array<{ pattern: RegExp; iso2: string }> = [
  { pattern: aliasRe('türkiye|turkiye|turkey'), iso2: 'TR' },
  { pattern: aliasRe('yunanistan|greece|hellenic'), iso2: 'GR' },
  { pattern: aliasRe('hollanda|netherlands'), iso2: 'NL' },
  { pattern: aliasRe('ingiltere|birleşik krallık|united kingdom'), iso2: 'GB' },
  { pattern: aliasRe('almanya|germany'), iso2: 'DE' },
  { pattern: aliasRe('fransa|france'), iso2: 'FR' },
];

function extractSubjectsFromText(text: string): Subject[] {
  const out: Subject[] = [];
  const seen = new Set<string>();
  const folded = foldForMatch(text);
  const add = (s: Subject) => {
    const key = `${s.kind}:${s.id}`;
    if (!seen.has(key)) {
      seen.add(key);
      out.push(s);
    }
  };

  // Explicit 5-character UN/LOCODE tokens (excluding common words/abbreviations)
  const excludedTokens = new Set(['SOLAS', 'MARPO', 'STCW', 'PARIS', 'BLACK', 'LLOYD', 'NAVEX', 'PILOT', 'CARGO', 'FERRY', 'SHIPS', 'PORTS', 'WINDS', 'WAVES', 'SWELL', 'HTTPS', 'ERROR', 'LOCAL', 'READY']);
  for (const m of text.matchAll(/\b([A-Z]{2}[A-Z0-9]{3})\b/g)) {
    const code = m[1];
    if (excludedTokens.has(code)) continue;
    const known = findTopAttentionPort(code);
    if (known) {
      add({ kind: 'port', id: known.unlocode, label: known.name, lat: known.lat, lon: known.lon, country: known.country });
    }
  }

  for (const a of STRAIT_ALIAS_MAP) {
    if (a.pattern.test(folded)) {
      const st = findTopAttentionStrait(a.id);
      add({ kind: 'strait', id: a.id, label: a.label, lat: st?.lat, lon: st?.lon });
    }
  }

  for (const p of PORT_ALIAS_MAP) {
    if (p.pattern.test(folded)) {
      const top = findTopAttentionPort(p.unlocode);
      add({
        kind: 'port',
        id: p.unlocode,
        label: p.label,
        lat: top?.lat,
        lon: top?.lon,
        country: top?.country,
      });
    }
  }

  // Istanbul port (only when not solely asking about the Bosporus strait)
  if (aliasRe('istanbul').test(folded) && !/(?<![\p{L}\p{N}_])(?:boğaz|bogaz|bosporus|bosphorus)/iu.test(folded)) {
    const top = findTopAttentionPort('TRIST');
    add({ kind: 'port', id: 'TRIST', label: 'Istanbul', lat: top?.lat, lon: top?.lon, country: 'TR' });
  }

  for (const m of text.matchAll(/\b(?:IMO\s*)?(\d{7})\b/gi)) {
    const chk = verifyImoCheckDigit(m[1]);
    if (chk.valid) {
      add({ kind: 'vessel', id: String(chk.imo) });
    }
  }

  for (const c of COUNTRY_ALIAS_MAP) {
    if (c.pattern.test(folded)) {
      add({ kind: 'country', id: c.iso2 });
    }
  }

  // Two distinct ports + corridor/route phrasing -> add route leg subject ahead of individual ports
  const portSubjects = out.filter((s) => s.kind === 'port');
  if (
    portSubjects.length >= 2 &&
    /(?:rota\p{L}*|hat\p{L}*|arasında|arasinda|route|corridor|ferry|sefer|geçiş|[–—-])/iu.test(folded)
  ) {
    const p1 = portSubjects[0];
    const p2 = portSubjects[1];
    const pairKey = `${p1.id}-${p2.id}`;
    const knownLeg = findTrackedRouteLeg(pairKey);
    const lat = knownLeg?.lat ?? (p1.lat != null && p2.lat != null ? Number(((p1.lat + p2.lat) / 2).toFixed(4)) : undefined);
    const lon = knownLeg?.lon ?? (p1.lon != null && p2.lon != null ? Number(((p1.lon + p2.lon) / 2).toFixed(4)) : undefined);
    out.unshift({
      kind: 'route',
      id: knownLeg?.id ?? `${pairKey}:leg1`,
      label: knownLeg?.name ?? `${p1.label ?? p1.id} – ${p2.label ?? p2.id}`,
      lat,
      lon,
    });
  }

  return out;
}

export function resolveQuerySubjects(
  query: string,
  history: Array<{ role: string; content: string }>
): Subject[] {
  const direct = extractSubjectsFromText(query);
  if (direct.length > 0) return direct;

  // Deictic follow-up ("Orada şu an hava nasıl?", "What's the weather there?"): inspect latest history turns
  for (let i = history.length - 1; i >= Math.max(0, history.length - 4); i--) {
    const fromHist = extractSubjectsFromText(history[i].content);
    if (fromHist.length > 0) return fromHist;
  }
  return [];
}

const WEATHER_INTENT_RE =
  /(?<![\p{L}\p{N}_])(?:hava|dalga\p{L}*|rüzg[âa]r\p{L}*|fırtına\p{L}*|firtina\p{L}*|deniz\s*durumu|görüş|gorus|sıcaklık|sicaklik|swell|weather|wave\p{L}*|wind\p{L}*|sea\s*state|visibility|καιρ\p{L}*|κύμα\p{L}*|άνεμ\p{L}*|météo|vague\p{L}*|vent\p{L}*)(?![\p{L}\p{N}_])/iu;
const COMPLEX_OR_NON_WEATHER_RE =
  /(?<![\p{L}\p{N}_])(?:belge\p{L}*|sertifika\p{L}*|evrak\p{L}*|giriş\p{L}*|giris\p{L}*|acente\p{L}*|agent\p{L}*|harita\p{L}*|ekran\p{L}*|aç|ac|open|varır|varir|eta|ne\s*zaman|kârlı|karli|bilet\p{L}*|fiyat\p{L}*|filo\p{L}*|mou|mevzuat\p{L}*|kural\p{L}*|rule\p{L}*|allowed|girebilir|permit\p{L}*|solas|marpol|un\/locode|kodu\s*ne)(?![\p{L}\p{N}_])/iu;
const VESSEL_IDENTITY_INTENT_RE =
  /(?<![\p{L}\p{N}_])(?:bayra[ğg]\p{L}*|flag|adı\s*ve\s*tipi|tipi\s*ne|gemi.*hakkında|gross\s*ton\p{L}*|tonaj\p{L}*|ship\s*type|particulars|identity)(?![\p{L}\p{N}_])/iu;
const NAV_WARNING_INTENT_RE =
  /(?<![\p{L}\p{N}_])(?:navtex|navarea|seyir\s*uyar\p{L}*|navigational\s*warn\p{L}*|liman\s*uyar\p{L}*)(?![\p{L}\p{N}_])/iu;
const REGULATION_INTENT_RE =
  /(?<![\p{L}\p{N}_])(?:mevzuat\p{L}*|liman\s*devleti|psc|mou|yönetmelik\p{L}*|regulation\p{L}*|maritime\s*rules)(?![\p{L}\p{N}_])/iu;
const TRAFFIC_INTENT_RE =
  /(?<![\p{L}\p{N}_])(?:kuyruk\p{L}*|yoğunluk\p{L}*|trafik\p{L}*|boğaz.*geçiş|queue\p{L}*|traffic|transit\p{L}*|nerede|konum\p{L}*|position\p{L}*)(?![\p{L}\p{N}_])/iu;

export function detectRequestedPredicates(query: string): string[] {
  const folded = foldForMatch(query);
  const preds: string[] = [];
  if (WEATHER_INTENT_RE.test(folded)) preds.push('marine_weather');
  if (VESSEL_IDENTITY_INTENT_RE.test(folded)) preds.push('vessel_identity');
  if (NAV_WARNING_INTENT_RE.test(folded)) preds.push('port_nav_warnings');
  if (REGULATION_INTENT_RE.test(folded)) preds.push('country_regulations');
  if (TRAFFIC_INTENT_RE.test(folded)) preds.push('strait_queue', 'vessel_position');
  return preds;
}

export function isPureWeatherQuery(query: string, subjects: Subject[]): boolean {
  const folded = foldForMatch(query);
  return (
    WEATHER_INTENT_RE.test(folded) &&
    !COMPLEX_OR_NON_WEATHER_RE.test(folded) &&
    subjects.some((s) => s.kind === 'route' || s.kind === 'port' || s.kind === 'strait')
  );
}

export function isPureVesselIdentityQuery(query: string, subjects: Subject[]): boolean {
  const folded = foldForMatch(query);
  return (
    VESSEL_IDENTITY_INTENT_RE.test(folded) &&
    !WEATHER_INTENT_RE.test(folded) &&
    !COMPLEX_OR_NON_WEATHER_RE.test(folded) &&
    subjects.some((s) => s.kind === 'vessel')
  );
}

function compassLocalized(compassEn: string | null, compassTr: string | null, lang: PlannerLocale): string {
  if (lang === 'tr') return compassTr ?? compassEn ?? 'bilinmiyor';
  const mapEl: Record<string, string> = {
    N: 'βόρειος',
    NE: 'βορειοανατολικός',
    E: 'ανατολικός',
    SE: 'νοτιοανατολικός',
    S: 'νότιος',
    SW: 'νοτιοδυτικός',
    W: 'δυτικός',
    NW: 'βορειοδυτικός',
  };
  const mapFr: Record<string, string> = {
    N: 'nord',
    NE: 'nord-est',
    E: 'est',
    SE: 'sud-est',
    S: 'sud',
    SW: 'sud-ouest',
    W: 'ouest',
    NW: 'nord-ouest',
  };
  if (lang === 'el' && compassEn && mapEl[compassEn]) return mapEl[compassEn];
  if (lang === 'fr' && compassEn && mapFr[compassEn]) return mapFr[compassEn];
  return compassEn ?? 'unknown';
}

function formatAgeLabel(ageS: number, lang: PlannerLocale): string {
  const mins = Math.max(0, Math.round(ageS / 60));
  if (lang === 'tr') return mins < 1 ? `${ageS} sn önce` : `${mins} dk önce`;
  if (lang === 'el') return mins < 1 ? `πριν ${ageS} δευτ.` : `πριν ${mins} λεπτά`;
  if (lang === 'fr') return mins < 1 ? `il y a ${ageS} s` : `il y a ${mins} min`;
  return mins < 1 ? `${ageS} s ago` : `${mins} min ago`;
}

export function formatWeatherFromMemory(
  subject: Subject,
  fact: QueriedFact<SeaWeatherReading>,
  lang: PlannerLocale
): string {
  const w = fact.value;
  const place = w.port_name || subject.label || subject.id;
  const windDir = compassLocalized(w.wind_compass, w.wind_compass_tr, lang);
  const windPart =
    w.wind_kn !== null ? `${w.wind_kn.toFixed(1)} kn (${windDir}${w.beaufort !== null ? `, Bft ${w.beaufort}` : ''})` : null;
  const wavePart = w.wave_height_m !== null ? `${w.wave_height_m.toFixed(1)} m` : null;
  const swellPart =
    w.swell_height_m !== null
      ? `${w.swell_height_m.toFixed(1)} m${w.swell_period_s !== null ? ` / ${w.swell_period_s.toFixed(1)} s` : ''}`
      : null;
  const visPart = w.visibility_nm !== null ? `${w.visibility_nm.toFixed(1)} NM` : null;
  const seaTempPart = w.sea_temp_c !== null ? `${w.sea_temp_c.toFixed(1)} °C` : null;
  const obsUtc = fact.observed_utc.replace('T', ' ').slice(0, 16) + ' UTC';
  const ageLabel = formatAgeLabel(fact.age_s, lang);

  if (lang === 'tr') {
    const lines = [`${place} (${subject.id}) güncel deniz-hava durumu (${obsUtc}, ${ageLabel}):`];
    if (windPart) lines.push(`- Rüzgâr: ${windPart}`);
    if (wavePart) lines.push(`- Dalga yüksekliği: ${wavePart}`);
    if (swellPart) lines.push(`- Soluğan (swell): ${swellPart}`);
    if (visPart) lines.push(`- Görüş mesafesi: ${visPart}`);
    if (seaTempPart) lines.push(`- Deniz suyu sıcaklığı: ${seaTempPart}`);
    lines.push(`- Kaynak: ${fact.source_id} (güven ${Math.round(fact.confidence * 100)}%)`);
    return lines.join('\n');
  }
  if (lang === 'el') {
    const lines = [`${place} (${subject.id}) θαλάσσιος καιρός (${obsUtc}, ${ageLabel}):`];
    if (windPart) lines.push(`- Άνεμος: ${windPart}`);
    if (wavePart) lines.push(`- Ύψος κύματος: ${wavePart}`);
    if (swellPart) lines.push(`- Αποθαλασσία: ${swellPart}`);
    if (visPart) lines.push(`- Ορατότητα: ${visPart}`);
    if (seaTempPart) lines.push(`- Θερμοκρασία θάλασσας: ${seaTempPart}`);
    lines.push(`- Πηγή: ${fact.source_id} (εμπιστοσύνη ${Math.round(fact.confidence * 100)}%)`);
    return lines.join('\n');
  }
  if (lang === 'fr') {
    const lines = [`Météo marine à ${place} (${subject.id}) (${obsUtc}, ${ageLabel}) :`];
    if (windPart) lines.push(`- Vent : ${windPart}`);
    if (wavePart) lines.push(`- Hauteur de vague : ${wavePart}`);
    if (swellPart) lines.push(`- Houle : ${swellPart}`);
    if (visPart) lines.push(`- Visibilité : ${visPart}`);
    if (seaTempPart) lines.push(`- Température de mer : ${seaTempPart}`);
    lines.push(`- Source : ${fact.source_id} (confiance ${Math.round(fact.confidence * 100)} %)`);
    return lines.join('\n');
  }
  const lines = [`${place} (${subject.id}) live sea & weather (${obsUtc}, ${ageLabel}):`];
  if (windPart) lines.push(`- Wind: ${windPart}`);
  if (wavePart) lines.push(`- Wave height: ${wavePart}`);
  if (swellPart) lines.push(`- Swell: ${swellPart}`);
  if (visPart) lines.push(`- Visibility: ${visPart}`);
  if (seaTempPart) lines.push(`- Sea surface temp: ${seaTempPart}`);
  lines.push(`- Source: ${fact.source_id} (confidence ${Math.round(fact.confidence * 100)}%)`);
  return lines.join('\n');
}

export function formatVesselIdentityFromMemory(
  fact: QueriedFact<VesselIdentityFactValue>,
  lang: PlannerLocale
): string {
  const v = fact.value;
  const obsUtc = fact.observed_utc.replace('T', ' ').slice(0, 16) + ' UTC';
  const name = v.name || (lang === 'tr' ? 'bilinmiyor' : 'unknown');
  const flag = v.flagIso2 || v.flagName || (lang === 'tr' ? 'bilinmiyor' : 'unknown');
  const shipClass = v.shipClass || (lang === 'tr' ? 'bilinmiyor' : 'unknown');
  if (lang === 'tr') {
    const lines = [`IMO ${v.imo} — ${name}:`];
    lines.push(`- Tip / Sınıf: ${shipClass}`);
    lines.push(`- Bayrak: ${flag}`);
    if (v.grossTonnage != null) lines.push(`- Gros tonaj: ${v.grossTonnage} GT`);
    if (v.loaM != null) lines.push(`- Tam boy (LOA): ${v.loaM} m`);
    if (v.buildYear != null) lines.push(`- İnşa yılı: ${v.buildYear}`);
    lines.push(`- Kaynak: ${fact.source_id} (${obsUtc}, güven ${Math.round(fact.confidence * 100)}%)`);
    return lines.join('\n');
  }
  const lines = [`IMO ${v.imo} — ${name}:`];
  lines.push(`- Type / Class: ${shipClass}`);
  lines.push(`- Flag: ${flag}`);
  if (v.grossTonnage != null) lines.push(`- Gross tonnage: ${v.grossTonnage} GT`);
  if (v.loaM != null) lines.push(`- LOA: ${v.loaM} m`);
  if (v.buildYear != null) lines.push(`- Build year: ${v.buildYear}`);
  lines.push(`- Source: ${fact.source_id} (${obsUtc}, confidence ${Math.round(fact.confidence * 100)}%)`);
  return lines.join('\n');
}

function toHitSummary(fact: QueriedFact): MemoryHitSummary {
  return {
    subject_kind: fact.subject_kind,
    subject_id: fact.subject_id,
    predicate: fact.predicate,
    fresh: fact.fresh,
    age_s: fact.age_s,
    confidence: fact.confidence,
    source_id: fact.source_id,
    source_url: fact.source_url,
    observed_utc: fact.observed_utc,
  };
}

/**
 * Memory-first planner entry point called in `chat.ts` BEFORE the LLM tool loop.
 * Returns either a fast direct answer (from fresh Sea Memory or an on-demand specialist agent run)
 * or compact Sea Memory context for the LLM tool loop.
 */
export async function planFromSeaMemory(
  context: PagesContext,
  params: {
    query: string;
    history: Array<{ role: string; content: string }>;
    language: PlannerLocale;
    nowMs?: number;
  }
): Promise<{
  direct: DirectMemoryAnswer | null;
  resolution: PlannedMemoryResolution;
}> {
  const nowMs = params.nowMs ?? Date.now();
  const subjects = resolveQuerySubjects(params.query, params.history);
  const predicates = detectRequestedPredicates(params.query);
  const db = context.env?.DB;

  if (!db || subjects.length === 0) {
    return {
      direct: null,
      resolution: { subjects, predicates, hits: [], promptContext: '' },
    };
  }

  // 1. Read existing facts for resolved subjects (fresh + stale flagged with age_s)
  const hits: Array<{ fact: QueriedFact; summary: MemoryHitSummary }> = [];
  for (const sub of subjects.slice(0, 3)) {
    const predsToCheck =
      sub.kind === 'port'
        ? ['marine_weather', 'port_nav_warnings']
        : sub.kind === 'route'
          ? ['marine_weather']
          : sub.kind === 'vessel'
            ? ['vessel_identity', 'vessel_position']
            : sub.kind === 'strait'
              ? ['strait_queue', 'marine_weather']
              : sub.kind === 'country'
                ? ['country_regulations']
                : [];

    for (const pred of predsToCheck) {
      const f = await getLatestFact(db, sub.kind, sub.id, pred, nowMs);
      if (f) hits.push({ fact: f, summary: toHitSummary(f) });
    }
  }

  // 2. Pure weather query: answer straight from fresh Sea Memory (< 150 ms, `tools_used: ['memory']`),
  //    or dispatch `sea-weather` agent on demand when missing/stale so the next query hits fresh memory!
  if (isPureWeatherQuery(params.query, subjects)) {
    const locSubject =
      subjects.find((s) => s.kind === 'route') ??
      subjects.find((s) => s.kind === 'port' || s.kind === 'strait')!;
    const existing = hits.find(
      (h) => h.fact.subject_kind === locSubject.kind && h.fact.subject_id === locSubject.id && h.fact.predicate === 'marine_weather'
    );

    if (existing && existing.fact.fresh) {
      const weatherFact = existing.fact as QueriedFact<SeaWeatherReading>;
      return {
        direct: {
          answerText: formatWeatherFromMemory(locSubject, weatherFact, params.language),
          sources: [{ label: weatherFact.source_id, url: weatherFact.source_url }],
          tools_used: ['memory'],
          memory_hits: [existing.summary],
          agents_dispatched: [],
          from_memory: true,
        },
        resolution: { subjects, predicates, hits, promptContext: '' },
      };
    }

    // Missing or stale -> dispatch `sea-weather` agent on demand (which writes to Sea Memory + chains Verifier & Watch)
    const pipe = await runAgentPipeline(
      { env: context.env, db, nowFn: () => nowMs, origin: new URL(context.request.url).origin },
      'sea-weather',
      { kind: 'on_demand', subject: locSubject, reason: 'chat_planner_miss_or_stale' }
    );
    if (pipe.primary.status !== 'error') {
      const freshFact = await getLatestFact<SeaWeatherReading>(db, locSubject.kind, locSubject.id, 'marine_weather', nowMs);
      if (freshFact && freshFact.fresh) {
        const hit = toHitSummary(freshFact);
        return {
          direct: {
            answerText: formatWeatherFromMemory(locSubject, freshFact, params.language),
            sources: [{ label: freshFact.source_id, url: freshFact.source_url }],
            tools_used: ['marine_weather'],
            memory_hits: [hit],
            agents_dispatched: [
              'sea-weather',
              ...(pipe.verifier ? ['verifier'] : []),
              ...(pipe.watch ? ['watch'] : []),
            ],
            from_memory: false,
          },
          resolution: { subjects, predicates, hits: [{ fact: freshFact, summary: hit }], promptContext: '' },
        };
      }
    }
  }

  // 3. Pure vessel identity query: serve directly when a fresh fact exists, or dispatch `vessel-identity` on demand
  if (isPureVesselIdentityQuery(params.query, subjects)) {
    const vesselSub = subjects.find((s) => s.kind === 'vessel')!;
    const existing = hits.find(
      (h) => h.fact.subject_kind === 'vessel' && h.fact.subject_id === vesselSub.id && h.fact.predicate === 'vessel_identity'
    );
    if (existing && existing.fact.fresh) {
      const idFact = existing.fact as QueriedFact<VesselIdentityFactValue>;
      return {
        direct: {
          answerText: formatVesselIdentityFromMemory(idFact, params.language),
          sources: [{ label: idFact.source_id, url: idFact.source_url }],
          tools_used: ['memory'],
          memory_hits: [existing.summary],
          agents_dispatched: [],
          from_memory: true,
        },
        resolution: { subjects, predicates, hits, promptContext: '' },
      };
    }

    const pipe = await runAgentPipeline(
      { env: context.env, db, nowFn: () => nowMs, origin: new URL(context.request.url).origin },
      'vessel-identity',
      { kind: 'on_demand', subject: vesselSub, reason: 'chat_planner_imo_miss' }
    );
    if (pipe.primary.status !== 'error') {
      const freshId = await getLatestFact<VesselIdentityFactValue>(db, 'vessel', vesselSub.id, 'vessel_identity', nowMs);
      if (freshId && freshId.fresh) {
        const hit = toHitSummary(freshId);
        return {
          direct: {
            answerText: formatVesselIdentityFromMemory(freshId, params.language),
            sources: [{ label: freshId.source_id, url: freshId.source_url }],
            tools_used: ['vessel_lookup'],
            memory_hits: [hit],
            agents_dispatched: [
              'vessel-identity',
              ...(pipe.verifier ? ['verifier'] : []),
              ...(pipe.watch ? ['watch'] : []),
            ],
            from_memory: false,
          },
          resolution: { subjects, predicates, hits: [{ fact: freshId, summary: hit }], promptContext: '' },
        };
      }
    }
  }

  // 4. For multi-part/complex queries, inject compact Sea Memory context into the LLM planner system prompt
  if (hits.length === 0) {
    return {
      direct: null,
      resolution: { subjects, predicates, hits, promptContext: '' },
    };
  }

  const lines = ['SEA MEMORY (verified facts; use FRESH facts directly without re-calling tools; re-fetch STALE facts via tools):'];
  for (const h of hits.slice(0, 6)) {
    const tag = h.fact.fresh ? 'FRESH' : `STALE (age ${h.fact.age_s}s > ttl ${h.fact.ttl_s}s)`;
    const valStr = JSON.stringify(h.fact.value).slice(0, 360);
    lines.push(
      `- [${tag}] ${h.fact.subject_kind}:${h.fact.subject_id} ${h.fact.predicate} = ${valStr} | source=${h.fact.source_id} (${h.fact.source_url}) observed=${h.fact.observed_utc} conf=${h.fact.confidence}`
    );
  }

  return {
    direct: null,
    resolution: {
      subjects,
      predicates,
      hits,
      promptContext: lines.join('\n'),
    },
  };
}

/**
 * Persists live chat tool outputs back into Sea Memory (`facts` table) so repeat queries
 * within the fact's TTL are served directly from memory in under 2 seconds.
 */
export async function writeToolResultToSeaMemory(
  db: D1DatabaseLike | undefined,
  toolName: string,
  args: Record<string, unknown>,
  result: ToolResult,
  nowMs: number = Date.now()
): Promise<void> {
  if (!db || !result.ok || !result.data || typeof result.data !== 'object') return;
  const nowIso = new Date(nowMs).toISOString();
  const data = result.data as Record<string, unknown>;
  const primarySource = result.sources[0];

  try {
    if (toolName === 'marine_weather') {
      const code = String(args.unlocode || data.unlocode || '').trim().toUpperCase();
      if (!/^[A-Z]{2}[A-Z0-9]{3}$/.test(code)) return;
      const windKn = typeof data.windSpeedKnots === 'number' ? data.windSpeedKnots : null;
      const windDirDeg = typeof data.windDirectionDeg === 'number' ? data.windDirectionDeg : null;
      const compass = degreesToCompass(windDirDeg);
      const reading: SeaWeatherReading = {
        port_name: typeof data.port === 'string' ? data.port : null,
        lat: typeof data.lat === 'number' ? data.lat : 0,
        lon: typeof data.lon === 'number' ? data.lon : 0,
        wave_height_m: typeof data.waveHeightMeters === 'number' ? data.waveHeightMeters : null,
        swell_height_m: null,
        swell_period_s: null,
        wave_period_s: typeof data.wavePeriodSec === 'number' ? data.wavePeriodSec : null,
        wind_kn: windKn,
        wind_dir_deg: windDirDeg,
        wind_compass: compass.en,
        wind_compass_tr: compass.tr,
        beaufort: typeof data.beaufortScale === 'number' ? data.beaufortScale : null,
        visibility_nm: typeof data.visibilityNm === 'number' ? data.visibilityNm : null,
        sea_temp_c: typeof data.seaTempCelsius === 'number' ? data.seaTempCelsius : null,
        air_temp_c: typeof data.airTempCelsius === 'number' ? data.airTempCelsius : null,
        observed_utc: typeof data.fetched_at === 'string' ? data.fetched_at : nowIso,
        source_url: typeof data.source_url === 'string' ? data.source_url : primarySource?.url ?? 'https://open-meteo.com',
      };
      await writeFact(
        db,
        {
          subject_kind: 'port',
          subject_id: code,
          predicate: 'marine_weather',
          value: reading,
          unit: null,
          source_id: 'open-meteo-marine-forecast',
          source_url: reading.source_url,
          observed_utc: reading.observed_utc,
          fetched_utc: nowIso,
          ttl_s: SEA_WEATHER_TTL_S,
          confidence: 0.6,
          agent_id: 'sea-weather',
        },
        nowMs
      );
      return;
    }

    if (toolName === 'vessel_lookup') {
      const imo = String(args.imo || data.imo || '').replace(/\D/g, '');
      if (imo.length !== 7 || !data.found) return;
      const val: VesselIdentityFactValue = {
        imo,
        name: typeof data.name === 'string' ? data.name : null,
        mmsi: typeof data.mmsi === 'number' ? data.mmsi : null,
        callSign: typeof data.callSign === 'string' ? data.callSign : null,
        flagIso2: typeof data.flagIso2 === 'string' ? data.flagIso2 : null,
        flagName: typeof data.flagName === 'string' ? data.flagName : null,
        shipClass: typeof data.shipClass === 'string' ? data.shipClass : null,
        buildYear: typeof data.buildYear === 'number' ? data.buildYear : null,
        grossTonnage: typeof data.grossTonnage === 'number' ? data.grossTonnage : null,
        loaM: typeof data.loaMm === 'number' ? Math.round((data.loaMm / 1000) * 100) / 100 : null,
        beamM: typeof data.beamMm === 'number' ? Math.round((data.beamMm / 1000) * 100) / 100 : null,
        draftM: typeof data.draftMm === 'number' ? Math.round((data.draftMm / 1000) * 100) / 100 : null,
      };
      await writeFact(
        db,
        {
          subject_kind: 'vessel',
          subject_id: imo,
          predicate: 'vessel_identity',
          value: val,
          unit: null,
          source_id: primarySource?.label || 'vessel-identity-registry',
          source_url: primarySource?.url || 'https://query.wikidata.org/sparql',
          observed_utc: typeof data.fetchedAtUtc === 'string' ? data.fetchedAtUtc : nowIso,
          fetched_utc: nowIso,
          ttl_s: VESSEL_IDENTITY_TTL_S,
          confidence: result.sources.length >= 3 ? 0.95 : result.sources.length === 2 ? 0.85 : 0.6,
          agent_id: 'vessel-identity',
        },
        nowMs
      );
      return;
    }

    if (toolName === 'country_maritime_rules') {
      const iso2 = String(args.country || String(args.unlocode || '').slice(0, 2)).trim().toUpperCase();
      if (!/^[A-Z]{2}$/.test(iso2)) return;
      await writeFact(
        db,
        {
          subject_kind: 'country',
          subject_id: iso2,
          predicate: 'country_regulations',
          value: {
            country: iso2,
            authority: data.authority ?? null,
            psc_mou: data.psc ?? null,
            items: Array.isArray(data.regulations) ? data.regulations : [],
          },
          unit: null,
          source_id: 'caelus-country-rules',
          source_url: primarySource?.url || 'https://app.caelusmaritime.dev/api/v1/regulations/country',
          observed_utc: nowIso,
          fetched_utc: nowIso,
          ttl_s: REGULATION_TTL_S,
          confidence: 0.6,
          agent_id: 'regulation',
        },
        nowMs
      );
    }
  } catch {
    // Sea Memory write-back is best-effort and must never break a user chat reply.
  }
}
