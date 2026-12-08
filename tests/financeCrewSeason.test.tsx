import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import React from 'react';
import { WithCaelus, buildTestContext } from './helpers/caelusTestContext';
import { findForbiddenJargon } from '../src/utils/jargonGuard';
import { CashflowWaterfall52W } from '../src/ui/finance/CashflowWaterfall52W';
import { BuyCharterNewbuildStudio } from '../src/ui/finance/BuyCharterNewbuildStudio';
import { MultiCurrencyHedge } from '../src/ui/finance/MultiCurrencyHedge';
import { PostVoyageAutopsy } from '../src/ui/finance/PostVoyageAutopsy';
import { SpVesselValuation } from '../src/ui/finance/SpVesselValuation';
import { CompoundShockPanel } from '../src/ui/finance/CompoundShockPanel';
import { CrewStcwSeaTime } from '../src/ui/operations/CrewStcwSeaTime';
import { SeasonalityHeatmap365 } from '../src/ui/commercial/SeasonalityHeatmap365';
import { orthodoxEaster } from '../src/engines/financeCrewSeason/holidays';
import { checkRestCompliance, planFromTemplate } from '../src/engines/financeCrewSeason/restHours';

describe('Mürettebat STCW ve Takvim motor doğrulamaları', () => {
  it('Ortodoks Paskalya Meeus Jülyen algoritması: 2026 = 12 Nisan, 2027 = 2 Mayıs', () => {
    expect(orthodoxEaster(2026).iso).toBe('2026-04-12');
    expect(orthodoxEaster(2027).iso).toBe('2027-05-02');
  });

  it('STCW A-VIII/1 dinlenme saati denetimi: 4-on/8-off uyumlu, uzun çalışma (15 sa) ihlal üretir', () => {
    const okAudit = checkRestCompliance(planFromTemplate('on4off8'));
    expect(okAudit.compliant).toBe(true);

    const badAudit = checkRestCompliance(planFromTemplate('long15'));
    expect(badAudit.compliant).toBe(false);
    expect(badAudit.violations.length).toBeGreaterThan(0);
  });
});

describe('Finans, Mürettebat ve Sezon ekranları (Dalga 1 + Dalga 2)', () => {
  const screens: { name: string; Comp: React.ComponentType }[] = [
    { name: 'CashflowWaterfall52W', Comp: CashflowWaterfall52W },
    { name: 'BuyCharterNewbuildStudio', Comp: BuyCharterNewbuildStudio },
    { name: 'MultiCurrencyHedge', Comp: MultiCurrencyHedge },
    { name: 'PostVoyageAutopsy', Comp: PostVoyageAutopsy },
    { name: 'SpVesselValuation', Comp: SpVesselValuation },
    { name: 'CompoundShockPanel', Comp: CompoundShockPanel },
    { name: 'CrewStcwSeaTime', Comp: CrewStcwSeaTime },
    { name: 'SeasonalityHeatmap365', Comp: SeasonalityHeatmap365 },
  ];

  for (const { name, Comp } of screens) {
    it(`${name}: sıfır jargon, tazelik rozeti ve tıklanabilir kanıt`, () => {
      const { container } = render(
        <WithCaelus ctx={buildTestContext()}>
          <Comp />
        </WithCaelus>
      );
      expect(findForbiddenJargon(container.textContent || '')).toEqual([]);
      expect(screen.getAllByTestId('freshness-badge').length).toBeGreaterThanOrEqual(1);
      fireEvent.click(screen.getAllByText('Show calculation')[0]);
      expect(screen.getByText('Hide calculation')).toBeInTheDocument();
    });
  }
});
