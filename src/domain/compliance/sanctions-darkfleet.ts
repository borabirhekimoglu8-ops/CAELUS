/**
 * CAELUS OS · Dalga 2 · Modül 6a — Çevrimdışı OFAC / EU / UN Yaptırım & Gölge Filo Tarayıcısı
 *
 * Veri: OpenSanctions "maritime" CSV dışa aktarımı (yerel kopya:
 * data/offline_cache/opensanctions_maritime.csv — sütunlar:
 * type,caption,imo,risk,countries,flag,mmsi,id,url,datasets,aliases). Ağ çağrısı YOKTUR;
 * CSV metni çağıran tarafından (fs / IndexedDB / yerel köprü) sağlanır.
 *
 * Kilit politikası (uyum kilidi):
 *   LOCKED  : IMO veya MMSI birebir eşleşmesi + OFAC SDN / AB / BM (veya UK OFSI-FCDO) listesi.
 *   REVIEW  : yalnız isim benzerliği (isimler benzersiz değildir → asla tek başına kilit),
 *             diğer rejimler (CH/CA/FR/…), Paris MoU yasaklı, gölge filo skoru ≥ 50.
 *   CLEAR   : hiçbiri.
 * Bu modül hukuki görüş değildir; LOCKED/REVIEW kararları uyum görevlisi onayı gerektirir.
 */

import { pickLocaleText } from '../../i18n/activeLocale';

export type SanctionsProgram = 'OFAC' | 'EU' | 'UN' | 'UK' | 'OTHER_SANCTIONS' | 'PSC_BANNED' | 'PSC_DETENTION' | 'INTEL';

/** OpenSanctions veri kümesi → rejim eşlemesi (yerel CSV'de gözlenen kimlikler). */
export const DATASET_PROGRAM: Record<string, SanctionsProgram> = {
  us_ofac_sdn: 'OFAC',
  eu_sanctions_map: 'EU',
  eu_journal_sanctions: 'EU',
  eu_fsf: 'EU',
  un_1718_vessels: 'UN',
  gb_fcdo_sanctions: 'UK',
  ch_seco_sanctions: 'OTHER_SANCTIONS',
  ca_dfatd_sema_sanctions: 'OTHER_SANCTIONS',
  fr_tresor_gels_avoir: 'OTHER_SANCTIONS',
  mc_fund_freezes: 'OTHER_SANCTIONS',
  be_fod_sanctions: 'OTHER_SANCTIONS',
  ae_local_terrorists: 'OTHER_SANCTIONS',
  ua_war_sanctions: 'INTEL',
  us_trade_csl: 'OTHER_SANCTIONS',
  us_cbp_forced_labor: 'OTHER_SANCTIONS',
  kp_rusi_reports: 'INTEL',
  paris_mou_banned: 'PSC_BANNED',
  tokyo_mou_detention: 'PSC_DETENTION',
  ext_tokyo_mou_psc: 'PSC_DETENTION',
  black_sea_mou_detention: 'PSC_DETENTION',
  abuja_mou_detention: 'PSC_DETENTION',
  ext_abuja_mou_psc: 'PSC_DETENTION',
};

export const LOCKING_PROGRAMS: ReadonlySet<SanctionsProgram> = new Set(['OFAC', 'EU', 'UN', 'UK']);

export interface SanctionsEntity {
  id: string;
  type: string;
  caption: string;
  normalizedName: string;
  imo: string | null;
  mmsi: string | null;
  flag: string | null;
  riskTags: string[];
  datasets: string[];
  programs: SanctionsProgram[];
  aliases: string[];
  url: string;
}

export interface SanctionsIndex {
  entities: SanctionsEntity[];
  byImo: Map<string, SanctionsEntity[]>;
  byMmsi: Map<string, SanctionsEntity[]>;
  byName: Map<string, SanctionsEntity[]>;
  rowCount: number;
}

