/**
 * CAELUS Agent Attention Scope (`functions/api/v1/agents/_attention.ts`).
 *
 * Continuous background scanning is strictly restricted to what matters:
 *  1. Ports, routes, countries and vessels belonging to signed-in companies in D1 (`companies`, `ships`).
 *  2. The 50 busiest global ports & strategic straits (42 global/regional ports + 8 global straits).
 * Everything else in the world (11,938+ UN/LOCODE ports, arbitrary IMO numbers) is fetched strictly on demand.
 */
import type { D1DatabaseLike } from '../../_shared';

export interface AttentionPort {
  unlocode: string;
  name: string;
  country: string;
  lat: number;
  lon: number;
  priority: 'company' | 'top50';
}

export interface AttentionStrait {
  id: string;
  name: string;
  bbox: [number, number, number, number]; // [minLat, minLon, maxLat, maxLon]
  lat: number;
  lon: number;
}

export interface AttentionVessel {
  imo: string;
  mmsi: string | null;
  name: string;
  company_id: string;
  flag_iso2: string | null;
  ship_type: string | null;
  loa_m: number | null;
  beam_m: number | null;
  draft_m: number | null;
}

export interface AttentionRouteLeg {
  id: string;
  name: string;
  fromUnlocode: string;
  toUnlocode: string;
  lat: number;
  lon: number;
  priority: 'company' | 'top50';
}

export interface AttentionScope {
  ports: AttentionPort[];
  straits: AttentionStrait[];
  routes: AttentionRouteLeg[];
  vessels: AttentionVessel[];
  countries: string[];
  /** The part of `countries` that comes from signed-in companies and their ships. */
  companyCountries: string[];
}

/** 8 busiest strategic global straits & canals. */
export const TOP_8_STRAITS: readonly AttentionStrait[] = [
  { id: 'istanbul', name: 'İstanbul Boğazı (Bosporus)', bbox: [40.85, 28.7, 41.5, 29.5], lat: 41.12, lon: 29.07 },
  { id: 'canakkale', name: 'Çanakkale Boğazı (Dardanelles)', bbox: [39.9, 26.0, 40.5, 26.85], lat: 40.15, lon: 26.4 },
  { id: 'suez', name: 'Suez Canal', bbox: [29.8, 32.15, 31.35, 32.7], lat: 30.58, lon: 32.34 },
  { id: 'gibraltar', name: 'Strait of Gibraltar', bbox: [35.75, -5.95, 36.25, -5.15], lat: 35.97, lon: -5.55 },
  { id: 'hormuz', name: 'Strait of Hormuz', bbox: [25.8, 55.8, 26.9, 57.0], lat: 26.56, lon: 56.25 },
  { id: 'bab_el_mandeb', name: 'Bab el-Mandeb', bbox: [12.3, 43.1, 13.0, 43.7], lat: 12.6, lon: 43.4 },
  { id: 'malacca', name: 'Strait of Malacca', bbox: [1.0, 102.8, 3.2, 104.3], lat: 1.45, lon: 103.5 },
  { id: 'panama', name: 'Panama Canal', bbox: [8.75, -80.1, 9.5, -79.4], lat: 9.1, lon: -79.72 },
];

/**
 * 42 ports scanned in turn (42 + 8 straits = 50). A hand-kept selection, reviewed 2026-12-23: major
 * container and energy ports on every continent, with at least the busiest container port of each
 * country in the first 32 places of the 2024 world ranking
 * (https://en.wikipedia.org/wiki/List_of_busiest_container_ports).
 */
