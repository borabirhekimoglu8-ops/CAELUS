import { isOnlineOptInActive } from '../core/offlineModeController';
import { CAELUS_DAEMON_ORIGIN, searchDaemonFts } from '../core/daemonBridgeClient';
import type { ProvenanceEnvelope, SimClock } from '../core/provenance';
import {
  localEntityRegistry,
  type RegistryDataStatus,
  type VaultCompetitorRecord,
  type VaultPortAgentRecord,
} from '../data/localEntityRegistry';
import { pickLocaleText } from '../i18n/activeLocale';

export interface TrustScoreBreakdown {
  chamberRegistrationPts: number; // 0-30 (DTO / VDA / YNANP sicil)
  corporateDomainPts: number;     // 0-20 (Kurumsal alan adı + SSL)
  physicalQuayOfficePts: number;  // 0-20 (Liman rıhtım ofis doğrulaması)
  customsVisaLicensePts: number;  // 0-15 (Gümrük & kapıda vize manifesto yetkisi)
  operationalHistoryPts: number;  // 0-15 (Aktif sefer acentelik geçmişi)
  totalScore: number;             // 0-100
}

export interface RegisteredPortAgent {
  id: string;
  unlocode: string;
  agencyName: string;
  registryBody:
    | 'IMEAK DTO & VDA'
    | 'IMEAK DTO'
    | 'YNANP (Hellenic Ministry of Maritime Affairs)'
    | 'Open Maritime Port Registry'
    | 'İMEAK DTO & VDA'
    | 'İMEAK DTO'
    | 'YNANP (Yunanistan Denizcilik Bakanlığı)'
    | 'Açık Harita Deniz Sicili';
  licenseCode: string;
  corporateDomain: string;
  quayAddress: string;
  phone: string;
  servicesTr: string[];
  hasCorporateSslDomain: boolean;
  hasPhysicalQuayOffice: boolean;
  hasVisaManifestAuth: boolean;
  yearsActive: number;
  trustBreakdown: TrustScoreBreakdown;
}

function localizeRegistryBody(
  body: VaultPortAgentRecord['registryBody']
): RegisteredPortAgent['registryBody'] {
  switch (body) {
    case 'İMEAK DTO & VDA':
    case 'IMEAK DTO & VDA':
      return pickLocaleText({ tr: 'İMEAK DTO & VDA', en: 'IMEAK DTO & VDA' });
    case 'İMEAK DTO':
    case 'IMEAK DTO':
      return pickLocaleText({ tr: 'İMEAK DTO', en: 'IMEAK DTO' });
    case 'YNANP (Yunanistan Denizcilik Bakanlığı)':
    case 'YNANP (Hellenic Ministry of Maritime Affairs)':
      return pickLocaleText({
        tr: 'YNANP (Yunanistan Denizcilik Bakanlığı)',
        en: 'YNANP (Hellenic Ministry of Maritime Affairs)',
      });
    case 'Açık Harita Deniz Sicili':
    case 'Open Maritime Port Registry':
    default:
      return pickLocaleText({
        tr: 'Açık Harita Deniz Sicili',
        en: 'Open Maritime Port Registry',
      });
  }
}

export type AegeanCompetitorEntry = VaultCompetitorRecord;

/**
 * Deterministik 0–100 Kurumsal Güven Puanı hesaplayıcısı.
 */
