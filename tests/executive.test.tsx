import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import React from 'react';
import { WithCaelus, buildTestContext } from './helpers/caelusTestContext';
import { findForbiddenJargon } from '../src/utils/jargonGuard';
import { RoleSwitch, MorningBriefing } from '../src/screens/executive/homeWidgets';
import { BoardPackScreen } from '../src/screens/executive/BoardPackScreen';
import { NatoQuadChartPdf } from '../src/ui/exports/NatoQuadChartPdf';
import type { RoleId } from '../src/platform/types';

describe('Yönetici Brifingi, Rol Görünümü, Kurul Paketi ve Veri Odası UI', () => {
  it('RoleSwitch 3 rol arasında geçiş yapar', () => {
    const setRole = vi.fn();
    render(
      <WithCaelus ctx={buildTestContext({ role: 'executive', setRole })}>
        <RoleSwitch />
      </WithCaelus>
    );
    expect(screen.getByTestId('role-switch')).toBeInTheDocument();
    fireEvent.click(screen.getByText('Operasyon / Kaptan'));
    expect(setRole).toHaveBeenCalledWith('operations_captain' as RoleId);
    fireEvent.click(screen.getByText('Uyum / Klas'));
    expect(setRole).toHaveBeenCalledWith('compliance_class' as RoleId);
  });

  it('MorningBriefing: rota yokken Ekranı aç devre dışı, sıfır jargon ve rozetli kalemler gösterir', () => {
    const onOpen = vi.fn();
    const { container } = render(
      <WithCaelus ctx={buildTestContext()}>
        <MorningBriefing canOpenTargets={false} onOpenTarget={onOpen} />
      </WithCaelus>
    );
    expect(screen.getByTestId('morning-briefing')).toBeInTheDocument();
    expect(findForbiddenJargon(container.textContent || '')).toEqual([]);
    const btns = screen.queryAllByText('Ekranı aç') as HTMLButtonElement[];
    for (const b of btns) expect(b.disabled).toBe(true);
  });

  it('BoardPackScreen ve NatoQuadChartPdf: sıfır jargon, rozet ve kanıt', () => {
    for (const Comp of [BoardPackScreen, NatoQuadChartPdf]) {
      const { container, unmount } = render(
        <WithCaelus ctx={buildTestContext()}>
          <Comp />
        </WithCaelus>
      );
      expect(findForbiddenJargon(container.textContent || '')).toEqual([]);
      expect(screen.getAllByTestId('freshness-badge').length).toBeGreaterThanOrEqual(1);
      fireEvent.click(screen.getAllByText('Hesabı göster')[0]);
      expect(screen.getByText('Hesabı gizle')).toBeInTheDocument();
      unmount();
    }
  });
});
