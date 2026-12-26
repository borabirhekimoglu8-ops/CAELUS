import fs from 'node:fs';
import nodePath from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  DAILY_CAPS,
  checkPaidCall,
  countDailyCall,
  guardPaidEndpoint,
  isCrossSiteBrowserRequest,
} from '../../functions/api/_paid_guard';
import { onRequestPost as chatPost } from '../../functions/api/v1/core/chat';
import { onRequestPost as translatePost } from '../../functions/api/slm-translate';
import { onRequestPost as photoViewPost } from '../../functions/api/v1/fleet/photo-view';
import { onRequestPost as ship3dPost } from '../../functions/api/v1/fleet/ship3d';
import { onRequestPost as imageTo3dPost } from '../../functions/api/v1/fleet/image-to-3d';
import type { D1DatabaseLike, D1PreparedStatementLike, PagesContext, PagesEnv, RateLimiterLike } from '../../functions/api/_shared';

const APP = 'https://app.caelusmaritime.dev';

function req(path: string, headers: Record<string, string> = {}, body: unknown = {}): Request {
  return new Request(`${APP}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
}

function ctx(request: Request, env: PagesEnv = {}): PagesContext {
  return { request, env, params: {} };
}

function limiter(success: boolean): RateLimiterLike & { keys: string[] } {
  const keys: string[] = [];
  return {
    keys,
    async limit({ key }) {
      keys.push(key);
      return { success };
    },
  };
}

/** A database whose first `failures` calls throw. */
function failingDb(failures: number): D1DatabaseLike {
  const db = fakeDb();
  let left = failures;
  return {
    ...db,
    prepare(sql: string) {
      if (left-- > 0) throw new Error('D1 down');
      return db.prepare(sql);
    },
  };
}

/** Just enough of D1 for the usage counter: CREATE, INSERT ... RETURNING, DELETE. */
function fakeDb(): D1DatabaseLike & { rows: Map<string, number>; deletes: string[] } {
  const rows = new Map<string, number>();
  const deletes: string[] = [];
  const db = {
    rows,
    deletes,
    prepare(sql: string): D1PreparedStatementLike {
      let bound: unknown[] = [];
      const stmt: D1PreparedStatementLike = {
        bind(...values: unknown[]) {
          bound = values;
          return stmt;
        },
        async first<T>() {
          if (sql.startsWith('INSERT INTO paid_api_usage')) {
            const key = `${bound[0]}|${bound[1]}`;
            const calls = (rows.get(key) ?? 0) + 1;
            rows.set(key, calls);
            return { calls } as T;
          }
          return null;
        },
        async all<T>() {
          return { results: [] as T[] };
        },
        async run() {
          if (sql.startsWith('DELETE FROM paid_api_usage')) deletes.push(String(bound[0]));
          return {};
        },
      };
      return stmt;
    },
    async batch() {
      return [];
    },
  };
  return db;
}

describe('same-origin check', () => {
  it('lets our own pages and non-browser clients through', () => {
    expect(isCrossSiteBrowserRequest(req('/api/x'))).toBe(false);
    expect(isCrossSiteBrowserRequest(req('/api/x', { Origin: APP, 'Sec-Fetch-Site': 'same-origin' }))).toBe(false);
  });

  it('refuses a browser request sent from another website', () => {
    expect(isCrossSiteBrowserRequest(req('/api/x', { Origin: 'https://evil.example' }))).toBe(true);
    expect(isCrossSiteBrowserRequest(req('/api/x', { Origin: 'null' }))).toBe(true);
    expect(isCrossSiteBrowserRequest(req('/api/x', { 'Sec-Fetch-Site': 'cross-site' }))).toBe(true);
    expect(isCrossSiteBrowserRequest(req('/api/x', { 'Sec-Fetch-Site': 'same-site' }))).toBe(true);
  });
});

describe('paid call guard', () => {
  it('passes when no limiter or database is bound (local dev and tests)', async () => {
    expect(await checkPaidCall(ctx(req('/api/x')), 'chat')).toEqual({ ok: true });
  });

  it('answers 403 for a cross-site request before touching the limiter', async () => {
    const rl = limiter(true);
    const res = await guardPaidEndpoint(ctx(req('/api/x', { Origin: 'https://evil.example' }), { RL_FLEET: rl }), 'fleet');
    expect(res?.status).toBe(403);
    expect(rl.keys).toEqual([]);
  });

  it('keys the per-IP limit by endpoint group and caller IP', async () => {
    const rl = limiter(true);
    await checkPaidCall(ctx(req('/api/x', { 'CF-Connecting-IP': '203.0.113.7' }), { RL_FLEET: rl }), 'fleet');
    expect(rl.keys).toEqual(['fleet:203.0.113.7']);
  });

  it('limits the ship photo vision reading separately', async () => {
    const rl = limiter(false);
    const res = await guardPaidEndpoint(ctx(req('/api/v1/fleet/photo-view'), { RL_VISION: rl, RL_FLEET: limiter(true) }), 'vision');
    expect(res?.status).toBe(429);
    expect(rl.keys).toEqual(['vision:unknown']);
  });

  it('starting a ship 3D job has its own per-IP limit', async () => {
    const rl = limiter(false);
    const res = await guardPaidEndpoint(ctx(req('/api/v1/fleet/ship3d'), { RL_SHIP3D: rl, RL_IMAGE3D: limiter(true) }), 'ship3d');
    expect(res?.status).toBe(429);
    expect(rl.keys).toEqual(['ship3d:unknown']);
  });

  it('leaves the per-IP limit of chat and translation to the AI guard', async () => {
    const rl = limiter(false);
    // AI_RATE_LIMITER belongs to functions/api/_ai_guard.ts; this guard only counts the daily budget there.
    expect(await checkPaidCall(ctx(req('/api/x'), { AI_RATE_LIMITER: rl }), 'chat')).toEqual({ ok: true });
    expect(await checkPaidCall(ctx(req('/api/x'), { AI_RATE_LIMITER: rl }), 'translate')).toEqual({ ok: true });
    expect(rl.keys).toEqual([]);
  });

  it('answers 429 with Retry-After when the per-IP limit is hit', async () => {
    const res = await guardPaidEndpoint(ctx(req('/api/x'), { RL_IMAGE3D: limiter(false) }), 'image3d');
    expect(res?.status).toBe(429);
    expect(res?.headers.get('Retry-After')).toBe('60');
    expect(await res?.json()).toMatchObject({ ok: false, error: 'RATE_LIMITED', scope: 'image3d' });
  });

  it('stops the whole site at the daily cap until midnight UTC', async () => {
    const db = fakeDb();
    const now = new Date('2026-12-11T22:00:00Z');
    db.rows.set('2026-12-11|image3d', DAILY_CAPS.image3d - 1);
    expect(await checkPaidCall(ctx(req('/api/x'), { DB: db }), 'image3d', now)).toEqual({ ok: true });
    const over = await checkPaidCall(ctx(req('/api/x'), { DB: db }), 'image3d', now);
    expect(over).toMatchObject({ ok: false, status: 429, error: 'DAILY_BUDGET_REACHED', retryAfterSeconds: 7200 });
  });

  it('counts each UTC day separately and clears old days on the first call', async () => {
    const db = fakeDb();
    expect(await countDailyCall(db, 'chat', new Date('2026-12-11T10:00:00Z'))).toBe(1);
    expect(await countDailyCall(db, 'chat', new Date('2026-12-11T11:00:00Z'))).toBe(2);
    expect(await countDailyCall(db, 'chat', new Date('2026-12-12T00:01:00Z'))).toBe(1);
    expect(db.deletes).toEqual(['2026-12-04', '2026-12-05']);
  });

  it('stops every group with 503 when the daily budget cannot be counted', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    for (const kind of Object.keys(DAILY_CAPS) as Array<keyof typeof DAILY_CAPS>) {
      expect(await checkPaidCall(ctx(req('/api/x'), { DB: failingDb(Infinity) }), kind), kind).toEqual({
        ok: false,
        status: 503,
        error: 'BUDGET_UNAVAILABLE',
        retryAfterSeconds: 60,
      });
    }
    const res = await guardPaidEndpoint(ctx(req('/api/x'), { DB: failingDb(Infinity) }), 'ship3d');
    expect(res?.status).toBe(503);
    expect(res?.headers.get('Retry-After')).toBe('60');
  });

  it('tries the database once more before turning a visitor away', async () => {
    expect(await checkPaidCall(ctx(req('/api/x'), { DB: failingDb(1) }), 'chat')).toEqual({ ok: true });
  });
});

function fullTranslateBudget() {
  const db = fakeDb();
  db.rows.set(`${new Date().toISOString().slice(0, 10)}|translate`, DAILY_CAPS.translate);
  return db;
}

describe('endpoints use the guard', () => {
  it('chat refuses before calling the model once the daily budget is used', async () => {
    const run = vi.fn();
    const db = fakeDb();
    db.rows.set(`${new Date().toISOString().slice(0, 10)}|chat`, DAILY_CAPS.chat);
    const res = await chatPost(ctx(req('/api/v1/core/chat', {}, { query: 'SOLAS nedir?' }), { AI: { run }, DB: db }));
    expect(res.status).toBe(429);
    expect(await res.json()).toMatchObject({ error: 'DAILY_BUDGET_REACHED' });
    expect(run).not.toHaveBeenCalled();
  });

  it('chat and translation do not call the model while the budget cannot be counted', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const run = vi.fn();
    const env = { AI: { run }, DB: failingDb(Infinity) };
    const chat = await chatPost(ctx(req('/api/v1/core/chat', {}, { query: 'SOLAS nedir?' }), env));
    expect(chat.status).toBe(503);
    const translated = await translatePost(
      ctx(req('/api/slm-translate', {}, { mode: 'correspondence', rawText: 'Subject: Berth\nDear Sir, please send the manifest.' }), env)
    );
    expect(translated.status).toBe(200);
    expect(await translated.json()).toMatchObject({ engine: 'cloudflare_edge' });
    expect(run).not.toHaveBeenCalled();
  });

  it('translation falls back to the deterministic summary instead of failing', async () => {
    const run = vi.fn();
    const res = await translatePost(
      ctx(
        req('/api/slm-translate', {}, { mode: 'correspondence', rawText: 'Subject: Berth\nDear Sir, please send the manifest by 2026-12-20.' }),
        { AI: { run }, DB: fullTranslateBudget() }
      )
    );
    expect(res.status).toBe(200);
    expect(run).not.toHaveBeenCalled();
    expect(await res.json()).toMatchObject({ engine: 'cloudflare_edge' });
  });

  it('translation still uses the model while the budget lasts', async () => {
    const run = vi.fn().mockResolvedValue({ response: 'Rıhtım için manifest 20 Aralık 2026’ya kadar gönderilmeli.' });
    const res = await translatePost(
      ctx(
        req('/api/slm-translate', {}, { mode: 'correspondence', rawText: 'Subject: Berth\nDear Sir, please send the manifest by 2026-12-20.' }),
        { AI: { run }, DB: fakeDb() }
      )
    );
    expect(run).toHaveBeenCalledTimes(1);
    expect(await res.json()).toMatchObject({ engine: 'cloudflare_workers_ai' });
  });

  it('is idempotent per Request instance so worker-app + standalone handler never double-count D1 or rate limiter', async () => {
    const rl = limiter(true);
    const db = fakeDb();
    const request = req('/api/v1/fleet/image-to-3d', { 'CF-Connecting-IP': '198.51.100.4' }, {});
    const c = ctx(request, { RL_IMAGE3D: rl, DB: db });
    expect(await guardPaidEndpoint(c, 'image3d')).toBeNull();
    expect(await guardPaidEndpoint(c, 'image3d')).toBeNull();
    expect(rl.keys).toEqual(['image3d:198.51.100.4']);
    const todayKey = `${new Date().toISOString().slice(0, 10)}|image3d`;
    expect(db.rows.get(todayKey)).toBe(1);
  });

  it('enforces cross-origin 403 and daily-budget 429 directly in standalone Pages Function handlers', async () => {
    const aiRun = vi.fn();
    const crossVision = await photoViewPost(
      ctx(req('/api/v1/fleet/photo-view', { Origin: 'https://evil.example' }, { image: 'data:image/jpeg;base64,AA==' }), { AI: { run: aiRun } })
    );
    expect(crossVision.status).toBe(403);
    expect(aiRun).not.toHaveBeenCalled();

    const db = fakeDb();
    const today = new Date().toISOString().slice(0, 10);
    db.rows.set(`${today}|ship3d`, DAILY_CAPS.ship3d);
    const cappedShip3d = await ship3dPost(
      ctx(req('/api/v1/fleet/ship3d', {}, { cutoutPngBase64: 'iVBORw0KGgoAAAANSUhEUg==' }), {
        CAELUS_SHIP3D_URL: 'https://ship3d.example.test',
        DB: db,
      })
    );
    expect(cappedShip3d.status).toBe(429);
    expect(await cappedShip3d.json()).toMatchObject({ error: 'DAILY_BUDGET_REACHED', scope: 'ship3d' });

    const crossImage3d = await imageTo3dPost(
      ctx(req('/api/v1/fleet/image-to-3d', { 'Sec-Fetch-Site': 'cross-site' }, {}), {})
    );
    expect(crossImage3d.status).toBe(403);
  });

  it('keeps previews.ratelimits isolated with distinct namespace_ids in both wrangler configs', () => {
    const stripComments = (raw: string) =>
      raw
        .replace(/\/\/[^\n]*/g, '')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/,\s*([}\]])/g, '$1');
    const expectedNames = ['AI_RATE_LIMITER', 'RL_FLEET', 'RL_VISION', 'RL_IMAGE3D', 'RL_SHIP3D'];
    for (const rel of ['wrangler.jsonc', 'deploy/cloudflare/wrangler.app.jsonc']) {
      const cfg = JSON.parse(stripComments(fs.readFileSync(nodePath.resolve(process.cwd(), rel), 'utf8'))) as {
        ratelimits: Array<{ name: string; namespace_id: string }>;
        previews: { ratelimits: Array<{ name: string; namespace_id: string }> };
      };
      for (const name of expectedNames) {
        const prod = cfg.ratelimits.find((r) => r.name === name);
        const prev = cfg.previews.ratelimits.find((r) => r.name === name);
        expect(prod?.namespace_id, `${rel} prod ${name}`).toBeTruthy();
        expect(prev?.namespace_id, `${rel} preview ${name}`).toBeTruthy();
        expect(prev?.namespace_id, `${rel} distinct ${name}`).not.toBe(prod?.namespace_id);
      }
    }
  });
});
