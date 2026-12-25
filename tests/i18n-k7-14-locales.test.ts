import { createElement, Fragment, type FC } from 'react';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { I18nProvider, SUPPORTED_LOCALES, type CaelusLocale, type UiLocale } from '../src/i18n';
import { EXTRA_LOCALES, type ExtraLocale } from '../src/i18n/extraLocales';
import { GHOST_LIGHT_CORE_COPY } from '../src/i18n/extra/k7/ghostLightsCore';
import { getCachedK7LocaleBundle, loadK7LocaleBundle } from '../src/i18n/extra/k7/loader';
import type { K7ExtraLocaleBundle } from '../src/i18n/extra/k7/types';
import { K7_SHELL_NAV_COPY } from '../src/components/notary/K7HorizonShell';
import { NOTARY_COPY } from '../src/components/notary/notaryCopy';
import { NOTARY_PORT_PANEL_COPY } from '../src/components/notary/NotaryPortPanel';
import { WAIT_KILLER_COPY } from '../src/components/waitKiller/waitKillerCopy';
import { WAIT_KILLER_WORLD_PANEL_COPY } from '../src/components/waitKiller/WaitKillerWorldPanel';
import { SELF_DRAWING_COPY } from '../src/components/selfDrawing/selfDrawingCopy';
import { NEGOTIATION_ROOM_COPY } from '../src/components/marketplace/NegotiationRoomCopy';
import { MARKETPLACE_COPY } from '../src/components/marketplace/marketplaceCopy';
import { NotaryPage, type NotaryPageProps } from '../src/screens/notary/NotaryPage';
import { WaitKillerPage, type WaitKillerPageProps } from '../src/screens/waitKiller/WaitKillerPage';
import { SelfDrawingWorkspace } from '../src/components/selfDrawing/SelfDrawingWorkspace';
import { NegotiationRoomPanel } from '../src/components/marketplace/NegotiationRoomPanel';
import { GhostLightPanel } from '../src/world/ui/GhostLightPanel';
import type { GhostLightFeed } from '../src/world/data/ghostLights';

const ALL_14_LOCALES: readonly UiLocale[] = [...SUPPORTED_LOCALES, ...EXTRA_LOCALES];

const BANNED_WORDS_RE =
  /\b(asistan|assistant|asistente|assistent|assistente|asystent|dark\s*ship|dark\s*vessel|karanlık\s*gemi|buque\s*oscuro|navire\s*fant[oô]me|geisterschiff|dunkles\s*schiff|nave\s*oscura|nave\s*fantasma|ciemny\s*statek|mørkt\s*skip|tamni\s*brod|taktik|tactical|komuta\s*alanı|egemen\s*komuta|egemen\s*platform|yeni\s*nesil|operasyon\s*resmi|devrimsel|sinerji|illegal|yasa\s*dışı|smuggl\w*|kaçak|suspect|şüpheli)\b|(?:ассистент|помощник|асистент|т[её]мное\s+судно|темне\s+судно|暗船|助手|سفينة\s+مظلمة|مساعد)/i;

const UNIVERSAL_TECHNICAL_VALUES = new Set([
  'CAELUS',
  'SHA-256',
  'SHA-256 (RFC 8785)',
  '2026-03-02T05:00',
  '2026-01-10T16:00',
  'neg_inv_...',
  'YYYY-MM-DDTHH:MM:SSZ (UTC)',
  '05-12 08:00 UTC',
  '2026-03-02 05:00 UTC · 06:00 (+01:00)',
  'NORTHERN HORIZON · IMO 9778791',
  '10.5 kn',
  'Port (UN/LOCODE)',
  'UN/LOCODE (optional)',
  'record.json (4096 bytes)',
]);

const EXPECTED_GHOST_LABELS: Record<UiLocale, string> = {
  tr: 'denizde parlak cisim',
  en: 'bright object at sea',
  el: 'φωτεινό αντικείμενο στη θάλασσα',
  fr: 'objet lumineux en mer',
  es: 'objeto brillante en el mar',
  de: 'helles Objekt auf See',
  it: 'oggetto luminoso in mare',
  pl: 'jasny obiekt na morzu',
  nb: 'lyst objekt til sjøs',
  hr: 'svijetli objekt na moru',
  ru: 'яркий объект в море',
  uk: "яскравий об'єкт у морі",
  zh: '海上亮目标',
  ar: 'جسم مضيء في البحر',
};

