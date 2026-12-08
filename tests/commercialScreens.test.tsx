import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import React from 'react';
import { WithCaelus, buildTestContext } from './helpers/caelusTestContext';
import { findForbiddenJargon } from '../src/utils/jargonGuard';
import { PricingScreen } from '../src/screens/commercial/PricingScreen';
import { CampaignScreen } from '../src/screens/commercial/CampaignScreen';
import { AllotmentScreen } from '../src/screens/commercial/AllotmentScreen';
import { SegmentsScreen } from '../src/screens/commercial/SegmentsScreen';
import { WhatIfScreen } from '../src/screens/commercial/WhatIfScreen';
import { SplitScreen } from '../src/screens/commercial/SplitScreen';
import { GoldenSlotScreen } from '../src/screens/commercial/GoldenSlotScreen';
import { OnboardRevPax } from '../src/ui/commercial/OnboardRevPax';
import { HubSpokeNetworkDesigner } from '../src/ui/commercial/HubSpokeNetworkDesigner';
import { NashGameMatrix } from '../src/ui/commercial/NashGameMatrix';
import { evaluateHubSpokeNetwork } from '../src/engines/strategy/hubSpoke';
import { solveNashGame, buildMaritimePricingGame } from '../src/engines/strategy/nash';
import { VERIFIED_MARITIME_PORTS } from '../src/data/portsRegistry';
import { computeOnboard, optimizeOnboard, defaultOnboardAssumptions } from '../src/engines/commercial/onboard';

describe('Strateji ve Yan Gelir motorları', () => {
  it('Hub-and-Spoke: n=6 liman için direkt 15 hat vs hub 5 hat', () => {
    const six = VERIFIED_MARITIME_PORTS.slice(0, 6);
    const res = evaluateHubSpokeNetwork({ ports: six, hubUnlocode: six[0].unlocode });
    expect(res.direct.linkCount).toBe(15);
    expect(res.hubSpoke.linkCount).toBe(5);
    expect(res.linkReductionPct).toBeCloseTo(66.7, 1);
    expect(res.legs).toHaveLength(5);
    expect(res.delta.linkCount).toBe(-10);
  });

  it('Nash Dengesi: Mahkûmların İkilemi → saf denge (1,1)', () => {
    const res = solveNashGame({
      rowLabelsTr: ['İşbirliği', 'İhanet'],
      colLabelsTr: ['İşbirliği', 'İhanet'],
      cells: [
        [{ rowPayoff: -1, colPayoff: -1 }, { rowPayoff: -3, colPayoff: 0 }],
        [{ rowPayoff: 0, colPayoff: -3 }, { rowPayoff: -2, colPayoff: -2 }],
      ],
    });
    expect(res.pureEquilibria).toEqual([{ row: 1, col: 1 }]);
  });

  it('Nash Dengesi: Eşleşen Paralar (saf denge yok) → karışık denge p=0.5, q=0.5', () => {
    const res = solveNashGame({
      rowLabelsTr: ['Yazı', 'Tura'],
      colLabelsTr: ['Yazı', 'Tura'],
      cells: [
        [{ rowPayoff: 1, colPayoff: -1 }, { rowPayoff: -1, colPayoff: 1 }],
        [{ rowPayoff: -1, colPayoff: 1 }, { rowPayoff: 1, colPayoff: -1 }],
      ],
    });
    expect(res.pureEquilibria).toEqual([]);
    expect(res.mixed2x2).not.toBeNull();
    expect(res.mixed2x2!.pRow0).toBeCloseTo(0.5, 4);
    expect(res.mixed2x2!.qCol0).toBeCloseTo(0.5, 4);
  });

  it('Denizcilik fiyat oyunu rakip kırımı için en iyi tepkiyi döndürür', () => {
    const m = buildMaritimePricingGame({
      baseFareEur: 38,
      competitorFareEur: 36,
      dailyMarketDemandPax: 1400,
      ourDailyCapacity: 1796,
      ourDailyFixedCostEur: 3100,
      variableCostPerPaxEur: 4.5,
      undercutPct: 15,
    });
    expect(m.game.cells).toHaveLength(3);
    expect(m.undercutResponse.bestRowIndex).toBeGreaterThanOrEqual(0);
    expect(m.undercutResponse.bestRowIndex).toBeLessThan(3);
  });

  it('RevPAX motoru: toplam net ve optimizasyon kısıtları çalışır', () => {
    const res = computeOnboard({ passengers: 100000, assumptions: defaultOnboardAssumptions() });
    expect(res.revPaxEur).toBeGreaterThan(0);
    expect(res.netTotalEur).toBeCloseTo(res.revPaxEur * 100000, 1);
    const opt = optimizeOnboard({ assumptions: defaultOnboardAssumptions(), maxPriceRisePct: 10, passengers: 100000 });
    expect(opt.optimizedRevPaxEur).toBeGreaterThanOrEqual(opt.currentRevPaxEur - 1e-6);
  });
});

describe('Ticari ve Strateji ekranları — sade dil, rozet, kanıt ve etkileşim', () => {
  const screens: { name: string; Comp: React.ComponentType }[] = [
    { name: 'PricingScreen', Comp: PricingScreen },
    { name: 'CampaignScreen', Comp: CampaignScreen },
    { name: 'AllotmentScreen', Comp: AllotmentScreen },
    { name: 'SegmentsScreen', Comp: SegmentsScreen },
    { name: 'WhatIfScreen', Comp: WhatIfScreen },
    { name: 'SplitScreen', Comp: SplitScreen },
    { name: 'GoldenSlotScreen', Comp: GoldenSlotScreen },
    { name: 'OnboardRevPax', Comp: OnboardRevPax },
    { name: 'HubSpokeNetworkDesigner', Comp: HubSpokeNetworkDesigner },
    { name: 'NashGameMatrix', Comp: NashGameMatrix },
  ];

  for (const { name, Comp } of screens) {
    it(`${name}: sıfır jargon, tazelik rozeti ve tıklanabilir hesaplama kanıtı`, () => {
      const { container } = render(
        <WithCaelus ctx={buildTestContext()}>
          <Comp />
        </WithCaelus>
      );
      expect(findForbiddenJargon(container.textContent || '')).toEqual([]);
      expect(screen.getAllByTestId('freshness-badge').length).toBeGreaterThanOrEqual(1);
      const proofButtons = screen.getAllByText('Show calculation');
      expect(proofButtons.length).toBeGreaterThanOrEqual(1);
      fireEvent.click(proofButtons[0]);
      expect(screen.getByText('Hide calculation')).toBeInTheDocument();
    });
  }
});
