import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PagesContext } from '../../functions/api/_shared';
import { formatEntryDocsAnswer, planEntryDocsCall } from '../../functions/api/v1/core/_entry_docs';
import { onRequestPost } from '../../functions/api/v1/core/chat';

const chatTools = vi.hoisted(() => ({ override: null as null | ((name: string, args: Record<string, unknown>) => unknown) }));
vi.mock('../../functions/api/v1/core/_chat_tools', async (load) => {
  const real = await load<typeof import('../../functions/api/v1/core/_chat_tools')>();
  return {
    ...real,
    runChatTool: async (...a: Parameters<typeof real.runChatTool>) => chatTools.override?.(a[1], a[2]) ?? real.runChatTool(...a),
  };
});

const portsJson = readFileSync(resolve(__dirname, '../../public/data/ports_index.json'), 'utf8');
const ask = async (body: Record<string, unknown>, run = vi.fn(async (): Promise<unknown> => ({ response: '' }))) => {
  const res = await onRequestPost({
    request: new Request('https://app.caelusmaritime.dev/api/v1/core/chat', { method: 'POST', body: JSON.stringify(body) }),
    env: {
      AI: { run },
      ASSETS: { fetch: async () => new Response(portsJson, { headers: { 'content-type': 'application/json' } }) },
    },
    params: {},
  } as unknown as PagesContext);
  return { body: (await res.json()) as Record<string, any>, run };
};

const items = [
  ...Array.from({ length: 23 }, (_, i) => ({ title: `Required ${i + 1}`, title_tr: `Zorunlu ${i + 1}`, status: 'required' })),
  { title: 'Passenger certificate', title_tr: 'Yolcu belgesi', status: 'unknown', missing: ['category'] },
  { title: 'EU inspection notice', title_tr: 'AB bildirimi', status: 'unknown', missing: ['category', 'buildYear'] },
];
const entryData = { vessel: { name: 'Diamond A' }, port: { name: 'Rotterdam', unlocode: 'NLRTM' }, requirements: items };
const entryResult = { ok: true, data: entryData, sources: [{ label: 'SOLAS', url: 'https://www.imo.org/' }] };
const SHIP_QUESTION = 'IMO 9074729 gemisi Rotterdam limanına girecek, hangi belgeler gerekir?';

afterEach(() => {
  chatTools.override = null;
});

describe('which lookup answers a port-entry documents question', () => {
  it('uses the ship and port of the question, or a ship named earlier', () => {
    const ship = { name: 'port_entry_requirements', arguments: { imo: '9074729', unlocode: 'NLRTM' } };
    expect(planEntryDocsCall(SHIP_QUESTION, [])).toEqual(ship);
    expect(planEntryDocsCall('Rotterdam limanına girmek için hangi evraklar lazım?', [{ role: 'user', content: 'IMO 9074729 hangi bayrağı taşıyor?' }])).toEqual(ship);
  });

  it('uses the country rules while no ship is named', () => {
    expect(planEntryDocsCall('Mersin limanına yanaşacak bir gemi için gerekli sertifikalar neler?', [])).toEqual({ name: 'country_maritime_rules', arguments: { unlocode: 'TRMER' } });
  });

  it.each([
    'IMO 9074729 Rotterdam limanına bu belgelerle girebilir mi, hangi sertifikalar eksik?',
    'Pire limanına giriş için ISPS belgesi gerekir mi?',
    'Pire limanından Rotterdam limanına girecek gemiye hangi belgeler gerekir?',
    'IMO 9074720 gemisi Rotterdam limanına girecek, hangi belgeler gerekir?',
    'IMO 9074729 gemisinin sertifikaları ne zaman bitiyor?',
    'Pire limanına giriş için hangi belgeler gerekir, orada hava nasıl?',
  ])('leaves "%s" to the language model', (q) => {
    expect(planEntryDocsCall(q, [])).toBeNull();
  });
});

describe('the answer to a port-entry documents question', () => {
  it('lists every required document and says what is missing for the open ones', () => {
    const tr = formatEntryDocsAnswer(entryData, '9074729', 'tr')!;
    expect(tr.match(/^- Zorunlu \d+$/gm)).toHaveLength(23);
    expect(tr).toContain('Diamond A (IMO 9074729) gemisinin Rotterdam (NLRTM) limanına girişi için zorunlu 23 belge');
    expect(tr).toContain('2 belgenin gerekip gerekmediği bilinmiyor. Eksik bilgi: gemi tipi, yapım yılı');
    expect(formatEntryDocsAnswer({ requirements: [] }, '9074729', 'tr')).toBeNull();
  });

  it('comes from the rules without a language model', async () => {
    chatTools.override = (name) => (name === 'port_entry_requirements' ? entryResult : null);
    const { body, run } = await ask({ query: SHIP_QUESTION, language: 'tr' });
    expect(run).not.toHaveBeenCalled();
    expect(body).toMatchObject({ ok: true, grounded: true, model: 'deterministic', tools_used: ['port_entry_requirements'] });
    expect(body.answerText).toContain('Zorunlu 23');
    expect(body.sources).toHaveLength(1);
  });

  it('gives the country rules and asks for the IMO number when no ship is named', async () => {
    const { body, run } = await ask({ query: 'Pire limanına giriş için hangi belgeler gerekir?', language: 'tr' });
    expect(run).not.toHaveBeenCalled();
    expect(body.tools_used).toEqual(['country_maritime_rules']);
    expect(body.answerText).toMatch(/Single Window/);
    expect(body.answerText).toMatch(/IMO numarasını \(7 hane\)/);
    expect(body.answerText).not.toMatch(/selected vessel/i);
  });

  it('still lists the documents when the model looked up the port and then wrote nothing', async () => {
    chatTools.override = (name) => (name === 'port_entry_requirements' ? entryResult : null);
    const run = vi
      .fn(async (): Promise<unknown> => ({ response: '' }))
      .mockResolvedValueOnce({ response: '', tool_calls: [{ name: 'port_entry_requirements', arguments: { imo: '9074729', unlocode: 'ESALG' } }] });
    const { body } = await ask({ query: 'IMO 9074729 gemisi Algeciras limanına girecek, hangi belgeler gerekir?', language: 'tr' }, run);
    expect(run).toHaveBeenCalledTimes(1);
    expect(body.answerText).toContain('Zorunlu 23');
  });

  it('lets the language model try when the rules do not answer', async () => {
    chatTools.override = (name) => (name === 'port_entry_requirements' ? { ok: false, data: { error: 'HTTP 502' }, sources: [] } : null);
    const { body, run } = await ask({ query: SHIP_QUESTION, language: 'tr' }, vi.fn(async (): Promise<unknown> => ({ response: 'Model yanıtı' })));
    expect(run).toHaveBeenCalled();
    expect(body.answerText).toBe('Model yanıtı');
  });
});
