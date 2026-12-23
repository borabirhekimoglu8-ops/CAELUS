// @vitest-environment node
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { PagesContext } from '../../functions/api/_shared';
import {
  CORE_LOCALES,
  CORE_LOCALE_ENGLISH_NAME,
  parseCoreLocale,
  type CoreLocale,
} from '../../functions/api/v1/core/_locales';
import {
  formatAgentsAnswer,
  onRequestPost,
  parseLanguage,
  withFleetNotice,
  withImoRequest,
  withPortCode,
} from '../../functions/api/v1/core/chat';
import { statusLine } from '../../functions/api/v1/core/_stream';
import {
  formatCountryEntryDocsAnswer,
  formatEntryDocsAnswer,
  planEntryDocsCall,
} from '../../functions/api/v1/core/_entry_docs';
import {
  formatVesselIdentityFromMemory,
  formatWeatherFromMemory,
  resolveQuerySubjects,
} from '../../functions/api/v1/core/_planner';
import {
  formatCorridorAnswer,
  isCorridorProfitabilityQuery,
  type CorridorRankingResult,
} from '../../functions/api/v1/core/_corridor_ranking';
import type { QueriedFact } from '../../functions/api/v1/agents/_types';
import type { SeaWeatherReading } from '../../functions/api/v1/agents/seaWeather';
import type { VesselIdentityFactValue } from '../../functions/api/v1/agents/vesselIdentity';

const NEW_10_LOCALES: readonly CoreLocale[] = ['es', 'de', 'it', 'pl', 'nb', 'hr', 'ru', 'uk', 'zh', 'ar'];

const portsJson = readFileSync(resolve(__dirname, '../../public/data/ports_index.json'), 'utf8');

