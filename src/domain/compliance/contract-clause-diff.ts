/**
 * CAELUS OS · Dalga 2 · Modül 6b — BIMCO / FONASBA Çarter & Acente Sözleşmesi Risk Tarayıcısı + Clause Diff
 *
 * • scanContractRisks(metin): madde madde kural tabanlı risk bulguları (gizli sürastarya, off-hire,
 *   mücbir sebep, sorumluluk, zaman aşımı, yaptırım/savaş maddesi eksikliği …).
 * • diffContracts(baz, revize): madde hizalama (numara → başlık benzerliği) + kelime düzeyinde LCS diff;
 *   revizyonla EKLENEN ve KALDIRILAN riskler ayrıştırılır.
 *
 * Kapsam notu: BIMCO/FONASBA form metinleri telif korumalıdır ve bu modülde yeniden üretilmez.
 * Kurallar, sektörde yerleşik terimlerin (SHINC, SHEX EIU/UU, WIBON, "per day or part thereof",
 * "once on demurrage always on demurrage", CONWARTIME/VOYWAR, BIMCO Sanctions Clause, LMAA) ve
 * yaygın tadil kalıplarının metinsel tespitidir. Hukuki görüş yerine geçmez.
 */

import { pickLocaleText } from '../../i18n/activeLocale';

export type ClauseCategory = 'demurrage' | 'laytime' | 'off_hire' | 'force_majeure' | 'liability' | 'payment' | 'war_sanctions' | 'agency' | 'dispute';
export type RiskSeverity = 'info' | 'medium' | 'high';
export type RiskParty = 'owner' | 'charterer' | 'principal' | 'agent' | 'both';

export interface ContractClause {
  number: string;
  heading: string;
  text: string;
}

export interface RiskFinding {
  ruleId: string;
  category: ClauseCategory;
  severity: RiskSeverity;
  partyAtRisk: RiskParty;
  clauseNumber: string | null;
  excerpt: string;
  explanationTr: string;
}

interface PatternRule {
  id: string;
  category: ClauseCategory;
  severity: RiskSeverity | ((m: RegExpMatchArray) => RiskSeverity | null);
  party: RiskParty;
  pattern: RegExp;
  explanation: { tr: string; en: string } | ((m: RegExpMatchArray) => { tr: string; en: string });
  /** Bulgu yalnız bu desen maddede YOKSA geçerlidir. */
  unless?: RegExp;
  /** Kural yalnız bu deseni içeren maddelere uygulanır. */
  scope?: RegExp;
}

