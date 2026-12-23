// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  getActiveIntlLocale,
  getActiveUiLocale,
  resolveCoreReplyLocale,
  setActiveLocale,
  setActiveUiLocale,
  type ActiveUiLocaleCode,
} from '../src/i18n/activeLocale';
import { EXTRA_LOCALES } from '../src/i18n/extraLocales';
import { answerModeLabel, formatLastData, looksLikePortEntryQuestion } from '../src/core/offlineCore';
import { localModelNote, localModelSystemPrompt } from '../src/core/localModel';
import {
  executeDualBrainCommand,
  needsLiveCoreTools,
  type AssistantScreenContext,
} from '../src/voice/dualBrainAssistant';

function homeContext(): AssistantScreenContext {
  return {
    screen: 'home',
    homeTab: 'passage',
    activeDrawer: null,
    viewMode: 'map3d',
    route: null,
    vessel: null,
    evalBundle: null,
    commercial: null,
    maintenance: null,
    selectedClassId: 'TURK_LOYDU',
    maintenanceScenario: 'baseline',
    checkedSources: [],
    speedOverrideKnots: null,
    offlineMode: false,
    watchlistAlertCount: 0,
  };
}

describe('N3 — client 14-language forwarding & localized Core fallbacks', () => {
  const realFetch = globalThis.fetch;

  beforeEach(() => {
    localStorage.clear();
    setActiveLocale('en');
    setActiveUiLocale('en');
  });

  afterEach(() => {
    globalThis.fetch = realFetch;
    delete (globalThis as { isTauri?: unknown }).isTauri;
    setActiveLocale('en');
    setActiveUiLocale('en');
    vi.restoreAllMocks();
  });

  it('resolves extra UI locale when screen passes baseLocale "en", while preserving explicit tr/el/fr', () => {
    for (const extra of EXTRA_LOCALES) {
      setActiveLocale('en');
      setActiveUiLocale(extra);
      expect(getActiveUiLocale()).toBe(extra);
      expect(resolveCoreReplyLocale('en')).toBe(extra);
      expect(resolveCoreReplyLocale('tr')).toBe('tr');
      expect(resolveCoreReplyLocale('el')).toBe('el');
      expect(resolveCoreReplyLocale('fr')).toBe('fr');
      expect(getActiveIntlLocale(extra)).toMatch(/^[a-z]{2}-[A-Z]{2}$/);
    }
  });

  it.each(['es', 'de', 'it', 'pl', 'nb', 'hr', 'ru', 'uk', 'zh', 'ar'] as const)(
    'forwards active UI locale "%s" to POST /api/v1/core/chat even when caller passes base locale "en"',
    async (uiLang) => {
      (globalThis as { isTauri?: unknown }).isTauri = true;
      setActiveLocale('en');
      setActiveUiLocale(uiLang);

      const seenBodies: Array<Record<string, unknown>> = [];
      globalThis.fetch = vi.fn(async (_url: string, init?: RequestInit) => {
        seenBodies.push(JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>);
        return new Response(
          JSON.stringify({ ok: true, answerText: `Reply in ${uiLang}`, citations: ['Test'], grounded: true }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }) as unknown as typeof fetch;

      const res = await executeDualBrainCommand({
        query: 'Rotterdam?',
        language: 'en',
        context: homeContext(),
      });
      expect(seenBodies).toHaveLength(1);
      expect(seenBodies[0].language).toBe(uiLang);
      expect(res.answerText).toBe(`Reply in ${uiLang}`);
      expect(res.answerMode).toBe('çevrimiçi');
    }
  );

  it('returns localized quota, budget, rate-limit, and model-down messages in extra languages', async () => {
    (globalThis as { isTauri?: unknown }).isTauri = true;
    const cases: Array<[ActiveUiLocaleCode, number, string, RegExp]> = [
      ['de', 429, 'AI_DAILY_QUOTA_REACHED', /Tageskontingent/],
      ['de', 429, 'DAILY_BUDGET_REACHED', /heutigen Fragen aufgebraucht/],
      ['ar', 429, 'RATE_LIMIT', /دقيقة/],
      ['zh', 502, 'WORKERS_AI_INFERENCE_FAILED', /暂时无法回答/],
      ['es', 429, 'AI_DAILY_QUOTA_REACHED', /cupo gratuito diario/],
    ];

    for (const [uiLang, status, error, pattern] of cases) {
      setActiveLocale('en');
      setActiveUiLocale(uiLang);
      globalThis.fetch = vi.fn(async () =>
        new Response(JSON.stringify({ ok: false, error }), {
          status,
          headers: { 'content-type': 'application/json' },
        })
      ) as unknown as typeof fetch;

      const res = await executeDualBrainCommand({
        query: 'SOLAS?',
        language: 'en',
        context: homeContext(),
      });
      expect(res.answerText, `${uiLang}/${error}`).toMatch(pattern);
      expect(res.answerMode).toBeUndefined();
    }
  });

  it('recognizes live Core maritime queries and port-entry questions across the 10 new languages', () => {
    for (const q of [
      '¿Qué documentos necesito en el puerto?',
      'Wie ist das Wetter im Hafen?',
      'Quali certificati servono per la nave?',
      'Jaka jest pogoda dla statku?',
      'Hvilke dokumenter kreves i havn?',
      'Kakvo je vrijeme za brod u luci?',
      'Какие документы нужны для судна в порт?',
      'Які документи потрібні в порт?',
      '港口进港需要哪些单证？',
      'ما حالة البحر في الميناء؟',
    ]) {
      expect(needsLiveCoreTools(q), q).toBe(true);
    }

    for (const q of [
      '¿Puede entrar el buque?',
      'Darf das Schiff einlaufen?',
      'La nave può entrare in porto?',
      'Czy statek może wejść do portu?',
      'Kan skipet anløpe havnen?',
      'Može li brod uploviti u luku?',
      'Может ли судно войти в порт?',
      'Чи може судно зайти в порт?',
      '这艘船能进港吗？',
      'هل يمكن دخول السفينة؟',
    ]) {
      expect(looksLikePortEntryQuestion(q), q).toBe(true);
    }
  });

  it('localizes answerModeLabel, formatLastData, localModelSystemPrompt, and localModelNote for all 10 new languages', () => {
    for (const lang of EXTRA_LOCALES) {
      setActiveLocale('en');
      setActiveUiLocale(lang);

      // Even when caller passes base locale 'en', answerModeLabel picks activeUiLocale
      expect(answerModeLabel('çevrimiçi', 'en')).not.toBe('Answered: online');
      expect(answerModeLabel('cihazda', 'en')).not.toBe('Answered: on this device');
      expect(answerModeLabel('yalnız kurallar', 'en')).not.toBe('Answered: rules only');
      expect(formatLastData('2026-12-23T12:00:00.000Z', lang)).not.toContain('last data');

      const prompt = localModelSystemPrompt(lang, '');
      expect(prompt).not.toContain('Answer in English.');
      expect(prompt).toMatch(/Answer in /);

      const note = localModelNote('Gemma 3', lang);
      expect(note).toContain('Gemma 3');
      expect(note).not.toContain('on this device answered');
    }
  });
});