export const TOP_42_PORTS: readonly AttentionPort[] = [
  { unlocode: 'GRPIR', name: 'Piraeus', country: 'GR', lat: 37.9422, lon: 23.6418, priority: 'top50' },
  { unlocode: 'TRIST', name: 'Istanbul', country: 'TR', lat: 41.0082, lon: 28.9784, priority: 'top50' },
  { unlocode: 'TRMER', name: 'Mersin', country: 'TR', lat: 36.8, lon: 34.6333, priority: 'top50' },
  { unlocode: 'NLRTM', name: 'Rotterdam', country: 'NL', lat: 51.9525, lon: 4.1325, priority: 'top50' },
  { unlocode: 'BEANR', name: 'Antwerp', country: 'BE', lat: 51.26, lon: 4.4, priority: 'top50' },
  { unlocode: 'DEHAM', name: 'Hamburg', country: 'DE', lat: 53.5395, lon: 9.9325, priority: 'top50' },
  { unlocode: 'SGSIN', name: 'Singapore', country: 'SG', lat: 1.2644, lon: 103.8222, priority: 'top50' },
  { unlocode: 'CNSHA', name: 'Shanghai', country: 'CN', lat: 30.6265, lon: 122.0645, priority: 'top50' },
  { unlocode: 'CNNGB', name: 'Ningbo-Zhoushan', country: 'CN', lat: 29.8683, lon: 121.844, priority: 'top50' },
  { unlocode: 'CNSZX', name: 'Shenzhen', country: 'CN', lat: 22.5, lon: 113.88, priority: 'top50' },
  { unlocode: 'CNTAO', name: 'Qingdao', country: 'CN', lat: 36.07, lon: 120.32, priority: 'top50' },
  { unlocode: 'KRPUS', name: 'Busan', country: 'KR', lat: 35.0785, lon: 128.8295, priority: 'top50' },
  { unlocode: 'HKHKG', name: 'Hong Kong', country: 'HK', lat: 22.33, lon: 114.12, priority: 'top50' },
  { unlocode: 'AEJEA', name: 'Jebel Ali', country: 'AE', lat: 25.0112, lon: 55.0615, priority: 'top50' },
  { unlocode: 'MYPKG', name: 'Port Klang', country: 'MY', lat: 3.0, lon: 101.38, priority: 'top50' },
  { unlocode: 'MYTPP', name: 'Tanjung Pelepas', country: 'MY', lat: 1.366, lon: 103.55, priority: 'top50' },
  { unlocode: 'USLAX', name: 'Los Angeles', country: 'US', lat: 33.7288, lon: -118.262, priority: 'top50' },
  { unlocode: 'USNYC', name: 'New York / New Jersey', country: 'US', lat: 40.6685, lon: -74.0455, priority: 'top50' },
  { unlocode: 'USHOU', name: 'Houston', country: 'US', lat: 29.73, lon: -95.02, priority: 'top50' },
  { unlocode: 'ESVLC', name: 'Valencia', country: 'ES', lat: 39.445, lon: -0.32, priority: 'top50' },
  { unlocode: 'ESALG', name: 'Algeciras', country: 'ES', lat: 36.13, lon: -5.44, priority: 'top50' },
  { unlocode: 'MAPTM', name: 'Tanger Med', country: 'MA', lat: 35.8895, lon: -5.5025, priority: 'top50' },
  { unlocode: 'EGPSD', name: 'Port Said', country: 'EG', lat: 31.2655, lon: 32.3125, priority: 'top50' },
  { unlocode: 'ITGOA', name: 'Genoa', country: 'IT', lat: 44.405, lon: 8.92, priority: 'top50' },
  { unlocode: 'FRMRS', name: 'Marseille', country: 'FR', lat: 43.31, lon: 5.36, priority: 'top50' },
  { unlocode: 'FRLEH', name: 'Le Havre', country: 'FR', lat: 49.485, lon: 0.12, priority: 'top50' },
  { unlocode: 'GBFXT', name: 'Felixstowe', country: 'GB', lat: 51.955, lon: 1.31, priority: 'top50' },
  { unlocode: 'GBLON', name: 'London Gateway', country: 'GB', lat: 51.5, lon: 0.05, priority: 'top50' },
  { unlocode: 'JPYOK', name: 'Yokohama', country: 'JP', lat: 35.4437, lon: 139.668, priority: 'top50' },
  { unlocode: 'FIHEL', name: 'Helsinki', country: 'FI', lat: 60.155, lon: 24.95, priority: 'top50' },
  { unlocode: 'NOOSL', name: 'Oslo', country: 'NO', lat: 59.905, lon: 10.74, priority: 'top50' },
  { unlocode: 'PAONX', name: 'Colon', country: 'PA', lat: 9.3555, lon: -79.9085, priority: 'top50' },
  { unlocode: 'BRSSZ', name: 'Santos', country: 'BR', lat: -23.9685, lon: -46.3055, priority: 'top50' },
  { unlocode: 'AUSYD', name: 'Sydney', country: 'AU', lat: -33.9725, lon: 151.2155, priority: 'top50' },
  { unlocode: 'ZACPT', name: 'Cape Town', country: 'ZA', lat: -33.9055, lon: 18.4365, priority: 'top50' },
  { unlocode: 'LKCMB', name: 'Colombo', country: 'LK', lat: 6.95, lon: 79.84, priority: 'top50' },
  { unlocode: 'INMUN', name: 'Mundra', country: 'IN', lat: 22.74, lon: 69.7, priority: 'top50' },
  { unlocode: 'IDJKT', name: 'Jakarta (Tanjung Priok)', country: 'ID', lat: -6.1, lon: 106.88, priority: 'top50' },
  { unlocode: 'SAJED', name: 'Jeddah', country: 'SA', lat: 21.4667, lon: 39.1667, priority: 'top50' },
  { unlocode: 'VNSGN', name: 'Ho Chi Minh City', country: 'VN', lat: 10.7667, lon: 106.6667, priority: 'top50' },
  { unlocode: 'TWKHH', name: 'Kaohsiung', country: 'TW', lat: 22.6, lon: 120.28, priority: 'top50' },
  { unlocode: 'THLCH', name: 'Laem Chabang', country: 'TH', lat: 13.0833, lon: 100.8833, priority: 'top50' },
];

