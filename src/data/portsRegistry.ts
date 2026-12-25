import { PORTS } from 'searoute-ts/ports';
import { isStaticProductionHost, markStaticHtmlHostDetected } from '../lib/safeJsonFetch';
import type { GlobalPort } from '../contracts';

export type MaritimePort = GlobalPort;

function inferContinentTr(country: string, lat: number, lon: number): string {
  if (['US', 'CA', 'MX', 'PA', 'CR', 'CU', 'JM', 'DO', 'BS'].includes(country)) {
    return 'North & Central America';
  }
  if (['BR', 'AR', 'CL', 'CO', 'PE', 'UY', 'EC', 'VE'].includes(country)) {
    return 'South America';
  }
  if (['AU', 'NZ', 'FJ', 'PG'].includes(country)) {
    return 'Oceania';
  }
  if (['ZA', 'EG', 'MA', 'NG', 'KE', 'TZ', 'DJ', 'SN', 'DZ', 'TN'].includes(country)) {
    return 'Africa';
  }
  if (
    ['CN', 'SG', 'JP', 'KR', 'IN', 'AE', 'SA', 'QA', 'OM', 'MY', 'ID', 'VN', 'TH', 'TW', 'HK'].includes(
      country
    ) ||
    lon > 42
  ) {
    return 'Asia & Middle East';
  }
  if (lat > 34 && lon >= -15 && lon <= 42) {
    return 'Europe & Mediterranean';
  }
  return 'Global Seaport';
}

/**
 * Küresel Ana Liman Kataloğu — 6 Kıta, Sıfır Bölgesel Ağırlık, Sıfır Sabit Örnek Hat Kartı.
 * Ek olarak searoute-ts küresel UN/LOCODE dizini ve 116.000+ satırlık yerel UN/LOCODE akışıyla tam dünya kapsama sunar.
 */
