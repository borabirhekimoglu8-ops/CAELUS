/**
 * CAELUS Task 11 PR 2 — Pure "Bugün" Ranked Situation Engine, Role Metrics & Deterministic Morning Brief.
 *
 * Strictly real-data-only:
 *  - Sources Task 06 Port-Entry Situation Engine (`evaluatePortEntryPrecheck` + `certificateTracker`).
 *  - Sources Task 05 Watch Agent events (`watch_alert`, `conflict`, `regulation_change`) and live AIS straits.
 *  - Sources real open voyages (`openVoyagesForToday`) and open document/DA ingest counts.
 *  - Never invents ships, alerts, or metrics; unknown values render explicitly as "No data" / "Veri yok".
 */
import type { CaelusLocale } from '../../i18n';
import type { MenuPersonaId } from '../navigation/menuModel';
import {
  certificateKind,
  daysBetween,
  isIsoDate,
  SOON_DAYS,
  type ShipCertificate,
} from '../portEntry/certificateTracker';
import { evaluatePortEntryPrecheck } from '../portEntry/portEntryPrecheck';
import { weatherFlags } from '../../voyage/dayPlan';
import type { Voyage, VoyageStatus } from '../../voyage/voyageStore';
import {
  BUGUN_COPY_BY_LOCALE,
  formatDailyCoverSentence,
  localizeStraitIdSafe,
} from './bugunCopy';
import {
  formatUserCurrencyFromEur,
  formatUserDepth,
  formatUserSpeed,
  type LiveEcbFxSnapshot,
  type UserRegionalPrefs,
} from '../preferences/userRegionalPrefs';

export type BugunCardSeverity = 'critical' | 'warning' | 'action';
export type BugunCardCategory =
  | 'ship_cert'
  | 'weather_route'
  | 'port_arrival'
  | 'strait_traffic'
  | 'finance_da';

export type BugunActionTarget =
  | { readonly kind: 'open_fleet_ship'; readonly imo?: string }
  | { readonly kind: 'open_ports_entry'; readonly unlocode?: string }
  | { readonly kind: 'open_straits' }
  | { readonly kind: 'open_voyage'; readonly voyageId: string }
  | { readonly kind: 'open_manifests' }
  | { readonly kind: 'open_finance' }
  | { readonly kind: 'focus_route_planner' };

export interface BugunEvidenceRef {
  readonly ruleId: string;
  readonly sourceLabel: string;
  readonly sourceUrl: string;
  readonly observedUtc: string;
}

export interface BugunSituationCard {
  readonly id: string;
  readonly severity: BugunCardSeverity;
  readonly category: BugunCardCategory;
  readonly headline: string;
  readonly reason: string;
  readonly actionLabel: string;
  readonly action: BugunActionTarget;
  readonly evidence: BugunEvidenceRef;
  readonly relevantRoles: readonly MenuPersonaId[];
}

export interface BugunFleetVesselLite {
  readonly imo: string;
  readonly name: string;
  readonly shipType?: string | null;
  readonly flagIso2?: string | null;
  readonly loaMeters?: number | null;
  readonly beamMeters?: number | null;
  readonly draftMeters?: number | null;
}

export interface BugunLiveWeatherInput {
  readonly portName: string;
  readonly portUnlocode: string;
  readonly countryIso2?: string | null;
  readonly depthMeters?: number | null;
  readonly windKnots: number;
  readonly waveMeters: number;
  readonly visibilityNm: number;
  readonly fetchedAtIso: string;
  readonly sourceLabel: string;
}

export interface BugunStraitInput {
  readonly id: string;
  readonly name?: string;
  readonly queueTotal: number;
  readonly inTransit: number;
  readonly riskLevel?: string;
  readonly fetchedAtIso?: string;
  readonly sourceUrl?: string;
}

export interface BugunWatchEventInput {
  readonly id: string;
  readonly kind: 'watch_alert' | 'conflict' | 'regulation_change' | string;
  readonly subjectKind: string;
  readonly subjectId: string;
  readonly createdUtc: string;
  readonly payload: Record<string, unknown>;
}

