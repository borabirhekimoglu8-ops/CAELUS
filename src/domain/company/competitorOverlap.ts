/**
 * Prompt 26.4 (22.2, 22.K2) — Competitor Overlap Score
 *
 * Pure deterministic scoring over port calls already joined strictly by IMO/MMSI
 * between `ais_port_calls` and registered `ships`. Never infers company ownership
 * from ship name, office location, city, or home port.
 */
import type {
  CompetitorOverlapItem,
  CompetitorOverlapReply,
  ShipTypeGroup,
} from '../../contracts/companyApi';

export type CompetitorOverlapLocale = 'tr' | 'en' | 'el' | 'fr';

export const COMPETITOR_OVERLAP_TARGET_DAYS = 90 as const;
const MS_PER_DAY = 86_400_000;

export interface MatchedPortCallRow {
  companyId: string;
  legalName: string;
  shortCode: string | null;
  unlocode: string;
  arrivedUtc: string;
  companyShipType: string | null;
  aisShipType: number | null;
}

const TYPE_GROUP_LABELS: Record<CompetitorOverlapLocale, Record<ShipTypeGroup, string>> = {
  tr: {
    roro: 'Ro-Ro',
    hsc: 'Hızlı Feribot',
    container: 'Konteyner',
    bulk: 'Dökme Yük',
    general_cargo: 'Genel Kargo',
    tanker: 'Tanker',
    service: 'Hizmet',
    other: 'Diğer',
  },
  en: {
    roro: 'Ro-Ro',
    hsc: 'High-Speed Craft',
    container: 'Container',
    bulk: 'Bulk Carrier',
    general_cargo: 'General Cargo',
    tanker: 'Tanker',
    service: 'Service',
    other: 'Other',
  },
  el: {
    roro: 'Ro-Ro',
    hsc: 'Ταχύπλοο',
    container: 'Εμπορευματοκιβώτια',
    bulk: 'Χύδην φορτίο',
    general_cargo: 'Γενικό φορτίο',
    tanker: 'Δεξαμενόπλοιο',
    service: 'Υποστήριξη',
    other: 'Άλλο',
  },
  fr: {
    roro: 'Ro-Ro',
    hsc: 'Navire rapide',
    container: 'Porte-conteneurs',
    bulk: 'Vraquier',
    general_cargo: 'Cargo général',
    tanker: 'Pétrolier / Chimiquier',
    service: 'Service',
    other: 'Autre',
  },
};

export function pickOverlapLocale(raw?: string | null): CompetitorOverlapLocale {
  const code = (raw ?? 'tr').trim().slice(0, 2).toLowerCase();
  return code === 'en' || code === 'el' || code === 'fr' ? code : 'tr';
}

export function normalizeShipTypeGroup(
  companyShipType?: string | null,
  aisShipType?: number | null
): ShipTypeGroup {
  const text = (companyShipType ?? '').trim().toLowerCase();
  if (text.length > 0) {
    if (
      text.includes('hsc') ||
      text.includes('high speed') ||
      text.includes('high-speed') ||
      text.includes('catamaran') ||
      text.includes('katamaran') ||
      text.includes('deniz otobüsü') ||
      text.includes('hızlı') ||
      text.includes('hydrofoil')
    ) {
      return 'hsc';
    }
    if (
      text.includes('ro-ro') ||
      text.includes('roro') ||
      text.includes('ro-pax') ||
      text.includes('ropax') ||
      text.includes('ferry') ||
      text.includes('feribot') ||
      text.includes('car carrier') ||
      text.includes('vehicle carrier') ||
      text.includes('arabalı') ||
      text.includes('passenger')
    ) {
      return 'roro';
    }
    if (
      text.includes('container') ||
      text.includes('konteyner') ||
      text.includes('boxship') ||
      text.includes('feeder')
    ) {
      return 'container';
    }
    if (
      text.includes('bulk') ||
      text.includes('dökme') ||
      text.includes('ore carrier') ||
      text.includes('cement')
    ) {
      return 'bulk';
    }
    if (
      text.includes('tanker') ||
      text.includes('chemical') ||
      text.includes('lng') ||
      text.includes('lpg') ||
      text.includes('crude') ||
      text.includes('oil') ||
      text.includes('bitumen') ||
      text.includes('gas carrier')
    ) {
      return 'tanker';
    }
    if (
      text.includes('tug') ||
      text.includes('pilot') ||
      text.includes('dredger') ||
      text.includes('supply') ||
      text.includes('offshore') ||
      text.includes('service') ||
      text.includes('römorkör') ||
      text.includes('kılavuz') ||
      text.includes('workboat')
    ) {
      return 'service';
    }
    if (
      text.includes('general cargo') ||
      text.includes('coaster') ||
      text.includes('multipurpose') ||
      text.includes('multi-purpose') ||
      text.includes('kuru yük') ||
      text.includes('genel kargo') ||
      text.includes('heavy lift') ||
      text.includes('reefer') ||
      text.includes('cargo')
    ) {
      return 'general_cargo';
    }
  }

  if (typeof aisShipType === 'number' && Number.isFinite(aisShipType)) {
    const code = Math.trunc(aisShipType);
    if (code >= 40 && code <= 49) return 'hsc';
    if (code >= 50 && code <= 59) return 'service';
    if (code >= 60 && code <= 69) return 'roro';
    if (code >= 70 && code <= 79) return 'general_cargo';
    if (code >= 80 && code <= 89) return 'tanker';
  }
  return 'other';
}