function ctx(
  body: unknown,
  ai?: { run: (model: string, input: Record<string, unknown>) => Promise<unknown> }
): PagesContext {
  return {
    request: new Request('https://app.caelusmaritime.dev/api/v1/core/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
    env: {
      AI: ai,
      ASSETS: {
        async fetch(req: Request | string) {
          const u = new URL(typeof req === 'string' ? req : req.url);
          if (u.pathname === '/data/ports_index.json') {
            return new Response(portsJson, { headers: { 'content-type': 'application/json' } });
          }
          return new Response('not found', { status: 404 });
        },
      },
    },
    params: {},
  };
}

const BANNED_ASSISTANT_RE = /\b(asistan|assistant|asistente|assistent|ассистент)\b|مساعد|助手/i;

describe('N3 — CAELUS Core 10 new languages (server, injected fakes, zero live model calls)', () => {
  it('parses all 14 core locales, BCP-47 tags, Norwegian aliases, omitted default, and unknown fallback', () => {
    for (const loc of CORE_LOCALES) {
      expect(parseCoreLocale(loc)).toBe(loc);
      expect(parseLanguage(loc)).toBe(loc);
    }
    expect(parseCoreLocale('es-MX')).toBe('es');
    expect(parseCoreLocale('de-AT')).toBe('de');
    expect(parseCoreLocale('it-CH')).toBe('it');
    expect(parseCoreLocale('pl-PL')).toBe('pl');
    expect(parseCoreLocale('nb-NO')).toBe('nb');
    expect(parseCoreLocale('no')).toBe('nb');
    expect(parseCoreLocale('nn-NO')).toBe('nb');
    expect(parseCoreLocale('hr-HR')).toBe('hr');
    expect(parseCoreLocale('ru-RU')).toBe('ru');
    expect(parseCoreLocale('uk-UA')).toBe('uk');
    expect(parseCoreLocale('zh-CN')).toBe('zh');
    expect(parseCoreLocale('zh_Hans')).toBe('zh');
    expect(parseCoreLocale('ar-AE')).toBe('ar');
    // Omitted/empty preserves legacy Turkish default
    expect(parseCoreLocale(undefined)).toBe('tr');
    expect(parseCoreLocale('')).toBe('tr');
    expect(parseCoreLocale('   ')).toBe('tr');
    // Unknown non-empty language falls back to English
    expect(parseCoreLocale('ja')).toBe('en');
    expect(parseCoreLocale('xx-YY')).toBe('en');
  });

  it.each(NEW_10_LOCALES)(
    'instructs the model to answer in %s and localizes empty-answer fallback without English/Turkish leakage',
    async (lang) => {
      const capturedInputs: Array<Record<string, unknown>> = [];
      const ai = {
        run: vi.fn(async (_model: string, input: Record<string, unknown>) => {
          capturedInputs.push(input);
          return { response: `SOLAS reply (${lang})` };
        }),
      };
      const res = await onRequestPost(ctx({ query: 'SOLAS?', language: lang }, ai));
      expect(res.status).toBe(200);
      const data = (await res.json()) as { ok: boolean; answerText: string };
      expect(data.ok).toBe(true);
      expect(data.answerText).toBe(`SOLAS reply (${lang})`);
      const sysMsg = (capturedInputs[0].messages as Array<{ role: string; content: string }>)[0].content;
      expect(sysMsg).toContain(`Answer in ${CORE_LOCALE_ENGLISH_NAME[lang]}.`);
      expect(sysMsg).not.toContain('Answer in Turkish.');
      expect(sysMsg).not.toContain('Answer in English.');

      // Empty model response returns localized UNKNOWN_ANSWER (distinct from en and tr)
      const emptyAi = { run: vi.fn(async () => ({ response: '' })) };
      const emptyRes = await onRequestPost(ctx({ query: 'Unknown maritime question', language: lang }, emptyAi));
      const emptyData = (await emptyRes.json()) as { answerText: string };
      expect(emptyData.answerText.length).toBeGreaterThan(15);
      expect(emptyData.answerText).not.toContain('I have no verified data');
      expect(emptyData.answerText).not.toContain('Bu soru için doğrulanmış verim yok');
      expect(emptyData.answerText).not.toMatch(BANNED_ASSISTANT_RE);
    }
  );

  it('emits localized SSE status lines across all 12 tools in all 10 new languages', async () => {
    const tools = [
      'find_port',
      'vessel_lookup',
      'port_entry_requirements',
      'check_port_entry',
      'marine_weather',
      'port_agents',
      'country_maritime_rules',
      'my_fleet',
      'certificate_status',
      'voyage_eta',
      'app_action',
      'rank_ferry_corridors',
      'unknown_tool',
    ];
    for (const lang of NEW_10_LOCALES) {
      for (const tool of tools) {
        const line = statusLine(tool, lang);
        expect(line, `${tool}/${lang}`).not.toBe(statusLine(tool, 'en'));
        expect(line, `${tool}/${lang}`).not.toBe(statusLine(tool, 'tr'));
        expect(line, `${tool}/${lang}`).not.toMatch(BANNED_ASSISTANT_RE);
      }
    }

    // End-to-end SSE stream in German, Arabic, and Chinese
    for (const [lang, expectedStatus] of [
      ['de', 'Hafen wird gesucht…'],
      ['ar', 'جارٍ البحث عن الميناء…'],
      ['zh', '正在查询港口…'],
    ] as const) {
      let round = 0;
      const ai = {
        run: vi.fn(async () => {
          round++;
          if (round === 1) return { tool_calls: [{ id: 'c1', name: 'find_port', arguments: { name: 'Rotterdam' } }] };
          return { response: 'NLRTM' };
        }),
      };
      const res = await onRequestPost(ctx({ query: 'Rotterdam UN/LOCODE?', language: lang, stream: true }, ai));
      const raw = await res.text();
      expect(raw).toContain(expectedStatus);
    }
  });

  it('localizes deterministic agents, fleet notices, UN/LOCODE labels, and IMO prompts for all 10 new languages', () => {
    const agentPayload = {
      port: { name: 'Rotterdam' },
      total: 3,
      agents: [{ name: 'North Sea Agency BV', phone: '+31-10-000000' }],
    };
    const enAgents = formatAgentsAnswer(agentPayload, 'NLRTM', 'en');
    const trAgents = formatAgentsAnswer(agentPayload, 'NLRTM', 'tr');

    for (const lang of NEW_10_LOCALES) {
      const agentsText = formatAgentsAnswer(agentPayload, 'NLRTM', lang);
      expect(agentsText).toContain('North Sea Agency BV');
      expect(agentsText).toContain('NLRTM');
      expect(agentsText).not.toBe(enAgents);
      expect(agentsText).not.toBe(trAgents);
      expect(agentsText).not.toMatch(BANNED_ASSISTANT_RE);

      const notSignedIn = withFleetNotice(null, 'NOT_SIGNED_IN', lang)!;
      const noCompany = withFleetNotice(null, 'NO_COMPANY', lang)!;
      expect(notSignedIn).not.toBe(withFleetNotice(null, 'NOT_SIGNED_IN', 'en'));
      expect(noCompany).not.toBe(withFleetNotice(null, 'NO_COMPANY', 'en'));
      expect(notSignedIn).not.toMatch(BANNED_ASSISTANT_RE);
      expect(noCompany).not.toMatch(BANNED_ASSISTANT_RE);

      const withCode = withPortCode('Rotterdam is in NL.', 'What is the UN/LOCODE?', ['Rotterdam'], [
        { unlocode: 'NLRTM', name: 'Rotterdam', country: 'NL' },
      ], lang)!;
      expect(withCode).toContain('NLRTM');

      const withImo = withImoRequest('Country rules apply.', 'What documents to enter Rotterdam?', [], lang)!;
      expect(withImo).toContain('IMO');
      expect(withImo).not.toBe(withImoRequest('Country rules apply.', 'What documents to enter Rotterdam?', [], 'en'));
    }

    // Multilingual port-code queries trigger withPortCode
    expect(
      withPortCode('NL', '¿Cuál es el código del puerto?', ['Rotterdam'], [{ unlocode: 'NLRTM', name: 'Rotterdam', country: 'NL' }], 'es')
    ).toContain('Código UN/LOCODE: NLRTM');
    expect(
      withPortCode('NL', '鹿特丹港口代码是什么？', ['Rotterdam'], [{ unlocode: 'NLRTM', name: 'Rotterdam', country: 'NL' }], 'zh')
    ).toContain('UN/LOCODE 代码: NLRTM');
    expect(
      withPortCode('NL', 'ما هو رمز ميناء روتردام؟', ['Rotterdam'], [{ unlocode: 'NLRTM', name: 'Rotterdam', country: 'NL' }], 'ar')
    ).toContain('رمز UN/LOCODE: NLRTM');
  });

  it('plans and formats port-entry documents in all 10 new languages including Cyrillic, Chinese, and Arabic', () => {
    expect(planEntryDocsCall('¿Qué documentos se necesitan para entrar en Rotterdam?', [])).toEqual({
      name: 'country_maritime_rules',
      arguments: { unlocode: 'NLRTM' },
    });
    expect(planEntryDocsCall('Welche Dokumente sind für das Einlaufen in Rotterdam erforderlich?', [])).toEqual({
      name: 'country_maritime_rules',
      arguments: { unlocode: 'NLRTM' },
    });
    expect(planEntryDocsCall('Какие документы нужны для захода в порт Роттердам?', [])).toEqual({
      name: 'country_maritime_rules',
      arguments: { unlocode: 'NLRTM' },
    });
    expect(planEntryDocsCall('进入鹿特丹港需要哪些单证？', [])).toEqual({
      name: 'country_maritime_rules',
      arguments: { unlocode: 'NLRTM' },
    });
    expect(planEntryDocsCall('ما هي المستندات المطلوبة لدخول ميناء روتردام؟', [])).toEqual({
      name: 'country_maritime_rules',
      arguments: { unlocode: 'NLRTM' },
    });

    const entryData = {
      vessel: { name: 'MV NORDIC' },
      port: { name: 'Rotterdam', unlocode: 'NLRTM' },
      requirements: [
        { title: 'International Tonnage Certificate', title_tr: 'Tonaj Sertifikası', status: 'required' },
        { title: 'Ballast Water Certificate', status: 'conditional' },
        { title: 'EU ETS Notice', status: 'upcoming' },
        { title: 'Passenger Ship Safety Certificate', status: 'unknown', missing: ['category', 'buildYear', 'grossTonnage'] },
      ],
    };
    const countryData = {
      country: 'NL',
      authority: 'Port of Rotterdam',
      regulations: [{ title: 'EU Maritime Single Window', filings: ['FAL 1'] }],
    };

    const enEntry = formatEntryDocsAnswer(entryData, '9074729', 'en')!;
    const enCountry = formatCountryEntryDocsAnswer(countryData, 'NLRTM', 'en')!;

    for (const lang of NEW_10_LOCALES) {
      const formatted = formatEntryDocsAnswer(entryData, '9074729', lang)!;
      expect(formatted).toContain('MV NORDIC (IMO 9074729)');
      expect(formatted).toContain('International Tonnage Certificate');
      expect(formatted).not.toBe(enEntry);
      expect(formatted).not.toContain('ship type');
      expect(formatted).not.toContain('build year');
      expect(formatted).not.toMatch(BANNED_ASSISTANT_RE);

      const cFormatted = formatCountryEntryDocsAnswer(countryData, 'NLRTM', lang)!;
      expect(cFormatted).toContain('Port of Rotterdam');
      expect(cFormatted).not.toBe(enCountry);
      expect(cFormatted).not.toMatch(BANNED_ASSISTANT_RE);
    }
  });

  it('resolves multilingual port aliases and formats Sea Memory weather & vessel identity in all 10 new languages', () => {
    expect(resolveQuerySubjects('鹿特丹海况怎么样？', []).some((s) => s.kind === 'port' && s.id === 'NLRTM')).toBe(true);
    expect(resolveQuerySubjects('Какая погода в Роттердаме?', []).some((s) => s.kind === 'port' && s.id === 'NLRTM')).toBe(true);
    expect(resolveQuerySubjects('ما حالة البحر في روتردام؟', []).some((s) => s.kind === 'port' && s.id === 'NLRTM')).toBe(true);
    expect(resolveQuerySubjects('Погода в порту Пірей?', []).some((s) => s.kind === 'port' && s.id === 'GRPIR')).toBe(true);
    expect(resolveQuerySubjects('Wetter in Hamburg', []).some((s) => s.kind === 'port' && s.id === 'DEHAM')).toBe(true);

    const weatherFact: QueriedFact<SeaWeatherReading> = {
      id: 'fact-weather-1',
      subject_kind: 'port',
      subject_id: 'NLRTM',
      predicate: 'marine_weather',
      value_json: '{}',
      value: {
        port_name: 'Rotterdam',
        lat: 51.9,
        lon: 4.5,
        wave_height_m: 1.4,
        swell_height_m: 0.6,
        swell_period_s: 7.2,
        wave_period_s: 5.5,
        wind_kn: 18.2,
        wind_dir_deg: 45,
        wind_compass: 'NE',
        wind_compass_tr: 'kuzeydoğu',
        beaufort: 5,
        visibility_nm: 8.5,
        sea_temp_c: 11.3,
        air_temp_c: 9.0,
        observed_utc: '2026-12-23T12:00:00.000Z',
        source_url: 'https://api.met.no',
      },
      unit: null,
      source_id: 'met-norway',
      source_url: 'https://api.met.no',
      observed_utc: '2026-12-23T12:00:00.000Z',
      fetched_utc: '2026-12-23T12:05:00.000Z',
      ttl_s: 3600,
      confidence: 0.9,
      evidence_hash: '0'.repeat(64),
      agent_id: 'sea-weather',
      age_s: 300,
      fresh: true,
    };

    const vesselFact: QueriedFact<VesselIdentityFactValue> = {
      id: 'fact-vessel-2',
      subject_kind: 'vessel',
      subject_id: '9074729',
      predicate: 'vessel_identity',
      value_json: '{}',
      value: {
        imo: '9074729',
        name: 'MV HORIZON',
        mmsi: 244000111,
        callSign: 'PBAA',
        flagIso2: 'NL',
        flagName: 'Netherlands',
        shipClass: null,
        buildYear: 2018,
        grossTonnage: 24500,
        loaM: 185,
        beamM: 28,
        draftM: 9.5,
      },
      unit: null,
      source_id: 'equasis',
      source_url: 'https://www.equasis.org',
      observed_utc: '2026-12-23T12:00:00.000Z',
      fetched_utc: '2026-12-23T12:00:00.000Z',
      ttl_s: 86400,
      confidence: 0.95,
      evidence_hash: '0'.repeat(64),
      agent_id: 'vessel-identity',
      age_s: 60,
      fresh: true,
    };

    const enWeather = formatWeatherFromMemory({ kind: 'port', id: 'NLRTM', label: 'Rotterdam' }, weatherFact, 'en');
    const enVessel = formatVesselIdentityFromMemory(vesselFact, 'en');

    for (const lang of NEW_10_LOCALES) {
      const wx = formatWeatherFromMemory({ kind: 'port', id: 'NLRTM', label: 'Rotterdam' }, weatherFact, lang);
      expect(wx).toContain('18.2 kn');
      expect(wx).toContain('1.4 m');
      expect(wx).not.toBe(enWeather);
      expect(wx).not.toContain('Wave height:');
      expect(wx).not.toMatch(BANNED_ASSISTANT_RE);

      const vs = formatVesselIdentityFromMemory(vesselFact, lang);
      expect(vs).toContain('IMO 9074729 — MV HORIZON');
      expect(vs).toContain('24500 GT');
      expect(vs).not.toBe(enVessel);
      expect(vs).not.toContain('unknown');
      expect(vs).not.toMatch(BANNED_ASSISTANT_RE);
    }
  });

  it('formats corridor ranking answers in all 10 new languages and detects multilingual profitability queries', () => {
    expect(isCorridorProfitabilityQuery('¿Cuál es la ruta más rentable?')).toBe(true);
    expect(isCorridorProfitabilityQuery('Welche ist die rentabelste Route?')).toBe(true);
    expect(isCorridorProfitabilityQuery('Какой самый прибыльный маршрут?')).toBe(true);
    expect(isCorridorProfitabilityQuery('哪条是最赚钱的航线？')).toBe(true);
    expect(isCorridorProfitabilityQuery('ما هو أكثر مسار ربحية؟')).toBe(true);

    const sample: CorridorRankingResult = {
      ranked: [
        {
          id: 'dover-calais',
          name: 'Dover – Calais',
          region: 'CHANNEL',
          regionLabelTr: 'Manş Denizi',
          regionLabelEn: 'English Channel',
          distanceNm: 22,
          waveHeightM: 0.6,
          windKnots: 11.4,
          weatherSourceUrl: 'https://wx.caelusmaritime.dev/v1/marine',
        },
      ],
      skippedNoLiveWeather: ['Split – Ancona'],
      included: [],
      excluded: ['AEGEAN'],
      profit: { dailyMarginEur: null, missing: ['fareEur'], note: 'unknown' },
      sources: [],
    };
    const enText = formatCorridorAnswer(sample, 'en');
    const trText = formatCorridorAnswer(sample, 'tr');

    for (const lang of NEW_10_LOCALES) {
      const txt = formatCorridorAnswer(sample, lang);
      expect(txt).toContain('Dover – Calais');
      expect(txt).toContain('Split – Ancona');
      expect(txt).not.toBe(enText);
      expect(txt).not.toBe(trText);
      expect(txt).not.toMatch(BANNED_ASSISTANT_RE);
    }
  });
});
