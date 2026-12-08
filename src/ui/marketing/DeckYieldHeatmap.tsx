/**
 * CAELUS OS — Task 22: Live Seat & Vehicle Deck Yield Heatmap (`DeckYieldHeatmap.tsx`)
 *
 * Manages occupancy and upsell fee optimization across passenger lounges, window seats,
 * quiet zones, and priority vehicle lanes with high AAA contrast.
 */

import React, { useMemo, useState } from 'react';
import { Grid3X3 } from 'lucide-react';
import { getActiveLocale, pickLocaleText, useI18n } from '../../i18n';
import type { ActiveLocaleCode } from '../../i18n/activeLocale';

export interface DeckYieldZone {
  id: string;
  deckNameTr: string;
  zoneNameTr: string;
  capacityUnits: number;
  unitLabel: string;
  occupancyPct: number;
  baseFareEur: number;
  upsellFeeEur: number;
  priceSensitivity: number; // occupancy % delta per €1 increase
}

export interface DeckYieldSummary {
  totalCapacity: number;
  weightedOccupancyPct: number;
  baseRevenuePerSailingEur: number;
  upsellRevenuePerSailingEur: number;
  totalRevenuePerSailingEur: number;
  topUpsellZone: DeckYieldZone;
}

const ZONE_META_BY_ID: Record<
  string,
  {
    deck: { tr: string; en: string; el: string; fr: string };
    zone: { tr: string; en: string; el: string; fr: string };
    unit: { tr: string; en: string; el: string; fr: string };
  }
> = {
  'vip-lounge': {
    deck: { tr: 'Üst Yolcu Salonu', en: 'Upper Passenger Deck', el: 'Άνω Σαλόνι Επιβατών', fr: 'Pont passagers supérieur' },
    zone: { tr: 'VIP Panoramik Salon', en: 'VIP Panoramic Lounge', el: 'Πανοραμικό VIP Σαλόνι', fr: 'Salon panoramique VIP' },
    unit: { tr: 'Koltuk', en: 'Seats', el: 'Θέσεις', fr: 'Sièges' },
  },
  'quiet-zone': {
    deck: { tr: 'Üst Yolcu Salonu', en: 'Upper Passenger Deck', el: 'Άνω Σαλόνι Επιβατών', fr: 'Pont passagers supérieur' },
    zone: { tr: 'Sessiz Çalışma Bölgesi', en: 'Quiet Work Zone', el: 'Ήσυχη Ζώνη Εργασίας', fr: 'Zone calme de travail' },
    unit: { tr: 'Koltuk', en: 'Seats', el: 'Θέσεις', fr: 'Sièges' },
  },
  'window-seats': {
    deck: { tr: 'Ana Yolcu Salonu', en: 'Main Passenger Deck', el: 'Κύριο Σαλόνι Επιβατών', fr: 'Pont passagers principal' },
    zone: { tr: 'Pencere Kenarı Koltuklar', en: 'Window-Side Seats', el: 'Θέσεις Παραθύρου', fr: 'Sièges hublot' },
    unit: { tr: 'Koltuk', en: 'Seats', el: 'Θέσεις', fr: 'Sièges' },
  },
  'standard-center': {
    deck: { tr: 'Ana Yolcu Salonu', en: 'Main Passenger Deck', el: 'Κύριο Σαλόνι Επιβατών', fr: 'Pont passagers principal' },
    zone: { tr: 'Standart Orta Salon', en: 'Standard Center Lounge', el: 'Κανονικό Κεντρικό Σαλόνι', fr: 'Salon central standard' },
    unit: { tr: 'Koltuk', en: 'Seats', el: 'Θέσεις', fr: 'Sièges' },
  },
  'priority-car': {
    deck: { tr: 'Araç Güvertesi', en: 'Vehicle Deck', el: 'Κατάστρωμα Οχημάτων', fr: 'Pont véhicules' },
    zone: { tr: 'Öncelikli İlk İniş Araç Şeridi', en: 'Priority First-Off Vehicle Lane', el: 'Λωρίδα Προτεραιότητας Οχημάτων', fr: 'Voie véhicules débarquement prioritaire' },
    unit: { tr: 'Araç', en: 'Vehicles', el: 'Οχήματα', fr: 'Véhicules' },
  },
  'standard-car': {
    deck: { tr: 'Araç Güvertesi', en: 'Vehicle Deck', el: 'Κατάστρωμα Οχημάτων', fr: 'Pont véhicules' },
    zone: { tr: 'Standart Araç Güvertesi', en: 'Standard Vehicle Deck', el: 'Κανονικό Κατάστρωμα Οχημάτων', fr: 'Pont véhicules standard' },
    unit: { tr: 'Araç', en: 'Vehicles', el: 'Οχήματα', fr: 'Véhicules' },
  },
};