export function computeCorporateTrustScore(params: {
  isOfficialChamberMember: boolean;
  corporateDomain: string;
  hasCorporateSslDomain: boolean;
  hasPhysicalQuayOffice: boolean;
  hasVisaManifestAuth: boolean;
  yearsActive: number;
}): TrustScoreBreakdown {
  const chamberRegistrationPts = params.isOfficialChamberMember ? 30 : 12;
  const isFreeMail = /(gmail\.com|hotmail\.com|yahoo\.com|outlook\.com)/i.test(
    params.corporateDomain
  );
  const corporateDomainPts =
    params.hasCorporateSslDomain && params.corporateDomain.includes('.') && !isFreeMail ? 20 : 7;
  const physicalQuayOfficePts = params.hasPhysicalQuayOffice ? 20 : 8;
  const customsVisaLicensePts = params.hasVisaManifestAuth ? 15 : 6;
  const operationalHistoryPts = Math.min(15, Math.max(4, Math.round(params.yearsActive * 1.2)));

  const totalScore = Math.min(
    100,
    chamberRegistrationPts +
      corporateDomainPts +
      physicalQuayOfficePts +
      customsVisaLicensePts +
      operationalHistoryPts
  );

  return {
    chamberRegistrationPts,
    corporateDomainPts,
    physicalQuayOfficePts,
    customsVisaLicensePts,
    operationalHistoryPts,
    totalScore,
  };
}

export function toRegisteredPortAgent(raw: VaultPortAgentRecord): RegisteredPortAgent {
  const { isOfficialChamberMember, registryBody, ...rest } = raw;
  return {
    ...rest,
    registryBody: localizeRegistryBody(registryBody),
    trustBreakdown: computeCorporateTrustScore({
      isOfficialChamberMember,
      corporateDomain: raw.corporateDomain,
      hasCorporateSslDomain: raw.hasCorporateSslDomain,
      hasPhysicalQuayOffice: raw.hasPhysicalQuayOffice,
      hasVisaManifestAuth: raw.hasVisaManifestAuth,
      yearsActive: raw.yearsActive,
    }),
  };
}

/**
 * Üretim kodunda sabit acente veya rakip dizisi YOKTUR (ZERO_STALE_STATIC).
 * Aşağıdaki salt-okunur diziler `localEntityRegistry` kasasının canlı aynasıdır;
 * kasa boşken `[]` içerir.
 */
const liveAgentsMirror: RegisteredPortAgent[] = [];
const liveCompetitorsMirror: AegeanCompetitorEntry[] = [];

function syncMirrorsFromVault(): void {
  const agents = localEntityRegistry.queryPortAgents().items.map(toRegisteredPortAgent);
  liveAgentsMirror.splice(0, liveAgentsMirror.length, ...agents);

  const comps = localEntityRegistry.queryCompetitors().items;
  liveCompetitorsMirror.splice(0, liveCompetitorsMirror.length, ...comps);
}

syncMirrorsFromVault();
localEntityRegistry.subscribe(syncMirrorsFromVault);

export const VERIFIED_PORT_AGENTS: readonly RegisteredPortAgent[] = liveAgentsMirror;
export const AEGEAN_COMPETITORS_2026: readonly AegeanCompetitorEntry[] = liveCompetitorsMirror;

export function queryRegisteredAgentsWithProvenance(
  originCode: string,
  destCode: string,
  clock?: SimClock
): {
  status: RegistryDataStatus;
  agents: RegisteredPortAgent[];
  envelopes: ProvenanceEnvelope<VaultPortAgentRecord>[];
} {
  const res = localEntityRegistry.queryPortAgents([originCode, destCode], clock);
  const agents = res.items
    .map(toRegisteredPortAgent)
    .sort((a, b) => b.trustBreakdown.totalScore - a.trustBreakdown.totalScore);
  return {
    status: res.status,
    agents,
    envelopes: res.envelopes,
  };
}

export function queryCompetitorsWithProvenance(
  originCode: string,
  destCode: string,
  clock?: SimClock
): {
  status: RegistryDataStatus;
  competitors: AegeanCompetitorEntry[];
  envelopes: ProvenanceEnvelope<VaultCompetitorRecord>[];
} {
  const res = localEntityRegistry.queryCompetitors(originCode, destCode, clock);
  return {
    status: res.status,
    competitors: res.items,
    envelopes: res.envelopes,
  };
}

