import { describe, expect, it } from 'vitest';
import { CINEMATIC_DEMO_CHAPTERS } from '../src/automation/GuidedCinematicDemo';
import { computeSynchronizedConvoyFormation } from '../src/map/ConvoyTacticalLayer';
import { computeMaritimeSeaRoute } from '../src/routing/maritimeSeaRouter';
import { getPortByUnlocode } from '../src/data/portsRegistry';
import shipPhotoCredits from '../src/data/shipPhotoCredits.json';
import trLocale from '../src/locales/tr.json';
import enLocale from '../src/locales/en.json';
import elLocale from '../src/locales/el.json';
import frLocale from '../src/locales/fr.json';

const LEGACY_IDO_EGE_PATTERN = /8607933|ido[\s_]*ege|i̇do[\s_]*ege|İDO[\s_]*EGE/i;

describe('Zero legacy hardcoded IDO EGE (8607933) fallback defaults', () => {
  it('GuidedCinematicDemo chapters never hardcode IMO 8607933', () => {
    for (const chapter of CINEMATIC_DEMO_CHAPTERS) {
      expect(chapter.selectVesselImo).not.toBe('8607933');
      for (const locale of ['tr', 'en', 'el', 'fr'] as const) {
        expect(chapter.titleByLocale[locale]).not.toMatch(LEGACY_IDO_EGE_PATTERN);
        expect(chapter.narrationByLocale[locale]).not.toMatch(LEGACY_IDO_EGE_PATTERN);
      }
    }
    const launchChapter = CINEMATIC_DEMO_CHAPTERS.find((c) => c.id === 'launch_3d_corridor');
    expect(launchChapter).toBeDefined();
    expect(launchChapter?.selectVesselImo).toBeUndefined();
  });

  it('ConvoyTacticalLayer never invents IMO 8607933 when escort vessels are absent', () => {
    const origin = getPortByUnlocode('TRSEF');
    const destination = getPortByUnlocode('GRSMI');
    expect(origin).toBeDefined();
    expect(destination).toBeDefined();
    const route = computeMaritimeSeaRoute(origin!, destination!);

    const snapshot = computeSynchronizedConvoyFormation({
      route,
      voyageProgress: 0.4,
      leadVessel: null,
    });

    expect(snapshot.members).toHaveLength(4);
    for (const member of snapshot.members) {
      expect(member.imo).not.toBe('8607933');
      expect(member.vesselName).not.toMatch(LEGACY_IDO_EGE_PATTERN);
    }
    const astern = snapshot.members.find((m) => m.slot === 'astern_guard');
    expect(astern?.imo).toBe('');
  });

  it('shipPhotoCredits does not keep the personal test upload 8607933', () => {
    expect(Object.prototype.hasOwnProperty.call(shipPhotoCredits, '8607933')).toBe(false);
  });

  it('defaultVesselBanner locale strings across tr/en/el/fr contain zero IDO EGE references', () => {
    const locales = { tr: trLocale, en: enLocale, el: elLocale, fr: frLocale };
    for (const [code, dict] of Object.entries(locales)) {
      const screens = (dict as { screens?: Record<string, { defaultVesselBanner?: string }> }).screens ?? {};
      for (const section of ['diversion', 'dossier', 'turnaround'] as const) {
        const banner = screens[section]?.defaultVesselBanner ?? '';
        expect(banner.length, `${code}.screens.${section}.defaultVesselBanner must be non-empty`).toBeGreaterThan(10);
        expect(banner, `${code}.screens.${section}.defaultVesselBanner must not reference IDO EGE`).not.toMatch(
          LEGACY_IDO_EGE_PATTERN
        );
      }
    }
  });
});