export const VERIFIED_MARITIME_PORTS: readonly GlobalPort[] = [
  {
    unlocode: 'NLRTM',
    name: 'Rotterdam (Europoort / Maasvlakte)',
    country: 'NL',
    continentLabel: 'Europe',
    regionLabel: 'North Sea Primary Hub',
    lat: 51.9525,
    lon: 4.1325,
    maxDepthMeters: 22.5,
    maxLoaMeters: 400,
    schengenGate: true,
    customs24h: true,
    ecaZone: true,
    breakwaterExit: [3.985, 51.988],
  },
  {
    unlocode: 'SGSIN',
    name: 'Singapore (Tuas / Keppel Terminal)',
    country: 'SG',
    continentLabel: 'Asia',
    regionLabel: 'Strait of Malacca Global Hub',
    lat: 1.2644,
    lon: 103.8222,
    maxDepthMeters: 20.0,
    maxLoaMeters: 400,
    schengenGate: false,
    customs24h: true,
    ecaZone: false,
    breakwaterExit: [103.785, 1.215],
  },
  {
    unlocode: 'CNSHA',
    name: 'Shanghai (Yangshan Deep-Water Port)',
    country: 'CN',
    continentLabel: 'Asia',
    regionLabel: 'East China Sea',
    lat: 30.6265,
    lon: 122.0645,
    maxDepthMeters: 18.5,
    maxLoaMeters: 400,
    schengenGate: false,
    customs24h: true,
    ecaZone: true,
    breakwaterExit: [122.185, 30.585],
  },
  {
    unlocode: 'USLAX',
    name: 'Los Angeles / Long Beach',
    country: 'US',
    continentLabel: 'North America',
    regionLabel: 'Northeast Pacific Gateway',
    lat: 33.7288,
    lon: -118.262,
    maxDepthMeters: 17.5,
    maxLoaMeters: 395,
    schengenGate: false,
    customs24h: true,
    ecaZone: true,
    breakwaterExit: [-118.245, 33.685],
  },
  {
    unlocode: 'USNYC',
    name: 'New York / New Jersey',
    country: 'US',
    continentLabel: 'North America',
    regionLabel: 'North Atlantic East Coast',
    lat: 40.6685,
    lon: -74.0455,
    maxDepthMeters: 15.8,
    maxLoaMeters: 370,
    schengenGate: false,
    customs24h: true,
    ecaZone: true,
    breakwaterExit: [-73.965, 40.485],
  },
  {
    unlocode: 'BRSSZ',
    name: 'Santos',
    country: 'BR',
    continentLabel: 'South America',
    regionLabel: 'South Atlantic Primary Port',
    lat: -23.9685,
    lon: -46.3055,
    maxDepthMeters: 15.0,
    maxLoaMeters: 366,
    schengenGate: false,
    customs24h: true,
    ecaZone: false,
    breakwaterExit: [-46.335, -24.035],
  },
  {
    unlocode: 'DEHAM',
    name: 'Hamburg',
    country: 'DE',
    continentLabel: 'Europe',
    regionLabel: 'Elbe / North Sea',
    lat: 53.5395,
    lon: 9.9325,
    maxDepthMeters: 16.5,
    maxLoaMeters: 395,
    schengenGate: true,
    customs24h: true,
    ecaZone: true,
    breakwaterExit: [8.625, 53.895],
  },
  {
    unlocode: 'JPYOK',
    name: 'Yokohama / Tokyo Bay',
    country: 'JP',
    continentLabel: 'Asia',
    regionLabel: 'Western Pacific',
    lat: 35.4437,
    lon: 139.668,
    maxDepthMeters: 18.0,
    maxLoaMeters: 400,
    schengenGate: false,
    customs24h: true,
    ecaZone: false,
    breakwaterExit: [139.755, 35.265],
  },
  {
    unlocode: 'KRPUS',
    name: 'Busan New Port',
    country: 'KR',
    continentLabel: 'Asia',
    regionLabel: 'Korea Strait',
    lat: 35.0785,
    lon: 128.8295,
    maxDepthMeters: 19.0,
    maxLoaMeters: 400,
    schengenGate: false,
    customs24h: true,
    ecaZone: true,
    breakwaterExit: [128.865, 35.015],
  },
  {
    unlocode: 'AEJEA',
    name: 'Jebel Ali / Dubai',
    country: 'AE',
    continentLabel: 'Middle East',
    regionLabel: 'Persian Gulf & Hormuz Approach',
    lat: 25.0112,
    lon: 55.0615,
    maxDepthMeters: 17.5,
    maxLoaMeters: 400,
    schengenGate: false,
    customs24h: true,
    ecaZone: false,
    breakwaterExit: [54.985, 25.065],
  },
  {
    unlocode: 'MAPTM',
    name: 'Tanger Med',
    country: 'MA',
    continentLabel: 'Africa',
    regionLabel: 'Strait of Gibraltar South Approach',
    lat: 35.8895,
    lon: -5.5025,
    maxDepthMeters: 18.0,
    maxLoaMeters: 400,
    schengenGate: false,
    customs24h: true,
    ecaZone: false,
    breakwaterExit: [-5.515, 35.915],
  },
  {
    unlocode: 'ZACPT',
    name: 'Cape Town (Table Bay)',
    country: 'ZA',
    continentLabel: 'Africa',
    regionLabel: 'Cape of Good Hope Southern Ocean Route',
    lat: -33.9055,
    lon: 18.4365,
    maxDepthMeters: 15.5,
    maxLoaMeters: 360,
    schengenGate: false,
    customs24h: true,
    ecaZone: false,
    breakwaterExit: [18.405, -33.875],
  },
  {
    unlocode: 'AUSYD',
    name: 'Sydney (Port Botany)',
    country: 'AU',
    continentLabel: 'Oceania',
    regionLabel: 'Southwest Pacific / Tasman Sea',
    lat: -33.9725,
    lon: 151.2155,
    maxDepthMeters: 16.2,
    maxLoaMeters: 365,
    schengenGate: false,
    customs24h: true,
    ecaZone: false,
    breakwaterExit: [151.265, -33.995],
  },
  {
    unlocode: 'PAONX',
    name: 'Colón / Cristobal (Panama Canal)',
    country: 'PA',
    continentLabel: 'Central America',
    regionLabel: 'Caribbean – Pacific Canal Entrance',
    lat: 9.3555,
    lon: -79.9085,
    maxDepthMeters: 15.2,
    maxLoaMeters: 366,
    schengenGate: false,
    customs24h: true,
    ecaZone: false,
    breakwaterExit: [-79.925, 9.395],
  },
  {
    unlocode: 'EGPSD',
    name: 'Port Said (Suez North Entrance)',
    country: 'EG',
    continentLabel: 'Africa',
    regionLabel: 'Eastern Mediterranean – Red Sea Canal',
    lat: 31.2655,
    lon: 32.3125,
    maxDepthMeters: 20.1,
    maxLoaMeters: 400,
    schengenGate: false,
    customs24h: true,
    ecaZone: true,
    breakwaterExit: [32.335, 31.325],
  },
  {
    unlocode: 'TRIST',
    name: 'Istanbul (Ambarli / Sarayburnu)',
    country: 'TR',
    continentLabel: 'Eurasia',
    regionLabel: 'Turkish Straits & Marmara',
    lat: 40.9785,
    lon: 28.6925,
    maxDepthMeters: 16.5,
    maxLoaMeters: 350,
    schengenGate: false,
    customs24h: true,
    ecaZone: true,
    breakwaterExit: [28.695, 40.945],
  },
  {
    unlocode: 'GRPIR',
    name: 'Piraeus',
    country: 'GR',
    continentLabel: 'Europe',
    regionLabel: 'Eastern Mediterranean Primary Transshipment',
    lat: 37.9422,
    lon: 23.6418,
    maxDepthMeters: 18.5,
    maxLoaMeters: 380,
    schengenGate: true,
    customs24h: true,
    ecaZone: true,
    breakwaterExit: [23.615, 37.925],
  },
  {
    unlocode: 'TRIZM',
    name: 'Izmir (Alsancak / Aliaga)',
    country: 'TR',
    continentLabel: 'Eurasia',
    regionLabel: 'Eastern Mediterranean Industrial Port',
    lat: 38.4388,
    lon: 27.1456,
    maxDepthMeters: 14.5,
    maxLoaMeters: 320,
    schengenGate: false,
    customs24h: true,
    ecaZone: true,
    breakwaterExit: [27.115, 38.445],
  },
  {
    unlocode: 'TRSEF',
    name: 'Seferihisar / Sigacik (Teos)',
    country: 'TR',
    continentLabel: 'Eurasia',
    regionLabel: 'Regional High-Speed Passenger Pier',
    lat: 38.1956,
    lon: 26.7842,
    maxDepthMeters: 6.8,
    maxLoaMeters: 65,
    schengenGate: false,
    customs24h: true,
    ecaZone: true,
    breakwaterExit: [26.765, 38.198],
  },
  {
    unlocode: 'GRSMI',
    name: 'Samos (Vathy)',
    country: 'GR',
    continentLabel: 'Europe',
    regionLabel: 'Island Passenger Terminal',
    lat: 37.7548,
    lon: 26.9765,
    maxDepthMeters: 10.5,
    maxLoaMeters: 145,
    schengenGate: true,
    customs24h: true,
    ecaZone: true,
    breakwaterExit: [26.955, 37.768],
  },
];