const RULES: PatternRule[] = [
  {
    id: 'DEM_PART_THEREOF',
    category: 'demurrage',
    severity: 'high',
    party: 'charterer',
    pattern: /per (day|24 hours)\s+or\s+(any\s+)?part thereof|gün(ün)? (veya|ya da) kesr[iı]/i,
    explanation: {
      tr: '"Per day or part thereof": kısmi gün tam gün sayılır — pro rata yerine gizli sürastarya artışı.',
      en: '"Per day or part thereof": any partial day counts as a full day — hidden demurrage escalation compared to pro rata.',
    },
  },
  {
    id: 'DEM_ONCE_ALWAYS',
    category: 'demurrage',
    severity: 'medium',
    party: 'charterer',
    pattern: /once on demurrage,?\s+always on demurrage/i,
    explanation: {
      tr: 'Sürastarya başladıktan sonra laytime istisnaları (hava, grev, hafta sonu) uygulanmaz.',
      en: 'Once demurrage starts, laytime exceptions (weather, strikes, weekends) no longer apply.',
    },
  },
  {
    id: 'DEM_ESCALATION',
    category: 'demurrage',
    severity: 'high',
    party: 'charterer',
    pattern: /demurrage[^.]{0,120}(double|twice|200\s?%|escalat\w*|increase[sd]? to)/i,
    explanation: {
      tr: 'Kademeli/artan sürastarya oranı — süre uzadıkça günlük maliyet katlanıyor.',
      en: 'Escalating/stepped demurrage rate — daily cost multiplies as delay extends.',
    },
  },
  {
    id: 'LAY_SHINC',
    category: 'laytime',
    severity: 'medium',
    party: 'charterer',
    pattern: /\bSHINC\b|sundays?\s+and\s+holidays?\s+included/i,
    explanation: {
      tr: "SHINC: hafta sonu ve tatiller laytime'a sayılır — kiracı aleyhine.",
      en: 'SHINC: weekends and holidays count toward laytime — unfavorable to charterer.',
    },
  },
  {
    id: 'LAY_SHEX_EIU',
    category: 'laytime',
    severity: 'medium',
    party: 'owner',
    pattern: /\bSHEX\b[^.]{0,30}even if used|\bSHEX\s*EIU\b/i,
    explanation: {
      tr: 'SHEX "even if used": istisna dönemde fiilen çalışılsa bile süre sayılmaz — armatör aleyhine.',
      en: 'SHEX "even if used": time does not count even if worked during excepted periods — unfavorable to owner.',
    },
  },
  {
    id: 'LAY_WIBON',
    category: 'laytime',
    severity: 'medium',
    party: 'charterer',
    pattern: /\bWIBON\b|whether in berth or not/i,
    explanation: {
      tr: 'WIBON: rıhtım bekleme (sıkışıklık) riski kiracıya geçer.',
      en: 'WIBON: berth waiting (congestion) risk shifts to charterer.',
    },
  },
  {
    id: 'LAY_WIPON',
    category: 'laytime',
    severity: 'medium',
    party: 'charterer',
    pattern: /\bWIPON\b|whether in port or not/i,
    explanation: {
      tr: "WIPON: liman dışı bekleme de laytime'a sayılabilir — kiracı aleyhine.",
      en: 'WIPON: waiting outside port limits may count as laytime — unfavorable to charterer.',
    },
  },
  {
    id: 'LAY_WIFPON',
    category: 'laytime',
    severity: 'medium',
    party: 'charterer',
    pattern: /\bWIFPON\b|whether in free pratique or not/i,
    explanation: {
      tr: 'WIFPON: serbest pratika gecikmesi kiracı riskinde.',
      en: 'WIFPON: free pratique delay is at charterer risk.',
    },
  },
  {
    id: 'LAY_WCCON',
    category: 'laytime',
    severity: 'medium',
    party: 'charterer',
    pattern: /\bWCCON\b|whether customs? cleared or not/i,
    explanation: {
      tr: 'WCCON: gümrük gecikmesi kiracı riskinde.',
      en: 'WCCON: customs clearance delay is at charterer risk.',
    },
  },
  {
    id: 'NOR_ANY_TIME',
    category: 'laytime',
    severity: 'medium',
    party: 'charterer',
    pattern: /notice of readiness[^.]{0,120}(at any time|day or night|\bATDN)/i,
    explanation: {
      tr: 'NOR mesai dışı/gece verilebilir — laytime erken başlar.',
      en: 'NOR may be tendered outside office hours / day or night — laytime starts earlier.',
    },
  },
  {
    id: 'LAY_NO_TURN_TIME',
    category: 'laytime',
    severity: 'high',
    party: 'charterer',
    pattern: /no (free|turn) time|(free|turn) time[^.]{0,20}waived|time to count (immediately|on arrival)/i,
    explanation: {
      tr: 'Serbest/dönüş süresi kaldırılmış — laytime NOR ile hemen başlar.',
      en: 'Free/turn time waived — laytime commences immediately upon NOR.',
    },
  },
  {
    id: 'LAY_SHIFTING_COUNTS',
    category: 'laytime',
    severity: 'medium',
    party: 'charterer',
    pattern: /shifting[^.]{0,80}(to count|shall count|counts?) as (laytime|time)/i,
    explanation: {
      tr: 'Rıhtımlar arası kayma (shifting) süresi laytime sayılıyor.',
      en: 'Shifting time between berths counts as laytime.',
    },
  },
  {
    id: 'OFFHIRE_WHATSOEVER',
    category: 'off_hire',
    severity: 'high',
    party: 'owner',
    pattern: /any other cause whatsoever/i,
    scope: /off[- ]?hire|hire shall cease|loss of time/i,
    explanation: {
      tr: '"Any other cause whatsoever": off-hire nedenleri ejusdem generis ile sınırlanmaz — armatör geniş off-hire riski taşır.',
      en: '"Any other cause whatsoever": off-hire triggers are not limited by ejusdem generis — broad off-hire exposure for owner.',
    },
  },
  {
    id: 'OFFHIRE_NO_NET_LOSS',
    category: 'off_hire',
    severity: 'medium',
    party: 'owner',
    pattern: /off[- ]?hire|hire shall cease/i,
    unless: /net loss of time|time thereby lost|time so lost|actual time lost/i,
    explanation: {
      tr: 'Off-hire maddesinde "net loss of time" ölçütü yok — dönem bazlı (period) off-hire yorumu riski.',
      en: 'Off-hire clause lacks a "net loss of time" qualifier — risk of period-based off-hire interpretation.',
    },
  },
  {
    id: 'OFFHIRE_UNDERPERFORMANCE',
    category: 'off_hire',
    severity: 'medium',
    party: 'owner',
    pattern: /(under[- ]?performance|slow steaming|speed (and|&) consumption)[^.]{0,120}off[- ]?hire|off[- ]?hire[^.]{0,120}(under[- ]?performance|slow steaming)/i,
    explanation: {
      tr: 'Performans düşüklüğü off-hire sebebi sayılıyor.',
      en: 'Under-performance is treated as an off-hire trigger.',
    },
  },
  {
    id: 'OFFHIRE_DETENTION',
    category: 'off_hire',
    severity: 'medium',
    party: 'owner',
    pattern: /(detention|arrest)[^.]{0,120}(authorit|port state)[^.]{0,160}off[- ]?hire|off[- ]?hire[^.]{0,160}(detention|arrest)/i,
    explanation: {
      tr: 'Otorite tutulması/haczi off-hire — PSC ve yaptırım kaynaklı tutulmalar armatöre yüklenir.',
      en: 'Authority detention/arrest triggers off-hire — PSC and sanctions detentions fall on owner.',
    },
  },
  {
    id: 'FM_NO_NOTICE',
    category: 'force_majeure',
    severity: 'medium',
    party: 'both',
    pattern: /force majeure|mücbir sebep/i,
    unless: /notice|notify|notification|bildir/i,
    explanation: {
      tr: 'Mücbir sebep maddesinde bildirim yükümlülüğü/süresi yok — uyuşmazlık riski.',
      en: 'Force majeure clause omits notice requirement/window — dispute risk.',
    },
  },
  {
    id: 'FM_EXCLUSIONS',
    category: 'force_majeure',
    severity: 'medium',
    party: 'both',
    pattern: /(force majeure|mücbir sebep)[\s\S]{0,300}(shall not include|excluding|except|hariç)[\s\S]{0,160}(epidemic|pandemic|strike|war|closure|blockade|salgın|grev|savaş)/i,
    explanation: {
      tr: 'Mücbir sebep kapsamından salgın/grev/savaş/kapanma gibi olaylar dışlanmış.',
      en: 'Major events (epidemic/strike/war/closure) are excluded from force majeure scope.',
    },
  },
  {
    id: 'FM_LAYTIME_RUNS',
    category: 'force_majeure',
    severity: 'high',
    party: 'charterer',
    pattern: /(force majeure|strikes?|mücbir sebep)[\s\S]{0,200}(shall not|not to|will not) (interrupt|stop|suspend|affect) (the running of )?(laytime|demurrage)/i,
    explanation: {
      tr: 'Mücbir sebep/grev laytime ve sürastaryayı durdurmuyor — kiracı tam risk taşır.',
      en: 'Force majeure/strikes do not interrupt laytime or demurrage — full risk sits with charterer.',
    },
  },
  {
    id: 'LIAB_UNLIMITED',
    category: 'liability',
    severity: 'high',
    party: 'both',
    pattern: /unlimited liability|without (any )?limit(ation)?( of liability)?|liability shall not be limited|sınırsız sorumlu/i,
    explanation: {
      tr: 'Sınırsız sorumluluk — LLMC/sözleşmesel limitler devre dışı.',
      en: 'Unlimited liability — overrides LLMC and contractual liability caps.',
    },
  },
  {
    id: 'INDEMNITY_HOWSOEVER',
    category: 'liability',
    severity: 'high',
    party: 'both',
    pattern: /indemnif\w*[\s\S]{0,160}howsoever (arising|caused)/i,
    explanation: {
      tr: '"Howsoever arising" tazmin — kusursuz/ihmal dahil geniş tazmin yükümlülüğü.',
      en: '"Howsoever arising" indemnity — broad strict/negligence indemnification exposure.',
    },
  },
  {
    id: 'TIME_BAR_SHORT',
    category: 'demurrage',
    party: 'charterer',
    pattern: /(demurrage|claims?)[\s\S]{0,140}within\s+(\d{1,3})\s+(calendar\s+)?days/i,
    severity: (m) => (Number(m[2]) < 60 ? 'high' : Number(m[2]) < 90 ? 'medium' : null),
    explanation: (m) => ({
      tr: `Talep/sürastarya zaman aşımı ${m[2]} gün — belge eksikliğinde alacak düşer.`,
      en: `Claim/demurrage time bar is ${m[2]} days — incomplete documentation risks claim extinguishment.`,
    }),
  },
  {
    id: 'DESPATCH_ALL_TIME',
    category: 'demurrage',
    severity: 'medium',
    party: 'owner',
    pattern: /despatch[^.]{0,80}all time saved|\bATS\b/i,
    explanation: {
      tr: 'Despatch "all time saved": istisna dönemleri de despatch\'e dahil — armatör daha fazla öder.',
      en: 'Despatch on "all time saved" (ATS): excepted periods count toward despatch — higher payout by owner.',
    },
  },
  {
    id: 'UNILATERAL_TERMINATION',
    category: 'liability',
    severity: 'medium',
    party: 'both',
    pattern: /(may|shall be entitled to|has the right to) terminate[^.]{0,100}(at any time|without cause|forthwith|for convenience)/i,
    explanation: {
      tr: 'Tek taraflı/gerekçesiz fesih hakkı.',
      en: 'Unilateral termination right without cause / for convenience.',
    },
  },
  {
    id: 'AGENCY_FUNDS_ADVANCE',
    category: 'agency',
    severity: 'info',
    party: 'principal',
    pattern: /(funds|disbursements?)[^.]{0,40}(remitted|paid|provided) in advance/i,
    explanation: {
      tr: 'Acente masrafları peşin — FONASBA uygulamasında olağan; nakit planlamasına dahil edin.',
      en: 'Agency disbursements payable in advance — standard FONASBA practice; include in cash planning.',
    },
  },
  {
    id: 'AGENCY_EXCLUSIVE',
    category: 'agency',
    severity: 'info',
    party: 'principal',
    pattern: /exclusive(ly)?\s+(general\s+)?agen(t|cy)/i,
    explanation: {
      tr: 'Münhasır acentelik — bölgede başka acente atanamaz.',
      en: 'Exclusive agency — prevents appointing another agent in the territory.',
    },
  },
  {
    id: 'PAYMENT_LATE_INTEREST',
    category: 'payment',
    severity: 'medium',
    party: 'both',
    pattern: /interest[^.]{0,60}(\d{1,2})\s?%[^.]{0,30}(per month|monthly|aylık)/i,
    explanation: {
      tr: 'Aylık gecikme faizi — yıllıklandırılmış maliyet yüksek olabilir.',
      en: 'Monthly late-payment interest — annualized financing cost may be high.',
    },
  },
];

