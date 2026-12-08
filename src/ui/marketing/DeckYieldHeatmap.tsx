/**
 * CAELUS OS — Görev 22: Canlı Koltuk & Araç Güvertesi Gelir Isı Haritası (`DeckYieldHeatmap.tsx`)
 *
 * Geminin salon/güverte planında pencere kenarı, VIP, sessiz bölge ve öncelikli araç
 * şeritlerinin doluluk ve ek ücret (upsell) potansiyelini canlı ısı haritasıyla yönetir.
 */

import React, { useMemo, useState } from 'react';
import { Grid3X3 } from 'lucide-react';
import { useI18n } from '../../i18n';

export interface DeckYieldZone {
  id: string;
  deckNameTr: 'Üst Yolcu Salonu' | 'Ana Yolcu Salonu' | 'Araç Güvertesi';
  zoneNameTr: string;
  capacityUnits: number;
  unitLabel: 'Koltuk' | 'Araç';
  occupancyPct: number;
  baseFareEur: number;
  upsellFeeEur: number;
  priceSensitivity: number; // €1 artışta doluluk % değişimi
}

export interface DeckYieldSummary {
  totalCapacity: number;
  weightedOccupancyPct: number;
  baseRevenuePerSailingEur: number;
  upsellRevenuePerSailingEur: number;
  totalRevenuePerSailingEur: number;
  topUpsellZone: DeckYieldZone;
}

export const INITIAL_DECK_YIELD_ZONES: readonly DeckYieldZone[] = [
  { id: 'vip-lounge', deckNameTr: 'Üst Yolcu Salonu', zoneNameTr: 'VIP Panoramik Salon', capacityUnits: 48, unitLabel: 'Koltuk', occupancyPct: 84, baseFareEur: 38, upsellFeeEur: 18, priceSensitivity: 0.9 },
  { id: 'quiet-zone', deckNameTr: 'Üst Yolcu Salonu', zoneNameTr: 'Sessiz Çalışma Bölgesi', capacityUnits: 64, unitLabel: 'Koltuk', occupancyPct: 76, baseFareEur: 38, upsellFeeEur: 10, priceSensitivity: 1.1 },
  { id: 'window-seats', deckNameTr: 'Ana Yolcu Salonu', zoneNameTr: 'Pencere Kenarı Koltuklar', capacityUnits: 112, unitLabel: 'Koltuk', occupancyPct: 89, baseFareEur: 38, upsellFeeEur: 6, priceSensitivity: 1.4 },
  { id: 'standard-center', deckNameTr: 'Ana Yolcu Salonu', zoneNameTr: 'Standart Orta Salon', capacityUnits: 225, unitLabel: 'Koltuk', occupancyPct: 62, baseFareEur: 38, upsellFeeEur: 0, priceSensitivity: 2.0 },
  { id: 'priority-car', deckNameTr: 'Araç Güvertesi', zoneNameTr: 'Öncelikli İlk İniş Araç Şeridi', capacityUnits: 24, unitLabel: 'Araç', occupancyPct: 88, baseFareEur: 95, upsellFeeEur: 25, priceSensitivity: 0.7 },
  { id: 'standard-car', deckNameTr: 'Araç Güvertesi', zoneNameTr: 'Standart Araç Güvertesi', capacityUnits: 76, unitLabel: 'Araç', occupancyPct: 68, baseFareEur: 95, upsellFeeEur: 0, priceSensitivity: 1.5 },
];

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

/** Yüksek kontrastlı (AAA) mat ısı rengi — sıfır neon */
function heatBorderColor(occPct: number): string {
  if (occPct >= 85) return '#B9331C';
  if (occPct >= 70) return '#3730A3';
  return '#3730A3';
}

export const DeckYieldHeatmap: React.FC<{
  initialZones?: readonly DeckYieldZone[];
}> = ({ initialZones = INITIAL_DECK_YIELD_ZONES }) => {
  const { t } = useI18n();
  const [zones, setZones] = useState<DeckYieldZone[]>([...initialZones]);
  const summary = useMemo(() => computeDeckYieldSummary(zones), [zones]);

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
            {t('ui.upsellRevPrefix')}{summary.upsellRevenuePerSailingEur.toLocaleString('tr-TR')} {t('ui.eurPerSailing')}
          </div>
          <div style={{ color: '#CBD5E1' }}>
            {t('ui.totalSailingRevLabel')} {summary.totalRevenuePerSailingEur.toLocaleString('tr-TR')} {t('ui.eurOccupancyOpen')}{summary.weightedOccupancyPct})
          </div>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px' }}>
        {zones.map((z) => {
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
                <span style={{ color: '#38BDF8', fontWeight: 700 }}>%{z.occupancyPct}</span>
                <span style={{ color: '#CBD5E1' }}>
                  {occCount}/{z.capacityUnits} {z.unitLabel}
                </span>
              </div>
              <label style={{ display: 'block', marginTop: '8px', fontSize: '10.5px', color: '#94A3B8' }}>
                {t('ui.upsellLabel')} <strong style={{ color: '#F1F5F9' }}>+{z.upsellFeeEur} €</strong> (+{upsellRev.toLocaleString('tr-TR')} €)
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
