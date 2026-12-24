import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { scanProactiveWatchlistAlerts } from '../src/automation/WatchlistAlertEngine';
import { I18nProvider } from '../src/i18n';
import { ModuleM12BrgWind, ModuleM13BrgFog } from '../src/modules/bridge';
import { ModuleM01PaxView, ModuleM02PaxSenior } from '../src/modules/passenger';
import type { VisionModulesContextData } from '../src/modules/types';

const ctx = (weather: Pick<VisionModulesContextData, 'windSpeedKnots' | 'waveHeightMeters' | 'visibilityNm'>) =>
  ({
    route: { origin: { unlocode: 'TRKUS' }, destination: { unlocode: 'GRSMI' } },
    vessel: { loaMeters: 42 },
    evalBundle: null,
    onShowProvenance: () => {},
    ...weather,
  }) as unknown as VisionModulesContextData;

const show = (c: VisionModulesContextData) =>
  render(
    <I18nProvider initialLocale="tr">
      <ModuleM01PaxView ctx={c} /><ModuleM02PaxSenior ctx={c} /><ModuleM12BrgWind ctx={c} /><ModuleM13BrgFog ctx={c} />
    </I18nProvider>
  );

afterEach(cleanup);

describe('weather nobody has observed or set', () => {
  it('gives no comfort, berthing or visibility figure', () => {
    show(ctx({ windSpeedKnots: null, waveHeightMeters: null, visibilityNm: null }));
    expect(screen.getAllByText('Hava verisi yok')).toHaveLength(4);
    expect(document.body).not.toHaveTextContent(/Açık görüş|Dalga \d|Sakin seyir/);
  });

  it('gives them from the weather that was set', () => {
    show(ctx({ windSpeedKnots: 24, waveHeightMeters: 2.2, visibilityNm: 1 }));
    expect(screen.queryByText('Hava verisi yok')).toBeNull();
    expect(document.body).toHaveTextContent('Rüzgâr 24.0 kn • Dalga 2.20 m');
  });

  it('raises no weather alert without weather', () => {
    const kinds = (w: { windSpeedKnots?: number; waveHeightMeters?: number }) =>
      scanProactiveWatchlistAlerts({ activeCorridorCode: 'TRKUS-GRSMI', activeVesselImo: null, ...w }).map((a) => a.kind);
    expect(kinds({})).not.toContain('storm_squall');
    expect(kinds({ windSpeedKnots: 40, waveHeightMeters: 4 }).length).toBeGreaterThan(kinds({}).length);
  });
});
