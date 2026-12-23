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
import type { CoreLocale } from './_locales';

export type PlannerLocale = CoreLocale;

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

function cjkOrAliasRe(latinAndRtl: string, cjk?: string): RegExp {
  const base = `(?<![\\p{L}\\p{N}_])(?:${latinAndRtl})(?:['’]?(?:da|de|ta|te|dan|den|tan|ten|nda|nde|ndan|nden|a|e|ya|ye|nın|nin|nun|nün|ın|in|un|ün))?(?![\\p{L}\\p{N}_])`;
  return new RegExp(cjk ? `${base}|(?:${cjk})` : base, 'iu');
}

const PORT_ALIAS_MAP: Array<{ pattern: RegExp; unlocode: string; label: string }> = [
  { pattern: cjkOrAliasRe('pire|piraeus|peiraias|πειραι[άα]ς?|el pireo|pireo|piräus|pireus|пире[йяюе]|піре[йяюї]|بيرايوس', '比雷埃夫斯'), unlocode: 'GRPIR', label: 'Piraeus' },
  { pattern: aliasRe('çeşme|cesme'), unlocode: 'TRCES', label: 'Cesme' },
  { pattern: aliasRe('sakız|sakiz|chios|χ[ίι]ος'), unlocode: 'GRJKH', label: 'Chios' },
  { pattern: cjkOrAliasRe('izmir|измир[аеу]?|ізмір[аеіу]?|إزمير', '伊兹密尔'), unlocode: 'TRIZM', label: 'Izmir' },
  { pattern: aliasRe('sığacık|sigacik|teos|seferihisar'), unlocode: 'TRSEF', label: 'Sigacik / Teos' },
  { pattern: aliasRe('samos|sisam|vathy'), unlocode: 'GRSMI', label: 'Samos' },
  { pattern: aliasRe('mersin|мерсин[аеу]?|مرسين'), unlocode: 'TRMER', label: 'Mersin' },
  { pattern: aliasRe('selanik|thessaloniki|salónica|salonicco|saloniki|салоник[иах]|салонік[иах]'), unlocode: 'GRSKG', label: 'Thessaloniki' },
  { pattern: cjkOrAliasRe('rotterdam(?:ie|u)?|róterdam|роттердам[аеіу]?|روتردام', '鹿特丹'), unlocode: 'NLRTM', label: 'Rotterdam' },
  { pattern: cjkOrAliasRe('singapur(?:ze|u)?|singapore|singapour|сингапур[аеу]?|сінгапур[аеіу]?|سنغافورة', '新加坡'), unlocode: 'SGSIN', label: 'Singapore' },
  { pattern: cjkOrAliasRe('hamburg(?:u)?|hamburgo|amburgo|гамбург[аеіу]?|هامبورغ', '汉堡'), unlocode: 'DEHAM', label: 'Hamburg' },
  { pattern: cjkOrAliasRe('antwerp|anvers|amberes|antwerpen|anversa|antwerpi[aię]|антверпен[аеіу]?|أنتويرب', '安特卫普'), unlocode: 'BEANR', label: 'Antwerp' },
  { pattern: cjkOrAliasRe('marsilya|marseille|marsella|marsiglia|marsyli[aię]|марсел[ьяе]|марсіл[ьяі]|مرسيليا', '马赛'), unlocode: 'FRMRS', label: 'Marseille' },
  { pattern: cjkOrAliasRe('cenova|genoa|génova|genua|genova|гену[яие]|جنوة', '热那亚'), unlocode: 'ITGOA', label: 'Genoa' },
  { pattern: cjkOrAliasRe('valencia|valensiya|walencj[aię]|валенси[яию]|валенсі[яїю]|فالنسيا', '瓦伦西亚'), unlocode: 'ESVLC', label: 'Valencia' },
  { pattern: cjkOrAliasRe('shanghai|şanghay|sanghay|shanghái|szanghaj[u]?|шанха[йяе]|شنغهاي', '上海'), unlocode: 'CNSHA', label: 'Shanghai' },
  { pattern: cjkOrAliasRe('busan|пусан[аеіу]?|بوسان', '釜山'), unlocode: 'KRPUS', label: 'Busan' },
  { pattern: cjkOrAliasRe('jebel ali|dubai|dubái|дуба[йяе]|دبي|جبل علي', '杰贝阿里|迪拜'), unlocode: 'AEJEA', label: 'Jebel Ali' },
  { pattern: cjkOrAliasRe('helsinki|хельсинки|гельсінкі|هلسنكي', '赫尔辛基'), unlocode: 'FIHEL', label: 'Helsinki' },
  { pattern: cjkOrAliasRe('oslo|осло|أوسلو', '奥斯陆'), unlocode: 'NOOSL', label: 'Oslo' },
  { pattern: aliasRe('felixstowe|феликстоу'), unlocode: 'GBFXT', label: 'Felixstowe' },
  { pattern: cjkOrAliasRe('port said|порт-саид[аеу]?|порт-саїд[аеіу]?|بورسعيد', '塞得港'), unlocode: 'EGPSD', label: 'Port Said' },
  { pattern: aliasRe('çanakkale|canakkale'), unlocode: 'TRCAN', label: 'Canakkale' },
];

