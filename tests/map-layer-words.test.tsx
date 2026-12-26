/** @vitest-environment jsdom */
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import {
  DEFAULT_WAVE2_MAP_LAYERS,
  TacticalPhysicsOverlaysDrawer,
} from '../src/components/TacticalPhysicsOverlaysDrawer';
import { standardViewWord } from '../src/components/standardViewWord';
import { setActiveLocale, setActiveUiLocale, type ActiveUiLocaleCode } from '../src/i18n/activeLocale';
import { isExtraLocale } from '../src/i18n/extraLocales';
import { mapLayerWords } from '../src/map/mapLayerWords';
import { evaluateSubseaInfrastructureProximity } from '../src/map/SubseaInfraLayer';
import { getPortByUnlocode } from '../src/data/portsRegistry';
import { computeMaritimeSeaRoute } from '../src/routing/maritimeSeaRouter';

const LOCALES: ActiveUiLocaleCode[] = [
  'tr', 'en', 'el', 'fr', 'es', 'de', 'it', 'hr', 'pl', 'nb', 'ru', 'uk', 'ar', 'zh',
];
const TURKISH_ONLY = /[ğşıİĞŞ]|Kıyı|Deniz Taban|Çarpışma/;

function speak(locale: ActiveUiLocaleCode): void {
  setActiveLocale(isExtraLocale(locale) ? 'en' : locale);
  setActiveUiLocale(locale);
}

afterEach(() => {
  cleanup();
  speak('en');
});

describe('the words of the map layers', () => {
  it('names every layer in the language in use and never leaves Turkish in another one', () => {
    const titles = new Set<string>();
    for (const locale of LOCALES) {
      speak(locale);
      const words = mapLayerWords();
      const said = [
        ...Object.values(words).filter((v): v is string => typeof v === 'string'),
        ...Object.values(words.subseaLines),
        words.shorePowerAt('GRPIR', 1.7),
        words.subseaCritical('X', 10, 500),
        words.subseaCaution('X', 700),
        words.subseaSafe('X', 9000),
        standardViewWord(),
      ];
      expect(said.every((v) => v.trim().length > 0)).toBe(true);
      if (locale !== 'tr') expect(said.join(' ')).not.toMatch(TURKISH_ONLY);
      titles.add(words.subseaInfra);
    }
    expect(titles.size).toBe(LOCALES.length);
  });

  it('warns about a subsea line in English when the app is in English', () => {
    speak('en');
    const hit = evaluateSubseaInfrastructureProximity([[23.58, 37.86]])[0];
    expect(hit.alertLevel).toBe('critical');
    expect(hit.warningTr).toContain('MedNautilus Eastern Mediterranean and Aegean fibre cable');
    expect(hit.warningTr).toContain('Anchoring is prohibited');
  });

  it('shows no Turkish in the English layer list', () => {
    speak('en');
    const route = computeMaritimeSeaRoute(getPortByUnlocode('GRPIR')!, getPortByUnlocode('TRIST')!);
    render(
      <TacticalPhysicsOverlaysDrawer
        route={route}
        vessel={null}
        voyageProgress={0.3}
        windSpeedKnots={null}
        windDirectionDeg={null}
        flags={DEFAULT_WAVE2_MAP_LAYERS}
        onToggleFlag={() => {}}
      />
    );
    const text = screen.getByTestId('tactical-physics-drawer').textContent ?? '';
    expect(text).toContain('Subsea cables and pipelines');
    expect(text).not.toMatch(TURKISH_ONLY);
  });
});