export function getInitialDeckYieldZones(locale?: ActiveLocaleCode): DeckYieldZone[] {
  const loc = locale ?? getActiveLocale();
  const base: Array<Omit<DeckYieldZone, 'deckNameTr' | 'zoneNameTr' | 'unitLabel'>> = [
    { id: 'vip-lounge', capacityUnits: 48, occupancyPct: 84, baseFareEur: 38, upsellFeeEur: 18, priceSensitivity: 0.9 },
    { id: 'quiet-zone', capacityUnits: 64, occupancyPct: 76, baseFareEur: 38, upsellFeeEur: 10, priceSensitivity: 1.1 },
    { id: 'window-seats', capacityUnits: 112, occupancyPct: 89, baseFareEur: 38, upsellFeeEur: 6, priceSensitivity: 1.4 },
    { id: 'standard-center', capacityUnits: 225, occupancyPct: 62, baseFareEur: 38, upsellFeeEur: 0, priceSensitivity: 2.0 },
    { id: 'priority-car', capacityUnits: 24, occupancyPct: 88, baseFareEur: 95, upsellFeeEur: 25, priceSensitivity: 0.7 },
    { id: 'standard-car', capacityUnits: 76, occupancyPct: 68, baseFareEur: 95, upsellFeeEur: 0, priceSensitivity: 1.5 },
  ];
  return base.map((item) => {
    const meta = ZONE_META_BY_ID[item.id];
    return {
      id: item.id,
      capacityUnits: item.capacityUnits,
      occupancyPct: item.occupancyPct,
      baseFareEur: item.baseFareEur,
      upsellFeeEur: item.upsellFeeEur,
      priceSensitivity: item.priceSensitivity,
      deckNameTr: pickLocaleText(meta.deck, loc),
      zoneNameTr: pickLocaleText(meta.zone, loc),
      unitLabel: pickLocaleText(meta.unit, loc),
    };
  });
}

export const INITIAL_DECK_YIELD_ZONES: readonly DeckYieldZone[] = getInitialDeckYieldZones('en');

export function computeDeckYieldSummary(zones: readonly DeckYieldZone[]): DeckYieldSummary {
  let totalCapacity = 0;
  let totalOccupied = 0;
  let baseRevenuePerSailingEur = 0;
  let upsellRevenuePerSailingEur = 0;

  let topUpsellZone = zones[0];
  let bestUpsell = -1;

  for (const z of zones) {
    const occ = Math.round((z.capacityUnits * z.occupancyPct) / 100);
    totalCapacity += z.capacityUnits;
    totalOccupied += occ;
    baseRevenuePerSailingEur += occ * z.baseFareEur;
    const zUpsell = occ * z.upsellFeeEur;
    upsellRevenuePerSailingEur += zUpsell;
    if (zUpsell > bestUpsell) {
      bestUpsell = zUpsell;
      topUpsellZone = z;
    }
  }

  return {
    totalCapacity,
    weightedOccupancyPct:
      totalCapacity > 0 ? Number(((totalOccupied / totalCapacity) * 100).toFixed(1)) : 0,
    baseRevenuePerSailingEur: Math.round(baseRevenuePerSailingEur),
    upsellRevenuePerSailingEur: Math.round(upsellRevenuePerSailingEur),
    totalRevenuePerSailingEur: Math.round(baseRevenuePerSailingEur + upsellRevenuePerSailingEur),
    topUpsellZone,
  };
}

function heatBorderColor(occPct: number): string {
  if (occPct >= 85) return '#B9331C';
  if (occPct >= 70) return '#3730A3';
  return '#3730A3';
}