/** Known by name and position but not scanned unless a company is based there or someone asks. */
const OTHER_KNOWN_PORTS: readonly AttentionPort[] = [
  { unlocode: 'TRCES', name: 'Cesme', country: 'TR', lat: 38.3228, lon: 26.3014, priority: 'top50' },
  { unlocode: 'TRSEF', name: 'Sigacik / Teos', country: 'TR', lat: 38.1956, lon: 26.7842, priority: 'top50' },
  { unlocode: 'GRJKH', name: 'Chios', country: 'GR', lat: 38.3725, lon: 26.1394, priority: 'top50' },
  { unlocode: 'GRSMI', name: 'Samos / Vathy', country: 'GR', lat: 37.7548, lon: 26.9765, priority: 'top50' },
  { unlocode: 'GRSKG', name: 'Thessaloniki', country: 'GR', lat: 40.635, lon: 22.93, priority: 'top50' },
  { unlocode: 'TRIZM', name: 'Izmir', country: 'TR', lat: 38.4388, lon: 27.1456, priority: 'top50' },
  { unlocode: 'TRCAN', name: 'Canakkale', country: 'TR', lat: 40.1467, lon: 26.4022, priority: 'top50' },
];

export const TOP_50_TOTAL_TARGETS = TOP_42_PORTS.length + TOP_8_STRAITS.length; // 50

/** High-traffic tracked maritime corridor route legs (sea midpoints for hourly sea-weather monitoring). */
export const TOP_TRACKED_ROUTE_LEGS: readonly AttentionRouteLeg[] = [
  { id: 'GRPIR-TRIST:leg1', name: 'Piraeus – Istanbul Aegean Leg', fromUnlocode: 'GRPIR', toUnlocode: 'TRIST', lat: 39.25, lon: 25.65, priority: 'top50' },
  { id: 'NLRTM-GBFXT:leg1', name: 'Rotterdam – Felixstowe North Sea Leg', fromUnlocode: 'NLRTM', toUnlocode: 'GBFXT', lat: 51.96, lon: 2.72, priority: 'top50' },
  { id: 'ESALG-MAPTM:leg1', name: 'Algeciras – Tanger Med Gibraltar Leg', fromUnlocode: 'ESALG', toUnlocode: 'MAPTM', lat: 35.99, lon: -5.48, priority: 'top50' },
  { id: 'SGSIN-MYPKG:leg1', name: 'Singapore – Port Klang Malacca Leg', fromUnlocode: 'SGSIN', toUnlocode: 'MYPKG', lat: 2.13, lon: 102.6, priority: 'top50' },
  { id: 'EGPSD-SAJED:leg1', name: 'Port Said – Jeddah Red Sea Leg', fromUnlocode: 'EGPSD', toUnlocode: 'SAJED', lat: 25.5, lon: 35.6, priority: 'top50' },
  { id: 'USHOU-PAONX:leg1', name: 'Houston – Colon Yucatan Channel Leg', fromUnlocode: 'USHOU', toUnlocode: 'PAONX', lat: 21.6, lon: -85.6, priority: 'top50' },
];

const OTHER_KNOWN_LEGS: readonly AttentionRouteLeg[] = [
  { id: 'TRCES-GRJKH:leg1', name: 'Cesme – Chios Strait Leg', fromUnlocode: 'TRCES', toUnlocode: 'GRJKH', lat: 38.352, lon: 26.215, priority: 'top50' },
  { id: 'GRPIR-TRIZM:leg1', name: 'Piraeus – Izmir Central Aegean Leg', fromUnlocode: 'GRPIR', toUnlocode: 'TRIZM', lat: 38.18, lon: 25.4, priority: 'top50' },
];
const KNOWN_LEGS = [...TOP_TRACKED_ROUTE_LEGS, ...OTHER_KNOWN_LEGS];

const PORT_BY_CODE = new Map<string, AttentionPort>([...TOP_42_PORTS, ...OTHER_KNOWN_PORTS].map((p) => [p.unlocode, p]));

export function findTopAttentionPort(unlocode: string): AttentionPort | null {
  return PORT_BY_CODE.get(unlocode.trim().toUpperCase()) ?? null;
}

export function findTopAttentionStrait(straitId: string): AttentionStrait | null {
  const norm = straitId.trim().toLowerCase();
  return TOP_8_STRAITS.find((s) => s.id === norm) ?? null;
}