const STRAIT_ALIAS_MAP: Array<{ pattern: RegExp; id: string; label: string }> = [
  { pattern: cjkOrAliasRe('istanbul\\s+boğazı?|istanbul\\s+bogazi?|bosporus|bosphorus|bósforo|bosforo|bosfor|босфор|البوسفور', '博斯普鲁斯'), id: 'istanbul', label: 'İstanbul Boğazı' },
  { pattern: cjkOrAliasRe('çanakkale\\s+boğazı?|canakkale\\s+bogazi?|dardanelles|dardanelos|dardanellen|dardanelli|dardanele|дарданелл[ыа]|дарданел[иа]|الدردنيل', '达达尼尔'), id: 'canakkale', label: 'Çanakkale Boğazı' },
  { pattern: cjkOrAliasRe('süveyş|suveys|suez|суэц|суец|السويس', '苏伊士'), id: 'suez', label: 'Suez Canal' },
  { pattern: cjkOrAliasRe('cebelitarık|cebelitarik|gibraltar|gibilterra|гибралтар|гібралтар|جبل طارق', '直布罗陀'), id: 'gibraltar', label: 'Strait of Gibraltar' },
  { pattern: cjkOrAliasRe('hürmüz|hurmuz|hormuz|ormuz|ormus|ормуз|هرمز', '霍尔木兹'), id: 'hormuz', label: 'Strait of Hormuz' },
  { pattern: cjkOrAliasRe('bab[\\s-]el[\\s-]mandeb|babülmendep|باب المندب', '曼德海峡'), id: 'bab_el_mandeb', label: 'Bab el-Mandeb' },
  { pattern: cjkOrAliasRe('malakka|malacca|malaca|малакк|ملقا', '马六甲'), id: 'malacca', label: 'Strait of Malacca' },
  { pattern: cjkOrAliasRe('panama\\s+kanalı?|panama\\s+canal|canal de panamá|panamakanal|canale di panama|кана[л] панам|قناة بنما', '巴拿马运河'), id: 'panama', label: 'Panama Canal' },
];