export const DeckYieldHeatmap: React.FC<{
  initialZones?: readonly DeckYieldZone[];
}> = ({ initialZones = INITIAL_DECK_YIELD_ZONES }) => {
  const { t, locale, intlLocale } = useI18n();
  const [zones, setZones] = useState<DeckYieldZone[]>([...initialZones]);
  const summary = useMemo(() => computeDeckYieldSummary(zones), [zones]);

  const localizedZones = useMemo(
    () =>
      zones.map((z) => {
        const meta = ZONE_META_BY_ID[z.id];
        if (!meta) return z;
        return {
          ...z,
          deckNameTr: pickLocaleText(meta.deck, locale),
          zoneNameTr: pickLocaleText(meta.zone, locale),
          unitLabel: pickLocaleText(meta.unit, locale),
        };
      }),
    [zones, locale]
  );

  const updateUpsell = (id: string, nextUpsell: number) => {
    setZones((prev) =>
      prev.map((z) => {
        if (z.id !== id) return z;
        const deltaFee = nextUpsell - z.upsellFeeEur;
        const nextOcc = Math.max(
          25,
          Math.min(98, Math.round(z.occupancyPct - deltaFee * z.priceSensitivity))
        );
        return { ...z, upsellFeeEur: nextUpsell, occupancyPct: nextOcc };
      })
    );
  };

  return (
    <section
      data-testid="deck-yield-heatmap"
      style={{
        background: 'rgba(15, 25, 45, 0.72)',
        backdropFilter: 'blur(12px)',
        color: '#F1F5F9',
        border: '1px solid rgba(148, 179, 214, 0.16)',
        borderRadius: '10px',
        padding: '16px',
        fontVariantNumeric: 'tabular-nums',
        display: 'flex',
        flexDirection: 'column',
        gap: '12px',
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <Grid3X3 size={18} color="#38BDF8" />
          <div>
            <h3 style={{ margin: 0, fontSize: '15px', color: '#F1F5F9' }}>
              {t('ui.deckYieldTitle')}
            </h3>
            <div style={{ fontSize: '11.5px', color: '#94A3B8' }}>
              {t('ui.deckYieldSubtitle')}
            </div>
          </div>
        </div>
        <div style={{ textAlign: 'right', fontSize: '11.5px' }}>
          <div data-testid="deck-upsell-total" style={{ color: '#34D399', fontWeight: 700 }}>
            {t('ui.upsellRevPrefix')}{summary.upsellRevenuePerSailingEur.toLocaleString(intlLocale)} {t('ui.eurPerSailing')}
          </div>
          <div style={{ color: '#CBD5E1' }}>
            {t('ui.totalSailingRevLabel')} {summary.totalRevenuePerSailingEur.toLocaleString(intlLocale)} {t('ui.eurOccupancyOpen')}{summary.weightedOccupancyPct})
          </div>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px' }}>
        {localizedZones.map((z) => {
          const occCount = Math.round((z.capacityUnits * z.occupancyPct) / 100);
          const upsellRev = occCount * z.upsellFeeEur;
          return (
            <div
              key={z.id}
              data-testid={`deck-zone-${z.id}`}
              style={{
                background: 'rgba(11, 20, 38, 0.84)',
                border: '1px solid rgba(148, 179, 214, 0.16)',
                borderTop: `4px solid ${heatBorderColor(z.occupancyPct)}`,
                borderRadius: '8px',
                padding: '10px',
              }}
            >
              <div style={{ fontSize: '10px', color: '#94A3B8' }}>{z.deckNameTr}</div>
              <div style={{ fontSize: '12.5px', fontWeight: 700, color: '#F1F5F9', marginTop: '2px' }}>
                {z.zoneNameTr}
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '6px', fontSize: '12px' }}>
                <span style={{ color: '#38BDF8', fontWeight: 700 }}>
                  {locale === 'tr' ? `%${z.occupancyPct}` : `${z.occupancyPct}%`}
                </span>
                <span style={{ color: '#CBD5E1' }}>
                  {occCount}/{z.capacityUnits} {z.unitLabel}
                </span>
              </div>
              <label style={{ display: 'block', marginTop: '8px', fontSize: '10.5px', color: '#94A3B8' }}>
                {t('ui.upsellLabel')} <strong style={{ color: '#F1F5F9' }}>+{z.upsellFeeEur} €</strong> (+{upsellRev.toLocaleString(intlLocale)} €)
                <input
                  type="range"
                  min={0}
                  max={40}
                  step={2}
                  value={z.upsellFeeEur}
                  onChange={(e) => updateUpsell(z.id, Number(e.target.value))}
                  style={{ width: '100%', accentColor: '#38BDF8' }}
                />
              </label>
            </div>
          );
        })}
      </div>
    </section>
  );
};