interface AbsenceRule {
  id: string;
  category: ClauseCategory;
  severity: RiskSeverity;
  party: RiskParty;
  present: RegExp;
  appliesIf?: RegExp;
  explanation: { tr: string; en: string };
}

const ABSENCE_RULES: AbsenceRule[] = [
  {
    id: 'FM_MISSING',
    category: 'force_majeure',
    severity: 'high',
    party: 'both',
    present: /force majeure|mücbir sebep|exceptions? clause|general exceptions/i,
    explanation: {
      tr: 'Mücbir sebep / genel istisnalar maddesi bulunamadı.',
      en: 'No force majeure / general exceptions clause found.',
    },
  },
  {
    id: 'WAR_CLAUSE_MISSING',
    category: 'war_sanctions',
    severity: 'medium',
    party: 'owner',
    present: /CONWARTIME|VOYWAR|war risks?( clause)?|savaş riski/i,
    appliesIf: /charter|çarter|hire|freight|navlun/i,
    explanation: {
      tr: 'Savaş riskleri maddesi (ör. BIMCO CONWARTIME/VOYWAR) yok — boğaz kapanması/çatışma bölgesi riski düzenlenmemiş.',
      en: 'No war risks clause (e.g. BIMCO CONWARTIME/VOYWAR) — strait closure and conflict zone risk unaddressed.',
    },
  },
  {
    id: 'SANCTIONS_CLAUSE_MISSING',
    category: 'war_sanctions',
    severity: 'medium',
    party: 'both',
    present: /sanctions?|yaptırım/i,
    explanation: {
      tr: 'Yaptırım maddesi (ör. BIMCO Sanctions Clause) yok — yaptırımlı yük/liman reddi hakkı belirsiz.',
      en: 'No sanctions clause (e.g. BIMCO Sanctions Clause) — right to refuse sanctioned cargo/ports is unclear.',
    },
  },
  {
    id: 'LAW_ARBITRATION_MISSING',
    category: 'dispute',
    severity: 'medium',
    party: 'both',
    present: /arbitration|LMAA|SMA|tahkim|governing law|law and arbitration/i,
    explanation: {
      tr: 'Uygulanacak hukuk / tahkim maddesi yok.',
      en: 'No governing law / arbitration clause found.',
    },
  },
  {
    id: 'DEM_RATE_MISSING',
    category: 'demurrage',
    severity: 'medium',
    party: 'owner',
    present: /demurrage[^.]{0,80}(rate|USD|EUR|\$|€|\d)/i,
    appliesIf: /laytime|demurrage|sürastarya/i,
    explanation: {
      tr: 'Laytime düzenlenmiş ancak sürastarya oranı belirtilmemiş.',
      en: 'Laytime is defined but no demurrage rate is specified.',
    },
  },
  {
    id: 'AGENT_LIABILITY_CAP_MISSING',
    category: 'agency',
    severity: 'medium',
    party: 'agent',
    present: /(limit|cap)\w*[^.]{0,60}liabilit|liabilit\w*[^.]{0,60}(limit|cap)/i,
    appliesIf: /\bagen(t|cy)\b|FONASBA|acente/i,
    explanation: {
      tr: 'Acentelik sözleşmesinde acente sorumluluk sınırı yok (FONASBA standart acentelik sözleşmeleri sınır öngörür).',
      en: 'No agent liability cap in agency agreement (standard FONASBA agency agreements include a cap).',
    },
  },
];

