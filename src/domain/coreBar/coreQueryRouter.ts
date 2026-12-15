/**
 * CAELUS Task 11 PR 3 — Deterministic Zero-Neuron Çekirdek Bar Query Router.
 *
 * Parses operational queries like:
 *  - "Pelican sertifika" / "9074729 twin" -> Canonical Ship Page (Filo), 0 neurons
 *  - "Piraeus entry" / "Rotterdam giriş" -> Canonical Port Page (Sefer › Entry), 0 neurons
 *  - "Mersin hava yarın" / "Singapore weather" -> Canonical Port Page (Sefer › Weather), 0 neurons
 *  - "sefer başlat" / "Rotterdam -> Singapore" -> Sefer Başlat Wizard, 0 neurons
 *  - Any open question -> CAELUS Çekirdek with active screen context.
 */
import type { MaritimePort } from '../../data/portsRegistry';

export interface CoreRouterVesselRef {
  readonly imo: string;
  readonly name: string;
}

export type CoreBarIntent =
  | {
      readonly kind: 'open_ship';
      readonly imo: string | null;
      readonly shipQuery: string;
      readonly focus: 'certificates' | 'twin' | 'overview';
      readonly costNeurons: 0;
    }
  | {
      readonly kind: 'open_port';
      readonly unlocode: string;
      readonly portName: string;
      readonly focus: 'entry' | 'agents' | 'weather_now' | 'weather_tomorrow';
      readonly costNeurons: 0;
    }
  | {
      readonly kind: 'open_sefer_wizard';
      readonly originUnlocode: string | null;
      readonly destUnlocode: string | null;
      readonly costNeurons: 0;
    }
  | {
      readonly kind: 'open_straits';
      readonly costNeurons: 0;
    }
  | {
      readonly kind: 'ask_core_context';
      readonly query: string;
      readonly costNeurons: 'deferred';
    };