/** RFC 4180 CSV ayrıştırıcı (tırnak içi virgül/yeni satır ve "" kaçışı). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cur = '';
  let inQ = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQ) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cur += '"';
          i++;
        } else inQ = false;
      } else cur += ch;
    } else if (ch === '"') inQ = true;
    else if (ch === ',') {
      row.push(cur);
      cur = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cur);
      cur = '';
      if (row.length > 1 || row[0] !== '') rows.push(row);
      row = [];
    } else cur += ch;
  }
  if (cur !== '' || row.length) {
    row.push(cur);
    rows.push(row);
  }
  return rows;
}

const VESSEL_PREFIX = /^(M\/?V|M\/?T|MT|MV|SS|MS|MY|LNG|LPG)\s+/;

export function normalizeVesselName(name: string): string {
  return name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/İ/g, 'I')
    .replace(/[^A-Z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(VESSEL_PREFIX, '')
    .trim();
}

/** IMO numarası kontrol hanesi (SOLAS XI-1/3; 7 hane, ağırlıklar 7..2). */
export function isValidImo(imo: string): boolean {
  const d = imo.replace(/^IMO/i, '').trim();
  if (!/^\d{7}$/.test(d)) return false;
  let s = 0;
  for (let i = 0; i < 6; i++) s += Number(d[i]) * (7 - i);
  return s % 10 === Number(d[6]);
}

function normImo(raw: string): string | null {
  const d = raw.replace(/^IMO/i, '').trim();
  return /^\d{7}$/.test(d) ? d : null;
}

export function buildSanctionsIndex(csvText: string): SanctionsIndex {
  const rows = parseCsv(csvText);
  if (!rows.length) throw new Error(pickLocaleText({ tr: 'Yaptırım CSV boş', en: 'Sanctions CSV is empty' }));
  const header = rows[0].map((h) => h.trim().toLowerCase());
  const col = (n: string) => {
    const i = header.indexOf(n);
    if (i < 0) throw new Error(pickLocaleText({ tr: `Yaptırım CSV sütunu eksik: ${n}`, en: `Missing sanctions CSV column: ${n}` }));
    return i;
  };
  const I = {
    type: col('type'), caption: col('caption'), imo: col('imo'), risk: col('risk'), flag: col('flag'),
    mmsi: col('mmsi'), id: col('id'), url: col('url'), datasets: col('datasets'), aliases: col('aliases'),
  };
  const entities: SanctionsEntity[] = [];
  const byImo = new Map<string, SanctionsEntity[]>();
  const byMmsi = new Map<string, SanctionsEntity[]>();
  const byName = new Map<string, SanctionsEntity[]>();
  const add = (m: Map<string, SanctionsEntity[]>, k: string, e: SanctionsEntity) => {
    const arr = m.get(k);
    if (arr) arr.push(e);
    else m.set(k, [e]);
  };
  for (let r = 1; r < rows.length; r++) {
    const c = rows[r];
    if (c.length < header.length) continue;
    const datasets = c[I.datasets].split(';').map((s) => s.trim()).filter(Boolean);
    const programs = [...new Set(datasets.map((d) => DATASET_PROGRAM[d] ?? 'OTHER_SANCTIONS'))];
    const mmsi = /^\d{9}$/.test(c[I.mmsi].trim()) ? c[I.mmsi].trim() : null;
    const e: SanctionsEntity = {
      id: c[I.id],
      type: c[I.type],
      caption: c[I.caption],
      normalizedName: normalizeVesselName(c[I.caption]),
      imo: normImo(c[I.imo]),
      mmsi,
      flag: c[I.flag] || null,
      riskTags: c[I.risk].split(';').map((s) => s.trim()).filter(Boolean),
      datasets,
      programs,
      aliases: c[I.aliases].split(';').map((s) => s.trim()).filter(Boolean),
      url: c[I.url],
    };
    entities.push(e);
    if (e.imo) add(byImo, e.imo, e);
    if (e.mmsi) add(byMmsi, e.mmsi, e);
    for (const n of new Set([e.normalizedName, ...e.aliases.map(normalizeVesselName)])) if (n) add(byName, n, e);
  }
  return { entities, byImo, byMmsi, byName, rowCount: rows.length - 1 };
}

