import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { I18nProvider, setActiveLocale } from '../src/i18n';
import { formatDailyCoverSentence } from '../src/domain/today/bugunCopy';
import {
  buildBugunRoleMetrics,
  buildBugunSituationCards,
  buildDeterministicMorningBrief,
  type BugunSituationBuildInput,
} from '../src/domain/today/bugunEngine';
import { BugunRoleHome } from '../src/components/home/BugunRoleHome';
import {
  clearMorningBriefCacheForTests,
  MORNING_BRIEF_AI_MODEL,
  onRequestGet,
  onRequestPost,
} from '../functions/api/v1/core/morning-brief';
import type { PagesContext } from '../functions/api/_shared';

function makeBaseInput(overrides: Partial<BugunSituationBuildInput> = {}): BugunSituationBuildInput {
  return {
    locale: 'en',
    role: 'fleet_manager',
    todayIso: '2026-12-15',
    fleetVessels: [],
    selectedVessel: null,
    certificates: [],
    openVoyages: [],
    portNameLookup: (code) => (code === 'TRMER' ? 'Mersin' : code),
    voyageStepLabelLookup: (status) => status,
    liveWeather: null,
    straits: [],
    watchEvents: [],
    openIngestCount: 0,
    activeCorridorLabel: null,
    commercialNetEur: null,
    ...overrides,
  };
}

function makeMockPagesContext(opts: {
  url?: string;
  method?: 'GET' | 'POST';
  body?: unknown;
  aiRun?: (model: string, input: Record<string, unknown>) => Promise<unknown>;
  neuronsUsedToday?: number;
}): PagesContext {
  const facts = new Map<string, { value_json: string; observed_utc: string; ttl_s: number }>();
  const neurons = opts.neuronsUsedToday ?? 0;

  const db = {
    prepare(sql: string) {
      let args: unknown[] = [];
      const stmt = {
        bind(...values: unknown[]) {
          args = values;
          return stmt;
        },
        async first<T>() {
          if (sql.includes('SUM(neurons_used)')) {
            return { total: neurons } as unknown as T;
          }
          if (sql.includes('COUNT(*) AS c')) {
            return { c: 0 } as unknown as T;
          }
          if (sql.includes('FROM facts WHERE subject_kind')) {
            const key = `${String(args[0])}:${String(args[1])}:${String(args[2])}`;
            const hit = facts.get(key);
            if (!hit) return null;
            return {
              id: 'fact_cached',
              subject_kind: args[0],
              subject_id: args[1],
              predicate: args[2],
              value_json: hit.value_json,
              unit: null,
              source_id: 'workers-ai-llama-3.1-8b',
              source_url: 'caelus://core/morning-brief',
              observed_utc: hit.observed_utc,
              fetched_utc: hit.observed_utc,
              ttl_s: hit.ttl_s,
              confidence: 0.9,
              agent_id: 'watch',
              evidence_hash: 'abc',
            } as unknown as T;
          }
          return null;
        },
        async all<T>() {
          return { results: [] as T[] };
        },
        async run() {
          if (sql.includes('INSERT OR IGNORE INTO facts')) {
            const key = `${String(args[1])}:${String(args[2])}:${String(args[3])}`;
            facts.set(key, {
              value_json: String(args[4]),
              observed_utc: String(args[8]),
              ttl_s: Number(args[10] ?? 86400),
            });
          }
          return {};
        },
      };
      return stmt;
    },
    async batch() {
      return [];
    },
  };

  const req = new Request(opts.url ?? 'https://app.caelusmaritime.dev/api/v1/core/morning-brief', {
    method: opts.method ?? 'POST',
    headers: { 'Content-Type': 'application/json' },
    ...(opts.method === 'POST' ? { body: JSON.stringify(opts.body ?? {}) } : {}),
  });

  return {
    request: req,
    env: {
      DB: db,
      ...(opts.aiRun ? { AI: { run: opts.aiRun } } : {}),
    },
    params: {},
  };
}

