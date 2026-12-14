import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { I18nProvider } from '../src/i18n';
import { BathymetryUkcProfileStrip } from '../src/components/BathymetryUkcProfileStrip';
import { RouteResultPanel } from '../src/components/route/RouteResultPanel';
import { hasKnownDraft } from '../src/components/route/vesselDraft';
import { getPortByUnlocode } from '../src/data/portsRegistry';
import { computeMaritimeSeaRoute } from '../src/routing/maritimeSeaRouter';

/**
 * Kaydında su çekimi olmayan bir gemi seçildiğinde uygulama rotayı yine varsayılan
 * 5.5 m su çekimiyle çizer. Bu varsayıma dayanan UKC, su payı ve sığ su uyarısı
 * gösterilmemeli; yerine dört dilde "su çekimi eksik" yazmalıdır.
 */
describe('Su çekimi bilinmeyen gemi: UKC ve uyarı yerine "su çekimi eksik"', () => {
  const trsef = getPortByUnlocode('TRSEF')!;
  const grsmi = getPortByUnlocode('GRSMI')!;
  const route = computeMaritimeSeaRoute(trsef, grsmi, 20, {
    vesselLoaMeters: 120,
    vesselDraftMeters: 5.5,
  });
  const expected = {
    tr: 'Su çekimi eksik',
    en: 'Draft missing',
    el: 'Λείπει το βύθισμα',
    fr: "Tirant d'eau manquant",
  };

  it('hasKnownDraft yalnızca gerçek bir su çekimini kabul eder', () => {
    expect(hasKnownDraft(null)).toBe(false);
    expect(hasKnownDraft({ draftMeters: 0 })).toBe(false);
    expect(hasKnownDraft({ draftMeters: null })).toBe(false);
    expect(hasKnownDraft({ draftMeters: Number.NaN })).toBe(false);
    expect(hasKnownDraft({ draftMeters: 0.4 })).toBe(false);
    expect(hasKnownDraft({ draftMeters: 3.2 })).toBe(true);
  });

  it('zaman çubuğu uyarı ve UKC yerine dört dilde "su çekimi eksik" gösterir', () => {
    expect(route.bathymetryProfile.some((s) => s.shoalingRisk === 'critical')).toBe(true);
    for (const locale of ['tr', 'en', 'el', 'fr'] as const) {
      const { unmount } = render(
        <I18nProvider initialLocale={locale}>
          <BathymetryUkcProfileStrip
            route={route}
            voyageProgress={0}
            playing4d={false}
            vesselSelected
            draftKnown={false}
            onChangeProgress={() => {}}
            onTogglePlay={() => {}}
          />
        </I18nProvider>
      );
      expect(screen.queryByTestId('route-shoal-warning')).toBeNull();
      expect(screen.queryByTestId('ukc-needs-vessel')).toBeNull();
      expect(screen.getByTestId('ukc-needs-draft').textContent).toContain(expected[locale]);
      unmount();
    }
  });

  it('rota özeti su payı ve uyarı satırlarında dört dilde "su çekimi eksik" gösterir', () => {
    for (const locale of ['tr', 'en', 'el', 'fr'] as const) {
      const { unmount } = render(
        <I18nProvider initialLocale={locale}>
          <RouteResultPanel route={route} vesselSelected draftKnown={false} onJumpToProgress={() => {}} />
        </I18nProvider>
      );
      expect(screen.getByTestId('route-result-margin').textContent).toContain(expected[locale]);
      expect(screen.getByTestId('route-result-warnings').textContent).toContain(expected[locale]);
      expect(screen.queryByTestId('route-result-margin-jump')).toBeNull();
      unmount();
    }
  });

  it('su çekimi biliniyorsa uyarı ve su payı görünmeye devam eder', () => {
    render(
      <I18nProvider initialLocale="en">
        <BathymetryUkcProfileStrip
          route={route}
          voyageProgress={0}
          playing4d={false}
          vesselSelected
          draftKnown
          onChangeProgress={() => {}}
          onTogglePlay={() => {}}
        />
        <RouteResultPanel route={route} vesselSelected draftKnown onJumpToProgress={() => {}} />
      </I18nProvider>
    );
    expect(screen.getByTestId('route-shoal-warning')).toBeInTheDocument();
    expect(screen.queryByTestId('ukc-needs-draft')).toBeNull();
    expect(screen.getByTestId('route-result-margin').textContent).not.toContain('Draft missing');
  });
});
