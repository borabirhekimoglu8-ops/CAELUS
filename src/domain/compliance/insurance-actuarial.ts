/**
 * CAELUS OS · Dalga 2 · Modül 8a — Aktüeryal P&I / Hull Risk Puanlayıcı (0–1000) + REST
 *
 * Açıklanabilir toplamsal puan kartı: her faktör [0,1] risk oranı × azami puan.
 * P&I ve Hull ağırlık vektörleri ayrı ayrı tam 1000 puana toplanır. YÜKSEK PUAN = YÜKSEK RİSK.
 * Bileşik skor = 0,5·P&I + 0,5·Hull. Yaptırım LOCKED ⇒ 1000 (sigortalanamaz / reddet).
 *
 * Konumlandırma: Lloyd's Lab başvuru/pilot formatına uygun şeffaf bir underwriting ön-eleme
 * aracıdır. Lloyd's tarafından onaylanmış, sertifikalı veya piyasa primini temsil eden bir
 * model DEĞİLDİR; ağırlıklar uzman varsayımıdır ve kalibrasyon için hasar verisiyle geriye
 * dönük test (backtest) gerektirir. Uç nokta: POST /api/insurance/score (vite yerel köprüsü).
 */

import { pickLocaleText } from '../../i18n/activeLocale';

export const INSURANCE_MODEL_VERSION = 'caelus-uw-scorecard-2.0.0';

export type VesselClass = 'passenger' | 'ro_pax' | 'hsc' | 'tanker' | 'bulk' | 'container' | 'general' | 'other';
export type CasualtyKind = 'collision' | 'grounding' | 'fire' | 'machinery' | 'pollution' | 'personal_injury' | 'cargo';
export type CasualtySeverity = 'minor' | 'serious' | 'very_serious';

export interface InsuranceRiskInput {
  asOfYear: number;
  vessel: {
    name: string;
    imo?: string;
    type: VesselClass;
    yearBuilt: number;
    grossTonnage: number;
    classSocietyIacsMember: boolean;
    /** Paris MoU bayrak performans listesi kategorisi. */
    flagPerformance: 'white' | 'grey' | 'black' | 'unknown';
  };
  history: {
    pscInspections36m: number;
    pscDetentions36m: number;
    pscDeficiencies36m: number;
    casualties5y: { kind: CasualtyKind; severity: CasualtySeverity }[];
  };
  operations: {
    tradingArea: 'sheltered' | 'coastal' | 'regional' | 'ocean';
    warRiskAreaExposure: boolean;
    crewStcwCompliancePct: number;
    ismMajorNonConformities12m: number;
  };
  compliance?: {
    sanctionsVerdict?: 'CLEAR' | 'REVIEW' | 'LOCKED';
    darkFleetScore?: number;
    aisSpoofingRiskScore?: number;
    ciiRating?: 'A' | 'B' | 'C' | 'D' | 'E';
  };
}

export interface FactorContribution {
  id: string;
  labelTr: string;
  inputTr: string;
  riskFraction: number;
  maxPoints: number;
  points: number;
}

export interface SubScore {
  score: number;
  factors: FactorContribution[];
}

export type UnderwritingTier =
  | 'Preferred'
  | 'Standard'
  | 'Rated'
  | 'High Risk – Refer'
  | 'Decline'
  | 'Tercihli'
  | 'Standart'
  | 'Yüklemeli'
  | 'Yüksek Risk – Referans'
  | 'Reddet';

export interface InsuranceScoreResult {
  modelVersion: string;
  compositeScore: number;
  tier: UnderwritingTier;
  pandi: SubScore;
  hull: SubScore;
  topDriversTr: string[];
  declined: boolean;
  inputFingerprint: string;
  disclaimerTr: string;
}

/** Faktör → [P&I azami puan, Hull azami puan]. Her sütun tam 1000'e toplanır. */
export const FACTOR_WEIGHTS: Record<string, [number, number]> = {
  age: [80, 180],
  flag: [80, 60],
  class: [60, 120],
  psc_detention: [130, 60],
  psc_deficiency: [70, 40],
  casualty: [180, 220],
  trading_area: [40, 60],
  war_risk: [40, 80],
  crew_stcw: [120, 40],
  ism: [60, 50],
  sanctions: [60, 30],
  dark_fleet: [40, 20],
  ais_spoofing: [20, 20],
  cii: [20, 20],
};