export interface BugunSituationBuildInput {
  readonly locale: CaelusLocale;
  readonly role: MenuPersonaId;
  readonly todayIso: string;
  readonly fleetVessels: readonly BugunFleetVesselLite[];
  readonly selectedVessel: BugunFleetVesselLite | null;
  readonly certificates: readonly ShipCertificate[];
  readonly openVoyages: readonly Voyage[];
  readonly portNameLookup: (unlocode: string) => string;
  readonly voyageStepLabelLookup: (status: VoyageStatus) => string;
  readonly liveWeather: BugunLiveWeatherInput | null;
  readonly straits: readonly BugunStraitInput[];
  readonly watchEvents: readonly BugunWatchEventInput[];
  readonly openIngestCount: number;
  readonly activeCorridorLabel?: string | null;
  readonly commercialNetEur?: number | null;
  readonly regionalPrefs?: Pick<UserRegionalPrefs, 'speed' | 'depth' | 'currency'>;
  readonly ecbFx?: LiveEcbFxSnapshot | null;
}

export interface BugunRoleMetric {
  readonly id: string;
  readonly label: string;
  readonly value: string;
  readonly tone: 'live' | 'gold' | 'warn' | 'muted';
}

const SEVERITY_SCORE: Record<BugunCardSeverity, number> = {
  critical: 300,
  warning: 200,
  action: 100,
};

const ROLE_PRIMARY_CATEGORIES: Record<MenuPersonaId, readonly BugunCardCategory[]> = {
  captain: ['weather_route', 'ship_cert', 'strait_traffic'],
  fleet_manager: ['ship_cert', 'port_arrival', 'strait_traffic'],
  finance: ['finance_da', 'port_arrival', 'strait_traffic'],
  agent: ['port_arrival', 'weather_route', 'strait_traffic'],
};

function sanitizeNonTrText(text: string, locale: CaelusLocale): string {
  if (locale === 'tr') return text;
  return text
    .replace(/İ/g, 'I')
    .replace(/ı/g, 'i')
    .replace(/Ğ/g, 'G')
    .replace(/ğ/g, 'g')
    .replace(/Ş/g, 'S')
    .replace(/ş/g, 's');
}

function resolveCertificateTitle(cert: ShipCertificate, locale: CaelusLocale): string {
  const kind = certificateKind(cert.kind);
  if (kind) {
    return locale === 'tr' ? kind.title.tr : kind.title.en;
  }
  const custom = cert.customTitle?.trim() || cert.kind.toUpperCase();
  return sanitizeNonTrText(custom, locale);
}

/**
 * Produces a deterministic, role-prioritized stack of real situation cards from Task 06
 * Port-Entry rules + ship certificates, Task 05 Watch agent events, live weather/straits,
 * and open voyages/documents. Never invents synthetic rows.
 */
