import { useEffect, useMemo, useState, useRef, useCallback } from 'react';
import type maplibregl from 'maplibre-gl';
import type { LiveAisVesselTarget } from '../services/liveMaritimeFeeds';
import type { SeaTwinAccuracy, SeaTwinHorizon } from '../domain/seaTwin/accuracy';
import { SEA_TWIN_HORIZONS_H } from '../domain/seaTwin/accuracy';
import type { ProjectionContext, ProjectionMethod } from '../domain/seaTwin/project';
import { assessCpaRisk, type CpaRiskCard, filterRiskCardsByHorizon, sortRiskCardsByCpa } from '../domain/cpaRisk/cpaRisk';
import type { OwnShipKinematicState, ColregsCpaAssessment } from '../map/ColregsCpaLayer';
import { evaluateColregsCpaTarget } from '../map/ColregsCpaLayer';
import { isCaelusFeatureFlag, readBrowserFeatureFlags } from '../domain/flags/featureFlags';
import { loadClientProjectionContext } from '../domain/seaTwin/clientRouteContext';
import type { ComputedSeaRoute } from '../routing/maritimeSeaRouter';
import type { VerifiedImoVessel } from '../data/imoVesselsRegistry';

const EMPTY_GEOJSON: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };

const SRC_IDS = {
  vesselLines: 'cpa-risk-vessel-lines',
  cpaPoints: 'cpa-risk-cpa-points',
  dangerCones: 'cpa-risk-danger-cones',
  maneuverArrows: 'cpa-risk-maneuver-arrows',
  aisTargets: 'cpa-risk-ais-targets',
} as const;

type Lang = 'tr' | 'en' | 'el' | 'fr';
type Tab = 'cards' | 'map';