/** UN/LOCODE gives a name and a place, nothing about the berths: what it does not say stays unknown. */
const NO_PORT_LIMITS = { maxDepthMeters: null, maxLoaMeters: null, customs24h: null, ecaZone: null } as const;

/** Coastal countries in the Schengen area. */
const SCHENGEN_COASTS: ReadonlySet<string> = new Set([
  'BE', 'BG', 'DE', 'DK', 'EE', 'ES', 'FI', 'FR', 'GR', 'HR', 'IS', 'IT', 'LT', 'LV', 'MT', 'NL', 'NO', 'PL', 'PT', 'RO', 'SE', 'SI',
]);

function convertBundledPortRecord(code: string, rec: any): GlobalPort {
  const coords = rec.coords || rec.coordinates || [0, 0];
  const lon = Number(coords[0]);
  const lat = Number(coords[1]);
  const country = code.slice(0, 2).toUpperCase();
  const continentLabel = inferContinentTr(country, lat, lon);
  return {
    unlocode: code,
    name: String(rec.name || code),
    country,
    continentLabel,
    regionLabel: `${continentLabel} (${country})`,
    lat,
    lon,
    ...NO_PORT_LIMITS,
    schengenGate: SCHENGEN_COASTS.has(country),
    breakwaterExit: [lon, lat],
  };
}