describe('Task 11 PR 2 — Pure "Bugün" Situation Engine, Role Metrics & Daily Cover', () => {
  beforeEach(() => {
    window.localStorage.clear();
    clearMorningBriefCacheForTests();
    setActiveLocale('en');
  });

  afterEach(() => {
    vi.restoreAllMocks();
    clearMorningBriefCacheForTests();
  });

  it('formats the real-count daily cover sentence cleanly in TR/EN/EL/FR with zero Turkish leak in EN', () => {
    expect(formatDailyCoverSentence('tr', 3, 1)).toBe('Bugün 3 gemi seferde, 1 uyarı');
    expect(formatDailyCoverSentence('tr', 0, 0)).toBe('Bugün 0 gemi seferde, 0 uyarı');
    expect(formatDailyCoverSentence('en', 3, 1)).toBe('Today: 3 ships at sea, 1 alert');
    expect(formatDailyCoverSentence('en', 1, 2)).toBe('Today: 1 ship at sea, 2 alerts');
    expect(formatDailyCoverSentence('el', 2, 1)).toContain('Σήμερα');
    expect(formatDailyCoverSentence('fr', 2, 1)).toContain('Aujourd’hui');
    expect(/[ğĞşŞıİ]/.test(formatDailyCoverSentence('en', 3, 1))).toBe(false);
  });

  it('produces zero fabricated cards when no real fleet, weather, or watch alerts exist', () => {
    const input = makeBaseInput();
    const cards = buildBugunSituationCards(input);
    expect(cards).toEqual([]);

    const metrics = buildBugunRoleMetrics(input, cards);
    expect(metrics).toHaveLength(3);
    expect(metrics[0].value).toBe('0');
  });

  it('builds a critical IOPP certificate expiry card (9 days left) and Task 06 port weather card with evidence', () => {
    const input = makeBaseInput({
      locale: 'tr',
      role: 'fleet_manager',
      todayIso: '2026-12-15',
      fleetVessels: [
        {
          imo: '9074729',
          name: 'MV EGE',
          shipType: 'general_cargo',
          flagIso2: 'TR',
          loaMeters: 112,
          beamMeters: 16,
          draftMeters: 5.2,
        },
      ],
      certificates: [
        {
          id: 'cert-iopp-1',
          imo: '9074729',
          kind: 'iopp',
          customTitle: null,
          number: 'IOPP-2026-01',
          issuedBy: 'Turk Loydu',
          issuedOn: '2021-12-24',
          expiresOn: '2026-12-24',
          createdAtUtc: '2026-12-01T08:00:00Z',
        },
      ],
      liveWeather: {
        portName: 'Mersin',
        portUnlocode: 'TRMER',
        countryIso2: 'TR',
        depthMeters: 12,
        windKnots: 32,
        waveMeters: 3.8,
        visibilityNm: 6,
        fetchedAtIso: '2026-12-15T08:30:00Z',
        sourceLabel: 'CAELUS Weather',
      },
    });

    const cards = buildBugunSituationCards(input);
    expect(cards.length).toBeGreaterThanOrEqual(2);

    const ioppCard = cards.find((c) => c.id === 'cert-cert-iopp-1');
    expect(ioppCard).toBeDefined();
    expect(ioppCard!.severity).toBe('critical');
    expect(ioppCard!.headline).toContain('MV EGE');
    expect(ioppCard!.headline).toContain('IOPP');
    expect(ioppCard!.headline).toContain('9 gün');
    expect(ioppCard!.evidence.ruleId).toBe('CERT_IOPP');
    expect(ioppCard!.action).toEqual({ kind: 'open_fleet_ship', imo: '9074729' });

    const weatherCard = cards.find((c) => c.id === 'weather-trmer');
    expect(weatherCard).toBeDefined();
    expect(weatherCard!.headline).toContain('Mersin');
    expect(weatherCard!.headline).toContain('32 kn');
    expect(weatherCard!.evidence.sourceUrl).toBe('/api/v1/weather');
  });

  it('reorders equal-severity cards according to active role (captain vs fleet_manager vs finance vs agent) and deduplicates watch alerts', () => {
    const shared = makeBaseInput({
      locale: 'en',
      fleetVessels: [{ imo: '9357597', name: 'CORONA SEA' }],
      certificates: [
        {
          id: 'c1',
          imo: '9357597',
          kind: 'iopp',
          customTitle: null,
          number: '1',
          issuedBy: 'DNV',
          issuedOn: '2022-01-01',
          expiresOn: '2027-01-05', // 21 days -> warning
          createdAtUtc: '2026-12-01T00:00:00Z',
        },
      ],
      liveWeather: {
        portName: 'Piraeus',
        portUnlocode: 'GRPIR',
        countryIso2: 'GR',
        depthMeters: 14,
        windKnots: 27, // warning
        waveMeters: 2.6,
        visibilityNm: 8,
        fetchedAtIso: '2026-12-15T09:00:00Z',
        sourceLabel: 'CAELUS Weather',
      },
      watchEvents: [
        {
          id: 'ev-strait-1',
          kind: 'watch_alert',
          subjectKind: 'strait',
          subjectId: 'istanbul',
          createdUtc: '2026-12-15T09:10:00Z',
          payload: {
            severity: 'elevated',
            rule_ids: ['STRAIT_QUEUE_CONGESTION'],
            strait_name: 'İstanbul Boğazı (Bosporus)',
            queue_total: 46,
            in_transit: 19,
          },
        },
      ],
      straits: [
        // Duplicate of watch event above — must be deduplicated cleanly
        { id: 'istanbul', name: 'İstanbul Boğazı', queueTotal: 46, inTransit: 19, riskLevel: 'HIGH' },
      ],
      openIngestCount: 2,
    });

    const fleetCards = buildBugunSituationCards({ ...shared, role: 'fleet_manager' });
    const captainCards = buildBugunSituationCards({ ...shared, role: 'captain' });

    // Watch strait alert deduplicated against live strait feed (only 1 istanbul card)
    expect(fleetCards.filter((c) => c.category === 'strait_traffic')).toHaveLength(1);
    // Zero Turkish glyph leak in English strait headline
    const straitCard = fleetCards.find((c) => c.category === 'strait_traffic')!;
    expect(/[ğĞşŞıİ]/.test(straitCard.headline)).toBe(false);
    expect(straitCard.headline).toContain('Istanbul Strait');

    // Role ranking differs cleanly: fleet_manager puts certificate first, captain puts weather first
    expect(fleetCards[0].category).toBe('ship_cert');
    expect(captainCards[0].category).toBe('weather_route');

    // Finance metrics show "No data" when commercialNetEur is null (never fake EUR)
    const finMetrics = buildBugunRoleMetrics({ ...shared, role: 'finance', commercialNetEur: null }, fleetCards);
    expect(finMetrics[0].value).toBe('No data');
    expect(finMetrics[2].value).toBe('2');
  });

  it('says a wave or a wind nobody measured is unknown instead of showing zero', () => {
    const headline = (locale: 'tr' | 'en' | 'el' | 'fr', payload: object) =>
      buildBugunSituationCards({
        locale, role: 'captain', todayIso: '2026-12-24', fleetVessels: [], selectedVessel: null, certificates: [], liveWeather: null, straits: [], openIngestCount: 0,
        openVoyages: [], activeCorridorLabel: null, commercialNetEur: null, portNameLookup: () => 'Sydney', voyageStepLabelLookup: () => '',
        watchEvents: [{
          id: 'w', kind: 'watch_alert', subjectKind: 'port', subjectId: 'AUSYD', createdUtc: '2026-12-24T09:00:00Z',
          payload: { severity: 'elevated', rule_ids: ['WEATHER_WIND_LIMIT'], ...payload },
        }],
      })[0].headline;
    expect(headline('en', { wind_kn: 37, wave_height_m: null })).toContain('wind 37 kn, wave unknown');
    expect(headline('tr', { wind_kn: 37 })).toContain('dalga bilinmiyor');
    expect(headline('el', { wave_height_m: 4.2 })).toContain('άνεμος άγνωστος, κύμα 4.2 m');
    expect(headline('fr', { wind_kn: 37, wave_height_m: 0 })).toContain('houle 0.0 m');
  });

  it('builds a deterministic 1-minute Morning Brief with zero banned words', () => {
    const trBrief = buildDeterministicMorningBrief({
      locale: 'tr',
      role: 'captain',
      shipsAtSeaCount: 2,
      alertCount: 1,
      topHeadlines: ['MV EGE: IOPP Belgesi 9 gün içinde doluyor'],
      weatherSummary: 'Mersin 28 kn, 2.7 m',
    });
    expect(trBrief).toContain('Bugün 2 gemi seferde, 1 uyarı');
    expect(trBrief).toContain('MV EGE');
    expect(trBrief.toLowerCase()).not.toContain('asistan');
    expect(trBrief.toLowerCase()).not.toContain('taktik');
  });
});