const HEADING_RE = /^\s*(?:(?:clause|madde|article)\s+)?(\d{1,3}(?:\.\d{1,2})?)[.)]?\s+(.*)$/i;

/** Sözleşmeyi numaralı maddelere böler. Numarasız giriş metni "0" maddesi olur. */
export function splitClauses(text: string): ContractClause[] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const out: ContractClause[] = [];
  let cur: ContractClause = { number: '0', heading: pickLocaleText({ tr: 'Giriş', en: 'Preamble' }), text: '' };
  for (const line of lines) {
    const m = line.match(HEADING_RE);
    if (m && !/^\d+(\.\d+)?\s*(days?|hours?|%|tons?|mt|usd|eur)\b/i.test(line.trim())) {
      if (cur.text.trim() || cur.number !== '0') out.push({ ...cur, text: cur.text.trim() });
      const rest = m[2].trim();
      const headEnd = rest.search(/[.:]\s|$/);
      cur = { number: m[1], heading: rest.slice(0, headEnd > 0 ? headEnd : rest.length).slice(0, 80), text: rest };
    } else {
      cur.text += (cur.text ? '\n' : '') + line;
    }
  }
  if (cur.text.trim() || cur.number !== '0') out.push({ ...cur, text: cur.text.trim() });
  return out;
}