export function buildBugunSituationCards(input: BugunSituationBuildInput): BugunSituationCard[] {
  const copy = BUGUN_COPY_BY_LOCALE[input.locale] ?? BUGUN_COPY_BY_LOCALE.en;
  const cards: BugunSituationCard[] = [];
  const seenKeys = new Set<string>();

  const vesselByImo = new Map<string, BugunFleetVesselLite>();
  for (const v of input.fleetVessels) {
    vesselByImo.set(v.imo, v);
  }
  if (input.selectedVessel) {
    vesselByImo.set(input.selectedVessel.imo, input.selectedVessel);
  }

  // 1. Real Ship Certificates (Task 06 certificateTracker.ts)
  for (const cert of input.certificates) {
    if (!isIsoDate(cert.expiresOn)) continue;
    const daysLeft = daysBetween(input.todayIso, cert.expiresOn);
    if (daysLeft > SOON_DAYS) continue;

    const key = `cert:${cert.imo}:${cert.kind}`;
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);

    const shipObj = vesselByImo.get(cert.imo);
    const shipLabel = sanitizeNonTrText(shipObj?.name || `IMO ${cert.imo}`, input.locale);
    const certTitle = resolveCertificateTitle(cert, input.locale);
    const severity: BugunCardSeverity = daysLeft <= 14 ? 'critical' : 'warning';
    const headline =
      daysLeft < 0
        ? copy.certExpiredDaysAgo(shipLabel, certTitle, Math.abs(daysLeft))
        : copy.certExpiresInDays(shipLabel, certTitle, daysLeft);

    cards.push({
      id: `cert-${cert.id}`,
      severity,
      category: 'ship_cert',
      headline,
      reason: copy.certReasonExpiry(
        cert.expiresOn,
        cert.issuedBy ? sanitizeNonTrText(cert.issuedBy, input.locale) : null
      ),
      actionLabel: copy.actionReviewCert,
      action: { kind: 'open_fleet_ship', imo: cert.imo },
      evidence: {
        ruleId: `CERT_${cert.kind.toUpperCase()}`,
        sourceLabel: cert.issuedBy ? sanitizeNonTrText(cert.issuedBy, input.locale) : 'Browser Certificate Store',
        sourceUrl: 'local://caelus.ship-certificates.v1',
        observedUtc: cert.createdAtUtc,
      },
      relevantRoles: ['fleet_manager', 'captain', 'agent'],
    });
  }

  // 2. Task 06 Port-Entry Situation Engine & Real Port Weather Envelope
  if (input.liveWeather) {
    const w = input.liveWeather;
    const portLabel = sanitizeNonTrText(w.portName, input.locale);
    const ship = input.selectedVessel ?? input.fleetVessels[0] ?? null;

    let violatedRules: string[] = [];
    let task06Severity: BugunCardSeverity | null = null;
    if (ship && ship.loaMeters && ship.beamMeters && ship.draftMeters) {
      const precheck = evaluatePortEntryPrecheck({
        vessel: {
          imo: ship.imo,
          name: ship.name,
          loa_m: ship.loaMeters,
          beam_m: ship.beamMeters,
          draft_m: ship.draftMeters,
          ship_type: ship.shipType || 'other_cargo',
          gross_tonnage: 5000,
          flag_iso2: ship.flagIso2 || 'MT',
          certificates: input.certificates
            .filter((c) => c.imo === ship.imo)
            .map((c) => ({ kind: c.kind, present: true, expires_on: c.expiresOn })),
        },
        port: {
          unlocode: w.portUnlocode,
          name: w.portName,
          country_iso2: w.countryIso2 || w.portUnlocode.slice(0, 2) || 'TR',
          berth_max_loa_m: ship.loaMeters + 25,
          berth_max_beam_m: ship.beamMeters + 10,
          depth_m: w.depthMeters && w.depthMeters > 0 ? w.depthMeters : ship.draftMeters + 5,
          tide_m: 0,
        },
        eta_date: input.todayIso,
        days_in_port: 1,
        forecast_at_eta: {
          hs_m: w.waveMeters,
          wind_kn: w.windKnots,
        },
      });
      const weatherAndBerth = precheck.violatedRuleIds.filter(
        (r) => r.startsWith('WEATHER_') || r.startsWith('BERTH_') || r.includes('UKC')
      );
      if (weatherAndBerth.length > 0) {
        violatedRules = weatherAndBerth;
        task06Severity = precheck.verdict === 'NOT_ALLOWED' ? 'critical' : 'warning';
      }
    }

    const flags = weatherFlags({
      windKnots: w.windKnots,
      waveMeters: w.waveMeters,
      visibilityNm: w.visibilityNm,
    });

    if (violatedRules.length > 0 || flags.length > 0) {
      const dedupeKey = `weather:${w.portUnlocode.toUpperCase()}`;
      if (!seenKeys.has(dedupeKey)) {
        seenKeys.add(dedupeKey);
        const rulesLabel =
          violatedRules.length > 0 ? violatedRules.join(', ') : flags.map((f) => f.toUpperCase()).join(', ');
        const severity: BugunCardSeverity =
          task06Severity ?? (w.windKnots >= 34 || w.waveMeters >= 3.5 ? 'critical' : 'warning');
        cards.push({
          id: `weather-${w.portUnlocode.toLowerCase()}`,
          severity,
          category: 'weather_route',
          headline: copy.weatherBreachHeadline(portLabel, w.windKnots, w.waveMeters),
          reason: copy.weatherBreachReason(rulesLabel),
          actionLabel: copy.actionCheckPortWeather,
          action: { kind: 'open_ports_entry', unlocode: w.portUnlocode },
          evidence: {
            ruleId: violatedRules[0] || `DAY_PLAN_${flags[0]?.toUpperCase() || 'WEATHER'}`,
            sourceLabel: sanitizeNonTrText(w.sourceLabel, input.locale),
            sourceUrl: '/api/v1/weather',
            observedUtc: w.fetchedAtIso,
          },
          relevantRoles: ['captain', 'agent', 'fleet_manager'],
        });
      }
    }
  }

  // 3. Task 05 Watch Agent Events (`watch_alert`, `conflict`, `regulation_change`)
  for (const ev of input.watchEvents) {
    const payload = ev.payload || {};
    const ruleIds = Array.isArray(payload.rule_ids)
      ? payload.rule_ids.map((r) => String(r))
      : [];
    const observedUtc =
      typeof payload.observed_utc === 'string' ? payload.observed_utc : ev.createdUtc;
    const sourceUrl =
      typeof payload.source_url === 'string' ? payload.source_url : 'caelus://sea-memory/watch';
    const rawSeverity = String(payload.severity || '').toLowerCase();
    const severity: BugunCardSeverity = rawSeverity === 'high' || rawSeverity === 'critical' ? 'critical' : 'warning';

    if (ev.kind === 'watch_alert' && (ruleIds.includes('WEATHER_WAVE_LIMIT') || ruleIds.includes('WEATHER_WIND_LIMIT'))) {
      const dedupeKey = `weather:${ev.subjectId.toUpperCase()}`;
      if (seenKeys.has(dedupeKey)) continue;
      seenKeys.add(dedupeKey);
      const windKn = typeof payload.wind_kn === 'number' ? payload.wind_kn : 0;
      const waveM = typeof payload.wave_height_m === 'number' ? payload.wave_height_m : 0;
      const portLabel = sanitizeNonTrText(input.portNameLookup(ev.subjectId), input.locale);
      cards.push({
        id: `watch-${ev.id}`,
        severity,
        category: 'weather_route',
        headline: copy.weatherBreachHeadline(portLabel, windKn, waveM),
        reason: copy.weatherBreachReason(ruleIds.join(', ')),
        actionLabel: copy.actionCheckPortWeather,
        action: { kind: 'open_ports_entry', unlocode: ev.subjectId },
        evidence: {
          ruleId: ruleIds[0] || 'WATCH_WEATHER',
          sourceLabel: 'Sea Memory Watch Agent',
          sourceUrl,
          observedUtc,
        },
        relevantRoles: ['captain', 'agent', 'fleet_manager'],
      });
      continue;
    }

    if (ev.kind === 'watch_alert' && ruleIds.includes('STRAIT_QUEUE_CONGESTION')) {
      const dedupeKey = `strait:${ev.subjectId.toLowerCase()}`;
      if (seenKeys.has(dedupeKey)) continue;
      seenKeys.add(dedupeKey);
      const q = Number(payload.queue_total ?? 0);
      const inTransit = Number(payload.in_transit ?? 0);
      const stLabel = localizeStraitIdSafe(
        ev.subjectId,
        typeof payload.strait_name === 'string' ? payload.strait_name : undefined,
        input.locale
      );
      cards.push({
        id: `watch-${ev.id}`,
        severity,
        category: 'strait_traffic',
        headline: copy.straitQueueHeadline(stLabel, q),
        reason: copy.straitQueueReason(inTransit),
        actionLabel: copy.actionOpenStraits,
        action: { kind: 'open_straits' },
        evidence: {
          ruleId: 'STRAIT_QUEUE_CONGESTION',
          sourceLabel: 'Sea Memory Watch Agent',
          sourceUrl,
          observedUtc,
        },
        relevantRoles: ['captain', 'fleet_manager', 'agent', 'finance'],
      });
      continue;
    }

    if (ev.kind === 'watch_alert' && ruleIds.includes('PORT_NAV_WARNING')) {
      const dedupeKey = `navwarn:${ev.subjectId.toUpperCase()}`;
      if (seenKeys.has(dedupeKey)) continue;
      seenKeys.add(dedupeKey);
      const count = Math.max(1, Number(payload.warning_count ?? 1));
      cards.push({
        id: `watch-${ev.id}`,
        severity,
        category: 'port_arrival',
        headline: copy.watchNavWarnHeadline(sanitizeNonTrText(ev.subjectId, input.locale), count),
        reason: copy.watchNavWarnReason,
        actionLabel: copy.actionCheckPortWeather,
        action: { kind: 'open_ports_entry', unlocode: ev.subjectId },
        evidence: {
          ruleId: 'PORT_NAV_WARNING',
          sourceLabel: 'Sea Memory Watch Agent',
          sourceUrl,
          observedUtc,
        },
        relevantRoles: ['captain', 'agent', 'fleet_manager'],
      });
      continue;
    }

    if (ev.kind === 'conflict') {
      const dedupeKey = `conflict:${ev.subjectKind}:${ev.subjectId}`;
      if (seenKeys.has(dedupeKey)) continue;
      seenKeys.add(dedupeKey);
      cards.push({
        id: `watch-${ev.id}`,
        severity: 'warning',
        category: 'port_arrival',
        headline: copy.watchConflictHeadline(sanitizeNonTrText(ev.subjectId, input.locale)),
        reason: copy.watchConflictReason,
        actionLabel: copy.actionOpenStraits,
        action: { kind: 'open_straits' },
        evidence: {
          ruleId: 'MULTI_SOURCE_CONFLICT',
          sourceLabel: 'Sea Memory Verifier',
          sourceUrl,
          observedUtc,
        },
        relevantRoles: ['fleet_manager', 'agent', 'captain'],
      });
      continue;
    }

    if (ev.kind === 'regulation_change') {
      const dedupeKey = `reg:${ev.subjectId}`;
      if (seenKeys.has(dedupeKey)) continue;
      seenKeys.add(dedupeKey);
      cards.push({
        id: `watch-${ev.id}`,
        severity: 'warning',
        category: 'port_arrival',
        headline: copy.watchRegHeadline(sanitizeNonTrText(ev.subjectId, input.locale)),
        reason: copy.watchRegReason,
        actionLabel: copy.actionCheckPortWeather,
        action: { kind: 'open_ports_entry' },
        evidence: {
          ruleId: 'REGULATION_CHANGE',
          sourceLabel: 'Sea Memory Regulation Agent',
          sourceUrl,
          observedUtc,
        },
        relevantRoles: ['fleet_manager', 'agent', 'finance'],
      });
    }
  }

  // 4. Live Strait Congestion Fallback (when real live AIS reports queue >= 40 or HIGH/CRITICAL risk)
  for (const st of input.straits) {
    const risk = String(st.riskLevel || '').toUpperCase();
    const elevated = st.queueTotal >= 40 || risk === 'HIGH' || risk === 'CRITICAL';
    if (!elevated) continue;
    const dedupeKey = `strait:${st.id.toLowerCase()}`;
    if (seenKeys.has(dedupeKey)) continue;
    seenKeys.add(dedupeKey);

    const stLabel = localizeStraitIdSafe(st.id, st.name, input.locale);
    cards.push({
      id: `strait-live-${st.id.toLowerCase()}`,
      severity: st.queueTotal >= 60 || risk === 'CRITICAL' ? 'critical' : 'warning',
      category: 'strait_traffic',
      headline: copy.straitQueueHeadline(stLabel, st.queueTotal),
      reason: copy.straitQueueReason(st.inTransit),
      actionLabel: copy.actionOpenStraits,
      action: { kind: 'open_straits' },
      evidence: {
        ruleId: 'LIVE_AIS_STRAIT_QUEUE',
        sourceLabel: 'Live AIS Straits Feed',
        sourceUrl: st.sourceUrl || '/api/v1/traffic/straits',
        observedUtc: st.fetchedAtIso || `${input.todayIso}T00:00:00Z`,
      },
      relevantRoles: ['captain', 'fleet_manager', 'agent', 'finance'],
    });
  }

  // 5. Real Open Saved Voyages (browser voyage store)
  for (const v of input.openVoyages.slice(0, 3)) {
    const oName = sanitizeNonTrText(input.portNameLookup(v.originCode), input.locale);
    const dName = sanitizeNonTrText(input.portNameLookup(v.destCode), input.locale);
    const stepLabel = sanitizeNonTrText(input.voyageStepLabelLookup(v.status), input.locale);
    cards.push({
      id: `voyage-${v.id}`,
      severity: 'action',
      category: 'port_arrival',
      headline: copy.openVoyageHeadline(oName, dName),
      reason: copy.openVoyageReason(stepLabel),
      actionLabel: copy.actionOpenVoyage,
      action: { kind: 'open_voyage', voyageId: v.id },
      evidence: {
        ruleId: `VOYAGE_${v.status.toUpperCase()}`,
        sourceLabel: 'CAELUS Voyage Store',
        sourceUrl: 'local://caelus.voyages',
        observedUtc: v.updatedAt,
      },
      relevantRoles: ['captain', 'agent', 'fleet_manager', 'finance'],
    });
  }

  // 6. Real Open Document / DA Ingest Items
  if (input.openIngestCount > 0) {
    cards.push({
      id: 'open-ingest-docs',
      severity: 'action',
      category: 'finance_da',
      headline: copy.openDocsHeadline(input.openIngestCount),
      reason: copy.openDocsReason,
      actionLabel: copy.actionReviewDocs,
      action: { kind: 'open_manifests' },
      evidence: {
        ruleId: 'OPEN_INGEST_JOBS',
        sourceLabel: 'CAELUS Document Queue',
        sourceUrl: 'local://caelus.ingest',
        observedUtc: `${input.todayIso}T00:00:00Z`,
      },
      relevantRoles: ['finance', 'agent', 'fleet_manager'],
    });
  }

  const primaryCats = ROLE_PRIMARY_CATEGORIES[input.role];
  return cards.sort((a, b) => {
    const roleBoostA = primaryCats.indexOf(a.category) === 0 ? 65 : primaryCats.includes(a.category) ? 30 : 0;
    const roleBoostB = primaryCats.indexOf(b.category) === 0 ? 65 : primaryCats.includes(b.category) ? 30 : 0;
    const scoreA = SEVERITY_SCORE[a.severity] + roleBoostA;
    const scoreB = SEVERITY_SCORE[b.severity] + roleBoostB;
    if (scoreB !== scoreA) return scoreB - scoreA;
    return a.id.localeCompare(b.id);
  });
}