const COUNTRY_ALIAS_MAP: Array<{ pattern: RegExp; iso2: string }> = [
  { pattern: cjkOrAliasRe('türkiye|turkiye|turkey|turquía|türkei|turchia|turcja|tyrkia|turska|турци[яи]|туреччин[аи]|تركيا', '土耳其'), iso2: 'TR' },
  { pattern: cjkOrAliasRe('yunanistan|greece|hellenic|grecia|griechenland|grecja|hellas|grčka|греци[яи]|греці[яї]|اليونان', '希腊'), iso2: 'GR' },
  { pattern: cjkOrAliasRe('hollanda|netherlands|países bajos|holanda|niederlande|paesi bassi|olanda|holandia|niderlandy|nederland|nizozemska|нидерланд[ыа]|нідерланд[иа]|هولندا', '荷兰'), iso2: 'NL' },
  { pattern: cjkOrAliasRe('ingiltere|birleşik krallık|united kingdom|reino unido|vereinigtes königreich|regno unito|wielka brytania|storbritannia|ujedinjeno kraljevstvo|великобритани[яи]|велика британія|المملكة المتحدة', '英国'), iso2: 'GB' },
  { pattern: cjkOrAliasRe('almanya|germany|alemania|deutschland|germania|niemcy|tyskland|njemačka|германи[яи]|німеччин[аи]|ألمانيا', '德国'), iso2: 'DE' },
  { pattern: cjkOrAliasRe('fransa|france|francia|frankreich|francja|frankrike|francuska|франци[яи]|франці[яї]|فرنسا', '法国'), iso2: 'FR' },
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
  /(?<![\p{L}\p{N}_])(?:hava|dalga\p{L}*|rüzg[âa]r\p{L}*|fırtına\p{L}*|firtina\p{L}*|deniz\s*durumu|görüş|gorus|sıcaklık|sicaklik|swell|weather|wave\p{L}*|wind\p{L}*|sea\s*state|visibility|καιρ\p{L}*|κύμα\p{L}*|άνεμ\p{L}*|météo|vague\p{L}*|vent\p{L}*|tiempo|oleaje|olas?|viento|estado\s+de\s+la\s+mar|wetter|welle\p{L}*|seegang|meteo|onde?|vento|stato\s+del\s+mare|pogod\p{L}*|fal\p{L}*|wiatr\p{L}*|stan\s+morza|vær\p{L}*|bølg\p{L}*|sjøtilstand|vrijeme|valov\p{L}*|vjetar|stanje\s+mora|погод\p{L}*|волн\p{L}*|вет[еэ]р\p{L}*|состояние\s+моря|хвил\p{L}*|віт[еэ]р\p{L}*|стан\s+моря|الطقس|الأمواج|الموج|الرياح|حالة\s+البحر)(?![\p{L}\p{N}_])|(?:天气|海况|浪高|风力|风速|涌浪)/iu;
const COMPLEX_OR_NON_WEATHER_RE =
  /(?<![\p{L}\p{N}_])(?:belge\p{L}*|sertifika\p{L}*|evrak\p{L}*|giriş\p{L}*|giris\p{L}*|acente\p{L}*|agent\p{L}*|harita\p{L}*|ekran\p{L}*|aç|ac|open|varır|varir|eta|ne\s*zaman|kârlı|karli|bilet\p{L}*|fiyat\p{L}*|filo\p{L}*|mou|mevzuat\p{L}*|kural\p{L}*|rule\p{L}*|allowed|girebilir|permit\p{L}*|solas|marpol|un\/locode|kodu\s*ne|documento\p{L}*|certificado\p{L}*|consignatario\p{L}*|dokument\p{L}*|zertifikat\p{L}*|zeugnis\p{L}*|certificato\p{L}*|certyfikat\p{L}*|svjedodžb\p{L}*|документ\p{L}*|сертификат\p{L}*|агент\p{L}*|مستند\p{L}*|شهاد\p{L}*|وكلاء|وكيل)(?![\p{L}\p{N}_])|(?:单证|文件|证书|代理|进港|规则)/iu;
const VESSEL_IDENTITY_INTENT_RE =
  /(?<![\p{L}\p{N}_])(?:bayra[ğg]\p{L}*|flag|adı\s*ve\s*tipi|tipi\s*ne|gemi.*hakkında|gross\s*ton\p{L}*|tonaj\p{L}*|ship\s*type|particulars|identity|bandera|arqueo|tipo\s+de\s+buque|flagge|bruttoraumzahl|schiffstyp|bandiera|stazza|tipo\s+di\s+nave|bandera|tonaż|typ\s+statku|flagg|bruttotonnasje|skipstype|zastava|bruto\s+tona[žz]|vrsta\s+broda|флаг|тоннаж|тип\s+судна|прапор|العلم|الحمولة|نوع\s+السفينة)(?![\p{L}\p{N}_])|(?:船旗|总吨|船型|船舶信息)/iu;
const NAV_WARNING_INTENT_RE =
  /(?<![\p{L}\p{N}_])(?:navtex|navarea|seyir\s*uyar\p{L}*|navigational\s*warn\p{L}*|liman\s*uyar\p{L}*|aviso\p{L}*\s+náutic\p{L}*|nautische\s+warn\p{L}*|avvis\p{L}*\s+ai\s+naviganti|ostrzeżen\p{L}*\s+nawigac\p{L}*|navigasjonsvars\p{L}*|navigacijsk\p{L}*\s+upozorenj\p{L}*|навигационн\p{L}*\s+предупрежден\p{L}*|навігаційн\p{L}*\s+попереджен\p{L}*|تحذير\p{L}*\s+ملاحي)(?![\p{L}\p{N}_])|(?:航行警告)/iu;
const REGULATION_INTENT_RE =
  /(?<![\p{L}\p{N}_])(?:mevzuat\p{L}*|liman\s*devleti|psc|mou|yönetmelik\p{L}*|regulation\p{L}*|maritime\s*rules|normativa|vorschriften|norme\s+marittime|przepisy\s+morskie|sjøfartsregler|pomorska\s+pravila|морские\s+правила|морські\s+правила|اللوائح\s+البحرية)(?![\p{L}\p{N}_])|(?:海事法规|进港规定)/iu;
const TRAFFIC_INTENT_RE =
  /(?<![\p{L}\p{N}_])(?:kuyruk\p{L}*|yoğunluk\p{L}*|trafik\p{L}*|boğaz.*geçiş|queue\p{L}*|traffic|transit\p{L}*|nerede|konum\p{L}*|position\p{L}*|tráfico|ubicación|posición|verkehr|stau|traffico|posizione|ruch\s+statków|pozycja|trafikk|posisjon|promet|položaj|трафик|очеред\p{L}*|позици\p{L}*|черг\p{L}*|حركة\s+السفن|موقع)(?![\p{L}\p{N}_])|(?:交通|排队|位置)/iu;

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

const UNKNOWN_WORD: Record<PlannerLocale, string> = {
  tr: 'bilinmiyor',
  en: 'unknown',
  el: 'άγνωστο',
  fr: 'inconnu',
  es: 'desconocido',
  de: 'unbekannt',
  it: 'sconosciuto',
  pl: 'nieznane',
  nb: 'ukjent',
  hr: 'nepoznato',
  ru: 'неизвестно',
  uk: 'невідомо',
  zh: '未知',
  ar: 'غير معروف',
};

const COMPASS_BY_LOCALE: Partial<Record<PlannerLocale, Record<string, string>>> = {
  el: { N: 'βόρειος', NE: 'βορειοανατολικός', E: 'ανατολικός', SE: 'νοτιοανατολικός', S: 'νότιος', SW: 'νοτιοδυτικός', W: 'δυτικός', NW: 'βορειοδυτικός' },
  fr: { N: 'nord', NE: 'nord-est', E: 'est', SE: 'sud-est', S: 'sud', SW: 'sud-ouest', W: 'ouest', NW: 'nord-ouest' },
  es: { N: 'norte', NE: 'noreste', E: 'este', SE: 'sureste', S: 'sur', SW: 'suroeste', W: 'oeste', NW: 'noroeste' },
  de: { N: 'Nord', NE: 'Nordost', E: 'Ost', SE: 'Südost', S: 'Süd', SW: 'Südwest', W: 'West', NW: 'Nordwest' },
  it: { N: 'nord', NE: 'nord-est', E: 'est', SE: 'sud-est', S: 'sud', SW: 'sud-ovest', W: 'ovest', NW: 'nord-ovest' },
  pl: { N: 'północny', NE: 'północno-wschodni', E: 'wschodni', SE: 'południowo-wschodni', S: 'południowy', SW: 'południowo-zachodni', W: 'zachodni', NW: 'północno-zachodni' },
  nb: { N: 'nord', NE: 'nordøst', E: 'øst', SE: 'sørøst', S: 'sør', SW: 'sørvest', W: 'vest', NW: 'nordvest' },
  hr: { N: 'sjever', NE: 'sjeveroistok', E: 'istok', SE: 'jugoistok', S: 'jug', SW: 'jugozapad', W: 'zapad', NW: 'sjeverozapad' },
  ru: { N: 'северный', NE: 'северо-восточный', E: 'восточный', SE: 'юго-восточный', S: 'южный', SW: 'юго-западный', W: 'западный', NW: 'северо-западный' },
  uk: { N: 'північний', NE: 'північно-східний', E: 'східний', SE: 'південно-східний', S: 'південний', SW: 'південно-західний', W: 'західний', NW: 'північно-західний' },
  zh: { N: '北', NE: '东北', E: '东', SE: '东南', S: '南', SW: '西南', W: '西', NW: '西北' },
  ar: { N: 'شمال', NE: 'شمال شرق', E: 'شرق', SE: 'جنوب شرق', S: 'جنوب', SW: 'جنوب غرب', W: 'غرب', NW: 'شمال غرب' },
};

function compassLocalized(compassEn: string | null, compassTr: string | null, lang: PlannerLocale): string {
  if (lang === 'tr') return compassTr ?? compassEn ?? UNKNOWN_WORD.tr;
  const localized = compassEn ? COMPASS_BY_LOCALE[lang]?.[compassEn] : undefined;
  return localized ?? compassEn ?? UNKNOWN_WORD[lang];
}

function formatAgeLabel(ageS: number, lang: PlannerLocale): string {
  const mins = Math.max(0, Math.round(ageS / 60));
  switch (lang) {
    case 'tr':
      return mins < 1 ? `${ageS} sn önce` : `${mins} dk önce`;
    case 'el':
      return mins < 1 ? `πριν ${ageS} δευτ.` : `πριν ${mins} λεπτά`;
    case 'fr':
      return mins < 1 ? `il y a ${ageS} s` : `il y a ${mins} min`;
    case 'es':
      return mins < 1 ? `hace ${ageS} s` : `hace ${mins} min`;
    case 'de':
      return mins < 1 ? `vor ${ageS} Sek.` : `vor ${mins} Min.`;
    case 'it':
      return mins < 1 ? `${ageS} s fa` : `${mins} min fa`;
    case 'pl':
      return mins < 1 ? `${ageS} s temu` : `${mins} min temu`;
    case 'nb':
      return mins < 1 ? `${ageS} s siden` : `${mins} min siden`;
    case 'hr':
      return mins < 1 ? `prije ${ageS} s` : `prije ${mins} min`;
    case 'ru':
      return mins < 1 ? `${ageS} с назад` : `${mins} мин назад`;
    case 'uk':
      return mins < 1 ? `${ageS} с тому` : `${mins} хв тому`;
    case 'zh':
      return mins < 1 ? `${ageS} 秒前` : `${mins} 分钟前`;
    case 'ar':
      return mins < 1 ? `منذ ${ageS} ث` : `منذ ${mins} د`;
    default:
      return mins < 1 ? `${ageS} s ago` : `${mins} min ago`;
  }
}

interface WeatherLabels {
  head: (place: string, id: string, obsUtc: string, ageLabel: string) => string;
  wind: string;
  wave: string;
  swell: string;
  visibility: string;
  seaTemp: string;
  source: (sourceId: string, pct: number) => string;
}

const WEATHER_LABELS: Record<PlannerLocale, WeatherLabels> = {
  tr: {
    head: (place, id, obsUtc, age) => `${place} (${id}) güncel deniz-hava durumu (${obsUtc}, ${age}):`,
    wind: 'Rüzgâr:',
    wave: 'Dalga yüksekliği:',
    swell: 'Soluğan (swell):',
    visibility: 'Görüş mesafesi:',
    seaTemp: 'Deniz suyu sıcaklığı:',
    source: (src, pct) => `Kaynak: ${src} (güven ${pct}%)`,
  },
  en: {
    head: (place, id, obsUtc, age) => `${place} (${id}) live sea & weather (${obsUtc}, ${age}):`,
    wind: 'Wind:',
    wave: 'Wave height:',
    swell: 'Swell:',
    visibility: 'Visibility:',
    seaTemp: 'Sea surface temp:',
    source: (src, pct) => `Source: ${src} (confidence ${pct}%)`,
  },
  el: {
    head: (place, id, obsUtc, age) => `${place} (${id}) θαλάσσιος καιρός (${obsUtc}, ${age}):`,
    wind: 'Άνεμος:',
    wave: 'Ύψος κύματος:',
    swell: 'Αποθαλασσία:',
    visibility: 'Ορατότητα:',
    seaTemp: 'Θερμοκρασία θάλασσας:',
    source: (src, pct) => `Πηγή: ${src} (εμπιστοσύνη ${pct}%)`,
  },
  fr: {
    head: (place, id, obsUtc, age) => `Météo marine à ${place} (${id}) (${obsUtc}, ${age}) :`,
    wind: 'Vent :',
    wave: 'Hauteur de vague :',
    swell: 'Houle :',
    visibility: 'Visibilité :',
    seaTemp: 'Température de mer :',
    source: (src, pct) => `Source : ${src} (confiance ${pct} %)`,
  },
  es: {
    head: (place, id, obsUtc, age) => `Estado de la mar y tiempo en ${place} (${id}) (${obsUtc}, ${age}):`,
    wind: 'Viento:',
    wave: 'Altura de ola:',
    swell: 'Mar de fondo:',
    visibility: 'Visibilidad:',
    seaTemp: 'Temperatura del mar:',
    source: (src, pct) => `Fuente: ${src} (confianza ${pct}%)`,
  },
  de: {
    head: (place, id, obsUtc, age) => `Aktueller Seegang und Wetter für ${place} (${id}) (${obsUtc}, ${age}):`,
    wind: 'Wind:',
    wave: 'Wellenhöhe:',
    swell: 'Dünung:',
    visibility: 'Sichtweite:',
    seaTemp: 'Wassertemperatur:',
    source: (src, pct) => `Quelle: ${src} (Vertrauen ${pct}%)`,
  },
  it: {
    head: (place, id, obsUtc, age) => `Condizioni meteomarine a ${place} (${id}) (${obsUtc}, ${age}):`,
    wind: 'Vento:',
    wave: 'Altezza d’onda:',
    swell: 'Onda lunga:',
    visibility: 'Visibilità:',
    seaTemp: 'Temperatura del mare:',
    source: (src, pct) => `Fonte: ${src} (affidabilità ${pct}%)`,
  },
  pl: {
    head: (place, id, obsUtc, age) => `Aktualna pogoda morska dla ${place} (${id}) (${obsUtc}, ${age}):`,
    wind: 'Wiatr:',
    wave: 'Wysokość fali:',
    swell: 'Martwa fala:',
    visibility: 'Widzialność:',
    seaTemp: 'Temperatura morza:',
    source: (src, pct) => `Źródło: ${src} (pewność ${pct}%)`,
  },
  nb: {
    head: (place, id, obsUtc, age) => `Aktuell sjøtilstand og vær for ${place} (${id}) (${obsUtc}, ${age}):`,
    wind: 'Vind:',
    wave: 'Bølgehøyde:',
    swell: 'Dønning:',
    visibility: 'Sikt:',
    seaTemp: 'Sjøtemperatur:',
    source: (src, pct) => `Kilde: ${src} (sikkerhet ${pct}%)`,
  },
  hr: {
    head: (place, id, obsUtc, age) => `Trenutno stanje mora i vrijeme za ${place} (${id}) (${obsUtc}, ${age}):`,
    wind: 'Vjetar:',
    wave: 'Visina vala:',
    swell: 'Mrtvo more:',
    visibility: 'Vidljivost:',
    seaTemp: 'Temperatura mora:',
    source: (src, pct) => `Izvor: ${src} (pouzdanost ${pct}%)`,
  },
  ru: {
    head: (place, id, obsUtc, age) => `Текущее состояние моря и погода в ${place} (${id}) (${obsUtc}, ${age}):`,
    wind: 'Ветер:',
    wave: 'Высота волны:',
    swell: 'Зыбь:',
    visibility: 'Видимость:',
    seaTemp: 'Температура воды:',
    source: (src, pct) => `Источник: ${src} (достоверность ${pct}%)`,
  },
  uk: {
    head: (place, id, obsUtc, age) => `Поточний стан моря та погода у ${place} (${id}) (${obsUtc}, ${age}):`,
    wind: 'Вітер:',
    wave: 'Висота хвилі:',
    swell: 'Зиб:',
    visibility: 'Видимість:',
    seaTemp: 'Температура води:',
    source: (src, pct) => `Джерело: ${src} (достовірність ${pct}%)`,
  },
  zh: {
    head: (place, id, obsUtc, age) => `${place}（${id}）实时海况与气象（${obsUtc}，${age}）：`,
    wind: '风：',
    wave: '浪高：',
    swell: '涌浪：',
    visibility: '能见度：',
    seaTemp: '海表温度：',
    source: (src, pct) => `来源：${src}（可信度 ${pct}%）`,
  },
  ar: {
    head: (place, id, obsUtc, age) => `حالة البحر والطقس المباشرة في ${place} (${id}) (${obsUtc}، ${age}):`,
    wind: 'الرياح:',
    wave: 'ارتفاع الموج:',
    swell: 'الأمواج الطويلة:',
    visibility: 'مدى الرؤية:',
    seaTemp: 'درجة حرارة البحر:',
    source: (src, pct) => `المصدر: ${src} (درجة الثقة ${pct}%)`,
  },
};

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
  const labels = WEATHER_LABELS[lang];
  const sep = lang === 'zh' ? '' : ' ';

  const lines = [labels.head(place, subject.id, obsUtc, ageLabel)];
  if (windPart) lines.push(`- ${labels.wind}${sep}${windPart}`);
  if (wavePart) lines.push(`- ${labels.wave}${sep}${wavePart}`);
  if (swellPart) lines.push(`- ${labels.swell}${sep}${swellPart}`);
  if (visPart) lines.push(`- ${labels.visibility}${sep}${visPart}`);
  if (seaTempPart) lines.push(`- ${labels.seaTemp}${sep}${seaTempPart}`);
  lines.push(`- ${labels.source(fact.source_id, Math.round(fact.confidence * 100))}`);
  return lines.join('\n');
}