/** Jaro-Winkler benzerliği (0..1). */
export function jaroWinkler(a: string, b: string): number {
  if (a === b) return 1;
  if (!a.length || !b.length) return 0;
  const win = Math.max(0, Math.floor(Math.max(a.length, b.length) / 2) - 1);
  const am = new Array<boolean>(a.length).fill(false);
  const bm = new Array<boolean>(b.length).fill(false);
  let matches = 0;
  for (let i = 0; i < a.length; i++) {
    for (let j = Math.max(0, i - win); j < Math.min(b.length, i + win + 1); j++) {
      if (bm[j] || a[i] !== b[j]) continue;
      am[i] = bm[j] = true;
      matches++;
      break;
    }
  }
  if (!matches) return 0;
  let t = 0;
  let k = 0;
  for (let i = 0; i < a.length; i++) {
    if (!am[i]) continue;
    while (!bm[k]) k++;
    if (a[i] !== b[k]) t++;
    k++;
  }
  const jaro = (matches / a.length + matches / b.length + (matches - t / 2) / matches) / 3;
  let l = 0;
  while (l < 4 && l < a.length && l < b.length && a[l] === b[l]) l++;
  return jaro + l * 0.1 * (1 - jaro);
}

export interface DarkFleetIndicators {
  vesselType?: 'tanker' | 'bulk' | 'container' | 'passenger' | 'general' | 'other';
  vesselAgeYears?: number;
  longestAisGapHoursLast90d?: number;
  flagChangesLast12m?: number;
  ownershipChangesLast12m?: number;
  stsTransfersInHighRiskAreasLast90d?: number;
  /** Uluslararası P&I Kulüpleri Grubu üyesi sigortacı? undefined = bilinmiyor. */
  piInsurerIsIgMember?: boolean;
  /** Bayrak devleti sicil doğrulaması (false = sahte bayrak şüphesi). */
  flagRegistryVerified?: boolean;
  /** ais-spoofing-detector riskScore (0..100). */
  aisSpoofingRiskScore?: number;
}

export interface ScreeningSubject {
  name: string;
  imo?: string;
  mmsi?: string;
  indicators?: DarkFleetIndicators;
}

export interface ScreeningHit {
  matchType: 'IMO' | 'MMSI' | 'NAME_EXACT' | 'NAME_FUZZY';
  similarity: number;
  entity: Pick<SanctionsEntity, 'id' | 'caption' | 'imo' | 'mmsi' | 'flag' | 'datasets' | 'programs' | 'riskTags' | 'url'>;
}

export interface ScreeningResult {
  verdict: 'LOCKED' | 'REVIEW' | 'CLEAR';
  locked: boolean;
  imoValid: boolean | null;
  hits: ScreeningHit[];
  programsMatched: SanctionsProgram[];
  shadowFleetListed: boolean;
  darkFleetScore: number;
  darkFleetFactors: { factorTr: string; points: number }[];
  reasonsTr: string[];
}

