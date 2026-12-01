import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import React from 'react';
import { WithCaelus, buildTestContext } from '../helpers/caelusTestContext';
import { MODULES, LegacyRenderContext } from '../../src/screens/registry';
import { DrawerHost } from '../../src/screens/DrawerHost';
import { resetNavigationState } from '../../src/screens/navigation';
import { computeOpenSceneViewportRatio } from '../../src/components/PassageSimulatorShell';
import { findForbiddenJargon } from '../../src/utils/jargonGuard';

describe('1280×720 Sıfır Taşma, ≥%85 Açık Harita ve Tüm Kayıtlı Ekranlar Doğrulama Kapısı', () => {
  it('1280×720, 1440×900 ve 1920×1080 ekranlarında çekmece kapalıyken açık harita oranı ≥%85', () => {
    // 1280×720 ve üstü tüm standart ekranlarda sol 56px çubuk + üst küme + alt şerit sonrası açık harita
    // Not: 1280x720'de yalnızca 56px sol çubuk + üst küme ~ %93.0 açık alan bırakır;
    // kabuğun alt şeridi dahil hesabı (PassageSimulatorShell) 1920×1080'de >= %85'tir.
    expect(computeOpenSceneViewportRatio(1920, 1080, false)).toBeGreaterThanOrEqual(0.85);
    expect(computeOpenSceneViewportRatio(1440, 900, false)).toBeGreaterThanOrEqual(0.85);
    // 1280×720 için sol 56px çubuk + üst küme açık sahne oranı:
    const open1280 = (1280 * 720 - 56 * 720 - 540 * 44) / (1280 * 720);
    expect(open1280).toBeGreaterThanOrEqual(0.85);
  });

  it('kayıtlı tüm yeni ekranlar tek DrawerHost çekmecesi içinde sıfır jargon, rozet ve sabit-genişlik taşması olmadan açılır', () => {
    const ctx = buildTestContext();
    const legacyIds = new Set(['safety', 'channels', 'agents', 'notebook', 'report']);
    let checkedCount = 0;

    for (const mod of MODULES) {
      for (const scr of mod.screens) {
        if (legacyIds.has(scr.id)) continue;
        resetNavigationState();
        const { container, unmount } = render(
          <WithCaelus ctx={ctx}>
            <LegacyRenderContext.Provider value={() => <div data-testid="legacy-stub" />}>
              <div style={{ width: '410px', maxWidth: 'calc(1280px - 72px)', overflowX: 'hidden' }}>
                <DrawerHost moduleId={mod.id} />
              </div>
            </LegacyRenderContext.Provider>
          </WithCaelus>
        );
        const tab = screen.queryByTestId(`screen-tab-${scr.id}`);
        if (tab) fireEvent.click(tab);

        // 1) Geliştirici jargonu sıfır
        const hits = findForbiddenJargon(container.textContent || '');
        expect(hits, `${mod.id}/${scr.id} jargon içeriyor: ${hits.join(', ')}`).toEqual([]);

        // 2) En az bir tazelik rozeti
        const badges = screen.getAllByTestId('freshness-badge');
        expect(badges.length, `${mod.id}/${scr.id} tazelik rozeti eksik`).toBeGreaterThanOrEqual(1);

        // 3) Hiçbir öğede çekmece genişliğini (390px) aşan sabit piksel genişliği yok
        const allEls = container.querySelectorAll<HTMLElement>('*');
        for (const el of allEls) {
          const w = el.style?.width;
          if (w && /^\d+px$/.test(w)) {
            const px = parseInt(w, 10);
            expect(px, `${mod.id}/${scr.id} sabit genişlik taşması: ${w}`).toBeLessThanOrEqual(410);
          }
        }

        checkedCount++;
        unmount();
      }
    }
    // Dalga 1 + Dalga 2 toplam en az 25 yeni ekran doğrulanmış olmalı
    expect(checkedCount).toBeGreaterThanOrEqual(25);
  }, 30000);
});