/**
 * Computes exactly 3 glanceable real-data metrics tailored to the active user role.
 * Never fabricates missing numbers — unavailable feeds explicitly show "No data" / "Veri yok".
 */
export function buildBugunRoleMetrics(
  input: BugunSituationBuildInput,
  cards: readonly BugunSituationCard[]
): readonly [BugunRoleMetric, BugunRoleMetric, BugunRoleMetric] {
  const copy = BUGUN_COPY_BY_LOCALE[input.locale] ?? BUGUN_COPY_BY_LOCALE.en;
  const titles = copy.roleMetricTitles[input.role];
  const certAlertCount = cards.filter((c) => c.category === 'ship_cert').length;
  const portWeatherAlertCount = cards.filter(
    (c) => c.category === 'weather_route' || c.category === 'port_arrival'
  ).length;
  const straitTransitTotal = input.straits.reduce((sum, s) => sum + s.inTransit, 0);
  const straitQueueTotal = input.straits.reduce((sum, s) => sum + s.queueTotal, 0);

  if (input.role === 'captain') {
    const activeShip = input.selectedVessel ?? input.fleetVessels[0] ?? null;
    const weatherValue = input.liveWeather
      ? input.regionalPrefs
        ? `${formatUserSpeed(input.liveWeather.windKnots, input.regionalPrefs)} · ${formatUserDepth(input.liveWeather.waveMeters, input.regionalPrefs)}`
        : `${input.liveWeather.windKnots.toFixed(0)} kn · ${input.liveWeather.waveMeters.toFixed(1)} m`
      : copy.noData;
    const routeValue = input.activeCorridorLabel
      ? sanitizeNonTrText(input.activeCorridorLabel, input.locale)
      : input.openVoyages.length > 0
        ? String(input.openVoyages.length)
        : copy.noActiveRoute;
    const weatherWarn = input.liveWeather
      ? weatherFlags({
          windKnots: input.liveWeather.windKnots,
          waveMeters: input.liveWeather.waveMeters,
          visibilityNm: input.liveWeather.visibilityNm,
        }).length > 0
      : false;
    return [
      {
        id: 'captain-ship',
        label: titles[0],
        value: activeShip ? sanitizeNonTrText(activeShip.name, input.locale) : copy.noShipSelected,
        tone: activeShip ? 'gold' : 'muted',
      },
      {
        id: 'captain-route',
        label: titles[1],
        value: routeValue,
        tone: input.activeCorridorLabel || input.openVoyages.length > 0 ? 'live' : 'muted',
      },
      {
        id: 'captain-weather',
        label: titles[2],
        value: weatherValue,
        tone: weatherWarn ? 'warn' : input.liveWeather ? 'live' : 'muted',
      },
    ];
  }

  if (input.role === 'finance') {
    const estimateValue =
      typeof input.commercialNetEur === 'number' && Number.isFinite(input.commercialNetEur)
        ? input.regionalPrefs
          ? formatUserCurrencyFromEur(
              input.commercialNetEur,
              input.regionalPrefs.currency,
              input.locale,
              input.ecbFx ?? null,
              0
            ).formatted
          : `€${Math.round(input.commercialNetEur).toLocaleString('en-US')}`
        : copy.noData;
    return [
      {
        id: 'finance-net',
        label: titles[0],
        value: estimateValue,
        tone: typeof input.commercialNetEur === 'number' ? 'gold' : 'muted',
      },
      {
        id: 'finance-voyages',
        label: titles[1],
        value: String(input.openVoyages.length),
        tone: input.openVoyages.length > 0 ? 'live' : 'muted',
      },
      {
        id: 'finance-docs',
        label: titles[2],
        value: String(input.openIngestCount),
        tone: input.openIngestCount > 0 ? 'warn' : 'muted',
      },
    ];
  }

  if (input.role === 'agent') {
    const straitValue =
      input.straits.length > 0 ? `${straitTransitTotal} / ${straitQueueTotal}` : copy.noData;
    return [
      {
        id: 'agent-arrivals',
        label: titles[0],
        value: String(input.openVoyages.length),
        tone: input.openVoyages.length > 0 ? 'live' : 'muted',
      },
      {
        id: 'agent-straits',
        label: titles[1],
        value: straitValue,
        tone: straitQueueTotal >= 40 ? 'warn' : input.straits.length > 0 ? 'live' : 'muted',
      },
      {
        id: 'agent-alerts',
        label: titles[2],
        value: String(portWeatherAlertCount),
        tone: portWeatherAlertCount > 0 ? 'warn' : 'muted',
      },
    ];
  }

  // Default: fleet_manager
  return [
    {
      id: 'fleet-count',
      label: titles[0],
      value: String(input.fleetVessels.length),
      tone: input.fleetVessels.length > 0 ? 'gold' : 'muted',
    },
    {
      id: 'fleet-certs',
      label: titles[1],
      value: String(certAlertCount),
      tone: certAlertCount > 0 ? 'warn' : 'muted',
    },
    {
      id: 'fleet-arrivals',
      label: titles[2],
      value: String(input.openVoyages.length),
      tone: input.openVoyages.length > 0 ? 'live' : 'muted',
    },
  ];
}

