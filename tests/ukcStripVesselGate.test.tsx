import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { I18nProvider } from '../src/i18n';
import { BathymetryUkcProfileStrip } from '../src/components/BathymetryUkcProfileStrip';
import { getPortByUnlocode } from '../src/data/portsRegistry';
import { computeMaritimeSeaRoute } from '../src/routing/maritimeSeaRouter';

/**
 * Gemi seçili değilken uygulama rotayı varsayılan 5.5 m su çekimiyle hesaplar.
 * Seferihisar iskelesi 6.8 m olduğundan bu varsayılan gemi limanda "kritik" çıkar;
 * zaman çubuğu bu uydurma gemiye göre sığ su uyarısı göstermemelidir.
 */
describe('4B zaman çubuğu: gemi seçilmeden UKC uyarısı yok', () => {
  const trsef = getPortByUnlocode('TRSEF')!;
  const grsmi = getPortByUnlocode('GRSMI')!;
  // App.tsx'teki gemisiz varsayılanlar
  const route = computeMaritimeSeaRoute(trsef, grsmi, 20, {
    vesselLoaMeters: 120,
    vesselDraftMeters: 5.5,
  });

  it('varsayılan gemiyle rota profilinde kritik nokta bulunur (önkoşul)', () => {
    expect(route.bathymetryProfile.some((s) => s.shoalingRisk === 'critical')).toBe(true);
  });

  it('gemi seçili değilken uyarı ve UKC değeri yerine dört dilde "Gemi seçin" gösterir', () => {
    const expected = { tr: 'Gemi seçin', en: 'Select a ship', el: 'Επιλέξτε πλοίο', fr: 'Choisissez un navire' };
    for (const locale of ['tr', 'en', 'el', 'fr'] as const) {
      const { unmount } = render(
        <I18nProvider initialLocale={locale}>
          <BathymetryUkcProfileStrip
            route={route}
            voyageProgress={0}
            playing4d={false}
            vesselSelected={false}
            onChangeProgress={() => {}}
            onTogglePlay={() => {}}
          />
        </I18nProvider>
      );
      expect(screen.queryByTestId('route-shoal-warning')).toBeNull();
      expect(screen.getByTestId('ukc-needs-vessel').textContent).toContain(expected[locale]);
      unmount();
    }
  });

  it('gemi seçiliyken kritik nokta uyarısı görünmeye devam eder', () => {
    render(
      <I18nProvider initialLocale="en">
        <BathymetryUkcProfileStrip
          route={route}
          voyageProgress={0}
          playing4d={false}
          vesselSelected
          onChangeProgress={() => {}}
          onTogglePlay={() => {}}
        />
      </I18nProvider>
    );
    expect(screen.getByTestId('route-shoal-warning')).toBeInTheDocument();
    expect(screen.queryByTestId('ukc-needs-vessel')).toBeNull();
  });
});