const COPY: Record<Lang, {
  btn: string;
  title: string;
  close: string;
  tabCards: string;
  tabMap: string;
  horizonNow: string;
  horizonHours: (h: number) => string;
  notMeasured: string;
  loading: string;
  noData: string;
  noOwnShip: string;
  mmsi: string;
  name: string;
  cpa: string;
  tcpa: string;
  method: string;
  errorBand: string;
  riskLevel: string;
  situation: string;
  responsibility: string;
  sourceTime: string;
  critical: string;
  warning: string;
  safe: string;
  giveWay: string;
  standOn: string;
  monitor: string;
  headOn: string;
  crossingStarboard: string;
  crossingPort: string;
  overtaking: string;
  overtaken: string;
  safePass: string;
  liveAis: string;
  seaTwinProjected: string;
  measuredOnly: string;
  p50: string;
  p90: string;
  baseline: string;
  samples: string;
  methods: Record<ProjectionMethod, string>;
}> = {
  tr: {
    btn: 'CPA/TCPA Risk (beta)',
    title: 'CPA/TCPA Risk Analizi',
    close: 'Kapat',
    tabCards: 'Risk Kartları',
    tabMap: 'Harita Görünümü',
    horizonNow: 'Şimdi',
    horizonHours: (h) => '+' + h + ' sa',
    notMeasured: 'ölçülmedi',
    loading: 'risk değerlendirmesi yapılıyor…',
    noData: 'Mevcut ufuk için risk kartı bulunamadı.',
    noOwnShip: 'CPA/TCPA riski hesaplanabilmesi için kayıtlı hızı olan bir gemi seçin.',
    mmsi: 'MMSI / İsim',
    name: 'İsim',
    cpa: 'CPA (nm)',
    tcpa: 'TCPA (dk)',
    method: 'Yöntem',
    errorBand: 'Hata Bandı (p50/p90 nm)',
    riskLevel: 'Risk',
    situation: 'Durum',
    responsibility: 'Sorumluluk',
    sourceTime: 'Kaynak / Zaman',
    critical: 'KRİTİK',
    warning: 'UYARI',
    safe: 'GÜVENLİ',
    giveWay: 'Yol Ver',
    standOn: 'Yol Koru',
    monitor: 'İzle',
    headOn: 'Pruva Pruvaya',
    crossingStarboard: 'Sancaktan Kesişme',
    crossingPort: 'İskeleden Kesişme',
    overtaking: 'Yetişme',
    overtaken: 'Yetişilen',
    safePass: 'Güvenli Geçiş',
    liveAis: 'Canlı AIS',
    seaTwinProjected: 'Deniz İkizi Projeksiyonu',
    measuredOnly: 'Sadece ölçülmüş ufuklar',
    p50: 'p50',
    p90: 'p90',
    baseline: 'baz',
    samples: 'örnek',
    methods: { stationary: 'duran', route: 'rota', dead_reckoning: 'rota yönü' },
  },
  en: {
    btn: 'CPA/TCPA Risk (beta)',
    title: 'CPA/TCPA Risk Analysis',
    close: 'Close',
    tabCards: 'Risk Cards',
    tabMap: 'Map View',
    horizonNow: 'Now',
    horizonHours: (h) => '+' + h + ' h',
    notMeasured: 'not measured',
    loading: 'assessing risk…',
    noData: 'No risk cards found for the selected horizon.',
    noOwnShip: 'Choose a ship with a recorded service speed before computing CPA/TCPA risk.',
    mmsi: 'MMSI / Name',
    name: 'Name',
    cpa: 'CPA (nm)',
    tcpa: 'TCPA (min)',
    method: 'Method',
    errorBand: 'Error Band (p50/p90 nm)',
    riskLevel: 'Risk',
    situation: 'Situation',
    responsibility: 'Responsibility',
    sourceTime: 'Source / Time',
    critical: 'CRITICAL',
    warning: 'WARNING',
    safe: 'SAFE',
    giveWay: 'Give Way',
    standOn: 'Stand On',
    monitor: 'Monitor',
    headOn: 'Head-On',
    crossingStarboard: 'Starboard Crossing',
    crossingPort: 'Port Crossing',
    overtaking: 'Overtaking',
    overtaken: 'Overtaken',
    safePass: 'Safe Pass',
    liveAis: 'Live AIS',
    seaTwinProjected: 'Sea Twin Projected',
    measuredOnly: 'Measured horizons only',
    p50: 'p50',
    p90: 'p90',
    baseline: 'base',
    samples: 'samples',
    methods: { stationary: 'stationary', route: 'route', dead_reckoning: 'dead reckoning' },
  },
  el: {
    btn: 'CPA/TCPA Κίνδυνος (beta)',
    title: 'Ανάλυση Κινδύνου CPA/TCPA',
    close: 'Κλείσιμο',
    tabCards: 'Κάρτες Κινδύνου',
    tabMap: 'Προβολή Χάρτη',
    horizonNow: 'Τώρα',
    horizonHours: (h) => '+' + h + ' ω',
    notMeasured: 'δεν μετρήθηκε',
    loading: 'αξιολόγηση κινδύνου…',
    noData: 'Δεν βρέθηκαν κάρτες κινδύνου για τον επιλεγμένο ορίζοντα.',
    noOwnShip: 'Επιλέξτε ένα πλοίο με καταγεγραμμένη υπηρεσιακή ταχύτητα για τον υπολογισμό κινδύνου CPA/TCPA.',
    mmsi: 'MMSI / Όνομα',
    name: 'Όνομα',
    cpa: 'CPA (nm)',
    tcpa: 'TCPA (λεπ)',
    method: 'Μέθοδος',
    errorBand: 'Εύρος Σφάλματος (p50/p90 nm)',
    riskLevel: 'Κίνδυνος',
    situation: 'Κατάσταση',
    responsibility: 'Υποχρέωση',
    sourceTime: 'Πηγή / Χρόνος',
    critical: 'ΚΡΙΤΙΚΟ',
    warning: 'ΠΡΟΕΙΔΟΠΟΙΗΣΗ',
    safe: 'ΑΣΦΑΛΕΣ',
    giveWay: 'Να Πάρει Πρόβλημα',
    standOn: 'Να Διατηρήσει Πλεύση',
    monitor: 'Παρακολούθηση',
    headOn: 'Μετωπική Σύγκρουση',
    crossingStarboard: 'Διαγώνιση Δεξιά',
    crossingPort: 'Διαγώνιση Αριστερά',
    overtaking: 'Προσπέραση',
    overtaken: 'Προσπερασμένο',
    safePass: 'Ασφαλής Πέρασμα',
    liveAis: 'Live AIS',
    seaTwinProjected: 'Πρόβλεψη Θαλασσινού Διδύμου',
    measuredOnly: 'Μόνο μετρημένοι ορίζοντες',
    p50: 'p50',
    p90: 'p90',
    baseline: 'βάση',
    samples: 'δείγματα',
    methods: { stationary: 'σταθερό', route: 'διαδρομή', dead_reckoning: 'εκτιμώμενη θέση' },
  },
  fr: {
    btn: 'Risque CPA/TCPA (bêta)',
    title: 'Analyse des risques CPA/TCPA',
    close: 'Fermer',
    tabCards: 'Cartes de risque',
    tabMap: 'Vue carte',
    horizonNow: 'Maintenant',
    horizonHours: (h) => '+' + h + ' h',
    notMeasured: 'non mesuré',
    loading: 'évaluation des risques…',
    noData: "Aucune carte de risque trouvée pour l'horizon sélectionné.",
    noOwnShip: "Choisissez un navire disposant d'une vitesse de service enregistrée pour calculer le risque CPA/TCPA.",
    mmsi: 'MMSI / Nom',
    name: 'Nom',
    cpa: 'CPA (nm)',
    tcpa: 'TCPA (min)',
    method: 'Méthode',
    errorBand: "Bande d'erreur (p50/p90 nm)",
    riskLevel: 'Risque',
    situation: 'Situation',
    responsibility: 'Responsabilité',
    sourceTime: 'Source / Heure',
    critical: 'CRITIQUE',
    warning: 'AVERTISSEMENT',
    safe: 'SÛR',
    giveWay: 'Céder le passage',
    standOn: 'Maintenir cap',
    monitor: 'Surveiller',
    headOn: 'Rencontre de front',
    crossingStarboard: 'Croissance tribord',
    crossingPort: 'Croissance bâbord',
    overtaking: 'Dépassement',
    overtaken: 'Dépassé',
    safePass: 'Passage sûr',
    liveAis: 'AIS en direct',
    seaTwinProjected: 'Projection Jumeau marin',
    measuredOnly: 'Horizons mesurés uniquement',
    p50: 'p50',
    p90: 'p90',
    baseline: 'base',
    samples: 'échantillons',
    methods: { stationary: 'immobile', route: 'route', dead_reckoning: 'estime' },
  },
};