export function findTrackedRouteLeg(idOrPair: string): AttentionRouteLeg | null {
  const norm = idOrPair.trim().toUpperCase();
  const direct = KNOWN_LEGS.find((r) => r.id.toUpperCase() === norm);
  if (direct) return direct;
  const pair = norm.split(':')[0];
  const parts = pair.split('-').map((s) => s.trim()).filter(Boolean);
  if (parts.length === 2) {
    const [a, b] = parts;
    const match = KNOWN_LEGS.find(
      (r) =>
        (r.fromUnlocode === a && r.toUnlocode === b) ||
        (r.fromUnlocode === b && r.toUnlocode === a)
    );
    if (match) return match;
  }
  return null;
}

/**
 * Loads active company ports, ships, and jurisdictions from D1 (if initialized) and merges them
 * ahead of the Top-50 global maritime attention list.
 */
export async function loadAttentionScope(db: D1DatabaseLike | undefined): Promise<AttentionScope> {
  const portMap = new Map<string, AttentionPort>();
  const countrySet = new Set<string>();
  const vessels: AttentionVessel[] = [];

  if (db) {
    try {
      const compRes = await db
        .prepare('SELECT home_port_unlocode, country_iso2 FROM companies LIMIT 50')
        .all<{ home_port_unlocode: string | null; country_iso2: string | null }>();
      for (const c of compRes.results ?? []) {
        if (c.country_iso2 && /^[A-Z]{2}$/i.test(c.country_iso2)) {
          countrySet.add(c.country_iso2.toUpperCase());
        }
        const code = (c.home_port_unlocode || '').trim().toUpperCase();
        if (code && /^[A-Z]{2}[A-Z0-9]{3}$/.test(code)) {
          const known = PORT_BY_CODE.get(code);
          if (known) {
            portMap.set(code, { ...known, priority: 'company' });
          }
        }
      }
    } catch {
      // `companies` table may not exist yet on a fresh Sea-Memory-only DB.
    }

    try {
      const shipRes = await db
        .prepare(
          'SELECT company_id, imo, mmsi, name, flag_iso2, ship_type, loa_m, beam_m, draft_m FROM ships LIMIT 100'
        )
        .all<AttentionVessel>();
      for (const s of shipRes.results ?? []) {
        if (s.imo) vessels.push(s);
        if (s.flag_iso2 && /^[A-Z]{2}$/i.test(s.flag_iso2)) {
          countrySet.add(s.flag_iso2.toUpperCase());
        }
      }
    } catch {
      // `ships` table may not exist yet on a fresh Sea-Memory-only DB.
    }
  }

  for (const p of TOP_42_PORTS) {
    if (!portMap.has(p.unlocode)) {
      portMap.set(p.unlocode, p);
    }
  }

  const companyPortCodes = new Set(
    Array.from(portMap.values())
      .filter((p) => p.priority === 'company')
      .map((p) => p.unlocode)
  );
  const ofCompany = (r: AttentionRouteLeg) => companyPortCodes.has(r.fromUnlocode) || companyPortCodes.has(r.toUnlocode);
  const routes: AttentionRouteLeg[] = [...TOP_TRACKED_ROUTE_LEGS, ...OTHER_KNOWN_LEGS.filter(ofCompany)].map((r) =>
    ofCompany(r) ? { ...r, priority: 'company' } : r
  );
  const companyCountries = Array.from(countrySet);
  for (const p of TOP_42_PORTS) countrySet.add(p.country);

  return {
    ports: Array.from(portMap.values()),
    straits: [...TOP_8_STRAITS],
    routes,
    vessels,
    countries: Array.from(countrySet),
    companyCountries,
  };
}

/**
 * Deterministically picks all priority='company' targets plus a rotating slice of remaining targets
 * so every cron invocation stays well inside Cloudflare Free Plan CPU & D1 query limits.
 */
export function selectRotatingSlice<T>(items: readonly T[], maxItems: number, slotIndex: number): T[] {
  if (items.length <= maxItems) return [...items];
  const start = ((slotIndex % items.length) + items.length) % items.length;
  const out: T[] = [];
  for (let i = 0; i < maxItems; i++) {
    out.push(items[(start + i) % items.length]);
  }
  return out;
}

/** Company countries take at most half of the day's places, so every other country is still reached. */
export function chooseDailyCountries(
  scope: Pick<AttentionScope, 'countries' | 'companyCountries'>,
  maxItems: number,
  dayIndex: number
): string[] {
  const half = Math.floor(maxItems / 2);
  const own = selectRotatingSlice(scope.companyCountries, half, dayIndex * half);
  const others = scope.countries.filter((c) => !scope.companyCountries.includes(c));
  const places = maxItems - own.length;
  return [...own, ...selectRotatingSlice(others, places, dayIndex * places)];
}
