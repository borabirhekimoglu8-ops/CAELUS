import React, { useMemo, useState } from 'react';
import { useCaelus } from '../../platform/CaelusContext';
import type { CalcEvidence } from '../../platform/types';
import { VERIFIED_MARITIME_PORTS, type MaritimePort } from '../../data/portsRegistry';
import {
  DataTable,
  FreshnessBadge,
  Kpis,
  Note,
  Pill,
  ScreenRoot,
  Section,
  SelectField,
  SliderField,
  fmtEur,
  fmtInt,
  fmtNum,
  fmtPct,
  fmtSignedEur,
} from '../primitives';
import {
  HUB_ASSUMPTION_NOTE_TR,
  evaluateHubSpokeNetwork,
  type NetworkLeg,
} from '../../engines/strategy/hubSpoke';
import { REL_REFERENCE, calcProv } from '../../screens/commercial/shared';
import { haversineNm } from '../../routing/maritimeSeaRouter';
import { pickLocaleText, useI18n } from '../../i18n';
import { useFinding, useOnPage } from '../../screens/finding';
import { COMPANY_FINDINGS } from '../../screens/companyFindings';
import { NetworkPicture } from '../../screens/horizon/Picture';
import { fmtLocaleInt, fmtLocalePct } from '../../screens/screenLocale';