function excerptAround(text: string, idx: number, len: number): string {
  const s = Math.max(0, idx - 40);
  const e = Math.min(text.length, idx + len + 40);
  return `${s > 0 ? '…' : ''}${text.slice(s, e).replace(/\s+/g, ' ').trim()}${e < text.length ? '…' : ''}`;
}

export function scanContractRisks(text: string): RiskFinding[] {
  const clauses = splitClauses(text);
  const findings: RiskFinding[] = [];
  for (const c of clauses) {
    for (const r of RULES) {
      if (r.scope && !r.scope.test(c.text)) continue;
      const m = c.text.match(r.pattern);
      if (!m) continue;
      if (r.unless && r.unless.test(c.text)) continue;
      const sev = typeof r.severity === 'function' ? r.severity(m) : r.severity;
      if (!sev) continue;
      findings.push({
        ruleId: r.id,
        category: r.category,
        severity: sev,
        partyAtRisk: r.party,
        clauseNumber: c.number,
        excerpt: excerptAround(c.text, m.index ?? 0, m[0].length),
        explanationTr: pickLocaleText(typeof r.explanation === 'function' ? r.explanation(m) : r.explanation),
      });
    }
  }
  for (const a of ABSENCE_RULES) {
    if (a.appliesIf && !a.appliesIf.test(text)) continue;
    if (a.present.test(text)) continue;
    findings.push({ ruleId: a.id, category: a.category, severity: a.severity, partyAtRisk: a.party, clauseNumber: null, excerpt: '', explanationTr: pickLocaleText(a.explanation) });
  }
  const rank: Record<RiskSeverity, number> = { high: 0, medium: 1, info: 2 };
  return findings.sort((x, y) => rank[x.severity] - rank[y.severity] || x.ruleId.localeCompare(y.ruleId));
}