/**
 * Seçilen kalkış/varış limanları için yerel kullanıcı kasasındaki (`LocalEntityRegistry`)
 * acenteleri getirir. Kayıt yoksa asla sahte acente üretmez; `status: 'MISSING_USER_DATA'` ve `[]` döner.
 * Harici Overpass sorgusu yalnızca açıkça `ONLINE_OPT_IN` modunda çalışır.
 */
export async function fetchRegisteredAgentsForPorts(
  originCode: string,
  destCode: string,
  destLat: number,
  destLon: number,
  options: { observedAtIso?: string } = {}
): Promise<{
  status: RegistryDataStatus;
  agents: RegisteredPortAgent[];
  localScraperActive: boolean;
}> {
  const vaultResult = queryRegisteredAgentsWithProvenance(originCode, destCode);
  const merged = [...vaultResult.agents];

  let daemonQueried = false;
  if (isOnlineOptInActive() && typeof window !== 'undefined') {
    try {
      const hits = await searchDaemonFts(`${originCode} OR ${destCode}`, 10, 600);
      daemonQueried = hits.length > 0;
      const liveRecords: VaultPortAgentRecord[] = [];
      for (const hit of hits) {
        if (hit.entity_type !== 'agency') continue;
        const p = hit.payload_json;
        const name = typeof p.agencyName === 'string' ? p.agencyName : '';
        if (name && !merged.some((b) => b.agencyName === name)) {
          const rec: VaultPortAgentRecord = {
            id: String(hit.entity_id),
            unlocode: String(p.unlocode || destCode).toUpperCase(),
            agencyName: name,
            registryBody: pickLocaleText({
              tr: 'Açık Harita Deniz Sicili',
              en: 'Open Maritime Port Registry',
            }),
            licenseCode: String(p.licenseCode || hit.entity_id),
            corporateDomain: String(p.corporateDomain || ''),
            quayAddress: String(
              p.quayAddress || pickLocaleText({ tr: 'Liman Bölgesi', en: 'Port Area' })
            ),
            phone: String(p.phone || '—'),
            servicesTr: Array.isArray(p.servicesTr)
              ? p.servicesTr.map(String)
              : [pickLocaleText({ tr: 'Yerel Gemi Acenteliği', en: 'Local Ship Agency' })],
            isOfficialChamberMember: Boolean(p.isOfficialChamberMember),
            hasCorporateSslDomain: Boolean(p.hasCorporateSslDomain),
            hasPhysicalQuayOffice: Boolean(p.hasPhysicalQuayOffice ?? true),
            hasVisaManifestAuth: Boolean(p.hasVisaManifestAuth),
            yearsActive: Number(p.yearsActive || 1),
          };
          liveRecords.push(rec);
          merged.push(toRegisteredPortAgent(rec));
        }
      }
      if (liveRecords.length > 0 && options.observedAtIso) {
        localEntityRegistry.upsertPortAgents(liveRecords, {
          observedAtIso: options.observedAtIso,
          origin: 'INGEST_LIVE',
          sourceUri: `${CAELUS_DAEMON_ORIGIN}/api/search`,
          ttlSeconds: 86_400,
        });
      }
    } catch {
      // Çevrimdışı veya yerel daemon kapalıyken yalnız kasa kayıtları döner
    }
  }

  merged.sort((a, b) => b.trustBreakdown.totalScore - a.trustBreakdown.totalScore);

  return {
    status: merged.length > 0 ? 'OK' : 'MISSING_USER_DATA',
    agents: merged,
    localScraperActive: daemonQueried,
  };
}

/**
 * Yerel kasadaki rakip tarifeleri sorgular; eşleşme yoksa sahte fallback dilimi DÖNDÜRMEZ (`[]`).
 */
export function getCompetitorsForRoute(
  originCode: string,
  destCode: string
): AegeanCompetitorEntry[] {
  return queryCompetitorsWithProvenance(originCode, destCode).competitors;
}