describe('Task 11 PR 2 — Edge Morning Brief Endpoint (1x/day Cache & 10k-Neuron Quota Guard)', () => {
  beforeEach(() => {
    clearMorningBriefCacheForTests();
  });

  it('returns deterministic brief with 0 neurons when env.AI is unbound (offline / preview)', async () => {
    const ctx = makeMockPagesContext({
      method: 'POST',
      body: {
        locale: 'en',
        role: 'fleet_manager',
        userKey: 'tester1',
        shipsAtSeaCount: 1,
        fleetCount: 2,
        alertCount: 0,
        topHeadlines: [],
      },
    });
    const res = await onRequestPost(ctx);
    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      ok: boolean;
      cached: boolean;
      neurons_used: number;
      brief: { source: string; text: string };
    };
    expect(json.ok).toBe(true);
    expect(json.neurons_used).toBe(0);
    expect(json.brief.source).toBe('deterministic');
    expect(json.brief.text).toContain('Today: 1 ship at sea, 0 alerts');
  });

  it('invokes Western Workers AI model once per day and serves cached result on subsequent calls', async () => {
    const aiSpy = vi.fn(async (model: string) => {
      expect(model).toBe(MORNING_BRIEF_AI_MODEL);
      return {
        response:
          'Good morning. Today 3 ships are at sea with 1 active alert. Review MV EGE certificate expiry before arrival.',
      };
    });

    const ctx1 = makeMockPagesContext({
      method: 'POST',
      body: {
        locale: 'en',
        role: 'fleet_manager',
        userKey: 'co_alpha',
        shipsAtSeaCount: 3,
        fleetCount: 4,
        alertCount: 1,
        topHeadlines: ['MV EGE: IOPP Certificate expires in 9 days'],
      },
      aiRun: aiSpy,
      neuronsUsedToday: 120,
    });
    const res1 = await onRequestPost(ctx1);
    const data1 = (await res1.json()) as {
      cached: boolean;
      neurons_used: number;
      brief: { source: string; text: string };
    };
    expect(data1.cached).toBe(false);
    expect(data1.brief.source).toBe('workers_ai');
    expect(data1.neurons_used).toBeGreaterThan(0);
    expect(aiSpy).toHaveBeenCalledTimes(1);

    // Second request same day hits cache — AI is NOT called again
    const ctx2 = makeMockPagesContext({
      method: 'POST',
      body: {
        locale: 'en',
        role: 'fleet_manager',
        userKey: 'co_alpha',
        shipsAtSeaCount: 3,
        fleetCount: 4,
        alertCount: 1,
        topHeadlines: ['MV EGE: IOPP Certificate expires in 9 days'],
      },
      aiRun: aiSpy,
      neuronsUsedToday: 155,
    });
    const res2 = await onRequestPost(ctx2);
    const data2 = (await res2.json()) as { cached: boolean; neurons_used: number; brief: { text: string } };
    expect(data2.cached).toBe(true);
    expect(data2.neurons_used).toBe(0);
    expect(data2.brief.text).toBe(data1.brief.text);
    expect(aiSpy).toHaveBeenCalledTimes(1);

    // GET also surfaces the cached brief cleanly
    const getRes = await onRequestGet(
      makeMockPagesContext({
        method: 'GET',
        url: 'https://app.caelusmaritime.dev/api/v1/core/morning-brief?locale=en&role=fleet_manager&userKey=co_alpha',
      })
    );
    const getData = (await getRes.json()) as { ok: boolean; cached_brief: { text: string } | null };
    expect(getData.ok).toBe(true);
    expect(getData.cached_brief?.text).toBe(data1.brief.text);
  });

  it('falls back deterministically when daily free neuron quota (>= 8,000) is reached', async () => {
    const aiSpy = vi.fn();
    const ctx = makeMockPagesContext({
      method: 'POST',
      body: {
        locale: 'tr',
        role: 'captain',
        userKey: 'quota_user',
        shipsAtSeaCount: 2,
        fleetCount: 2,
        alertCount: 1,
        topHeadlines: ['Mersin: rüzgâr 30 kn'],
      },
      aiRun: aiSpy,
      neuronsUsedToday: 8_500,
    });
    const res = await onRequestPost(ctx);
    const data = (await res.json()) as {
      neurons_used: number;
      brief: { source: string; quota_fallback: boolean; text: string };
    };
    expect(aiSpy).not.toHaveBeenCalled();
    expect(data.neurons_used).toBe(0);
    expect(data.brief.source).toBe('deterministic');
    expect(data.brief.quota_fallback).toBe(true);
    expect(data.brief.text).toContain('Bugün 2 gemi seferde, 1 uyarı');
  });
});