function normalizeFold(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/İ/g, 'i')
    .replace(/ı/g, 'i')
    .replace(/ğ/g, 'g')
    .replace(/ş/g, 's')
    .replace(/ç/g, 'c')
    .replace(/ö/g, 'o')
    .replace(/ü/g, 'u')
    .replace(/[’']/g, '');
}

const PORT_ALIASES: Record<string, string> = {
  mersin: 'TRMER',
  piraeus: 'GRPIR',
  pire: 'GRPIR',
  rotterdam: 'NLRTM',
  singapore: 'SGSIN',
  singapur: 'SGSIN',
  houston: 'USHOU',
  suez: 'EGPSD',
  'port said': 'EGPSD',
  istanbul: 'TRIST',
  izmir: 'TRIZM',
  cesme: 'TRCES',
  sigacik: 'TRSEF',
  samos: 'GRSMI',
  chios: 'GRJKH',
  sakiz: 'GRJKH',
  antwerp: 'BEANR',
  hamburg: 'DEHAM',
  valencia: 'ESVLC',
  algeciras: 'ESALG',
  genoa: 'ITGOA',
  marseille: 'FRMRS',
  shanghai: 'CNSHA',
  busan: 'KRPUS',
};

function findMentionedPorts(
  foldedQuery: string,
  ports: readonly MaritimePort[]
): Array<{ unlocode: string; name: string; index: number }> {
  const hits: Array<{ unlocode: string; name: string; index: number }> = [];
  const seen = new Set<string>();

  for (const p of ports) {
    const code = p.unlocode.toLowerCase();
    const codeIdx = foldedQuery.indexOf(code);
    const nameFold = normalizeFold(p.name.split(/[/(]/)[0]);
    const nameIdx = nameFold.length >= 4 ? foldedQuery.indexOf(nameFold) : -1;
    const bestIdx =
      codeIdx >= 0 && nameIdx >= 0 ? Math.min(codeIdx, nameIdx) : codeIdx >= 0 ? codeIdx : nameIdx;
    if (bestIdx >= 0 && !seen.has(p.unlocode)) {
      seen.add(p.unlocode);
      hits.push({ unlocode: p.unlocode, name: p.name, index: bestIdx });
    }
  }

  for (const [alias, unlocode] of Object.entries(PORT_ALIASES)) {
    const idx = foldedQuery.indexOf(alias);
    if (idx >= 0 && !seen.has(unlocode)) {
      const found = ports.find((p) => p.unlocode === unlocode);
      seen.add(unlocode);
      hits.push({
        unlocode,
        name: found?.name ?? alias.charAt(0).toUpperCase() + alias.slice(1),
        index: idx,
      });
    }
  }

  return hits.sort((a, b) => a.index - b.index);
}

const CERT_RE = /\b(sertifika|certificate|cert|iopp|smc|issc|mlc|belge|pasaport)\b/;
const TWIN_RE = /\b(ikiz|twin|3d|3b|glb|usdz)\b/;
const SHIP_RE = /\b(gemi|ship|vessel|filo|fleet)\b/;
const WEATHER_RE = /\b(hava|weather|ruzgar|wind|dalga|wave|deniz|sea|firtina|storm|meteo)\b/;
const TOMORROW_RE = /\b(yarin|tomorrow|24h|24\s*saat|demain|avrio)\b/;
const ENTRY_RE = /\b(entry|giris|gereklilik|requirements|liman|port|otorite|authority|psc|evrak)\b/;
const AGENT_RE = /\b(acente|agent|agents|rfq|pilot)\b/;
const WIZARD_RE = /\b(sefer baslat|start voyage|yeni sefer|new voyage|voyage wizard|sefer planla)\b/;
const STRAIT_RE = /\b(bogaz|strait|bosporus|dardanelles|canakkale|chokepoint|ais trafik)\b/;

/**
 * Deterministically routes navigation & object-lookup queries without spending any AI neurons.
 */
export function parseCoreDeterministicIntent(
  rawQuery: string,
  ports: readonly MaritimePort[],
  fleetVessels: readonly CoreRouterVesselRef[]
): CoreBarIntent {
  const trimmed = rawQuery.trim();
  const folded = normalizeFold(trimmed);
  if (!folded) {
    return { kind: 'ask_core_context', query: '', costNeurons: 'deferred' };
  }

  // 1. Explicit "Sefer başlat" wizard or two-port route corridor (`A -> B`)
  const mentionedPorts = findMentionedPorts(folded, ports);
  if (WIZARD_RE.test(folded)) {
    return {
      kind: 'open_sefer_wizard',
      originUnlocode: mentionedPorts[0]?.unlocode ?? null,
      destUnlocode: mentionedPorts[1]?.unlocode ?? null,
      costNeurons: 0,
    };
  }
  if (mentionedPorts.length >= 2 && /(->|→|\bto\b|\bsefer\b|\bvoyage\b|\brota\b|\broute\b)/.test(folded)) {
    return {
      kind: 'open_sefer_wizard',
      originUnlocode: mentionedPorts[0].unlocode,
      destUnlocode: mentionedPorts[1].unlocode,
      costNeurons: 0,
    };
  }

  // 2. Explicit 7-digit IMO lookup (with or without certificate/twin keyword)
  const imoMatch = trimmed.match(/\b(\d{7})\b/);
  if (imoMatch) {
    const imo = imoMatch[1];
    const focus = CERT_RE.test(folded)
      ? 'certificates'
      : TWIN_RE.test(folded)
        ? 'twin'
        : 'overview';
    return {
      kind: 'open_ship',
      imo,
      shipQuery: imo,
      focus,
      costNeurons: 0,
    };
  }

  // 3. Port Weather / Entry / Agents (e.g. "Piraeus entry", "Mersin hava yarın")
  if (mentionedPorts.length >= 1) {
    const port = mentionedPorts[0];
    if (WEATHER_RE.test(folded)) {
      return {
        kind: 'open_port',
        unlocode: port.unlocode,
        portName: port.name,
        focus: TOMORROW_RE.test(folded) ? 'weather_tomorrow' : 'weather_now',
        costNeurons: 0,
      };
    }
    if (AGENT_RE.test(folded)) {
      return {
        kind: 'open_port',
        unlocode: port.unlocode,
        portName: port.name,
        focus: 'agents',
        costNeurons: 0,
      };
    }
    if (ENTRY_RE.test(folded) || folded.split(/\s+/).length <= 2) {
      return {
        kind: 'open_port',
        unlocode: port.unlocode,
        portName: port.name,
        focus: 'entry',
        costNeurons: 0,
      };
    }
  }

  // 4. Known fleet ship by full name OR distinctive token (e.g. "Pelican sertifika" -> "M/V PELICAN STAR")
  const shipFocus = CERT_RE.test(folded)
    ? ('certificates' as const)
    : TWIN_RE.test(folded)
      ? ('twin' as const)
      : ('overview' as const);
  const candidateName = trimmed
    .replace(new RegExp(CERT_RE.source, 'gi'), '')
    .replace(new RegExp(TWIN_RE.source, 'gi'), '')
    .replace(new RegExp(SHIP_RE.source, 'gi'), '')
    .trim();
  const candFold = normalizeFold(candidateName);

  for (const v of fleetVessels) {
    const vFold = normalizeFold(v.name);
    const vNoPrefix = vFold.replace(/^(m\/v|mv|m\/t|mt|s\/s|ss|m\/s|ms|hsc)\s+/, '').trim();
    const matchesFull = vFold.length >= 3 && folded.includes(vFold);
    const matchesNoPrefix = vNoPrefix.length >= 3 && folded.includes(vNoPrefix);
    const matchesCandidate =
      candFold.length >= 4 &&
      (vNoPrefix.includes(candFold) ||
        vNoPrefix.split(/\s+/).some((tok) => tok.length >= 4 && tok === candFold));
    if (matchesFull || matchesNoPrefix || matchesCandidate) {
      return {
        kind: 'open_ship',
        imo: v.imo,
        shipQuery: v.name,
        focus: shipFocus,
        costNeurons: 0,
      };
    }
  }
  if (CERT_RE.test(folded) || TWIN_RE.test(folded)) {
    if (candidateName.length >= 2) {
      return {
        kind: 'open_ship',
        imo: null,
        shipQuery: candidateName,
        focus: CERT_RE.test(folded) ? 'certificates' : 'twin',
        costNeurons: 0,
      };
    }
  }

  // 5. Straits traffic shortcut
  if (STRAIT_RE.test(folded)) {
    return { kind: 'open_straits', costNeurons: 0 };
  }

  return { kind: 'ask_core_context', query: trimmed, costNeurons: 'deferred' };
}