function pickLang(locale: string | undefined): Lang {
  const l = (locale ?? 'en').slice(0, 2).toLowerCase();
  return l === 'tr' || l === 'el' || l === 'fr' ? l : 'en';
}

function riskLevelColor(level: CpaRiskCard['riskLevel']): string {
  switch (level) {
    case 'critical': return '#B9331C';
    case 'warning': return '#B4996F';
    case 'safe': return '#0C539B';
  }
}

function riskLevelLabel(level: CpaRiskCard['riskLevel'], c: typeof COPY.tr): string {
  switch (level) {
    case 'critical': return c.critical;
    case 'warning': return c.warning;
    case 'safe': return c.safe;
  }
}

function situationLabel(sit: ColregsCpaAssessment['situation'], c: typeof COPY.tr): string {
  switch (sit) {
    case 'head_on': return c.headOn;
    case 'crossing_starboard': return c.crossingStarboard;
    case 'crossing_port': return c.crossingPort;
    case 'overtaking': return c.overtaking;
    case 'overtaken': return c.overtaken;
    case 'safe_pass': return c.safePass;
  }
}

function responsibilityLabel(resp: ColregsCpaAssessment['responsibility'], c: typeof COPY.tr): string {
  switch (resp) {
    case 'give_way': return c.giveWay;
    case 'stand_on': return c.standOn;
    case 'monitor': return c.monitor;
  }
}

function methodLabel(method: CpaRiskCard['method'], c: typeof COPY.tr): string {
  switch (method) {
    case 'stationary': return c.methods.stationary;
    case 'route': return c.methods.route;
    case 'dead_reckoning': return c.methods.dead_reckoning;
    case 'colregs_live': return c.liveAis;
  }
}