function buildCoreBundle(locale: CaelusLocale): K7ExtraLocaleBundle {
  return {
    notary: NOTARY_COPY[locale],
    notaryShell: K7_SHELL_NAV_COPY[locale],
    notaryPortPanel: NOTARY_PORT_PANEL_COPY[locale],
    waitKiller: WAIT_KILLER_COPY[locale],
    waitKillerWorldPanel: WAIT_KILLER_WORLD_PANEL_COPY[locale],
    selfDrawing: SELF_DRAWING_COPY[locale],
    negotiationRoom: NEGOTIATION_ROOM_COPY[locale],
    negotiationLineLabels: MARKETPLACE_COPY[locale].lineLabels,
    ghostLights: GHOST_LIGHT_CORE_COPY[locale],
  };
}

/**
 * Evaluates every formatter function in a K7 bundle with deterministic realistic sample inputs
 * so parity, non-emptiness, anti-leak, and banned-word gates inspect 100% of rendered strings.
 */
function sampleInvokeFunction(path: string, fn: (...args: unknown[]) => unknown): string {
  switch (path) {
    case 'notary.partedTitle':
      return String(fn('2026-03-02T05:00:00Z', '+USD 4200.00'));
    case 'notary.singleSideTitle':
      return String(fn('Owner'));
    case 'notary.eventsOnlyTitle':
      return String(fn(4));
    case 'notary.termsDifferNote':
      return String(fn('demurrage_rate'));
    case 'notary.sealConfirmCheckbox':
      return String(fn('abcdef1234567890'));
    case 'notary.sealedBadge':
      return String(fn('key-2026', '2026-03-02T05:00:00Z'));
    case 'notary.utcAxisLabel':
      return String(fn('05-12 08:00'));
    case 'notary.utcAndPortLine':
      return String(fn('2026-03-02 05:00', '06:00', '+01:00'));
    case 'notary.fileSizeLine':
      return String(fn('record.json', 4096));
    case 'notary.clockChangePrompt':
      return String(fn('2026-03-29T01:00Z'));
    case 'notary.verifyPage.titleValid':
      return String(fn('NORTHERN HORIZON', 'Rotterdam'));
    case 'notary.verifyPage.historicalKeyNote':
      return String(fn('2026-06-01T00:00:00Z'));
    case 'notary.verifyPage.keysNote':
      return `${String(fn('live'))} | ${String(fn('bundled'))}`;
    case 'notaryShell.seaNote':
      return `${String(fn('Rotterdam', '1.8', false, 'Open-Meteo'))} | ${String(fn('North Atlantic', '5.2', true, null))}`;
    case 'waitKiller.speedKnCell':
      return String(fn('10.5'));
    case 'waitKiller.horizonCell':
      return String(fn(24));
    case 'waitKiller.shipChipLabel':
      return String(fn('NORTHERN HORIZON', '9778791'));
    case 'waitKiller.clauseSpottedLine':
      return String(fn('14', 'virtual_arrival', true, 'speed clause excerpt'));
    case 'waitKiller.ledgerRowLine':
      return String(fn('12.0', '9.5', 'accepted', 'right', '4200 kg', 1));
    case 'waitKiller.decisionSentence':
      return String(fn('12.0', '9.5', '2026-01-10 15:00 UTC', '2026-01-10 16:00 UTC'));
    case 'waitKiller.savingLine':
      return String(fn('4.20 t', 'USD 2500', '3.0 h'));
    case 'waitKiller.riskLine':
      return String(fn('speed over ground', '1.2 h'));
    case 'waitKiller.queueNote':
      return String(fn(2, 24));
    case 'waitKiller.beatsLabel':
      return `${String(fn(true))} | ${String(fn(false))}`;
    case 'waitKiller.areasPassingLine':
      return String(fn(24, 2, 2));
    case 'waitKiller.redWarningBody':
      return String(fn('no_clause'));
    case 'waitKiller.ledger.verifiedLine':
      return `${String(fn('abcdef1234567890abcdef'))} | ${String(fn(null))}`;
    case 'waitKillerWorldPanel.gateOpenLine':
      return String(fn(14));
    case 'waitKillerWorldPanel.gateClosedLine':
      return `${String(fn(12, 2))} | ${String(fn(null, 2))}`;
    case 'ghostLights.showListLabel':
      return String(fn(7, 'obj'));
    case 'ghostLights.researchRunNote':
      return String(fn('50408379305', '2026-12-18 23:13 UTC'));
    case 'ghostLights.samplePreviewTitle':
      return String(fn(10));
    default:
      throw new Error(`Unhandled K7 formatter path in test: ${path}`);
  }
}

interface FlattenedLeaf {
  readonly path: string;
  readonly kind: 'string' | 'function';
  readonly value: string;
}