/**
 * Tüm dünya UN/LOCODE deniz limanlarında anlık arama (önce doğrulanmış küresel katalog,
 * ardından searoute-ts yerleşik küresel UN/LOCODE dizini ve 116k CSV akışı).
 */
export async function searchMaritimePortsDynamic(query: string): Promise<GlobalPort[]> {
  const q = query.trim().toLowerCase();
  if (!q) {
    return [...VERIFIED_MARITIME_PORTS];
  }

  const out: GlobalPort[] = VERIFIED_MARITIME_PORTS.filter(
    (p) =>
      p.unlocode.toLowerCase().includes(q) ||
      p.name.toLowerCase().includes(q) ||
      p.country.toLowerCase() === q ||
      p.continentLabel.toLowerCase().includes(q) ||
      p.regionLabel.toLowerCase().includes(q)
  );
  const seen = new Set(out.map((p) => p.unlocode));

  if (q.length >= 2) {
    // Yerleşik küresel UN/LOCODE liman veri tabanı (tüm kıtalar, senkron ve sıfır gecikmeli)
    for (const [code, rec] of Object.entries(PORTS)) {
      if (out.length >= 32) break;
      if (seen.has(code)) continue;
      if (
        code.toLowerCase().includes(q) ||
        String((rec as any).name || '').toLowerCase().includes(q)
      ) {
        seen.add(code);
        out.push(convertBundledPortRecord(code, rec));
      }
    }

interface StaticPortRecord {
  unlocode: string;
  name: string;
  country: string;
  lat: number;
  lon: number;
  functionCode?: string;
}

let cachedStaticPortsPromise: Promise<StaticPortRecord[]> | null = null;

async function loadStaticPortsIndex(): Promise<StaticPortRecord[]> {
  if (!cachedStaticPortsPromise) {
    cachedStaticPortsPromise = fetch('/data/ports_index.json', {
      headers: { Accept: 'application/json' },
      cache: 'force-cache',
    })
      .then(async (resp) => {
        const ct = (resp.headers?.get?.('content-type') || '').toLowerCase();
        if (!resp.ok || ct.includes('text/html')) return [];
        const js = (await resp.json()) as { ports?: StaticPortRecord[] };
        return Array.isArray(js?.ports) ? js.ports : [];
      })
      .catch(() => []);
  }
  return cachedStaticPortsPromise;
}

    // Genişletilmiş 116.000+ satırlık yerel UN/LOCODE akışı (ve statik hostlarda /data/ports_index.json)
    try {
      let apiPorts: StaticPortRecord[] | null = null;
      if (!isStaticProductionHost()) {
        const resp = await fetch(`/api/ports?q=${encodeURIComponent(q)}&limit=15`, {
          headers: { Accept: 'application/json' },
        });
        const ct = (resp.headers?.get?.('content-type') || '').toLowerCase();
        if (ct.includes('text/html')) {
          markStaticHtmlHostDetected();
        } else if (resp.ok && (!ct || ct.includes('json'))) {
          const data = await resp.json();
          if (Array.isArray(data?.ports)) {
            apiPorts = data.ports;
          }
        }
      }
      if (!apiPorts) {
        const staticPorts = await loadStaticPortsIndex();
        apiPorts = staticPorts
          .filter(
            (item) =>
              item.unlocode.toLowerCase().includes(q) ||
              item.name.toLowerCase().includes(q)
          )
          .slice(0, 15);
      }
      for (const item of apiPorts) {
        if (!seen.has(item.unlocode) && out.length < 40) {
          seen.add(item.unlocode);
          const continentLabel = inferContinentTr(item.country, item.lat, item.lon);
          out.push({
            unlocode: item.unlocode,
            name: item.name,
            country: item.country,
            continentLabel,
            regionLabel: `${continentLabel} (${item.country})`,
            lat: item.lat,
            lon: item.lon,
            ...NO_PORT_LIMITS,
            schengenGate: SCHENGEN_COASTS.has(item.country),
            breakwaterExit: [item.lon, item.lat],
          });
        }
      }
    } catch {
      // Çevrimdışı modda yerleşik küresel UN/LOCODE dizini kesintisiz çalışır
    }
  }

  return out;
}

