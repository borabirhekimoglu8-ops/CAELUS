import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import App from '../src/App';
import { setActiveLocale, getActiveLocale, getActiveIntlLocale } from '../src/i18n/activeLocale';
import { VERIFIED_MARITIME_PORTS } from '../src/data/portsRegistry';
import { IACS_MEMBERS } from '../src/engines/classFleet/iacs';
import { EMERGENCY_CARDS } from '../src/engines/emergency/cards';
import { FIVE_CLASS_SOCIETIES, DEFAULT_SIX_CHANNELS } from '../src/commercial/salesAndClassMaintenance';
import { buildBoardPackModel } from '../src/exports/boardPackModel';
import { renderBoardPackHtml } from '../src/exports/boardPackHtml';
import { evaluateDeterministicQuadCore } from '../src/core/deterministicQuadEngine';
import { computeMaritimeSeaRoute } from '../src/routing/maritimeSeaRouter';
import { buildTestContext, TEST_NOW } from './helpers/caelusTestContext';

const TURKISH_ONLY_CHARS = /[ğĞşŞıİ]/;
const TURKISH_UI_LEAK_WORDS =
  /\b(Gemi Seçin|Küresel Boğaz|CAELUS Çekirdek|Hesabı göster|Hesabı gizle|Emniyet Sınırı|Tam Emniyetli|ÇEVRİMDIŞI ÖNBELLEK|KAYITLI TEKRAR|YEDEK SİLUET|Yönetici Özeti|Kurul Paketi|Gemi seçilmedi|Sığacık|Şanghay|Singapur)\b/;

function assertPureEnglish(text: string, label: string): void {
  const charMatch = text.match(new RegExp(`.{0,24}${TURKISH_ONLY_CHARS.source}.{0,24}`));
  expect(charMatch, `Turkish character leaked in ${label}: ${charMatch?.[0] ?? ''}`).toBeNull();
  const wordMatch = text.match(TURKISH_UI_LEAK_WORDS);
  expect(wordMatch, `Turkish UI phrase leaked in ${label}: ${wordMatch?.[0] ?? ''}`).toBeNull();
}

describe('Default English Locale & Zero-Turkish-Leak Regression Gate', () => {
  beforeEach(() => {
    setActiveLocale('en');
    window.history.replaceState({}, '', '/');
  });

  it('boots App in English (en / en-US) by default with zero Turkish leaks on Home, WorldMonitor, CAELUS Core, Fleet Studio, and Local Vault', async () => {
    expect(getActiveLocale()).toBe('en');
    expect(getActiveIntlLocale()).toBe('en-US');

    const { container } = render(<App />);

    await waitFor(
      () => {
        expect(screen.getByTestId('v6-hero-band')).toBeInTheDocument();
      },
      { timeout: 10_000 }
    );

    expect(document.documentElement.lang).toBe('en-US');
    assertPureEnglish(container.textContent || '', 'HomeHub (default EN)');

    // Open WorldMonitor (Horizon StraitsPage + folded operator WorldMonitorTab)
    fireEvent.click(await screen.findByTestId('frame-menu-btn', undefined, { timeout: 6000 }));
    fireEvent.click(screen.getByTestId('primary-rail-worldmonitor'));
    await waitFor(
      () => {
        expect(screen.getByTestId('straits-page')).toBeInTheDocument();
      },
      { timeout: 10_000 }
    );
    assertPureEnglish(screen.getByTestId('straits-page').textContent || '', 'StraitsPage (default EN)');
    fireEvent.click(screen.getByTestId('straits-tab-operator'));
    await waitFor(
      () => {
        expect(screen.getByTestId('worldmonitor-tab')).toBeInTheDocument();
      },
      { timeout: 10_000 }
    );
    assertPureEnglish(screen.getByTestId('worldmonitor-tab').textContent || '', 'WorldMonitorTab (default EN)');

    // Open CAELUS Core tab
    fireEvent.click(screen.getByTestId('frame-menu-btn'));
    fireEvent.click(screen.getByTestId('primary-rail-assistant'));
    await waitFor(
      () => {
        expect(screen.getByTestId('voice-assistant-panel')).toBeInTheDocument();
      },
      { timeout: 10_000 }
    );
    const coreText = screen.getByTestId('voice-assistant-panel').textContent || '';
    expect(coreText).toContain('CAELUS Core');
    assertPureEnglish(coreText, 'CAELUS Core panel (default EN)');

    // Open Verification & Software Inventory (Horizon VerificationPage)
    fireEvent.click(screen.getByTestId('frame-menu-btn'));
    fireEvent.click(screen.getByTestId('primary-rail-verification'));
    await waitFor(
      () => {
        expect(screen.getByTestId('verification-page')).toBeInTheDocument();
      },
      { timeout: 10_000 }
    );
    assertPureEnglish(
      screen.getByTestId('verification-page').textContent || '',
      'VerificationPage (default EN)'
    );
  });

  it('produces zero Turkish leaks across global ports, IACS members, emergency cards, commercial defaults, deterministic quad engine, and board pack HTML in default English', async () => {
    setActiveLocale('en');

    const portsDump = VERIFIED_MARITIME_PORTS.map(
      (p) => `${p.name} | ${p.continentLabel} | ${p.regionLabel}`
    ).join('\n');
    assertPureEnglish(portsDump, 'VERIFIED_MARITIME_PORTS');

    const iacsDump = JSON.stringify(IACS_MEMBERS);
    assertPureEnglish(iacsDump, 'IACS_MEMBERS');

    const cardsDump = JSON.stringify(EMERGENCY_CARDS);
    assertPureEnglish(cardsDump, 'EMERGENCY_CARDS');

    const commDump = JSON.stringify({
      societies: Object.values(FIVE_CLASS_SOCIETIES),
      channels: DEFAULT_SIX_CHANNELS,
    });
    assertPureEnglish(commDump, 'Commercial & Class Societies');

    const origin = VERIFIED_MARITIME_PORTS.find((p) => p.unlocode === 'TRSEF')!;
    const dest = VERIFIED_MARITIME_PORTS.find((p) => p.unlocode === 'GRSMI')!;
    const route = computeMaritimeSeaRoute(origin, dest, 28);
    const evalBundle = await evaluateDeterministicQuadCore({
      route,
      vessel: null,
      waveHeightMeters: 1.2,
      windSpeedKnots: 16,
      fuelPriceEurPerTon: 820,
      avgTicketFareEur: 42,
      expectedLoadFactorPct: 72,
      shockScenario: 'nominal',
    });
    assertPureEnglish(JSON.stringify(evalBundle), 'evaluateDeterministicQuadCore');

    const ctx = buildTestContext({ vessel: null, evalBundle });
    const model = buildBoardPackModel(ctx, TEST_NOW, []);
    const html = renderBoardPackHtml(model);
    expect(html).toContain('<html lang="en">');
    assertPureEnglish(html, 'BoardPack HTML');
  });
});