function formatTimestamp(iso: string): string {
  try {
    const d = new Date(iso);
    return d.toLocaleString('tr-TR', { hour: '2-digit', minute: '2-digit', second: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric' });
  } catch {
    return iso;
  }
}

function formatErrorBand(band: CpaRiskCard['errorBand'], c: typeof COPY.tr): string {
  if (!band) return '—';
  return c.p50 + ': ' + band.p50Nm.toFixed(2) + ' ' + c.p90 + ': ' + band.p90Nm.toFixed(2) + ' (' + c.baseline + ' ' + (band.baselineP50Nm?.toFixed(2) ?? '—') + ' / ' + (band.baselineP90Nm?.toFixed(2) ?? '—') + ') [' + band.n + ' ' + c.samples + ']';
}

function ensureCpaRiskLayers(map: maplibregl.Map): void {
  if (!map.getSource(SRC_IDS.vesselLines)) {
    map.addSource(SRC_IDS.vesselLines, { type: 'geojson', data: EMPTY_GEOJSON });
  }
  if (!map.getSource(SRC_IDS.cpaPoints)) {
    map.addSource(SRC_IDS.cpaPoints, { type: 'geojson', data: EMPTY_GEOJSON });
  }
  if (!map.getSource(SRC_IDS.dangerCones)) {
    map.addSource(SRC_IDS.dangerCones, { type: 'geojson', data: EMPTY_GEOJSON });
  }
  if (!map.getSource(SRC_IDS.maneuverArrows)) {
    map.addSource(SRC_IDS.maneuverArrows, { type: 'geojson', data: EMPTY_GEOJSON });
  }
  if (!map.getSource(SRC_IDS.aisTargets)) {
    map.addSource(SRC_IDS.aisTargets, { type: 'geojson', data: EMPTY_GEOJSON });
  }

  const add = (spec: maplibregl.LayerSpecification) => {
    if (!map.getLayer(spec.id)) map.addLayer(spec);
  };

  add({
    id: 'cpa-risk-vessel-lines-layer',
    type: 'line',
    source: SRC_IDS.vesselLines,
    paint: {
      'line-color': ['get', 'color'],
      'line-width': 2,
      'line-opacity': 0.8,
      'line-dasharray': [4, 4],
    },
  });

  add({
    id: 'cpa-risk-cpa-points-layer',
    type: 'circle',
    source: SRC_IDS.cpaPoints,
    paint: {
      'circle-radius': 6,
      'circle-color': ['get', 'color'],
      'circle-stroke-color': '#1C1917',
      'circle-stroke-width': 1.5,
      'circle-opacity': 0.9,
    },
  });

  add({
    id: 'cpa-risk-danger-cones-layer',
    type: 'fill',
    source: SRC_IDS.dangerCones,
    paint: {
      'fill-color': ['get', 'fillColor'],
      'fill-opacity': 0.18,
    },
  });
  add({
    id: 'cpa-risk-danger-cones-outline',
    type: 'line',
    source: SRC_IDS.dangerCones,
    paint: {
      'line-color': ['get', 'lineColor'],
      'line-width': 1.5,
      'line-opacity': 0.85,
    },
  });

  add({
    id: 'cpa-risk-maneuver-arrows-layer',
    type: 'line',
    source: SRC_IDS.maneuverArrows,
    paint: {
      'line-color': ['get', 'color'],
      'line-width': 3.5,
      'line-opacity': 0.95,
    },
  });

  add({
    id: 'cpa-risk-ais-targets-layer',
    type: 'circle',
    source: SRC_IDS.aisTargets,
    paint: {
      'circle-radius': 5,
      'circle-color': ['get', 'color'],
      'circle-stroke-color': '#E5CE9F',
      'circle-stroke-width': 1.6,
      'circle-opacity': 0.95,
    },
  });
}

function assessmentsToGeoJson(assessments: readonly ColregsCpaAssessment[]): {
  vesselLines: GeoJSON.FeatureCollection;
  cpaPoints: GeoJSON.FeatureCollection;
  dangerCones: GeoJSON.FeatureCollection;
  maneuverArrows: GeoJSON.FeatureCollection;
  aisTargets: GeoJSON.FeatureCollection;
} {
  const vesselLines: GeoJSON.Feature[] = [];
  const cpaPoints: GeoJSON.Feature[] = [];
  const dangerCones: GeoJSON.Feature[] = [];
  const maneuverArrows: GeoJSON.Feature[] = [];
  const aisTargets: GeoJSON.Feature[] = [];

  for (const a of assessments) {
    const color = a.riskLevel === 'critical' ? '#B9331C' : a.riskLevel === 'warning' ? '#B4996F' : '#0C539B';
    const fillColor = a.riskLevel === 'critical' ? '#B9331C' : '#B4996F';
    const lineColor = a.riskLevel === 'critical' ? '#FF6E54' : '#E5CE9F';

    vesselLines.push({
      type: 'Feature',
      properties: { mmsi: a.target.mmsi, color },
      geometry: { type: 'LineString', coordinates: [a.target.position, a.ownCpaPosition] },
    });

    cpaPoints.push(
      {
        type: 'Feature',
        properties: { mmsi: a.target.mmsi, color, label: 'own' },
        geometry: { type: 'Point', coordinates: a.ownCpaPosition },
      },
      {
        type: 'Feature',
        properties: { mmsi: a.target.mmsi, color, label: 'target' },
        geometry: { type: 'Point', coordinates: a.targetCpaPosition },
      }
    );

    dangerCones.push({
      type: 'Feature',
      properties: { mmsi: a.target.mmsi, fillColor, lineColor },
      geometry: { type: 'Polygon', coordinates: [a.dangerConePolygon] },
    });

    maneuverArrows.push({
      type: 'Feature',
      properties: { mmsi: a.target.mmsi, color },
      geometry: { type: 'LineString', coordinates: a.maneuverArrowPath },
    });

    aisTargets.push({
      type: 'Feature',
      properties: { mmsi: a.target.mmsi, color },
      geometry: { type: 'Point', coordinates: a.target.position },
    });
  }

  const fc = (features: GeoJSON.Feature[]): GeoJSON.FeatureCollection => ({ type: 'FeatureCollection', features });
  return {
    vesselLines: fc(vesselLines),
    cpaPoints: fc(cpaPoints),
    dangerCones: fc(dangerCones),
    maneuverArrows: fc(maneuverArrows),
    aisTargets: fc(aisTargets),
  };
}

export interface CpaRiskMapControlProps {
  map: maplibregl.Map | null;
  styleVersion: number;
  locale?: string;
  liveVessels: readonly LiveAisVesselTarget[];
  route: ComputedSeaRoute;
  vessel: VerifiedImoVessel | null;
  voyageProgress: number;
  onClose: () => void;
  enabled: boolean;
}

type AccuracyState =
  | { kind: 'loading' }
  | { kind: 'ok'; data: SeaTwinAccuracy }
  | { kind: 'unreachable' }
  | { kind: 'not_yet' };

type RouteCtxState =
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'ok'; ctx: ProjectionContext }
  | { kind: 'failed' };

function positiveRecordedDimension(value: number | null | undefined): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0;
}