/** The town alone: "Istanbul (Ambarli / Sarayburnu)" is Istanbul in a heading and on the drawing. */
const shortName = (p: MaritimePort) => p.name.split(/ \/ | \(/)[0];

function pickDefaultPorts(originCode: string, destCode: string, feederCount: number): MaritimePort[] {
  const pool = [...VERIFIED_MARITIME_PORTS];
  const preferred: MaritimePort[] = [];
  const push = (p?: MaritimePort) => {
    if (p && !preferred.some((x) => x.unlocode === p.unlocode)) preferred.push(p);
  };
  push(pool.find((p) => p.unlocode === originCode));
  push(pool.find((p) => p.unlocode === destCode));
  const hub = preferred[0];
  const byDistance = hub
    ? [...pool].sort(
        (a, b) => haversineNm([hub.lon, hub.lat], [a.lon, a.lat]) - haversineNm([hub.lon, hub.lat], [b.lon, b.lat])
      )
    : pool;
  for (const p of byDistance) {
    if (preferred.length >= feederCount + 1) break;
    push(p);
  }
  return preferred.slice(0, Math.max(3, feederCount + 1));
}

export const HubSpokeNetworkDesigner: React.FC = () => {
  const { t, locale } = useI18n();
  const ctx = useCaelus();
  const [feederCount, setFeederCount] = useState<number>(5);
  const [transferPenaltyMin, setTransferPenaltyMin] = useState<number>(35);
  const [demandPerPair, setDemandPerPair] = useState<number>(150);

  const networkPorts = useMemo(
    () => pickDefaultPorts(ctx.route.origin.unlocode, ctx.route.destination.unlocode, feederCount),
    [ctx.route.origin.unlocode, ctx.route.destination.unlocode, feederCount]
  );

  const [hubCode, setHubCode] = useState<string>(ctx.route.origin.unlocode);
  const effectiveHubCode = networkPorts.some((p) => p.unlocode === hubCode)
    ? hubCode
    : networkPorts[0].unlocode;

  const result = useMemo(
    () =>
      evaluateHubSpokeNetwork({
        ports: networkPorts,
        hubUnlocode: effectiveHubCode,
        speedKnots: ctx.params.speedKnots,
        turnaroundMinutes: ctx.evalBundle.optimization.turnaroundMinutes,
        transferPenaltyMinutes: transferPenaltyMin,
        fuelBurnKgPerHour: ctx.vessel ? ctx.vessel.fuelBurnKgPerHourAtService : 0,
        fuelPriceEurPerTon: ctx.params.fuelPriceEurPerTon,
        dailyFrequencyPerLink: ctx.evalBundle.optimization.recommendedDailyRoundTrips,
        demandPerPairPax: demandPerPair,
        vesselPaxCapacity: ctx.vessel ? ctx.vessel.paxCapacity : 0,
      }),
    [
      networkPorts,
      effectiveHubCode,
      ctx.params.speedKnots,
      ctx.params.fuelPriceEurPerTon,
      ctx.evalBundle.optimization.turnaroundMinutes,
      ctx.evalBundle.optimization.recommendedDailyRoundTrips,
      ctx.vessel,
      transferPenaltyMin,
      demandPerPair,
    ]
  );

  const say = COMPANY_FINDINGS[locale].hub;
  const onPage = useOnPage();
  useFinding({
    title: result.fuelSavingPct > 0 ? say.better(shortName(result.hub), fmtLocalePct(result.fuelSavingPct, 0, locale)) : say.direct,
    lead: say.lines(String(result.direct.linkCount), String(result.hubSpoke.linkCount), fmtLocaleInt(result.delta.avgTravelMinutes, locale)),
  });
  const harbour = (p: MaritimePort) => ({ id: p.unlocode, name: shortName(p), lat: p.lat, lon: p.lon });

  const assumptionNote = pickLocaleText(
    {
      tr: HUB_ASSUMPTION_NOTE_TR,
      en: 'Transfer wait penalty, fuel burn rate, and feeder load-factor assumptions belong to the CAELUS design model; validate against an operational corridor study.',
      el: 'Οι παραδοχές αναμονής μετεπιβίβασης, κατανάλωσης καυσίμων και πληρότητας τροφοδότη ανήκουν στο μοντέλο σχεδιασμού CAELUS· επαληθεύστε με μελέτη γραμμής.',
      fr: 'Les hypothèses de correspondance, consommation carburant et remplissage feeder relèvent du modèle CAELUS ; à valider par une étude de ligne.',
    },
    locale
  );

  const minUnit = pickLocaleText({ tr: 'dk', en: 'min', el: 'λεπτά', fr: 'min' }, locale);
  const ptsUnit = pickLocaleText({ tr: 'puan', en: 'pts', el: 'μον.', fr: 'pts' }, locale);
  const vesselDaysUnit = pickLocaleText(
    { tr: 'gemi-gün', en: 'vessel-days', el: 'πλοιο-ημέρες', fr: 'jours-navire' },
    locale
  );

  const prov = calcProv(
    ctx,
    pickLocaleText(
      {
        tr: 'Hub-and-Spoke Filo Ağı Modeli',
        en: 'Hub-and-Spoke Fleet Network Model',
        el: 'Μοντέλο Δικτύου Στόλου Hub-and-Spoke',
        fr: 'Modèle de réseau de flotte Hub-and-Spoke',
      },
      locale
    ),
    REL_REFERENCE
  );

  const summaryEvidence: CalcEvidence = {
    titleTr: pickLocaleText(
      {
        tr: 'Aktarma merkezi (Hub) vs Direkt (Point-to-Point) karşılaştırması',
        en: 'Hub-and-Spoke vs Direct (Point-to-Point) comparison',
        el: 'Σύγκριση Hub-and-Spoke έναντι Απευθείας (Point-to-Point)',
        fr: 'Comparaison Hub-and-Spoke vs Direct (Point à Point)',
      },
      locale
    ),
    formulaTr: pickLocaleText(
      {
        tr: 'Direkt hat sayısı = n(n−1)/2 · Hub-Spoke hat sayısı = n−1',
        en: 'Direct routes = n(n−1)/2 · Hub-Spoke routes = n−1',
        el: 'Απευθείας γραμμές = n(n−1)/2 · Γραμμές Hub-Spoke = n−1',
        fr: 'Lignes directes = n(n−1)/2 · Lignes Hub-Spoke = n−1',
      },
      locale
    ),
    inputs: [
      {
        labelTr: pickLocaleText(
          { tr: 'Ağdaki liman sayısı (n)', en: 'Ports in network (n)', el: 'Λιμένες στο δίκτυο (n)', fr: 'Ports dans le réseau (n)' },
          locale
        ),
        value: result.portCount,
      },
      {
        labelTr: pickLocaleText(
          { tr: 'Seçili aktarma merkezi', en: 'Selected hub port', el: 'Επιλεγμένος κόμβος (Hub)', fr: 'Port pivot (Hub) sélectionné' },
          locale
        ),
        value: `${result.hub.name} (${result.hub.unlocode})`,
      },
      {
        labelTr: pickLocaleText(
          { tr: 'Servis hızı', en: 'Service speed', el: 'Υπηρεσιακή ταχύτητα', fr: 'Vitesse de service' },
          locale
        ),
        value: ctx.params.speedKnots,
        unit: 'kn',
      },
      {
        labelTr: pickLocaleText(
          { tr: 'Yakıt fiyatı', en: 'Fuel price', el: 'Τιμή καυσίμου', fr: 'Prix du carburant' },
          locale
        ),
        value: ctx.params.fuelPriceEurPerTon,
        unit: pickLocaleText({ tr: '€/ton', en: '€/t', el: '€/τόνο', fr: '€/t' }, locale),
      },
      {
        labelTr: pickLocaleText(
          { tr: 'Aktarma bekleme cezası', en: 'Transfer wait penalty', el: 'Ποινή αναμονής μετεπιβίβασης', fr: 'Pénalité d’attente en correspondance' },
          locale
        ),
        value: transferPenaltyMin,
        unit: minUnit,
      },
    ],
    steps: [
      {
        labelTr: pickLocaleText(
          { tr: 'Direkt günlük yakıt', en: 'Direct daily fuel', el: 'Ημερήσια καύσιμα απευθείας', fr: 'Carburant quotidien direct' },
          locale
        ),
        expression: pickLocaleText(
          {
            tr: `${result.direct.linkCount} hat · ${fmtNum(result.direct.dailyTotalNm, 0)} NM`,
            en: `${result.direct.linkCount} links · ${fmtNum(result.direct.dailyTotalNm, 0)} NM`,
            el: `${result.direct.linkCount} συνδέσεις · ${fmtNum(result.direct.dailyTotalNm, 0)} NM`,
            fr: `${result.direct.linkCount} liaisons · ${fmtNum(result.direct.dailyTotalNm, 0)} NM`,
          },
          locale
        ),
        value: fmtEur(result.direct.dailyFuelCostEur),
      },
      {
        labelTr: pickLocaleText(
          { tr: 'Hub-Spoke günlük yakıt', en: 'Hub-Spoke daily fuel', el: 'Ημερήσια καύσιμα Hub-Spoke', fr: 'Carburant quotidien Hub-Spoke' },
          locale
        ),
        expression: pickLocaleText(
          {
            tr: `${result.hubSpoke.linkCount} besleyici · ${fmtNum(result.hubSpoke.dailyTotalNm, 0)} NM`,
            en: `${result.hubSpoke.linkCount} feeders · ${fmtNum(result.hubSpoke.dailyTotalNm, 0)} NM`,
            el: `${result.hubSpoke.linkCount} τροφοδότες · ${fmtNum(result.hubSpoke.dailyTotalNm, 0)} NM`,
            fr: `${result.hubSpoke.linkCount} liaisons feeder · ${fmtNum(result.hubSpoke.dailyTotalNm, 0)} NM`,
          },
          locale
        ),
        value: fmtEur(result.hubSpoke.dailyFuelCostEur),
      },
    ],
    resultLabelTr: pickLocaleText(
      { tr: 'Günlük yakıt farkı', en: 'Daily fuel delta', el: 'Ημερήσια διαφορά καυσίμων', fr: 'Écart carburant quotidien' },
      locale
    ),
    resultValue: `${fmtSignedEur(result.delta.dailyFuelCostEur)} (${fmtPct(result.fuelSavingPct, 1)} ${pickLocaleText(
      { tr: 'tasarruf', en: 'savings', el: 'εξοικονόμηση', fr: 'd’économie' },
      locale
    )})`,
    basisTr: assumptionNote,
  };

  const cx = 180;
  const cy = 80;
  const rx = 128;
  const ry = 56;

  const compareRows = [
    {
      id: 'links',
      label: pickLocaleText(
        { tr: 'Gereken hat sayısı', en: 'Required routes', el: 'Απαιτούμενες γραμμές', fr: 'Lignes requises' },
        locale
      ),
      direct: fmtInt(result.direct.linkCount),
      hub: fmtInt(result.hubSpoke.linkCount),
      delta: `${result.delta.linkCount >= 0 ? '+' : ''}${result.delta.linkCount}`,
    },
    {
      id: 'vessels',
      label: pickLocaleText(
        { tr: 'Filo ihtiyacı (gemi-gün)', en: 'Fleet need (vessel-days)', el: 'Ανάγκη στόλου (πλοιο-ημέρες)', fr: 'Besoin flotte (jours-navire)' },
        locale
      ),
      direct: fmtNum(result.direct.vesselDaysRequired, 2),
      hub: fmtNum(result.hubSpoke.vesselDaysRequired, 2),
      delta: `${result.delta.vesselDaysRequired >= 0 ? '+' : ''}${fmtNum(result.delta.vesselDaysRequired, 2)}`,
    },
    {
      id: 'nm',
      label: pickLocaleText(
        { tr: 'Günlük seyir (NM)', en: 'Daily distance (NM)', el: 'Ημερήσια απόσταση (NM)', fr: 'Distance quotidienne (NM)' },
        locale
      ),
      direct: fmtNum(result.direct.dailyTotalNm, 0),
      hub: fmtNum(result.hubSpoke.dailyTotalNm, 0),
      delta: `${result.delta.dailyTotalNm >= 0 ? '+' : ''}${fmtNum(result.delta.dailyTotalNm, 0)}`,
    },
    {
      id: 'fuel',
      label: pickLocaleText(
        { tr: 'Günlük yakıt (€)', en: 'Daily fuel (€)', el: 'Ημερήσια καύσιμα (€)', fr: 'Carburant quotidien (€)' },
        locale
      ),
      direct: fmtEur(result.direct.dailyFuelCostEur),
      hub: fmtEur(result.hubSpoke.dailyFuelCostEur),
      delta: fmtSignedEur(result.delta.dailyFuelCostEur),
    },
    {
      id: 'load',
      label: pickLocaleText(
        { tr: 'Ortalama doluluk (%)', en: 'Average load factor (%)', el: 'Μέση πληρότητα (%)', fr: 'Remplissage moyen (%)' },
        locale
      ),
      direct: fmtPct(result.direct.avgLoadFactorPct, 1),
      hub: fmtPct(result.hubSpoke.avgLoadFactorPct, 1),
      delta: `${result.delta.avgLoadFactorPct >= 0 ? '+' : ''}${fmtNum(result.delta.avgLoadFactorPct, 1)} ${ptsUnit}`,
    },
    {
      id: 'travel',
      label: pickLocaleText(
        { tr: 'Ort. yolculuk süresi (dk)', en: 'Avg. travel time (min)', el: 'Μέσος χρόνος ταξιδιού (λεπτά)', fr: 'Temps de trajet moy. (min)' },
        locale
      ),
      direct: `${fmtInt(result.direct.avgTravelMinutes)} ${minUnit}`,
      hub: `${fmtInt(result.hubSpoke.avgTravelMinutes)} ${minUnit}`,
      delta: `${result.delta.avgTravelMinutes >= 0 ? '+' : ''}${result.delta.avgTravelMinutes} ${minUnit}`,
    },
  ];

  return (
    <ScreenRoot testId="screen-hub">
      <Section
        title={t('ui.hubSpokeTitle')}
        subtitle={pickLocaleText(
          {
            tr: 'Yeni aktarma merkezi eklemenin tüm filo ağına etkisi (direkt ağa kıyasla)',
            en: 'Fleet-wide network effect of adding a transfer hub (vs. direct point-to-point)',
            el: 'Επίδραση προσθήκης κόμβου μετεπιβίβασης σε ολόκληρο το δίκτυο στόλου',
            fr: 'Impact sur le réseau de flotte de l’ajout d’un hub (vs réseau direct)',
          },
          locale
        )}
        right={
          <Pill tone={result.fuelSavingPct > 0 ? 'ok' : 'warn'}>
            {fmtPct(result.linkReductionPct, 0)} {t('ui.fewerRoutesSuffix')}
          </Pill>
        }
      >
        <Note>{assumptionNote}</Note>
        <SelectField
          label={pickLocaleText(
            { tr: 'Aktarma merkezi (Hub) limanı', en: 'Transfer hub port', el: 'Λιμένας κόμβος (Hub)', fr: 'Port pivot (Hub)' },
            locale
          )}
          value={effectiveHubCode}
          options={networkPorts.map((p) => ({ value: p.unlocode, labelTr: `${p.name} (${p.unlocode})` }))}
          onChange={setHubCode}
        />
        <SliderField
          label={pickLocaleText(
            { tr: 'Besleyici (Feeder) liman sayısı', en: 'Feeder port count', el: 'Αριθμός λιμένων τροφοδοτών', fr: 'Nombre de ports feeder' },
            locale
          )}
          value={feederCount}
          min={2}
          max={8}
          step={1}
          unit={pickLocaleText({ tr: 'liman', en: 'ports', el: 'λιμένες', fr: 'ports' }, locale)}
          onChange={setFeederCount}
        />
        <SliderField
          label={pickLocaleText(
            { tr: 'Aktarma bekleme cezası', en: 'Transfer wait penalty', el: 'Ποινή αναμονής μετεπιβίβασης', fr: 'Pénalité d’attente correspondance' },
            locale
          )}
          value={transferPenaltyMin}
          min={15}
          max={90}
          step={5}
          unit={minUnit}
          onChange={setTransferPenaltyMin}
        />
        <SliderField
          label={pickLocaleText(
            { tr: 'Liman çifti başı günlük talep', en: 'Daily demand per port pair', el: 'Ημερήσια ζήτηση ανά ζεύγος λιμένων', fr: 'Demande quotidienne par paire de ports' },
            locale
          )}
          value={demandPerPair}
          min={40}
          max={320}
          step={10}
          unit={pickLocaleText({ tr: 'yolcu', en: 'pax', el: 'επιβ.', fr: 'pax' }, locale)}
          onChange={setDemandPerPair}
        />
      </Section>

      <Section title={t('ui.topologySummaryTitle')}>
        <div aria-live="polite" className="cx-stack-sm">
          <Kpis
            items={[
              {
                labelTr: pickLocaleText(
                  { tr: 'Hat sayısı (Hub / Direkt)', en: 'Route count (Hub / Direct)', el: 'Γραμμές (Hub / Απευθείας)', fr: 'Lignes (Hub / Direct)' },
                  locale
                ),
                value: `${result.hubSpoke.linkCount} / ${result.direct.linkCount}`,
                sub: pickLocaleText(
                  {
                    tr: `−${fmtPct(result.linkReductionPct, 0)} hat karmaşıklığı`,
                    en: `−${fmtPct(result.linkReductionPct, 0)} route complexity`,
                    el: `−${fmtPct(result.linkReductionPct, 0)} πολυπλοκότητα γραμμών`,
                    fr: `−${fmtPct(result.linkReductionPct, 0)} complexité réseau`,
                  },
                  locale
                ),
              },
              {
                labelTr: pickLocaleText(
                  { tr: 'Günlük yakıt farkı', en: 'Daily fuel delta', el: 'Ημερήσια διαφορά καυσίμων', fr: 'Écart carburant quotidien' },
                  locale
                ),
                value: fmtSignedEur(result.delta.dailyFuelCostEur),
                sub: `${pickLocaleText({ tr: 'Tasarruf', en: 'Savings', el: 'Εξοικονόμηση', fr: 'Économie' }, locale)} ${fmtPct(result.fuelSavingPct, 1)}`,
              },
              {
                labelTr: pickLocaleText(
                  { tr: 'Filo ihtiyacı (Hub)', en: 'Fleet need (Hub)', el: 'Ανάγκη στόλου (Hub)', fr: 'Besoin flotte (Hub)' },
                  locale
                ),
                value: `${fmtNum(result.hubSpoke.vesselDaysRequired, 2)} ${vesselDaysUnit}`,
                sub: `${pickLocaleText({ tr: 'Direkt', en: 'Direct', el: 'Απευθείας', fr: 'Direct' }, locale)}: ${fmtNum(result.direct.vesselDaysRequired, 2)}`,
              },
              {
                labelTr: pickLocaleText(
                  { tr: 'Ort. aktarma gecikmesi', en: 'Avg. transfer delay', el: 'Μέση καθυστέρηση μετεπιβίβασης', fr: 'Délai moy. de correspondance' },
                  locale
                ),
                value: `+${result.delta.avgTravelMinutes} ${minUnit}`,
                sub: `${pickLocaleText({ tr: 'Doluluk', en: 'Load', el: 'Πληρότητα', fr: 'Remplissage' }, locale)} ${fmtPct(result.hubSpoke.avgLoadFactorPct, 1)}`,
              },
            ]}
          />

          {onPage ? (
            <NetworkPicture label={t('ui.hubSpokeTitle')} hub={harbour(result.hub)} spokes={result.spokes.map(harbour)} />
          ) : (
            <svg
              viewBox="0 0 360 160"
              className="cx-chart"
              role="img"
              aria-label={pickLocaleText(
                {
                  tr: `${result.hub.name} aktarma merkezi ve ${result.spokes.length} besleyici liman ağı`,
                  en: `${result.hub.name} transfer hub and ${result.spokes.length} feeder port network`,
                  el: `Κόμβος ${result.hub.name} και δίκτυο ${result.spokes.length} λιμένων τροφοδοτών`,
                  fr: `Hub ${result.hub.name} et réseau de ${result.spokes.length} ports feeder`,
                },
                locale
              )}
              style={{ background: 'var(--cx-panel)', border: '1px solid var(--cx-line)', borderRadius: 8 }}
            >
              {result.spokes.map((s, idx) => {
                const angle = (idx / Math.max(1, result.spokes.length)) * Math.PI * 2 - Math.PI / 2;
                const x = cx + Math.cos(angle) * rx;
                const y = cy + Math.sin(angle) * ry;
                return (
                  <g key={s.unlocode}>
                    <line x1={cx} y1={cy} x2={x} y2={y} stroke="#38BDF8" strokeOpacity="0.45" strokeWidth="1.4" />
                    <circle cx={x} cy={y} r="5" fill="#38BDF8" stroke="#070D19" strokeWidth="1" />
                    <text
                      x={x}
                      y={y + (y < cy ? -9 : 14)}
                      textAnchor="middle"
                      fontSize="8.5"
                      fill="#CBD5E1"
                    >
                      {s.unlocode}
                    </text>
                  </g>
                );
              })}
              <circle cx={cx} cy={cy} r="10" fill="#6366F1" stroke="#38BDF8" strokeWidth="2" />
              <text x={cx} y={cy + 3} textAnchor="middle" fontSize="7.5" fontWeight="700" fill="#F8FAFC">
                {t('ui.labelHub')}
              </text>
              <text x={cx} y={cy + 21} textAnchor="middle" fontSize="8.5" fontWeight="600" fill="#F1F5F9">
                {result.hub.unlocode}
              </text>
            </svg>
          )}
          <FreshnessBadge provenance={prov} evidence={summaryEvidence} />
        </div>
      </Section>

      <Section title={t('ui.fleetNetworkEffectTitle')}>
        <DataTable
          testId="hub-compare-table"
          columns={[
            {
              key: 'm',
              headerTr: pickLocaleText({ tr: 'Metrik', en: 'Metric', el: 'Δείκτης', fr: 'Indicateur' }, locale),
              widthPct: 37,
              render: (r) => r.label,
            },
            {
              key: 'd',
              headerTr: pickLocaleText({ tr: 'Direkt', en: 'Direct', el: 'Απευθείας', fr: 'Direct' }, locale),
              numeric: true,
              widthPct: 21,
              render: (r) => r.direct,
            },
            { key: 'h', headerTr: 'Hub-Spoke', numeric: true, widthPct: 21, render: (r) => r.hub },
            {
              key: 'dl',
              headerTr: pickLocaleText({ tr: 'Fark (Δ)', en: 'Delta (Δ)', el: 'Διαφορά (Δ)', fr: 'Écart (Δ)' }, locale),
              numeric: true,
              widthPct: 21,
              render: (r) => r.delta,
            },
          ]}
          rows={compareRows}
          rowKey={(r) => r.id}
          rowProvenance={() => prov}
          rowEvidence={() => summaryEvidence}
        />
      </Section>

      <Section
        title={t('ui.feederRoutesTitle')}
        subtitle={pickLocaleText(
          {
            tr: `${result.hub.name} merkezli ${result.legs.length} besleyici bacak`,
            en: `${result.legs.length} feeder legs radiating from ${result.hub.name}`,
            el: `${result.legs.length} τροφοδοτικά σκέλη από τον κόμβο ${result.hub.name}`,
            fr: `${result.legs.length} liaisons feeder au départ de ${result.hub.name}`,
          },
          locale
        )}
      >
        <DataTable<NetworkLeg>
          testId="hub-legs-table"
          columns={[
            {
              key: 'to',
              headerTr: pickLocaleText({ tr: 'Liman', en: 'Port', el: 'Λιμένας', fr: 'Port' }, locale),
              widthPct: 36,
              render: (l) => `${l.to.name}`,
            },
            {
              key: 'nm',
              headerTr: pickLocaleText({ tr: 'Mesafe', en: 'Distance', el: 'Απόσταση', fr: 'Distance' }, locale),
              numeric: true,
              widthPct: 18,
              render: (l) => `${fmtNum(l.distanceNm, 1)} NM`,
            },
            {
              key: 'load',
              headerTr: pickLocaleText({ tr: 'Doluluk', en: 'Load', el: 'Πληρότητα', fr: 'Rempl.' }, locale),
              numeric: true,
              widthPct: 20,
              render: (l) => fmtPct(l.loadFactorPct, 0),
            },
            {
              key: 'fuel',
              headerTr: pickLocaleText({ tr: 'Gün. yakıt', en: 'Daily fuel', el: 'Ημερ. καύσιμα', fr: 'Carb./j' }, locale),
              numeric: true,
              widthPct: 26,
              render: (l) => fmtEur(l.dailyFuelCostEur),
            },
          ]}
          rows={result.legs}
          rowKey={(l) => l.id}
          rowProvenance={() => prov}
          rowEvidence={(l) => ({
            titleTr: pickLocaleText(
              {
                tr: `${l.from.unlocode} ↔ ${l.to.unlocode} besleyici hattı`,
                en: `${l.from.unlocode} ↔ ${l.to.unlocode} feeder leg`,
                el: `Τροφοδοτική γραμμή ${l.from.unlocode} ↔ ${l.to.unlocode}`,
                fr: `Liaison feeder ${l.from.unlocode} ↔ ${l.to.unlocode}`,
              },
              locale
            ),
            formulaTr: pickLocaleText(
              {
                tr: 'Günlük yakıt = (2 × Mesafe / Hız × Frekans) × Saatlik tüketim × Yakıt fiyatı',
                en: 'Daily fuel = (2 × Distance / Speed × Frequency) × Hourly burn × Fuel price',
                el: 'Ημερήσια καύσιμα = (2 × Απόσταση / Ταχύτητα × Συχνότητα) × Ωριαία κατανάλωση × Τιμή καυσίμου',
                fr: 'Carburant quotidien = (2 × Distance / Vitesse × Fréquence) × Conso horaire × Prix carburant',
              },
              locale
            ),
            inputs: [
              {
                labelTr: pickLocaleText(
                  { tr: 'Tek yön mesafe (kıyı faktörlü)', en: 'One-way distance (coastal factor)', el: 'Απόσταση μονής διαδρομής', fr: 'Distance aller simple (facteur côtier)' },
                  locale
                ),
                value: l.distanceNm,
                unit: 'NM',
              },
              {
                labelTr: pickLocaleText(
                  { tr: 'Tek yön süre', en: 'One-way transit time', el: 'Χρόνος μονής διαδρομής', fr: 'Durée aller simple' },
                  locale
                ),
                value: `${Math.round(l.oneWayHours * 60)} ${minUnit}`,
              },
              {
                labelTr: pickLocaleText(
                  { tr: 'Günlük yolcu akışı', en: 'Daily passenger flow', el: 'Ημερήσια ροή επιβατών', fr: 'Flux passagers quotidien' },
                  locale
                ),
                value: fmtInt(l.dailyPaxFlow),
              },
            ],
            resultLabelTr: pickLocaleText(
              { tr: 'Günlük yakıt maliyeti', en: 'Daily fuel cost', el: 'Ημερήσιο κόστος καυσίμων', fr: 'Coût carburant quotidien' },
              locale
            ),
            resultValue: fmtEur(l.dailyFuelCostEur),
          })}
        />
      </Section>
    </ScreenRoot>
  );
};