/** ISO-8601 week key (`YYYY-Www`) in UTC (Monday-based). */
export function isoWeekKeyUtc(isoUtc: string): string | null {
  const ms = Date.parse(isoUtc);
  if (!Number.isFinite(ms)) return null;
  const src = new Date(ms);
  const d = new Date(Date.UTC(src.getUTCFullYear(), src.getUTCMonth(), src.getUTCDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((d.getTime() - yearStart.getTime()) / MS_PER_DAY + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

function utcStartOfDayMs(ms: number): number {
  const d = new Date(ms);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}

/**
 * Computes the actual recorded window in days (0..90) and whether the score is still early
 * (fewer than 90 days of AIS port-call history recorded).
 */
export function computeRecordingWindow(
  earliestRecordedUtc: string | null,
  nowMs: number
): { windowDays: number; early: boolean } {
  if (!earliestRecordedUtc) {
    return { windowDays: 0, early: true };
  }
  const firstMs = Date.parse(earliestRecordedUtc);
  if (!Number.isFinite(firstMs)) {
    return { windowDays: 0, early: true };
  }
  const calendarDiff = Math.floor((utcStartOfDayMs(nowMs) - utcStartOfDayMs(firstMs)) / MS_PER_DAY);
  if (calendarDiff < COMPETITOR_OVERLAP_TARGET_DAYS) {
    return { windowDays: Math.max(1, calendarDiff), early: true };
  }
  return { windowDays: COMPETITOR_OVERLAP_TARGET_DAYS, early: false };
}

function formatOverlapReason(
  locale: CompetitorOverlapLocale,
  sharedPorts: number,
  typeGroups: readonly ShipTypeGroup[],
  daysShown: number,
  sharedWeeks: number
): string {
  const labels = TYPE_GROUP_LABELS[locale];
  const typeText = typeGroups.map((t) => labels[t]).join(', ');
  switch (locale) {
    case 'tr':
      return `Aynı ${sharedPorts} limanda, ${typeText}, son ${daysShown} günde ${sharedWeeks} ortak hafta`;
    case 'en':
      return `At the same ${sharedPorts} ${sharedPorts === 1 ? 'port' : 'ports'}, ${typeText}, ${sharedWeeks} shared ${sharedWeeks === 1 ? 'week' : 'weeks'} in the last ${daysShown} days`;
    case 'el':
      return `Στα ίδια ${sharedPorts} λιμάνια, ${typeText}, ${sharedWeeks} κοινές εβδομάδες τις τελευταίες ${daysShown} ημέρες`;
    case 'fr':
      return `Dans les ${sharedPorts} mêmes ports, ${typeText}, ${sharedWeeks} semaines communes sur les ${daysShown} derniers jours`;
  }
}

export function computeCompetitorOverlap(input: {
  companyId: string;
  locale: CompetitorOverlapLocale;
  nowMs: number;
  earliestRecordedUtc: string | null;
  matchedCalls: ReadonlyArray<MatchedPortCallRow>;
}): CompetitorOverlapReply {
  const { windowDays, early } = computeRecordingWindow(input.earliestRecordedUtc, input.nowMs);
  const cutoffMs = input.nowMs - COMPETITOR_OVERLAP_TARGET_DAYS * MS_PER_DAY;

  const ownCallKeys: string[] = [];
  const ownKeySet = new Set<string>();
  const otherCompanies = new Map<
    string,
    { legalName: string; shortCode: string | null; keys: Set<string> }
  >();

  for (const row of input.matchedCalls) {
    const arrivedMs = Date.parse(row.arrivedUtc);
    if (!Number.isFinite(arrivedMs) || arrivedMs < cutoffMs || arrivedMs > input.nowMs) continue;
    const unlocode = row.unlocode.trim().toUpperCase();
    if (!unlocode) continue;
    const weekKey = isoWeekKeyUtc(row.arrivedUtc);
    if (!weekKey) continue;
    const typeGroup = normalizeShipTypeGroup(row.companyShipType, row.aisShipType);
    const cellWeekKey = `${unlocode}|${typeGroup}|${weekKey}`;

    if (row.companyId === input.companyId) {
      ownCallKeys.push(cellWeekKey);
      ownKeySet.add(cellWeekKey);
    } else {
      let entry = otherCompanies.get(row.companyId);
      if (!entry) {
        entry = { legalName: row.legalName, shortCode: row.shortCode, keys: new Set<string>() };
        otherCompanies.set(row.companyId, entry);
      }
      entry.keys.add(cellWeekKey);
    }
  }

  const totalCompanyCalls = ownCallKeys.length;
  if (totalCompanyCalls === 0) {
    return {
      ok: true,
      companyId: input.companyId,
      windowDays,
      targetWindowDays: COMPETITOR_OVERLAP_TARGET_DAYS,
      early,
      totalCompanyCalls: 0,
      competitors: [],
    };
  }

  const daysShown = early ? Math.max(1, windowDays) : COMPETITOR_OVERLAP_TARGET_DAYS;
  const competitors: CompetitorOverlapItem[] = [];

  for (const [otherCompanyId, other] of otherCompanies.entries()) {
    const sharedPorts = new Set<string>();
    const sharedCells = new Set<string>();
    const sharedTypes = new Set<ShipTypeGroup>();
    let sharedWeeks = 0;

    for (const key of ownKeySet) {
      if (!other.keys.has(key)) continue;
      sharedWeeks += 1;
      const [unlocode, typeGroup] = key.split('|') as [string, ShipTypeGroup, string];
      sharedPorts.add(unlocode);
      sharedCells.add(`${unlocode}|${typeGroup}`);
      sharedTypes.add(typeGroup);
    }

    // 22.K2: a company with zero shared (port x ship-type x week) cells is never listed.
    if (sharedWeeks === 0 || sharedCells.size === 0 || sharedPorts.size === 0) continue;

    let matchedCompanyCalls = 0;
    for (const ownKey of ownCallKeys) {
      if (other.keys.has(ownKey)) matchedCompanyCalls += 1;
    }

    const overlapPct = Math.round((matchedCompanyCalls / totalCompanyCalls) * 1000) / 10;
    const typeGroups = [...sharedTypes];
    competitors.push({
      companyId: otherCompanyId,
      legalName: other.legalName,
      shortCode: other.shortCode,
      overlapPct,
      matchedCompanyCalls,
      sharedCells: sharedCells.size,
      sharedPorts: sharedPorts.size,
      sharedWeeks,
      typeGroups,
      reason: formatOverlapReason(input.locale, sharedPorts.size, typeGroups, daysShown, sharedWeeks),
    });
  }

  competitors.sort(
    (a, b) =>
      b.overlapPct - a.overlapPct ||
      b.sharedWeeks - a.sharedWeeks ||
      a.legalName.localeCompare(b.legalName)
  );

  return {
    ok: true,
    companyId: input.companyId,
    windowDays,
    targetWindowDays: COMPETITOR_OVERLAP_TARGET_DAYS,
    early,
    totalCompanyCalls,
    competitors,
  };
}