function flattenBundle(obj: unknown, prefix = '', acc: FlattenedLeaf[] = []): FlattenedLeaf[] {
  if (typeof obj === 'string') {
    acc.push({ path: prefix, kind: 'string', value: obj });
    return acc;
  }
  if (typeof obj === 'function') {
    const rendered = sampleInvokeFunction(prefix, obj as (...args: unknown[]) => unknown);
    acc.push({ path: prefix, kind: 'function', value: rendered });
    return acc;
  }
  if (Array.isArray(obj)) {
    obj.forEach((item, idx) => flattenBundle(item, `${prefix}[${idx}]`, acc));
    return acc;
  }
  if (obj && typeof obj === 'object') {
    for (const key of Object.keys(obj as Record<string, unknown>).sort()) {
      const next = prefix ? `${prefix}.${key}` : key;
      flattenBundle((obj as Record<string, unknown>)[key], next, acc);
    }
    return acc;
  }
  throw new Error(`Unexpected non-string/non-function leaf at ${prefix}: ${typeof obj}`);
}

const bundlesByLocale = new Map<UiLocale, K7ExtraLocaleBundle>();
const flattenedByLocale = new Map<UiLocale, Map<string, FlattenedLeaf>>();

beforeAll(async () => {
  for (const core of SUPPORTED_LOCALES) {
    const bundle = buildCoreBundle(core);
    bundlesByLocale.set(core, bundle);
    flattenedByLocale.set(
      core,
      new Map(flattenBundle(bundle).map((entry) => [entry.path, entry])),
    );
  }
  for (const extra of EXTRA_LOCALES) {
    const loaded = await loadK7LocaleBundle(extra);
    if (!loaded) throw new Error(`Failed to load lazy K7 locale chunk for '${extra}'`);
    expect(getCachedK7LocaleBundle(extra)).toBe(loaded);
    bundlesByLocale.set(extra, loaded);
    flattenedByLocale.set(
      extra,
      new Map(flattenBundle(loaded).map((entry) => [entry.path, entry])),
    );
  }
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  document.documentElement.dir = 'ltr';
  document.documentElement.lang = 'en-US';
});

