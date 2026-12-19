import { afterEach, describe, expect, it, vi } from 'vitest';
import workerApp, { requestIdFor, withRequestId } from '../../deploy/cloudflare/worker-app';

const env = { ASSETS: { fetch: async () => new Response('asset') } } as never;

afterEach(() => vi.restoreAllMocks());

describe('Prompt 18.4: request id and structured request logs', () => {
  it('puts the Cloudflare ray id on the API response and in one log line', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const res = await workerApp.fetch(new Request('https://app.caelusmaritime.dev/api/v1/flags', { headers: { 'cf-ray': '8f1c2d3e4a5b6c7d-IST' } }), env);
    expect(res.headers.get('X-Request-Id')).toBe('8f1c2d3e4a5b6c7d-IST');
    const lines = log.mock.calls.map((c) => String(c[0])).filter((l) => l.includes('caelus_api_request'));
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0])).toMatchObject({ request_id: '8f1c2d3e4a5b6c7d-IST', method: 'GET', path: '/api/v1/flags', status: 200 });
  });

  it('makes up an id when there is no ray id, and tags unknown API paths too', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const res = await workerApp.fetch(new Request('https://app.caelusmaritime.dev/api/v1/does-not-exist'), env);
    expect(res.headers.get('X-Request-Id')).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('ignores a malformed ray header and copies immutable responses', () => {
    expect(requestIdFor(new Request('https://x.dev/api', { headers: { 'cf-ray': 'bad id with spaces' } }))).toMatch(/^[0-9a-f-]{36}$/);
    // Response.redirect() has immutable headers, like a response returned by fetch().
    const immutable = Response.redirect('https://app.caelusmaritime.dev/', 302);
    const tagged = withRequestId(immutable, 'id-1');
    expect(tagged.headers.get('X-Request-Id')).toBe('id-1');
    expect(tagged.status).toBe(302);
  });

  it('leaves app pages without the API header', async () => {
    const res = await workerApp.fetch(new Request('https://app.caelusmaritime.dev/'), env);
    expect(res.headers.get('X-Request-Id')).toBeNull();
  });
});