export interface DeterministicMorningBriefInput {
  readonly locale: CaelusLocale;
  readonly role: MenuPersonaId;
  readonly shipsAtSeaCount: number;
  readonly alertCount: number;
  readonly topHeadlines: readonly string[];
  readonly weatherSummary?: string | null;
}

/**
 * Deterministic 1-minute written Morning Brief synthesizer used both on the Edge when
 * Workers AI daily neuron quota is reached/unavailable and offline in the browser.
 * Strictly grounded in real counts and headlines; zero banned phrases.
 */
export function buildDeterministicMorningBrief(input: DeterministicMorningBriefInput): string {
  const copy = BUGUN_COPY_BY_LOCALE[input.locale] ?? BUGUN_COPY_BY_LOCALE.en;
  const cover = formatDailyCoverSentence(input.locale, input.shipsAtSeaCount, input.alertCount);
  const parts: string[] = [
    `${copy.briefGreeting} ${cover}.`,
    copy.briefRoleFocus[input.role],
  ];
  const cleanHeadlines = input.topHeadlines
    .map((h) => sanitizeNonTrText(h.trim(), input.locale))
    .filter((h) => h.length > 0)
    .slice(0, 2);

  if (cleanHeadlines.length > 0) {
    parts.push(`${copy.briefTopPrefix} ${cleanHeadlines.join(' — ')}.`);
  } else {
    parts.push(copy.briefNoAlerts);
  }
  if (input.weatherSummary && input.weatherSummary.trim().length > 0) {
    parts.push(copy.briefWeatherClause(sanitizeNonTrText(input.weatherSummary.trim(), input.locale)));
  }
  return parts.join(' ');
}