describe('Task 11 PR 2 — BugunRoleHome Component (Role Switcher, Evidence Toggle & Web Speech API)', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('renders situation cards, expands evidence, triggers actions, switches roles, and speaks/stops via Web Speech API', () => {
    const onChangeRole = vi.fn();
    const onAction = vi.fn();
    const speakMock = vi.fn();
    const cancelMock = vi.fn();

    class MockUtterance {
      text: string;
      lang = '';
      rate = 1;
      onend: (() => void) | null = null;
      onerror: (() => void) | null = null;
      constructor(t: string) {
        this.text = t;
      }
    }

    Object.defineProperty(window, 'speechSynthesis', {
      configurable: true,
      value: { speak: speakMock, cancel: cancelMock },
    });
    Object.defineProperty(window, 'SpeechSynthesisUtterance', {
      configurable: true,
      value: MockUtterance,
    });

    const expirySoon = new Date(Date.now() + 9 * 86_400_000).toISOString().slice(0, 10);

    render(
      <I18nProvider initialLocale="tr">
        <BugunRoleHome
          role="fleet_manager"
          onChangeRole={onChangeRole}
          fleetVessels={[{ imo: '9074729', name: 'MV EGE' }]}
          selectedVessel={null}
          certificates={[
            {
              id: 'c-iopp',
              imo: '9074729',
              kind: 'iopp',
              customTitle: null,
              number: 'IOPP-99',
              issuedBy: 'Turk Loydu',
              issuedOn: '2022-01-01',
              expiresOn: expirySoon,
              createdAtUtc: '2026-12-01T00:00:00Z',
            },
          ]}
          openVoyages={[]}
          portNameLookup={(c) => c}
          voyageStepLabelLookup={(s) => s}
          liveWeather={null}
          straits={[]}
          openIngestCount={0}
          shipsAtSeaCount={1}
          watchEventsExternal={[]}
          onSituationAction={onAction}
        />
      </I18nProvider>
    );

    expect(screen.getByText('Bugün ne yapmalıyım?')).toBeInTheDocument();
    expect(screen.getByTestId('bugun-card-headline').textContent).toContain('MV EGE');
    expect(screen.getByTestId('bugun-card-headline').textContent).toContain('IOPP');

    // Toggle evidence link
    fireEvent.click(screen.getByTestId('bugun-card-evidence-btn'));
    expect(screen.getByTestId('bugun-card-evidence-drawer').textContent).toContain('CERT_IOPP');

    // Click primary action
    fireEvent.click(screen.getByTestId('bugun-card-action'));
    expect(onAction).toHaveBeenCalledWith({ kind: 'open_fleet_ship', imo: '9074729' });

    // Switch role to captain
    fireEvent.click(screen.getByTestId('bugun-role-btn-captain'));
    expect(onChangeRole).toHaveBeenCalledWith('captain');

    // Trigger Web Speech API listen & stop
    fireEvent.click(screen.getByTestId('bugun-brief-speak-btn'));
    expect(speakMock).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId('bugun-brief-speak-btn'));
    expect(cancelMock).toHaveBeenCalled();
  });
});