interface VesselLabels {
  typeClass: string;
  flag: string;
  grossTonnage: string;
  loa: string;
  buildYear: string;
  source: (sourceId: string, obsUtc: string, pct: number) => string;
}

const VESSEL_LABELS: Record<PlannerLocale, VesselLabels> = {
  tr: {
    typeClass: 'Tip / Sınıf:',
    flag: 'Bayrak:',
    grossTonnage: 'Gros tonaj:',
    loa: 'Tam boy (LOA):',
    buildYear: 'İnşa yılı:',
    source: (src, obs, pct) => `Kaynak: ${src} (${obs}, güven ${pct}%)`,
  },
  en: {
    typeClass: 'Type / Class:',
    flag: 'Flag:',
    grossTonnage: 'Gross tonnage:',
    loa: 'LOA:',
    buildYear: 'Build year:',
    source: (src, obs, pct) => `Source: ${src} (${obs}, confidence ${pct}%)`,
  },
  el: {
    typeClass: 'Τύπος / Κλάση:',
    flag: 'Σημαία:',
    grossTonnage: 'Ολική χωρητικότητα:',
    loa: 'Ολικό μήκος (LOA):',
    buildYear: 'Έτος ναυπήγησης:',
    source: (src, obs, pct) => `Πηγή: ${src} (${obs}, εμπιστοσύνη ${pct}%)`,
  },
  fr: {
    typeClass: 'Type / Classe :',
    flag: 'Pavillon :',
    grossTonnage: 'Jauge brute :',
    loa: 'Longueur (LOA) :',
    buildYear: 'Année de construction :',
    source: (src, obs, pct) => `Source : ${src} (${obs}, confiance ${pct} %)`,
  },
  es: {
    typeClass: 'Tipo / Clase:',
    flag: 'Bandera:',
    grossTonnage: 'Arqueo bruto:',
    loa: 'Eslora total (LOA):',
    buildYear: 'Año de construcción:',
    source: (src, obs, pct) => `Fuente: ${src} (${obs}, confianza ${pct}%)`,
  },
  de: {
    typeClass: 'Typ / Klasse:',
    flag: 'Flagge:',
    grossTonnage: 'Bruttoraumzahl:',
    loa: 'Länge über alles (LOA):',
    buildYear: 'Baujahr:',
    source: (src, obs, pct) => `Quelle: ${src} (${obs}, Vertrauen ${pct}%)`,
  },
  it: {
    typeClass: 'Tipo / Classe:',
    flag: 'Bandiera:',
    grossTonnage: 'Stazza lorda:',
    loa: 'Lunghezza fuori tutto (LOA):',
    buildYear: 'Anno di costruzione:',
    source: (src, obs, pct) => `Fonte: ${src} (${obs}, affidabilità ${pct}%)`,
  },
  pl: {
    typeClass: 'Typ / Klasa:',
    flag: 'Bandera:',
    grossTonnage: 'Tonaż brutto:',
    loa: 'Długość całkowita (LOA):',
    buildYear: 'Rok budowy:',
    source: (src, obs, pct) => `Źródło: ${src} (${obs}, pewność ${pct}%)`,
  },
  nb: {
    typeClass: 'Type / Klasse:',
    flag: 'Flagg:',
    grossTonnage: 'Bruttotonnasje:',
    loa: 'Lengde over alt (LOA):',
    buildYear: 'Byggeår:',
    source: (src, obs, pct) => `Kilde: ${src} (${obs}, sikkerhet ${pct}%)`,
  },
  hr: {
    typeClass: 'Vrsta / Klasa:',
    flag: 'Zastava:',
    grossTonnage: 'Bruto tonaža:',
    loa: 'Duljina preko svega (LOA):',
    buildYear: 'Godina gradnje:',
    source: (src, obs, pct) => `Izvor: ${src} (${obs}, pouzdanost ${pct}%)`,
  },
  ru: {
    typeClass: 'Тип / Класс:',
    flag: 'Флаг:',
    grossTonnage: 'Валовая вместимость:',
    loa: 'Наибольшая длина (LOA):',
    buildYear: 'Год постройки:',
    source: (src, obs, pct) => `Источник: ${src} (${obs}, достоверность ${pct}%)`,
  },
  uk: {
    typeClass: 'Тип / Клас:',
    flag: 'Прапор:',
    grossTonnage: 'Валова місткість:',
    loa: 'Найбільша довжина (LOA):',
    buildYear: 'Рік побудови:',
    source: (src, obs, pct) => `Джерело: ${src} (${obs}, достовірність ${pct}%)`,
  },
  zh: {
    typeClass: '船型 / 类别：',
    flag: '船旗：',
    grossTonnage: '总吨：',
    loa: '总长 (LOA)：',
    buildYear: '建造年份：',
    source: (src, obs, pct) => `来源：${src}（${obs}，可信度 ${pct}%）`,
  },
  ar: {
    typeClass: 'النوع / الفئة:',
    flag: 'العلم:',
    grossTonnage: 'الحمولة الإجمالية:',
    loa: 'الطول الكلي (LOA):',
    buildYear: 'سنة البناء:',
    source: (src, obs, pct) => `المصدر: ${src} (${obs}، درجة الثقة ${pct}%)`,
  },
};

export function formatVesselIdentityFromMemory(
  fact: QueriedFact<VesselIdentityFactValue>,
  lang: PlannerLocale
): string {
  const v = fact.value;
  const obsUtc = fact.observed_utc.replace('T', ' ').slice(0, 16) + ' UTC';
  const unk = UNKNOWN_WORD[lang];
  const name = v.name || unk;
  const flag = v.flagIso2 || v.flagName || unk;
  const shipClass = v.shipClass || unk;
  const labels = VESSEL_LABELS[lang];
  const sep = lang === 'zh' ? '' : ' ';
  const lines = [`IMO ${v.imo} — ${name}:`];
  lines.push(`- ${labels.typeClass}${sep}${shipClass}`);
  lines.push(`- ${labels.flag}${sep}${flag}`);
  if (v.grossTonnage != null) lines.push(`- ${labels.grossTonnage}${sep}${v.grossTonnage} GT`);
  if (v.loaM != null) lines.push(`- ${labels.loa}${sep}${v.loaM} m`);
  if (v.buildYear != null) lines.push(`- ${labels.buildYear}${sep}${v.buildYear}`);
  lines.push(`- ${labels.source(fact.source_id, obsUtc, Math.round(fact.confidence * 100))}`);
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
