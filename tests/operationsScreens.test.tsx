import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import React from 'react';
import { WithCaelus, buildTestContext } from './helpers/caelusTestContext';
import { findForbiddenJargon } from '../src/utils/jargonGuard';
import { TurnaroundScreen } from '../src/screens/operations/TurnaroundScreen';
import { ScheduleScreen } from '../src/screens/operations/ScheduleScreen';
import { PdaFdaScreen } from '../src/screens/operations/PdaFdaScreen';
import { DiversionScreen } from '../src/screens/operations/DiversionScreen';
import { DossierScreen } from '../src/screens/operations/DossierScreen';
import { LaytimeDemurrageDesk } from '../src/ui/operations/LaytimeDemurrageDesk';

describe('Liman Operasyonu, Sürastarya ve Dosya ekranları', () => {
  const screens: { name: string; Comp: React.ComponentType }[] = [
    { name: 'TurnaroundScreen', Comp: TurnaroundScreen },
    { name: 'ScheduleScreen', Comp: ScheduleScreen },
    { name: 'PdaFdaScreen', Comp: PdaFdaScreen },
    { name: 'DiversionScreen', Comp: DiversionScreen },
    { name: 'DossierScreen', Comp: DossierScreen },
    { name: 'LaytimeDemurrageDesk', Comp: LaytimeDemurrageDesk },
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
      const btns = screen.getAllByText('Show calculation');
      expect(btns.length).toBeGreaterThanOrEqual(1);
      fireEvent.click(btns[0]);
      expect(screen.getByText('Hide calculation')).toBeInTheDocument();
    });
  }
});
