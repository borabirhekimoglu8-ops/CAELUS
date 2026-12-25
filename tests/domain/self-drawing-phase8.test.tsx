import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { I18nProvider } from '../../src/i18n';
import {
   APPROVED_SCREEN_KINDS,
  QuestionShapeLayoutCache,
  SELF_DRAWING_SCHEMA_VERSION,
  auditBoundLayoutZeroUnsourcedNumbers,
  bindSelfDrawingLayout,
  buildDeterministicArchetypeSpec,
  executeSelfDrawingQuestion,
  listPinnedSelfDrawingViews,
  parseSelfDrawingLayoutSpec,
  pinSelfDrawingView,
  removePinnedSelfDrawingView,
  renamePinnedSelfDrawingView,
  resolveModelFreeSelfDrawing,
  type SelfDrawingToolRunner,
  type StorageLike,
  type ToolResultBag,
} from '../../src/domain/selfDrawing';
import { SelfDrawingWorkspace } from '../../src/components/selfDrawing/SelfDrawingWorkspace';

function createMemoryStorage(): StorageLike & { rawMap: Map<string, string> } {
  const rawMap = new Map<string, string>();
  return {
    rawMap,
    getItem: (k) => rawMap.get(k) ?? null,
    setItem: (k, v) => {
      rawMap.set(k, v);
    },
    removeItem: (k) => {
      rawMap.delete(k);
    },
  };
}