const REGIONAL_AUXILIARY_PORTS: readonly GlobalPort[] = [
  {
    unlocode: 'GRPTH',
    name: 'Samos (Pythagorion)',
    country: 'GR',
    continentLabel: 'Europe',
    regionLabel: 'Mykale Strait North Shore',
    lat: 37.6892,
    lon: 26.9438,
    maxDepthMeters: 6.2,
    maxLoaMeters: 62,
    schengenGate: true,
    customs24h: false,
    ecaZone: true,
    breakwaterExit: [26.9475, 37.6825],
  },
  {
    unlocode: 'TRKUS',
    name: 'Kusadasi (Ege Port)',
    country: 'TR',
    continentLabel: 'Eurasia',
    regionLabel: 'Aydin Coastal Corridor',
    lat: 37.8624,
    lon: 27.2562,
    maxDepthMeters: 12.8,
    maxLoaMeters: 320,
    schengenGate: false,
    customs24h: true,
    ecaZone: true,
    breakwaterExit: [27.2465, 37.8662],
  },
  {
    unlocode: 'TRCES',
    name: 'Cesme (Ulusoy / City Pier)',
    country: 'TR',
    continentLabel: 'Eurasia',
    regionLabel: 'Cesme Peninsula',
    lat: 38.3228,
    lon: 26.3014,
    maxDepthMeters: 9.6,
    maxLoaMeters: 165,
    schengenGate: false,
    customs24h: true,
    ecaZone: true,
    breakwaterExit: [26.2885, 38.3275],
  },
  {
    unlocode: 'GRJKH',
    name: 'Chios',
    country: 'GR',
    continentLabel: 'Europe',
    regionLabel: 'Chios Strait',
    lat: 38.3725,
    lon: 26.1394,
    maxDepthMeters: 8.8,
    maxLoaMeters: 155,
    schengenGate: true,
    customs24h: true,
    ecaZone: true,
    breakwaterExit: [26.1482, 38.3722],
  },
  {
    unlocode: 'TRAYV',
    name: 'Ayvalik Maritime Border Gate',
    country: 'TR',
    continentLabel: 'Eurasia',
    regionLabel: 'North Aegean / Edremit',
    lat: 39.3182,
    lon: 26.6912,
    maxDepthMeters: 6.4,
    maxLoaMeters: 75,
    schengenGate: false,
    customs24h: true,
    ecaZone: true,
    breakwaterExit: [26.6425, 39.3155],
  },
  {
    unlocode: 'GRMYT',
    name: 'Mytilene (Lesbos)',
    country: 'GR',
    continentLabel: 'Europe',
    regionLabel: 'Lesbos Island',
    lat: 39.1045,
    lon: 26.5588,
    maxDepthMeters: 9.8,
    maxLoaMeters: 175,
    schengenGate: true,
    customs24h: true,
    ecaZone: true,
    breakwaterExit: [26.5685, 39.1032],
  },
  {
    unlocode: 'TRBXN',
    name: 'Bodrum (Halicarnassus / Cruise)',
    country: 'TR',
    continentLabel: 'Eurasia',
    regionLabel: 'Gokova / South Aegean',
    lat: 37.0315,
    lon: 27.4342,
    maxDepthMeters: 10.2,
    maxLoaMeters: 240,
    schengenGate: false,
    customs24h: true,
    ecaZone: true,
    breakwaterExit: [27.4265, 37.0225],
  },
  {
    unlocode: 'GRKGS',
    name: 'Kos',
    country: 'GR',
    continentLabel: 'Europe',
    regionLabel: 'Northern Dodecanese',
    lat: 36.8965,
    lon: 27.2896,
    maxDepthMeters: 8.5,
    maxLoaMeters: 150,
    schengenGate: true,
    customs24h: true,
    ecaZone: true,
    breakwaterExit: [27.2945, 36.9035],
  },
  {
    unlocode: 'TRMRM',
    name: 'Marmaris Port',
    country: 'TR',
    continentLabel: 'Eurasia',
    regionLabel: 'Mugla Southern Gateway',
    lat: 36.8505,
    lon: 28.2785,
    maxDepthMeters: 11.5,
    maxLoaMeters: 280,
    schengenGate: false,
    customs24h: true,
    ecaZone: true,
    breakwaterExit: [28.2755, 36.8125],
  },
  {
    unlocode: 'GRRHO',
    name: 'Rhodes (Mandraki / Akandia)',
    country: 'GR',
    continentLabel: 'Europe',
    regionLabel: 'Southern Dodecanese Hub',
    lat: 36.4452,
    lon: 28.2325,
    maxDepthMeters: 11.8,
    maxLoaMeters: 295,
    schengenGate: true,
    customs24h: true,
    ecaZone: true,
    breakwaterExit: [28.2485, 36.4625],
  },
  {
    unlocode: 'TRFET',
    name: 'Fethiye Port',
    country: 'TR',
    continentLabel: 'Eurasia',
    regionLabel: 'Lycian Maritime Gateway',
    lat: 36.6242,
    lon: 29.1078,
    maxDepthMeters: 7.8,
    maxLoaMeters: 95,
    schengenGate: false,
    customs24h: true,
    ecaZone: true,
    breakwaterExit: [29.0625, 36.6445],
  },
];

