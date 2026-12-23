import { describe, expect, it } from 'vitest';
import { buildRuleSourcesPack, consolidatedDate } from '../../scripts/build-rule-sources-pack';
import { RULE_SOURCE_URLS } from '../../src/domain/portEntry/requirementsEngine';
import { AUTOMATIC_CHECKS, RULES_WRITTEN_ON, ruleSourceState } from '../../src/domain/regulations/ruleSources';

const NOW = new Date('2026-12-22T05:00:00Z');
const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });

/** eCFR and EU answers in the shape the sources give. */
const sources = (usDate: string, inForce = 'true'): typeof fetch =>
  (async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes('ecfr.gov')) return json({ meta: { title: '33', latest_amendment_date: usDate } });
    const row = (c: string) => ({ date: { value: '2015-04-29' }, inForce: { value: inForce }, consolidated: { value: c } });
    return json({ results: { bindings: [row('02015R0757-20230605'), row('02015R0757-20240101')] } });
  }) as typeof fetch;

describe('rule sources', () => {
  it('marks a rule for review when the official text is newer than the rule', async () => {
    const pack = await buildRuleSourcesPack(null, sources('2026-12-16'), NOW);
    expect(ruleSourceState(RULE_SOURCE_URLS.usNoa, pack, NOW.getTime(), [])).toMatchObject({
      state: 'needs_review', officialVersion: '2026-12-16', reviewedVersion: RULES_WRITTEN_ON,
    });
    expect(ruleSourceState(RULE_SOURCE_URLS.euMrv, pack, NOW.getTime(), [])).toMatchObject({
      state: 'current', officialVersion: '2024-01-01',
    });
  });

  it('goes back to current only through a recorded human review', async () => {
    const pack = await buildRuleSourcesPack(null, sources('2026-12-16'), NOW);
    const review = { source: 'usNoa', version: '2026-12-16', reviewed_on: '2026-12-22', reviewed_by: 'x', note: '' };
    expect(ruleSourceState(RULE_SOURCE_URLS.usNoa, pack, NOW.getTime(), [review]).state).toBe('current');
    expect(ruleSourceState(RULE_SOURCE_URLS.usVrp, pack, NOW.getTime(), [review]).state).toBe('needs_review');
  });

  it('marks an act that is no longer in force', async () => {
    const pack = await buildRuleSourcesPack(null, sources('2020-01-01', 'false'), NOW);
    expect(ruleSourceState(RULE_SOURCE_URLS.euMrv, pack, NOW.getTime(), []).state).toBe('needs_review');
  });

  it('never calls a rule current without a recent check', async () => {
    const pack = await buildRuleSourcesPack(null, sources('2020-01-01'), NOW);
    const later = NOW.getTime() + 4 * 86_400_000;
    expect(ruleSourceState(RULE_SOURCE_URLS.usNoa, pack, later, []).state).toBe('unknown');
    expect(ruleSourceState(RULE_SOURCE_URLS.usNoa, null, NOW.getTime(), []).state).toBe('unknown');
    expect(ruleSourceState(RULE_SOURCE_URLS.solas, pack, NOW.getTime(), []).state).toBe('manual_only');
  });

  it('keeps earlier versions, and the old check date when a source fails', async () => {
    const first = await buildRuleSourcesPack(null, sources('2025-07-16'), NOW);
    const day2 = new Date(NOW.getTime() + 86_400_000);
    const second = await buildRuleSourcesPack(first, sources('2026-12-16'), day2);
    const us = second.sources.find((s) => s.id === 'usNoa');
    expect(us?.history.map((h) => h.version)).toEqual(['2026-12-16', '2025-07-16']);

    const down = (async () => new Response('', { status: 503 })) as typeof fetch;
    const third = await buildRuleSourcesPack(second, down, new Date(day2.getTime() + 86_400_000));
    expect(third.sources.find((s) => s.id === 'usNoa')).toMatchObject({
      version: '2026-12-16', checked_utc: day2.toISOString(), reason: 'HTTP 503',
    });
  });

  it('checks only sources the rules use', () => {
    for (const id of Object.keys(AUTOMATIC_CHECKS)) expect(RULE_SOURCE_URLS).toHaveProperty(id);
    expect(consolidatedDate('02015R0757-20240101')).toBe('2024-01-01');
    expect(consolidatedDate('32015R0757')).toBeNull();
  });
});