const SEV_W: Record<CasualtySeverity, number> = { minor: 0.15, serious: 0.4, very_serious: 1 };
const PI_KINDS: CasualtyKind[] = ['collision', 'grounding', 'pollution', 'personal_injury', 'cargo'];
const HULL_KINDS: CasualtyKind[] = ['collision', 'grounding', 'fire', 'machinery'];

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

function tierOf(score: number): UnderwritingTier {
  if (score < 200) return pickLocaleText({ tr: 'Tercihli', en: 'Preferred' });
  if (score < 400) return pickLocaleText({ tr: 'Standart', en: 'Standard' });
  if (score < 600) return pickLocaleText({ tr: 'Yüklemeli', en: 'Rated' });
  if (score < 800) return pickLocaleText({ tr: 'Yüksek Risk – Referans', en: 'High Risk – Refer' });
  return pickLocaleText({ tr: 'Reddet', en: 'Decline' });
}

/** FNV-1a 32 bit — denetim izi için girdi parmak izi (kriptografik değildir). */
export function fnv1a(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

export function canonicalJson(v: unknown): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map(canonicalJson).join(',')}]`;
  const o = v as Record<string, unknown>;
  return `{${Object.keys(o).filter((k) => o[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${canonicalJson(o[k])}`).join(',')}}`;
}

export function scoreInsuranceRisk(input: InsuranceRiskInput): InsuranceScoreResult {
  const v = input.vessel;
  const h = input.history;
  const o = input.operations;
  const c = input.compliance ?? {};
  const age = Math.max(0, input.asOfYear - v.yearBuilt);
  const detRate = h.pscInspections36m > 0 ? h.pscDetentions36m / h.pscInspections36m : null;
  const defPer = h.pscInspections36m > 0 ? h.pscDeficiencies36m / h.pscInspections36m : null;
  const casualtyFrac = (kinds: CasualtyKind[]) => clamp01(h.casualties5y.filter((x) => kinds.includes(x.kind)).reduce((s, x) => s + SEV_W[x.severity], 0));

  const fractions: Record<string, { pi: number; hull: number; labelTr: string; inputTr: string }> = {
    age: {
      pi: clamp01((age - 5) / 25),
      hull: clamp01((age - 5) / 25),
      labelTr: pickLocaleText({ tr: 'Gemi yaşı', en: 'Vessel age' }),
      inputTr: pickLocaleText({ tr: `${age} yaş`, en: `${age} yr` }),
    },
    flag: {
      pi: { white: 0, grey: 0.5, black: 1, unknown: 0.6 }[v.flagPerformance],
      hull: { white: 0, grey: 0.5, black: 1, unknown: 0.6 }[v.flagPerformance],
      labelTr: pickLocaleText({ tr: 'Bayrak performansı (Paris MoU)', en: 'Flag performance (Paris MoU)' }),
      inputTr: v.flagPerformance,
    },
    class: {
      pi: v.classSocietyIacsMember ? 0 : 1,
      hull: v.classSocietyIacsMember ? 0 : 1,
      labelTr: pickLocaleText({ tr: 'Klas kuruluşu', en: 'Classification society' }),
      inputTr: v.classSocietyIacsMember
        ? pickLocaleText({ tr: 'IACS üyesi', en: 'IACS member' })
        : pickLocaleText({ tr: 'IACS dışı', en: 'Non-IACS' }),
    },
    psc_detention: {
      pi: detRate === null ? 0.5 : clamp01(detRate / 0.15),
      hull: detRate === null ? 0.5 : clamp01(detRate / 0.15),
      labelTr: pickLocaleText({ tr: 'PSC tutulma oranı (36 ay)', en: 'PSC detention rate (36m)' }),
      inputTr: detRate === null ? pickLocaleText({ tr: 'denetim kaydı yok', en: 'no inspection record' }) : `${(detRate * 100).toFixed(1)} %`,
    },
    psc_deficiency: {
      pi: defPer === null ? 0.5 : clamp01(defPer / 8),
      hull: defPer === null ? 0.5 : clamp01(defPer / 8),
      labelTr: pickLocaleText({ tr: 'Denetim başına eksiklik', en: 'Deficiencies per inspection' }),
      inputTr: defPer === null ? pickLocaleText({ tr: 'denetim kaydı yok', en: 'no inspection record' }) : defPer.toFixed(2),
    },
    casualty: {
      pi: casualtyFrac(PI_KINDS),
      hull: casualtyFrac(HULL_KINDS),
      labelTr: pickLocaleText({ tr: 'Kaza geçmişi (5 yıl)', en: 'Casualty history (5y)' }),
      inputTr: pickLocaleText({ tr: `${h.casualties5y.length} olay`, en: `${h.casualties5y.length} event(s)` }),
    },
    trading_area: {
      pi: { sheltered: 0, coastal: 0.25, regional: 0.5, ocean: 0.75 }[o.tradingArea],
      hull: { sheltered: 0, coastal: 0.25, regional: 0.5, ocean: 0.75 }[o.tradingArea],
      labelTr: pickLocaleText({ tr: 'Seyir bölgesi', en: 'Trading area' }),
      inputTr: o.tradingArea,
    },
    war_risk: {
      pi: o.warRiskAreaExposure ? 1 : 0,
      hull: o.warRiskAreaExposure ? 1 : 0,
      labelTr: pickLocaleText({ tr: 'Savaş riski bölgesi', en: 'War-risk area exposure' }),
      inputTr: o.warRiskAreaExposure ? pickLocaleText({ tr: 'var', en: 'yes' }) : pickLocaleText({ tr: 'yok', en: 'no' }),
    },
    crew_stcw: {
      pi: clamp01((100 - o.crewStcwCompliancePct) / 20),
      hull: clamp01((100 - o.crewStcwCompliancePct) / 20),
      labelTr: pickLocaleText({ tr: 'Mürettebat STCW uyumu', en: 'Crew STCW compliance' }),
      inputTr: `${o.crewStcwCompliancePct} %`,
    },
    ism: {
      pi: clamp01(o.ismMajorNonConformities12m / 3),
      hull: clamp01(o.ismMajorNonConformities12m / 3),
      labelTr: pickLocaleText({ tr: 'ISM majör uygunsuzluk (12 ay)', en: 'ISM major non-conformities (12m)' }),
      inputTr: String(o.ismMajorNonConformities12m),
    },
    sanctions: {
      pi: c.sanctionsVerdict === 'REVIEW' ? 1 : c.sanctionsVerdict === 'LOCKED' ? 1 : 0,
      hull: c.sanctionsVerdict === 'REVIEW' || c.sanctionsVerdict === 'LOCKED' ? 1 : 0,
      labelTr: pickLocaleText({ tr: 'Yaptırım taraması', en: 'Sanctions screening' }),
      inputTr: c.sanctionsVerdict ?? pickLocaleText({ tr: 'taranmadı', en: 'not screened' }),
    },
    dark_fleet: {
      pi: clamp01((c.darkFleetScore ?? 0) / 100),
      hull: clamp01((c.darkFleetScore ?? 0) / 100),
      labelTr: pickLocaleText({ tr: 'Gölge filo skoru', en: 'Dark-fleet score' }),
      inputTr: String(c.darkFleetScore ?? 0),
    },
    ais_spoofing: {
      pi: clamp01((c.aisSpoofingRiskScore ?? 0) / 100),
      hull: clamp01((c.aisSpoofingRiskScore ?? 0) / 100),
      labelTr: pickLocaleText({ tr: 'AIS spoofing skoru', en: 'AIS spoofing score' }),
      inputTr: String(c.aisSpoofingRiskScore ?? 0),
    },
    cii: {
      pi: { A: 0, B: 0.1, C: 0.3, D: 0.6, E: 1 }[c.ciiRating ?? 'C'],
      hull: { A: 0, B: 0.1, C: 0.3, D: 0.6, E: 1 }[c.ciiRating ?? 'C'],
      labelTr: pickLocaleText({ tr: 'CII derecesi', en: 'CII rating' }),
      inputTr: c.ciiRating ?? pickLocaleText({ tr: 'bilinmiyor (C varsayıldı)', en: 'unknown (assumed C)' }),
    },
  };

  const build = (col: 0 | 1): SubScore => {
    const factors: FactorContribution[] = Object.entries(FACTOR_WEIGHTS).map(([id, w]) => {
      const f = fractions[id];
      const frac = col === 0 ? f.pi : f.hull;
      return { id, labelTr: f.labelTr, inputTr: f.inputTr, riskFraction: Math.round(frac * 1000) / 1000, maxPoints: w[col], points: Math.round(frac * w[col] * 10) / 10 };
    });
    factors.sort((a, b) => b.points - a.points || a.id.localeCompare(b.id));
    return { score: Math.min(1000, Math.round(factors.reduce((s, f) => s + f.points, 0))), factors };
  };

  const pandi = build(0);
  const hull = build(1);
  const declined = c.sanctionsVerdict === 'LOCKED';
  const composite = declined ? 1000 : Math.round(0.5 * pandi.score + 0.5 * hull.score);
  const drivers = [...pandi.factors, ...hull.factors]
    .filter((f) => f.points > 0)
    .reduce<FactorContribution[]>((acc, f) => {
      const e = acc.find((x) => x.id === f.id);
      if (e) e.points += f.points;
      else acc.push({ ...f });
      return acc;
    }, [])
    .sort((a, b) => b.points - a.points)
    .slice(0, 3)
    .map((f) =>
      pickLocaleText({
        tr: `${f.labelTr}: ${f.inputTr} (+${Math.round(f.points / 2)} bileşik puan)`,
        en: `${f.labelTr}: ${f.inputTr} (+${Math.round(f.points / 2)} composite pts)`,
      })
    );
  if (declined) {
    drivers.unshift(
      pickLocaleText({
        tr: 'Yaptırım kilidi (LOCKED) — teminat verilemez.',
        en: 'Sanctions lock (LOCKED) — uninsurable.',
      })
    );
  }

  return {
    modelVersion: INSURANCE_MODEL_VERSION,
    compositeScore: composite,
    tier: tierOf(composite),
    pandi,
    hull,
    topDriversTr: drivers,
    declined,
    inputFingerprint: fnv1a(canonicalJson(input)),
    disclaimerTr: pickLocaleText({
      tr: "Gösterge niteliğinde underwriting ön-eleme skoru; Lloyd's onaylı/sertifikalı değildir, prim teklifi değildir.",
      en: "Indicative underwriting pre-screening score; not endorsed or certified by Lloyd's and not a premium quotation.",
    }),
  };
}

// ───────────────────────── REST (POST /api/insurance/score) ─────────────────────────

export function validateInsuranceInput(body: unknown): { ok: true; value: InsuranceRiskInput } | { ok: false; errors: string[] } {
  const e: string[] = [];
  const b = body as any;
  if (!b || typeof b !== 'object') {
    return {
      ok: false,
      errors: [pickLocaleText({ tr: 'Gövde JSON nesnesi olmalı', en: 'Body must be a JSON object' })],
    };
  }
  const num = (path: string, v: any, lo = -Infinity, hi = Infinity) => {
    if (typeof v !== 'number' || !Number.isFinite(v) || v < lo || v > hi) {
      e.push(pickLocaleText({ tr: `${path} ${lo}..${hi} aralığında sayı olmalı`, en: `${path} must be a number in range ${lo}..${hi}` }));
    }
  };
  const oneOf = (path: string, v: any, opts: readonly string[]) => {
    if (!opts.includes(v)) {
      e.push(pickLocaleText({ tr: `${path} şunlardan biri olmalı: ${opts.join(', ')}`, en: `${path} must be one of: ${opts.join(', ')}` }));
    }
  };
  num('asOfYear', b.asOfYear, 1950, 2100);
  if (!b.vessel || typeof b.vessel !== 'object') e.push(pickLocaleText({ tr: 'vessel gerekli', en: 'vessel is required' }));
  else {
    if (typeof b.vessel.name !== 'string' || !b.vessel.name.trim()) e.push(pickLocaleText({ tr: 'vessel.name gerekli', en: 'vessel.name is required' }));
    oneOf('vessel.type', b.vessel.type, ['passenger', 'ro_pax', 'hsc', 'tanker', 'bulk', 'container', 'general', 'other']);
    num('vessel.yearBuilt', b.vessel.yearBuilt, 1900, 2100);
    num('vessel.grossTonnage', b.vessel.grossTonnage, 1);
    if (typeof b.vessel.classSocietyIacsMember !== 'boolean') {
      e.push(pickLocaleText({ tr: 'vessel.classSocietyIacsMember boolean olmalı', en: 'vessel.classSocietyIacsMember must be a boolean' }));
    }
    oneOf('vessel.flagPerformance', b.vessel.flagPerformance, ['white', 'grey', 'black', 'unknown']);
  }
  if (!b.history || typeof b.history !== 'object') e.push(pickLocaleText({ tr: 'history gerekli', en: 'history is required' }));
  else {
    num('history.pscInspections36m', b.history.pscInspections36m, 0);
    num('history.pscDetentions36m', b.history.pscDetentions36m, 0);
    num('history.pscDeficiencies36m', b.history.pscDeficiencies36m, 0);
    if (!Array.isArray(b.history.casualties5y)) e.push(pickLocaleText({ tr: 'history.casualties5y dizi olmalı', en: 'history.casualties5y must be an array' }));
    else
      b.history.casualties5y.forEach((x: any, i: number) => {
        oneOf(`history.casualties5y[${i}].kind`, x?.kind, ['collision', 'grounding', 'fire', 'machinery', 'pollution', 'personal_injury', 'cargo']);
        oneOf(`history.casualties5y[${i}].severity`, x?.severity, ['minor', 'serious', 'very_serious']);
      });
    if (typeof b.history.pscDetentions36m === 'number' && typeof b.history.pscInspections36m === 'number' && b.history.pscDetentions36m > b.history.pscInspections36m) {
      e.push(pickLocaleText({ tr: 'history.pscDetentions36m denetim sayısını aşamaz', en: 'history.pscDetentions36m cannot exceed inspection count' }));
    }
  }
  if (!b.operations || typeof b.operations !== 'object') e.push(pickLocaleText({ tr: 'operations gerekli', en: 'operations is required' }));
  else {
    oneOf('operations.tradingArea', b.operations.tradingArea, ['sheltered', 'coastal', 'regional', 'ocean']);
    if (typeof b.operations.warRiskAreaExposure !== 'boolean') {
      e.push(pickLocaleText({ tr: 'operations.warRiskAreaExposure boolean olmalı', en: 'operations.warRiskAreaExposure must be a boolean' }));
    }
    num('operations.crewStcwCompliancePct', b.operations.crewStcwCompliancePct, 0, 100);
    num('operations.ismMajorNonConformities12m', b.operations.ismMajorNonConformities12m, 0);
  }
  if (b.compliance !== undefined) {
    const c = b.compliance;
    if (c.sanctionsVerdict !== undefined) oneOf('compliance.sanctionsVerdict', c.sanctionsVerdict, ['CLEAR', 'REVIEW', 'LOCKED']);
    if (c.darkFleetScore !== undefined) num('compliance.darkFleetScore', c.darkFleetScore, 0, 100);
    if (c.aisSpoofingRiskScore !== undefined) num('compliance.aisSpoofingRiskScore', c.aisSpoofingRiskScore, 0, 100);
    if (c.ciiRating !== undefined) oneOf('compliance.ciiRating', c.ciiRating, ['A', 'B', 'C', 'D', 'E']);
  }
  return e.length ? { ok: false, errors: e } : { ok: true, value: b as InsuranceRiskInput };
}

/** Çerçeveden bağımsız HTTP işleyici — vite köprüsü ve testler aynı yolu kullanır. */
export function handleInsuranceScoreRequest(method: string, rawBody: string): { status: number; body: Record<string, unknown> } {
  if (method !== 'POST') {
    return { status: 405, body: { ok: false, error: pickLocaleText({ tr: 'Yalnız POST desteklenir', en: 'Only POST is supported' }) } };
  }
  if (rawBody.length > 64 * 1024) {
    return { status: 413, body: { ok: false, error: pickLocaleText({ tr: 'Gövde 64 KB sınırını aşıyor', en: 'Body exceeds 64 KB limit' }) } };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawBody);
  } catch {
    return { status: 400, body: { ok: false, error: pickLocaleText({ tr: 'Geçersiz JSON', en: 'Invalid JSON' }) } };
  }
  const v = validateInsuranceInput(parsed);
  if (!v.ok) return { status: 400, body: { ok: false, errors: v.errors } };
  return { status: 200, body: { ok: true, result: scoreInsuranceRisk(v.value) } };
}