export function toOwnShip(route: ComputedSeaRoute, vessel: VerifiedImoVessel | null, voyageProgress: number): OwnShipKinematicState | null {
  if (route.pathCoords.length < 2) return null;
  if (
    !vessel ||
    typeof vessel.serviceSpeedKnots !== 'number' ||
    !Number.isFinite(vessel.serviceSpeedKnots) ||
    vessel.serviceSpeedKnots <= 0
  ) {
    return null;
  }
  const idx = Math.min(
    route.pathCoords.length - 1,
    Math.max(0, Math.round(voyageProgress * Math.max(0, route.pathCoords.length - 1)))
  );
  const coord = route.pathCoords[idx];
  const nextCoord = route.pathCoords[Math.min(idx + 1, route.pathCoords.length - 1)];
  const dx = nextCoord[0] - coord[0];
  const dy = nextCoord[1] - coord[1];
  const cogDeg = Math.atan2(dx, dy) * 180 / Math.PI;
  return {
    position: [coord[0], coord[1]] as [number, number],
    cogDeg: ((cogDeg % 360) + 360) % 360,
    sogKnots: vessel.serviceSpeedKnots,
    loaMeters: positiveRecordedDimension(vessel.loaMeters),
    beamMeters: positiveRecordedDimension(vessel.beamMeters),
    draftMeters: positiveRecordedDimension(vessel.draftMeters),
  };
}