/** Derinlik ve boy sınırı elle doğrulanmış katalogdan mı geliyor? Diğer limanlarda bu iki değer genel bir varsayımdır. */
export function hasVerifiedPortSize(code: string): boolean {
  const upper = code.trim().toUpperCase();
  return [VERIFIED_MARITIME_PORTS, REGIONAL_AUXILIARY_PORTS].some((list) => list.some((p) => p.unlocode === upper));
}

/** Dünya liman dizininde verilen limana kuş uçuşu `minNm`–`maxNm` uzaklıktaki limanlar; yakından uzağa. */
export function listPortsWithin(from: GlobalPort, minNm: number, maxNm: number): GlobalPort[] {
  const rad = Math.PI / 180;
  const out: Array<{ nm: number; port: GlobalPort }> = [];
  for (const code of Object.keys(PORTS)) {
    const port = code === from.unlocode ? undefined : getPortByUnlocode(code);
    if (!port) continue;
    const h =
      Math.sin(((port.lat - from.lat) * rad) / 2) ** 2 +
      Math.cos(from.lat * rad) * Math.cos(port.lat * rad) * Math.sin(((port.lon - from.lon) * rad) / 2) ** 2;
    const nm = 2 * 3440.065 * Math.asin(Math.min(1, Math.sqrt(h)));
    if (nm >= minNm && nm <= maxNm) out.push({ nm, port });
  }
  return out.sort((a, b) => a.nm - b.nm || a.port.unlocode.localeCompare(b.port.unlocode)).map((o) => o.port);
}

export function getPortByUnlocode(code: string): GlobalPort | undefined {
  const upper = code.trim().toUpperCase();
  const curated = VERIFIED_MARITIME_PORTS.find((p) => p.unlocode === upper);
  if (curated) return curated;
  const regional = REGIONAL_AUXILIARY_PORTS.find((p) => p.unlocode === upper);
  if (regional) return regional;
  const bundled = (PORTS as Record<string, any>)[upper];
  if (bundled) {
    return convertBundledPortRecord(upper, bundled);
  }
  return undefined;
}