// ───────────────────────── Kelime düzeyi LCS diff ─────────────────────────

export interface DiffOp {
  op: 'equal' | 'insert' | 'delete';
  text: string;
}

export function wordDiff(a: string, b: string): DiffOp[] {
  const A = a.split(/\s+/).filter(Boolean);
  const B = b.split(/\s+/).filter(Boolean);
  if (A.length * B.length > 4_000_000) {
    return [
      { op: 'delete', text: A.join(' ') },
      { op: 'insert', text: B.join(' ') },
    ];
  }
  const n = A.length;
  const m = B.length;
  const L: Uint32Array[] = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = A[i] === B[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const ops: DiffOp[] = [];
  const push = (op: DiffOp['op'], w: string) => {
    const last = ops[ops.length - 1];
    if (last && last.op === op) last.text += ` ${w}`;
    else ops.push({ op, text: w });
  };
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (A[i] === B[j]) {
      push('equal', A[i]);
      i++;
      j++;
    } else if (L[i + 1][j] >= L[i][j + 1]) push('delete', A[i++]);
    else push('insert', B[j++]);
  }
  while (i < n) push('delete', A[i++]);
  while (j < m) push('insert', B[j++]);
  return ops;
}

export interface ClauseDiff {
  number: string;
  heading: string;
  status: 'unchanged' | 'modified' | 'added' | 'removed';
  similarity: number;
  ops: DiffOp[];
  introducedRisks: RiskFinding[];
  removedRisks: RiskFinding[];
}

export interface ContractDiffResult {
  clauses: ClauseDiff[];
  introducedRisks: RiskFinding[];
  removedRisks: RiskFinding[];
  riskDelta: number;
  summaryTr: string;
}

function similarity(ops: DiffOp[]): number {
  let eq = 0;
  let tot = 0;
  for (const o of ops) {
    const w = o.text.split(' ').length;
    if (o.op === 'equal') {
      eq += 2 * w;
      tot += 2 * w;
    } else tot += w;
  }
  return tot ? eq / tot : 1;
}