/** Gölge filo davranış skoru (0–100). Ağırlıklar model varsayımıdır, mevzuat değildir. */
export function scoreDarkFleet(ind: DarkFleetIndicators = {}, shadowListed = false): { score: number; factors: { factorTr: string; points: number }[] } {
  const f: { factorTr: string; points: number }[] = [];
  if (shadowListed) {
    f.push({
      factorTr: pickLocaleText({ tr: 'OpenSanctions "mare.shadow" gölge filo etiketi', en: 'OpenSanctions "mare.shadow" shadow-fleet tag' }),
      points: 40,
    });
  }
  const gap = ind.longestAisGapHoursLast90d ?? 0;
  if (gap >= 72) {
    f.push({
      factorTr: pickLocaleText({ tr: `AIS karanlık dönem ${gap} saat (≥ 72)`, en: `AIS dark period ${gap} hours (>= 72)` }),
      points: 30,
    });
  } else if (gap >= 24) {
    f.push({
      factorTr: pickLocaleText({ tr: `AIS karanlık dönem ${gap} saat (≥ 24)`, en: `AIS dark period ${gap} hours (>= 24)` }),
      points: 20,
    });
  }
  const fc = ind.flagChangesLast12m ?? 0;
  if (fc >= 3) {
    f.push({
      factorTr: pickLocaleText({ tr: `12 ayda ${fc} bayrak değişikliği`, en: `${fc} flag changes in 12 months` }),
      points: 25,
    });
  } else if (fc >= 2) {
    f.push({
      factorTr: pickLocaleText({ tr: `12 ayda ${fc} bayrak değişikliği`, en: `${fc} flag changes in 12 months` }),
      points: 15,
    });
  }
  const age = ind.vesselAgeYears ?? 0;
  if (ind.vesselType === 'tanker' && age >= 20) {
    f.push({
      factorTr: pickLocaleText({ tr: `${age} yaşında tanker (≥ 20)`, en: `Tanker aged ${age} years (>= 20)` }),
      points: 20,
    });
  } else if (ind.vesselType === 'tanker' && age >= 15) {
    f.push({
      factorTr: pickLocaleText({ tr: `${age} yaşında tanker (≥ 15)`, en: `Tanker aged ${age} years (>= 15)` }),
      points: 15,
    });
  }
  if (ind.piInsurerIsIgMember === false) {
    f.push({
      factorTr: pickLocaleText({ tr: 'P&I sigortacısı IG üyesi değil', en: 'P&I insurer is not an IG member' }),
      points: 20,
    });
  } else if (ind.piInsurerIsIgMember === undefined) {
    f.push({
      factorTr: pickLocaleText({ tr: 'P&I sigortacısı bilinmiyor', en: 'P&I insurer unknown' }),
      points: 10,
    });
  }
  const sts = ind.stsTransfersInHighRiskAreasLast90d ?? 0;
  if (sts > 0) {
    f.push({
      factorTr: pickLocaleText({ tr: `Yüksek riskli bölgede ${sts} STS aktarması`, en: `${sts} STS transfer(s) in high-risk area` }),
      points: Math.min(30, 15 * sts),
    });
  }
  if ((ind.ownershipChangesLast12m ?? 0) >= 2) {
    f.push({
      factorTr: pickLocaleText({ tr: `12 ayda ${ind.ownershipChangesLast12m} sahiplik değişikliği`, en: `${ind.ownershipChangesLast12m} ownership changes in 12 months` }),
      points: 10,
    });
  }
  if (ind.flagRegistryVerified === false) {
    f.push({
      factorTr: pickLocaleText({ tr: 'Bayrak sicili doğrulanamadı (sahte bayrak şüphesi)', en: 'Flag registry unverified (suspected fraudulent flag)' }),
      points: 25,
    });
  }
  if ((ind.aisSpoofingRiskScore ?? 0) >= 40) {
    f.push({
      factorTr: pickLocaleText({ tr: `AIS spoofing risk skoru ${ind.aisSpoofingRiskScore}`, en: `AIS spoofing risk score ${ind.aisSpoofingRiskScore}` }),
      points: 20,
    });
  }
  return { score: Math.min(100, f.reduce((s, x) => s + x.points, 0)), factors: f };
}