export function CpaRiskMapControl({
  map,
  styleVersion,
  locale,
  liveVessels,
  route,
  vessel,
  voyageProgress,
  onClose,
  enabled,
}: CpaRiskMapControlProps) {
  if (!enabled) return null;
  const c = COPY[pickLang(locale)];
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<Tab>('cards');
  const [horizon, setHorizon] = useState<SeaTwinHorizon | 0>(0);
  const [riskCards, setRiskCards] = useState<CpaRiskCard[]>([]);
  const [assessments, setAssessments] = useState<ColregsCpaAssessment[]>([]);
  const [isComputing, setIsComputing] = useState(false);
  const layersInitialized = useRef(false);
  const [acc, setAcc] = useState<AccuracyState>({ kind: 'loading' });
  const [routeCtx, setRouteCtx] = useState<RouteCtxState>({ kind: 'idle' });

  // Fetch accuracy data
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setAcc({ kind: 'loading' });
    void (async () => {
      let next: AccuracyState;
      try {
        const r = await fetch('/api/v1/sea-twin/accuracy', { headers: { Accept: 'application/json' } });
        const body = (await r.json().catch(() => null)) as (SeaTwinAccuracy & { ok?: boolean; error?: string }) | null;
        if (r.ok && body?.ok && Array.isArray(body.buckets)) next = { kind: 'ok', data: body };
        else if (body?.error === 'NOT_MEASURED_YET') next = { kind: 'not_yet' };
        else next = { kind: 'unreachable' };
      } catch {
        next = { kind: 'unreachable' };
      }
      if (!cancelled) setAcc(next);
    })();
    return () => { cancelled = true; };
  }, [open]);

  // Compute ownShip from route + voyageProgress (requires a selected vessel with recorded speed)
  const ownShip = useMemo(() => toOwnShip(route, vessel, voyageProgress), [route, vessel, voyageProgress]);

  // Fetch projection context when horizon is picked and ownShip is known
  useEffect(() => {
    if (!open || !ownShip || horizon === 0 || routeCtx.kind !== 'idle') return;
    setRouteCtx({ kind: 'loading' });
    loadClientProjectionContext()
      .then((ctx) => setRouteCtx({ kind: 'ok', ctx }))
      .catch(() => setRouteCtx({ kind: 'failed' }));
  }, [open, ownShip, horizon, routeCtx.kind]);

  // Offered horizons based on measured horizons in accuracy data
  const offeredHorizons = useMemo((): SeaTwinHorizon[] => {
    if (acc.kind !== 'ok') return [];
    const all = new Set<number>();
    for (const hs of Object.values(acc.data.measuredHorizons)) {
      for (const h of hs) all.add(h);
    }
    return SEA_TWIN_HORIZONS_H.filter((h) => all.has(h));
  }, [acc]);

  // Compute risk cards when inputs change
  useEffect(() => {
    if (!open || !ownShip || horizon === 0 || acc.kind !== 'ok' || routeCtx.kind === 'idle' || routeCtx.kind === 'loading') {
      setRiskCards([]);
      setAssessments([]);
      return;
    }
    if (!isCaelusFeatureFlag('sea_twin_beta')) {
      setRiskCards([]);
      setAssessments([]);
      return;
    }

    setIsComputing(true);
    const nowMs = Date.now();
    const flags = { sea_twin_beta: true };

    try {
      const cards = assessCpaRisk({
        ownShip,
        liveAisTargets: liveVessels.map((v) => ({
          mmsi: v.mmsi,
          imo: v.imo,
          name: v.name,
          position: [v.lon, v.lat] as [number, number],
          cogDeg: v.cog_deg,
          sogKnots: v.sog_knots,
          loaMeters: null,
          vesselTypeTr: v.vessel_type,
        })),
        seaTwinVessels: [],
        seaTwinAccuracy: acc.data,
        projectionContext: routeCtx.kind === 'ok' ? routeCtx.ctx : {},
        nowMs,
        horizonH: horizon,
        flags,
      });
      setRiskCards(cards);

      const assessed = liveVessels.map((v) =>
        evaluateColregsCpaTarget(ownShip, {
          mmsi: v.mmsi,
          imo: v.imo,
          name: v.name,
          position: [v.lon, v.lat] as [number, number],
          cogDeg: v.cog_deg,
          sogKnots: v.sog_knots,
          loaMeters: null,
          vesselTypeTr: v.vessel_type,
        })
      );
      setAssessments(assessed);
    } catch {
      setRiskCards([]);
      setAssessments([]);
    } finally {
      setIsComputing(false);
    }
  }, [open, horizon, ownShip, liveVessels, acc, routeCtx]);

  // Initialize map layers
  useEffect(() => {
    if (!map || !open) return;
    try {
      ensureCpaRiskLayers(map);
      layersInitialized.current = true;
    } catch {
      // Style may be reloading
    }
  }, [map, open]);

  // Update map data when assessments change
  useEffect(() => {
    if (!map || !open || !layersInitialized.current) return;
    try {
      const geo = assessmentsToGeoJson(assessments);
      (map.getSource(SRC_IDS.vesselLines) as maplibregl.GeoJSONSource | undefined)?.setData(geo.vesselLines);
      (map.getSource(SRC_IDS.cpaPoints) as maplibregl.GeoJSONSource | undefined)?.setData(geo.cpaPoints);
      (map.getSource(SRC_IDS.dangerCones) as maplibregl.GeoJSONSource | undefined)?.setData(geo.dangerCones);
      (map.getSource(SRC_IDS.maneuverArrows) as maplibregl.GeoJSONSource | undefined)?.setData(geo.maneuverArrows);
      (map.getSource(SRC_IDS.aisTargets) as maplibregl.GeoJSONSource | undefined)?.setData(geo.aisTargets);
    } catch {
      // Style may be reloading
    }
  }, [map, open, assessments, styleVersion]);

  // Clear layers on close
  useEffect(() => {
    if (!open && map && layersInitialized.current) {
      for (const id of Object.values(SRC_IDS)) {
        const src = map.getSource(id) as maplibregl.GeoJSONSource | undefined;
        src?.setData(EMPTY_GEOJSON);
      }
    }
  }, [open, map]);

  // Filter cards by selected horizon
  const filteredCards = useMemo(() => {
    if (horizon === 0) return riskCards;
    return filterRiskCardsByHorizon(riskCards, horizon);
  }, [riskCards, horizon]);

  const sortedCards = useMemo(() => sortRiskCardsByCpa(filteredCards), [filteredCards]);

  const tabBtn = useCallback((t: Tab, label: string) => (
    <button
      key={t}
      type="button"
      data-testid={'cpa-risk-tab-' + t}
      aria-pressed={tab === t}
      onClick={() => setTab(t)}
      style={{
        background: tab === t ? '#FBBF24' : 'transparent',
        color: tab === t ? '#1C1917' : '#FDE68A',
        border: '1px solid #FBBF24',
        borderRadius: '0px',
        padding: '3px 8px',
        fontSize: '11px',
        fontWeight: 700,
        cursor: 'pointer',
      }}
    >
      {label}
    </button>
  ), [tab]);

  const horizonBtn = useCallback((h: number) => {
    const measured = h === 0 || offeredHorizons.includes(h as SeaTwinHorizon);
    const active = horizon === h;
    return (
      <button
        key={h}
        type="button"
        data-testid={'cpa-risk-horizon-' + h}
        disabled={!measured}
        aria-pressed={active}
        title={measured ? undefined : c.notMeasured}
        onClick={() => setHorizon(h as SeaTwinHorizon | 0)}
        style={{
          background: active ? '#FBBF24' : 'transparent',
          color: active ? '#1C1917' : measured ? '#FDE68A' : '#A8A29E',
          border: '1px solid ' + (measured ? '#FBBF24' : '#57534E'),
          borderRadius: '0px',
          padding: '4px 8px',
          fontSize: '11px',
          fontWeight: 700,
          cursor: measured ? 'pointer' : 'not-allowed',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
        }}
      >
        <span>{h === 0 ? c.horizonNow : c.horizonHours(h)}</span>
        {!measured && <span style={{ fontSize: '10px', fontWeight: 400 }}>{c.notMeasured}</span>}
      </button>
    );
  }, [horizon, offeredHorizons, c]);

  const riskCardRow = useCallback((card: CpaRiskCard, idx: number) => {
    const color = riskLevelColor(card.riskLevel);
    return (
      <div
        key={card.mmsi + '-' + card.horizonH + '-' + idx}
        data-testid={'cpa-risk-card-' + card.mmsi}
        data-situation={card.situation}
        data-responsibility={card.responsibility}
        style={{
          border: '1px solid ' + color + '40',
          borderRadius: '0px',
          padding: '8px',
          marginBottom: '6px',
          background: 'rgba(0,0,0,0.3)',
        }}
      >
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr 1fr 1fr', gap: '4px', fontSize: '11px' }}>
          <div style={{ fontWeight: 700, color: '#FDE68A' }}>
            {card.mmsi} / {card.name}
          </div>
          <div style={{ color: color, fontWeight: 700 }}>
            {card.cpaNm.toFixed(2)} nm
          </div>
          <div>
            {card.tcpaMinutes.toFixed(1)} dk
          </div>
          <div style={{ color: '#A8A29E' }}>
            {methodLabel(card.method, c)}
          </div>
          <div style={{ color: '#D6D3D1', fontSize: '10px' }}>
            {formatErrorBand(card.errorBand, c)}
          </div>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr 1fr 1fr', gap: '4px', marginTop: '6px', fontSize: '11px' }}>
          <div style={{ color: riskLevelColor(card.riskLevel), fontWeight: 700 }}>
            {riskLevelLabel(card.riskLevel, c)}
          </div>
          <div style={{ color: '#E7E5E4' }}>
            {situationLabel(card.situation, c)}
          </div>
          <div style={{ color: card.responsibility === 'give_way' ? '#B9331C' : card.responsibility === 'stand_on' ? '#0C539B' : '#A8A29E', fontWeight: 600 }}>
            {responsibilityLabel(card.responsibility, c)}
          </div>
          <div style={{ color: '#A8A29E', fontSize: '10px' }}>
            {card.source === 'live_ais_colregs' ? c.liveAis : c.seaTwinProjected}
          </div>
          <div style={{ color: '#78716C', fontSize: '10px', textAlign: 'right' }}>
            {formatTimestamp(card.timestamp)}
          </div>
        </div>
      </div>
    );
  }, [c]);

  const handleToggle = useCallback(() => {
    setOpen((prev) => {
      const next = !prev;
      if (!next) setHorizon(0);
      return next;
    });
  }, []);

  if (!open && !isCaelusFeatureFlag('sea_twin_beta')) {
    // Still render toggle button even when closed, so user can open it
  }

  // Sits left of the Sea Twin column (right 12, drawer 360 wide) so both drawers can be open without covering each other.
  return (
    <div
      data-testid="cpa-risk-map-control"
      style={{ position: 'absolute', right: 'min(384px, calc(100% - 200px))', bottom: 132, zIndex: 12, display: 'flex', flexDirection: 'column-reverse', alignItems: 'flex-end', gap: 6 }}
    >
      <button
        type="button"
        data-testid="cpa-risk-toggle"
        aria-expanded={open}
        onClick={handleToggle}
        style={{
          background: open ? '#FBBF24' : 'rgba(0, 0, 0, 0.86)',
          color: open ? '#1C1917' : '#FDE68A',
          border: '1px solid #FBBF24',
          borderRadius: '0px',
          padding: '6px 10px',
          fontSize: '12px',
          fontWeight: 700,
          cursor: 'pointer',
        }}
      >
        {c.btn}
      </button>
      {open && (
        <aside
          data-testid="cpa-risk-drawer"
          aria-label={c.title}
          style={{
            width: 420,
            maxHeight: 'min(520px, 65vh)',
            overflowY: 'auto',
            background: 'rgba(12, 10, 6, 0.95)',
            border: '1px solid #FBBF24',
            borderRadius: '0px',
            padding: '10px',
            color: '#F5F5F4',
            fontSize: '12px',
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
            <strong style={{ color: '#FDE68A' }}>{c.title}</strong>
            <button
              type="button"
              onClick={() => { setOpen(false); onClose(); }}
              style={{ background: 'transparent', color: '#D6D3D1', border: '1px solid #57534E', borderRadius: '0px', padding: '2px 6px', fontSize: '11px', cursor: 'pointer' }}
            >
              {c.close}
            </button>
          </div>

          <div style={{ display: 'flex', gap: 6, marginBottom: 4 }}>
            {tabBtn('cards', c.tabCards)}
            {tabBtn('map', c.tabMap)}
          </div>

          <div role="group" aria-label={c.measuredOnly} style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginBottom: 8 }}>
            {([0, ...SEA_TWIN_HORIZONS_H] as const).map(horizonBtn)}
          </div>

          {acc.kind === 'loading' && <span style={{ color: '#A8A29E' }}>{c.loading}</span>}
          {acc.kind === 'unreachable' && <span style={{ color: '#FCD34D' }}>Doğruluk verilerine ulaşılamadı.</span>}
          {acc.kind === 'not_yet' && <span style={{ color: '#FCD34D' }}>Henüz ölçülmüş tahmin yok.</span>}

          {tab === 'cards' && (
            <>
              {!ownShip ? (
                <span data-testid="cpa-risk-no-data" style={{ color: '#FCD34D', fontWeight: 600 }}>
                  {c.noOwnShip}
                </span>
              ) : (
                <>
                  {horizon === 0 && acc.kind === 'ok' && (
                    <span style={{ color: '#A8A29E', fontSize: '11px' }}>
                      {c.horizonNow} — {c.tabCards} {c.horizonHours(1)}–{c.horizonHours(48)} için ufuk seçin.
                    </span>
                  )}
                  {horizon !== 0 && sortedCards.length === 0 && !isComputing && (
                    <span data-testid="cpa-risk-no-data" style={{ color: '#FCD34D', fontWeight: 600 }}>
                      {c.noData}
                    </span>
                  )}
                  {isComputing && <span style={{ color: '#A8A29E' }}>{c.loading}</span>}
                  {sortedCards.map(riskCardRow)}
                </>
              )}
            </>
          )}

          {tab === 'map' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {!ownShip && (
                <span data-testid="cpa-risk-no-data" style={{ color: '#FCD34D', fontWeight: 600 }}>
                  {c.noOwnShip}
                </span>
              )}
              <div style={{ color: '#E7E5E4', fontWeight: 600, fontSize: '11px' }}>
                {assessments.length} hedef değerlendirildi — {assessments.filter(a => a.riskLevel === 'critical').length} kritik, {assessments.filter(a => a.riskLevel === 'warning').length} uyarı
              </div>
              <div style={{ color: '#A8A29E', fontSize: '10px' }}>
                Kırmızı = kritik (CPA ≤ 0.65 nm, TCPA ≤ 18 dk) · Turuncu = uyarı (CPA ≤ 1.5 nm, TCPA ≤ 35 dk) · Mavi = güvenli
              </div>
              <div style={{ color: '#A8A29E', fontSize: '10px' }}>
                Çizgiler: kendi gemiden hedefe · Noktalar: CPA kesişim noktaları · Koniler: 3B çarpışma tehlike alanları · Oklar: manevra tavsiyesi
              </div>
              {ownShip && assessments.length === 0 && horizon !== 0 && !isComputing && (
                <span style={{ color: '#FCD34D' }}>{c.noData}</span>
              )}
            </div>
          )}

          <span style={{ color: '#A8A29E', fontSize: '11px', marginTop: 4, borderTop: '1px solid #292524', paddingTop: 4 }}>
            {c.measuredOnly}: {offeredHorizons.map(h => c.horizonHours(h)).join(', ')}
          </span>
        </aside>
      )}
    </div>
  );
}


export function isCpaRiskEnabled(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const flags = readBrowserFeatureFlags();
    return flags.sea_twin_beta === true;
  } catch {
    return false;
  }
}