const SEV_W: Record<RiskSeverity, number> = { high: 3, medium: 2, info: 0 };
const findingKey = (f: RiskFinding) => `${f.ruleId}`;

export function diffContracts(baseText: string, revisedText: string): ContractDiffResult {
  const base = splitClauses(baseText);
  const rev = splitClauses(revisedText);
  const baseRisks = scanContractRisks(baseText);
  const revRisks = scanContractRisks(revisedText);
  const byNum = new Map(base.map((c) => [c.number, c]));
  const matched = new Set<string>();
  const clauses: ClauseDiff[] = [];
  const riskIn = (list: RiskFinding[], num: string | null) => list.filter((f) => f.clauseNumber === num);

  for (const rc of rev) {
    const bc = byNum.get(rc.number);
    if (bc) {
      matched.add(bc.number);
      const ops = wordDiff(bc.text, rc.text);
      const sim = similarity(ops);
      const bR = riskIn(baseRisks, bc.number);
      const rR = riskIn(revRisks, rc.number);
      clauses.push({
        number: rc.number,
        heading: rc.heading,
        status: ops.every((o) => o.op === 'equal') ? 'unchanged' : 'modified',
        similarity: sim,
        ops,
        introducedRisks: rR.filter((f) => !bR.some((g) => findingKey(g) === findingKey(f))),
        removedRisks: bR.filter((f) => !rR.some((g) => findingKey(g) === findingKey(f))),
      });
    } else {
      clauses.push({ number: rc.number, heading: rc.heading, status: 'added', similarity: 0, ops: [{ op: 'insert', text: rc.text }], introducedRisks: riskIn(revRisks, rc.number), removedRisks: [] });
    }
  }
  for (const bc of base) {
    if (matched.has(bc.number)) continue;
    clauses.push({ number: bc.number, heading: bc.heading, status: 'removed', similarity: 0, ops: [{ op: 'delete', text: bc.text }], introducedRisks: [], removedRisks: riskIn(baseRisks, bc.number) });
  }
  // Belge düzeyi (eksiklik) riskleri — maddeden bağımsız
  const docBase = riskIn(baseRisks, null);
  const docRev = riskIn(revRisks, null);
  const introducedDoc = docRev.filter((f) => !docBase.some((g) => g.ruleId === f.ruleId));
  const removedDoc = docBase.filter((f) => !docRev.some((g) => g.ruleId === f.ruleId));

  // Madde taşınmasıyla oluşan sahte "eklenen/kaldırılan" eşleşmelerini sadeleştir
  const introducedAll = [...clauses.flatMap((c) => c.introducedRisks), ...introducedDoc];
  const removedAll = [...clauses.flatMap((c) => c.removedRisks), ...removedDoc];
  const introduced = introducedAll.filter((f) => !baseRisks.some((g) => g.ruleId === f.ruleId));
  const removed = removedAll.filter((f) => !revRisks.some((g) => g.ruleId === f.ruleId));
  const riskDelta = introduced.reduce((s, f) => s + SEV_W[f.severity], 0) - removed.reduce((s, f) => s + SEV_W[f.severity], 0);
  const changed = clauses.filter((c) => c.status !== 'unchanged').length;
  return {
    clauses: clauses.sort((a, b) => Number(a.number) - Number(b.number)),
    introducedRisks: introduced,
    removedRisks: removed,
    riskDelta,
    summaryTr: pickLocaleText({
      tr: `${changed} madde değişti; revizyon ${introduced.length} yeni risk ekledi, ${removed.length} riski kaldırdı (ağırlıklı risk değişimi ${riskDelta >= 0 ? '+' : ''}${riskDelta}).`,
      en: `${changed} clause(s) changed; revision introduced ${introduced.length} new risk(s) and removed ${removed.length} risk(s) (weighted risk delta ${riskDelta >= 0 ? '+' : ''}${riskDelta}).`,
    }),
  };
}