const DETERMINISTIC_FAKE_BAG: ToolResultBag = {
  port_lookup: {
    ok: true,
    sourceLabel: 'UN/LOCODE (UNECE) Port Index',
    sourceUrl: 'https://unece.org/trade/cefact/unlocode-code-list-country-and-territory',
    observedAtUtc: '2026-12-25T02:00:00.000Z',
    data: {
      unlocode: 'NLRTM',
      name: 'Rotterdam',
      country: 'NL',
      lat: 51.948,
      lon: 4.142,
    },
  },
  marine_weather: {
    ok: true,
    sourceLabel: 'Open-Meteo Marine Forecast',
    sourceUrl: 'https://open-meteo.com',
    observedAtUtc: '2026-12-25T02:00:00.000Z',
    data: {
      wave_height_m: 1.4,
      wave_period_s: 6.2,
      wind_speed_kn: 18.5,
      wind_compass: 'NW',
      observed_utc: '2026-12-25T02:00:00.000Z',
      next_window_wave_m: 1.9,
      next_window_wind_kn: 22.0,
      window_verdict: 'Berthing window open',
    },
  },
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('K7 Phase 8 — The Screen That Draws Itself (8.1–8.4)', () => {
  describe('8.1 Closed Zod schema & zero-raw-number / zero-markup guard', () => {
    it('validates all 10 deterministic maritime screen archetypes across tr/en/el/fr', () => {
      for (const locale of ['tr', 'en', 'el', 'fr'] as const) {
        for (const kind of APPROVED_SCREEN_KINDS) {
          const spec = buildDeterministicArchetypeSpec(kind, locale);
          const parsed = parseSelfDrawingLayoutSpec(spec);
          expect(parsed.ok, `${kind} (${locale})`).toBe(true);
        }
      }
    });

    it('rejects unknown/unapproved component types and arbitrary extra properties', () => {
      const valid = buildDeterministicArchetypeSpec('sea_weather_screen', 'en');
      const withUnknownComponent = {
        ...valid,
        panels: [
          {
            ...valid.panels[0]!,
            component: 'arbitrary_html_iframe',
          },
        ],
      };
      const res1 = parseSelfDrawingLayoutSpec(withUnknownComponent);
      expect(res1.ok).toBe(false);
      if (!res1.ok) {
        expect(res1.errorCode).toBe('UNKNOWN_COMPONENT_OR_SCHEMA_VIOLATION');
      }

      const withExtraStyleProp = {
        ...valid,
        customCss: 'body { background: red }',
      };
      const res2 = parseSelfDrawingLayoutSpec(withExtraStyleProp);
      expect(res2.ok).toBe(false);
    });

    it('rejects any raw numeric field anywhere in the layout JSON tree', () => {
      const valid = buildDeterministicArchetypeSpec('sea_weather_screen', 'en');
      const withRawNumber = {
        ...valid,
        world: {
          ...valid.world,
          metrics: [
            {
              ...valid.world.metrics[0]!,
              rawNumericLeak: 14.6,
            },
          ],
        },
      };
      const res = parseSelfDrawingLayoutSpec(withRawNumber);
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.errorCode).toBe('RAW_NUMBER_FORBIDDEN');
        expect(res.issues[0]?.path).toContain('rawNumericLeak');
      }
    });

    it('rejects inline numbers smuggled inside prose labels/headlines', () => {
      const valid = buildDeterministicArchetypeSpec('sea_weather_screen', 'en');
      const smuggled = {
        ...valid,
        headline: 'Wave height at Rotterdam is 2.4 meters right now',
      };
      const res = parseSelfDrawingLayoutSpec(smuggled);
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.errorCode).toBe('INLINE_NUMBER_IN_TEXT_FORBIDDEN');
      }
    });

    it('rejects arbitrary HTML, CSS, script URIs, code blocks, and prototype-pollution refs', () => {
      const valid = buildDeterministicArchetypeSpec('sea_weather_screen', 'en');

      for (const badHeadline of [
        '<script>alert("xss")</script>',
        '<img src=x onerror=fetch("//evil")>',
        'javascript:void(0)',
        'expression(alert())',
        '```js\nconsole.log(window)\n```',
      ]) {
        const res = parseSelfDrawingLayoutSpec({ ...valid, headline: badHeadline });
        expect(res.ok, badHeadline).toBe(false);
        if (!res.ok) {
          expect(res.errorCode).toBe('ARBITRARY_HTML_CSS_OR_CODE_FORBIDDEN');
        }
      }

      const protoRef = {
        ...valid,
        decision: {
          ...valid.decision,
          verdictRef: { $ref: 'marine_weather.__proto__.polluted' },
        },
      };
      expect(parseSelfDrawingLayoutSpec(protoRef).ok).toBe(false);
    });
  });

  describe('8.2 Strict tool-result-by-reference binder & fail-closed suppression', () => {
    it('binds every rendered number strictly from tool results and passes provenance audit', () => {
      const spec = buildDeterministicArchetypeSpec('sea_weather_screen', 'en');
      const outcome = bindSelfDrawingLayout(spec, DETERMINISTIC_FAKE_BAG, 'en');
      expect(outcome.status).toBe('ready');
      if (outcome.status !== 'ready') return;

      const audit = auditBoundLayoutZeroUnsourcedNumbers(outcome.layout, DETERMINISTIC_FAKE_BAG);
      expect(audit.ok).toBe(true);
      expect(audit.unsourcedNumbers).toEqual([]);
      expect(outcome.layout.world.metrics.find((m) => m.key === 'wave_now')?.numericValue).toBe(1.4);
      expect(outcome.layout.scenarios).toHaveLength(2);
      expect(outcome.layout.decision.verdictText).toBe('Berthing window open');
    });

    it('cleanly suppresses the ENTIRE layout when even one referenced number is missing or NaN', () => {
      const spec = buildDeterministicArchetypeSpec('sea_weather_screen', 'en');

      // Missing next_window_wave_m -> entire layout must be hidden (null), zero partial numbers
      const incompleteBag: ToolResultBag = {
        port_lookup: DETERMINISTIC_FAKE_BAG.port_lookup,
        marine_weather: {
          ...DETERMINISTIC_FAKE_BAG.marine_weather!,
          data: {
            ...DETERMINISTIC_FAKE_BAG.marine_weather!.data,
            next_window_wave_m: undefined,
          },
        },
      };
      const suppressed = bindSelfDrawingLayout(spec, incompleteBag, 'en');
      expect(suppressed.status).toBe('suppressed');
      expect(suppressed.suppressed).toBe(true);
      expect(suppressed.layout).toBeNull();
      expect(suppressed.unresolvedRefs.some((r) => r.refKey === 'marine_weather.next_window_wave_m')).toBe(true);
      expect(suppressed.honestMessage).toMatch(/suppressed|missing/i);

      // NaN numeric value -> also suppressed cleanly
      const nanBag: ToolResultBag = {
        port_lookup: DETERMINISTIC_FAKE_BAG.port_lookup,
        marine_weather: {
          ...DETERMINISTIC_FAKE_BAG.marine_weather!,
          data: {
            ...DETERMINISTIC_FAKE_BAG.marine_weather!.data,
            wave_height_m: Number.NaN,
          },
        },
      };
      const suppressedNan = bindSelfDrawingLayout(spec, nanBag, 'tr');
      expect(suppressedNan.status).toBe('suppressed');
      expect(suppressedNan.layout).toBeNull();
    });
  });

  describe('8.3 Model-free deterministic resolver, shape cache & injected fake planner', () => {
    it('resolves common operator questions with zero live AI calls and hits the shape cache across ports', async () => {
      // Any accidental network fetch throws immediately
      vi.stubGlobal('fetch', () => {
        throw new Error('LIVE_NETWORK_FORBIDDEN_IN_CI_UNIT_TEST');
      });

      const cache = new QuestionShapeLayoutCache(32);
      const r1 = resolveModelFreeSelfDrawing('Rotterdam limanında şu an hava ve dalga nasıl?', 'tr', cache);
      const r2 = resolveModelFreeSelfDrawing('Pire limanında şu an hava ve dalga nasıl?', 'tr', cache);

      expect(r1.matched).toBe(true);
      expect(r1.cacheHit).toBe(false);
      expect(r2.matched).toBe(true);
      expect(r2.cacheHit).toBe(true);
      expect(r1.shapeKey).toBe(r2.shapeKey);
      expect(r1.spec).toBe(r2.spec);
      expect(r1.subjects.portUnlocodes).toEqual(['NLRTM']);
      expect(r2.subjects.portUnlocodes).toEqual(['GRPIR']);
      expect(cache.hits).toBe(1);
    });

    it('blocks hallucinating or malicious output from an injected modelPlanner via closed schema gate', async () => {
      const dummyRunner: SelfDrawingToolRunner = async () => DETERMINISTIC_FAKE_BAG;

      const blocked = await executeSelfDrawingQuestion({
        question: 'Unmatched synthetic futuristic question without maritime keywords',
        locale: 'en',
        toolRunner: dummyRunner,
        modelPlanner: async () => ({
          requiredTools: ['marine_weather'],
          candidateSpec: {
            schemaVersion: SELF_DRAWING_SCHEMA_VERSION,
            screenKind: 'sea_weather_screen',
            headline: 'Hallucinated wave height 4.8m',
            injectedPrice: 9999,
          },
        }),
      });

      expect(blocked.resolutionMode).toBe('rejected_schema');
      expect(blocked.bindOutcome.status).toBe('suppressed');
      expect(blocked.bindOutcome.layout).toBeNull();
    });
  });

  describe('8.4 Pin, rename, remove saved views (world + 2 scenarios + 1 decision) & UI workspace', () => {
    it('persists pin, rename, and remove cleanly in storage and drops tampered storage payloads', () => {
      const storage = createMemoryStorage();
      const spec = buildDeterministicArchetypeSpec('sea_weather_screen', 'tr');

      const pinned = pinSelfDrawingView(
        {
          title: 'Rotterdam Hava Penceresi',
          question: 'Rotterdam limanında şu an hava ve dalga nasıl?',
          shapeKey: 'shape_test_1',
          spec,
          lastVerifiedToolBag: DETERMINISTIC_FAKE_BAG,
          nowIso: '2026-12-25T02:10:00.000Z',
        },
        storage
      );

      expect(listPinnedSelfDrawingViews(storage)).toHaveLength(1);
      expect(listPinnedSelfDrawingViews(storage)[0]?.title).toBe('Rotterdam Hava Penceresi');

      const renamed = renamePinnedSelfDrawingView(pinned.id, 'Kuzey Denizi Yanaşma Kontrolü', {
        storage,
        nowIso: '2026-12-25T02:15:00.000Z',
      });
      expect(renamed?.title).toBe('Kuzey Denizi Yanaşma Kontrolü');
      expect(listPinnedSelfDrawingViews(storage)[0]?.title).toBe('Kuzey Denizi Yanaşma Kontrolü');

      expect(removePinnedSelfDrawingView(pinned.id, storage)).toBe(true);
      expect(listPinnedSelfDrawingViews(storage)).toHaveLength(0);

      // Tamper localStorage directly with a raw number inside spec -> must be rejected on read!
      storage.setItem(
        'caelus.self_drawing.pinned_views.v1',
        JSON.stringify([
          {
            id: 'sdv_tampered',
            title: 'Tampered',
            question: 'Tampered?',
            shapeKey: 'shape_tamper',
            pinnedAtUtc: '2026-12-25T02:10:00.000Z',
            updatedAtUtc: '2026-12-25T02:10:00.000Z',
            spec: { ...spec, rawHallucinatedNumber: 42 },
          },
        ])
      );
      expect(listPinnedSelfDrawingViews(storage)).toEqual([]);
    });

    it('renders SelfDrawingWorkspace, binds tool refs, pins/renames/removes views, and suppresses missing refs', async () => {
      const storage = createMemoryStorage();
      let simulateMissingData = false;
      const fakeRunner: SelfDrawingToolRunner = async () =>
        simulateMissingData
          ? {
              port_lookup: DETERMINISTIC_FAKE_BAG.port_lookup,
              marine_weather: {
                ok: false,
                sourceLabel: 'Open-Meteo',
                sourceUrl: 'https://open-meteo.com',
                observedAtUtc: null,
                data: {},
                errorReason: 'Live marine telemetry offline',
              },
            }
          : DETERMINISTIC_FAKE_BAG;

      render(
        <I18nProvider initialLocale="en">
          <SelfDrawingWorkspace toolRunner={fakeRunner} storage={storage} />
        </I18nProvider>
      );

      expect(screen.getByTestId('self-drawing-empty')).toBeInTheDocument();

      fireEvent.change(screen.getByTestId('self-drawing-input'), {
        target: { value: 'What is the current wave and wind state at Rotterdam port?' },
      });
      fireEvent.click(screen.getByTestId('self-drawing-submit-btn'));

      const canvas = await screen.findByTestId('self-drawing-canvas');
      expect(canvas).toHaveAttribute('data-screen-kind', 'sea_weather_screen');
      expect(screen.getByTestId('self-drawing-world')).toHaveTextContent('Rotterdam');
      expect(screen.getByTestId('self-drawing-metric-wave_now')).toHaveAttribute(
        'data-ref-key',
        'marine_weather.wave_height_m'
      );
      expect(screen.getByTestId('self-drawing-scenario-alpha')).toBeInTheDocument();
      expect(screen.getByTestId('self-drawing-scenario-beta')).toBeInTheDocument();
      expect(screen.getByTestId('self-drawing-decision-action')).toBeInTheDocument();

      // Pin view
      fireEvent.change(screen.getByTestId('self-drawing-pin-title-input'), {
        target: { value: 'Rotterdam Morning Check' },
      });
      fireEvent.click(screen.getByTestId('self-drawing-pin-btn'));

      const savedList = listPinnedSelfDrawingViews(storage);
      expect(savedList).toHaveLength(1);
      const savedId = savedList[0]!.id;
      expect(screen.getByTestId(`self-drawing-pinned-item-${savedId}`)).toHaveTextContent(
        'Rotterdam Morning Check'
      );

      // Rename view in UI
      fireEvent.click(screen.getByTestId(`self-drawing-rename-btn-${savedId}`));
      fireEvent.change(screen.getByTestId(`self-drawing-rename-input-${savedId}`), {
        target: { value: 'Rotterdam Shift Handover' },
      });
      fireEvent.click(screen.getByTestId(`self-drawing-rename-save-${savedId}`));
      expect(screen.getByTestId(`self-drawing-pinned-item-${savedId}`)).toHaveTextContent(
        'Rotterdam Shift Handover'
      );

      // Suppress layout when tool returns missing/failed data
      simulateMissingData = true;
      fireEvent.change(screen.getByTestId('self-drawing-input'), {
        target: { value: 'What is the current wave and wind state at Rotterdam port?' },
      });
      fireEvent.click(screen.getByTestId('self-drawing-submit-btn'));
      await waitFor(() => {
        expect(screen.getByTestId('self-drawing-suppressed')).toBeInTheDocument();
      });
      expect(screen.queryByTestId('self-drawing-canvas')).toBeNull();

      // Remove pinned view
      fireEvent.click(screen.getByTestId(`self-drawing-remove-btn-${savedId}`));
      expect(listPinnedSelfDrawingViews(storage)).toHaveLength(0);
    });
  });
});