describe('Paket K — K7 Phases 6–10 complete 14-language parity & safety gate', () => {
  it('loads all 10 extra K7 locale chunks lazily and caches them synchronously', () => {
    expect(ALL_14_LOCALES).toHaveLength(14);
    for (const extra of EXTRA_LOCALES) {
      expect(getCachedK7LocaleBundle(extra)).not.toBeNull();
    }
  });

  it('guarantees 100% key and leaf-type parity across all 5 K7 domains and all 14 languages', () => {
    const enMap = flattenedByLocale.get('en')!;
    const enKeys = [...enMap.keys()].sort();
    expect(enKeys.length).toBeGreaterThan(250);

    for (const locale of ALL_14_LOCALES) {
      const locMap = flattenedByLocale.get(locale)!;
      const locKeys = [...locMap.keys()].sort();
      expect(locKeys, `Key mismatch for locale '${locale}'`).toEqual(enKeys);

      for (const key of enKeys) {
        expect(locMap.get(key)!.kind, `Kind mismatch at ${locale}:${key}`).toBe(enMap.get(key)!.kind);
      }
    }
  });

  it('contains zero empty or whitespace-only strings across all 14 languages', () => {
    for (const locale of ALL_14_LOCALES) {
      const locMap = flattenedByLocale.get(locale)!;
      for (const [path, leaf] of locMap.entries()) {
        expect(leaf.value.trim().length, `Empty string at ${locale}:${path}`).toBeGreaterThan(0);
      }
    }
  });

  it('contains zero untranslated English leaks on non-English long strings (>= 12 chars)', () => {
    const enMap = flattenedByLocale.get('en')!;
    const leaks: string[] = [];

    for (const locale of ALL_14_LOCALES) {
      if (locale === 'en') continue;
      const locMap = flattenedByLocale.get(locale)!;
      for (const [path, leaf] of locMap.entries()) {
        const enVal = enMap.get(path)!.value.trim();
        const locVal = leaf.value.trim();
        if (enVal.length < 12) continue;
        if (UNIVERSAL_TECHNICAL_VALUES.has(enVal)) continue;
        if (locVal === enVal) {
          leaks.push(`${locale}:${path} === "${enVal}"`);
        }
      }
    }

    expect(leaks).toEqual([]);
  });

  it('contains zero banned or accusatory words across all 14 languages and all 5 K7 domains', () => {
    const violations: string[] = [];

    for (const locale of ALL_14_LOCALES) {
      const locMap = flattenedByLocale.get(locale)!;
      for (const [path, leaf] of locMap.entries()) {
        // Note: tr/en researchRunNote cites the existing repo filename `docs/research/sentinel1-dark-vessels.md`
        const sanitized = leaf.value.replace(/docs\/research\/sentinel1-dark-vessels\.md/g, '');
        if (BANNED_WORDS_RE.test(sanitized)) {
          violations.push(`${locale}:${path} -> "${leaf.value}"`);
        }
      }
    }

    expect(violations).toEqual([]);
  });

  it('enforces exact non-accusatory Phase 10 Sentinel-1 "bright object at sea" wording in all 14 languages', () => {
    for (const locale of ALL_14_LOCALES) {
      const bundle = bundlesByLocale.get(locale)!;
      expect(bundle.ghostLights.objectLabel).toBe(EXPECTED_GHOST_LABELS[locale]);
      expect(bundle.ghostLights.heading).toContain(EXPECTED_GHOST_LABELS[locale]);
      expect(bundle.ghostLights.heading).toContain('Sentinel-1');
    }
  });

  it('renders all 5 K7 surfaces in extra languages (Spanish & Arabic RTL) with live lazy copy', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ ok: true, user: null, companies: [] }), { status: 200 }),
    );

    const sampleFeed: GhostLightFeed = {
      status: 'ok',
      attribution: 'Contains modified Copernicus Sentinel data 2026',
      fetchedAtUtc: '2026-12-18T16:10:00Z',
      scenes: [
        {
          area: 'marmara_istanbul',
          sceneId: 'S1A_IW_GRDH_1SDV_20261218T155800',
          sceneUtc: '2026-12-18T15:58:00Z',
          detectionCount: 1,
          aisChecked: true,
          credit: 'Contains modified Copernicus Sentinel data 2026',
        },
      ],
      detections: [
        {
          id: 'S1A_IW_GRDH_1SDV_20261218T155800:0',
          area: 'marmara_istanbul',
          sceneId: 'S1A_IW_GRDH_1SDV_20261218T155800',
          sceneUtc: '2026-12-18T15:58:00Z',
          lon: 28.9123,
          lat: 40.8812,
          sizePx20m: 8,
          peakDn: 420,
          aisMatchState: 'unmatched',
          credit: 'Contains modified Copernicus Sentinel data 2026',
        },
      ],
    };

    // 1. Arabic RTL check across all 5 surfaces
    const { unmount } = render(
      createElement(I18nProvider, {
        initialLocale: 'ar' as ExtraLocale,
        children: createElement(
          Fragment,
          null,
          createElement(NotaryPage as FC<NotaryPageProps>, {}),
          createElement(WaitKillerPage as FC<WaitKillerPageProps>, {
            queueOverride: null,
            nowUtcOverride: '2026-12-25T10:00:00.000Z',
          }),
          createElement(SelfDrawingWorkspace),
          createElement(NegotiationRoomPanel),
          createElement(GhostLightPanel, {
            feed: sampleFeed,
            selected: null,
            onPick: vi.fn(),
            onClearSelected: vi.fn(),
          }),
        ),
      }),
    );

    await waitFor(() => {
      expect(document.documentElement.dir).toBe('rtl');
      expect(screen.getByTestId('notary-page').textContent).toContain('كاتب العدل البحري');
      expect(screen.getByTestId('wait-killer-page').textContent).toContain('تقليص الانتظار');
      expect(screen.getByTestId('self-drawing-workspace').textContent).toContain('الشاشة ذاتية الرسم');
      expect(screen.getByTestId('negotiation-room-panel').textContent).toContain('طرفان، غرفة واحدة');
      expect(screen.getByTestId('world-stage-ghost-lights').textContent).toContain('جسم مضيء في البحر');
      expect(screen.getByTestId('world-stage-ghost-not-live').textContent).toContain('ليس تتبعاً حياً');
      expect(screen.getByTestId('world-stage-ghost-utc').textContent).toContain('2026-12-18 15:58 UTC');
    });
    unmount();

    // 2. Spanish LTR check across GhostLightPanel & NegotiationRoomPanel
    render(
      createElement(I18nProvider, {
        initialLocale: 'es' as ExtraLocale,
        children: createElement(
          Fragment,
          null,
          createElement(NegotiationRoomPanel),
          createElement(GhostLightPanel, {
            feed: sampleFeed,
            selected: null,
            onPick: vi.fn(),
            onClearSelected: vi.fn(),
          }),
        ),
      }),
    );

    await waitFor(() => {
      expect(document.documentElement.dir).toBe('ltr');
      expect(screen.getByTestId('negotiation-room-panel').textContent).toContain('Dos Partes, Una Sala');
      expect(screen.getByTestId('world-stage-ghost-lights').textContent).toContain('objeto brillante en el mar');
      expect(screen.getByTestId('world-stage-ghost-not-live').textContent).toContain('No es seguimiento en vivo');
    });
  });
});