export function screenVessel(index: SanctionsIndex, subject: ScreeningSubject, fuzzyThreshold = 0.93): ScreeningResult {
  const hits: ScreeningHit[] = [];
  const seen = new Set<string>();
  const pushHit = (matchType: ScreeningHit['matchType'], similarity: number, e: SanctionsEntity) => {
    const key = `${matchType}:${e.id}`;
    if (seen.has(key)) return;
    seen.add(key);
    hits.push({ matchType, similarity, entity: { id: e.id, caption: e.caption, imo: e.imo, mmsi: e.mmsi, flag: e.flag, datasets: e.datasets, programs: e.programs, riskTags: e.riskTags, url: e.url } });
  };
  const reasons: string[] = [];
  let imoValid: boolean | null = null;
  if (subject.imo) {
    imoValid = isValidImo(subject.imo);
    if (!imoValid) {
      reasons.push(
        pickLocaleText({
          tr: `IMO "${subject.imo}" kontrol hanesi geçersiz — kimlik doğrulanamadı.`,
          en: `IMO "${subject.imo}" check digit is invalid — identity could not be verified.`,
        })
      );
    }
    const k = normImo(subject.imo);
    if (k) for (const e of index.byImo.get(k) ?? []) pushHit('IMO', 1, e);
  }
  if (subject.mmsi && /^\d{9}$/.test(subject.mmsi)) for (const e of index.byMmsi.get(subject.mmsi) ?? []) pushHit('MMSI', 1, e);
  const nn = normalizeVesselName(subject.name);
  if (nn) {
    for (const e of index.byName.get(nn) ?? []) pushHit('NAME_EXACT', 1, e);
    if (nn.length >= 4) {
      for (const [name, list] of index.byName) {
        if (name === nn || Math.abs(name.length - nn.length) > 3 || name[0] !== nn[0]) continue;
        const s = jaroWinkler(nn, name);
        if (s >= fuzzyThreshold) for (const e of list) pushHit('NAME_FUZZY', s, e);
      }
    }
  }

  const idHits = hits.filter((h) => h.matchType === 'IMO' || h.matchType === 'MMSI');
  const idPrograms = new Set(idHits.flatMap((h) => h.entity.programs));
  const allPrograms = [...new Set(hits.flatMap((h) => h.entity.programs))];
  const shadowListed = idHits.some((h) => h.entity.riskTags.includes('mare.shadow'));
  const dark = scoreDarkFleet(subject.indicators, shadowListed);
  const lockingHit = [...idPrograms].some((p) => LOCKING_PROGRAMS.has(p));

  let verdict: ScreeningResult['verdict'] = 'CLEAR';
  if (lockingHit) {
    verdict = 'LOCKED';
    const matchedLockList = [...idPrograms].filter((p) => LOCKING_PROGRAMS.has(p)).join(', ');
    reasons.push(
      pickLocaleText({
        tr: `Kimlik (IMO/MMSI) eşleşmesi: ${matchedLockList} yaptırım listesi.`,
        en: `Identity (IMO/MMSI) match on ${matchedLockList} sanctions list.`,
      })
    );
  } else {
    if (idPrograms.has('OTHER_SANCTIONS')) {
      reasons.push(
        pickLocaleText({
          tr: 'Kimlik eşleşmesi: diğer ulusal yaptırım rejimi (CH/CA/FR/…) — inceleme.',
          en: 'Identity match on other national sanctions regime (CH/CA/FR/...) — review required.',
        })
      );
    }
    if (idPrograms.has('PSC_BANNED')) {
      reasons.push(
        pickLocaleText({
          tr: 'Paris MoU erişim yasağı (banned) listesinde.',
          en: 'Listed on Paris MoU access ban list.',
        })
      );
    }
    if (idPrograms.has('INTEL')) {
      reasons.push(
        pickLocaleText({
          tr: 'İstihbarat/OSINT raporlarında anılıyor (UA War & Sanctions / RUSI).',
          en: 'Referenced in intelligence/OSINT reports (UA War & Sanctions / RUSI).',
        })
      );
    }
    const nameSanctioned = hits.some((h) => (h.matchType === 'NAME_EXACT' || h.matchType === 'NAME_FUZZY') && h.entity.programs.some((p) => LOCKING_PROGRAMS.has(p)));
    if (nameSanctioned) {
      reasons.push(
        pickLocaleText({
          tr: 'İsim benzerliği yaptırımlı gemiyle — IMO ile doğrulama gerekli (isim tek başına kilit gerekçesi değildir).',
          en: 'Name similarity to a sanctioned vessel — IMO verification required (name match alone does not trigger lock).',
        })
      );
    }
    if (dark.score >= 50) {
      reasons.push(
        pickLocaleText({
          tr: `Gölge filo davranış skoru ${dark.score}/100 (≥ 50).`,
          en: `Dark-fleet behavioral score ${dark.score}/100 (>= 50).`,
        })
      );
    }
    if (idPrograms.has('OTHER_SANCTIONS') || idPrograms.has('PSC_BANNED') || nameSanctioned || dark.score >= 50 || imoValid === false) verdict = 'REVIEW';
  }
  if (idPrograms.has('PSC_DETENTION')) {
    reasons.push(
      pickLocaleText({
        tr: 'Liman devleti kontrolü (PSC) tutulma kaydı mevcut.',
        en: 'Port State Control (PSC) detention record found.',
      })
    );
  }

  return {
    verdict,
    locked: verdict === 'LOCKED',
    imoValid,
    hits,
    programsMatched: allPrograms,
    shadowFleetListed: shadowListed,
    darkFleetScore: dark.score,
    darkFleetFactors: dark.factors,
    reasonsTr: reasons,
  };
}

export class ComplianceLockError extends Error {
  constructor(public readonly result: ScreeningResult) {
    super(
      pickLocaleText({
        tr: `Uyum kilidi: ${result.reasonsTr.join(' ')}`,
        en: `Compliance lock: ${result.reasonsTr.join(' ')}`,
      })
    );
    this.name = 'ComplianceLockError';
  }
}

/** Karar motorlarından önce çağrılır; LOCKED durumda işlem engellenir. */
export function assertComplianceUnlocked(result: ScreeningResult): void {
  if (result.locked) throw new ComplianceLockError(result);
}
