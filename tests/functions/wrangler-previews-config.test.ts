import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

function stripJsonComments(raw: string): string {
  let out = '';
  let inString = false;
  let escaped = false;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    const next = raw[i + 1];
    if (inString) {
      out += ch;
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
      out += ch;
      continue;
    }
    if (ch === '/' && next === '/') {
      while (i < raw.length && raw[i] !== '\n') i++;
      if (i < raw.length) out += '\n';
      continue;
    }
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < raw.length && !(raw[i] === '*' && raw[i + 1] === '/')) i++;
      i++;
      continue;
    }
    out += ch;
  }
  return out.replace(/,\s*([}\]])/g, '$1');
}

interface WranglerConfig {
  name: string;
  build?: { command?: string };
  ai?: { binding: string };
  ratelimits?: Array<{ name: string; namespace_id: string }>;
  d1_databases?: Array<{ binding: string; database_name?: string; database_id: string }>;
  kv_namespaces?: Array<{ binding: string; id: string }>;
  previews?: {
    ai?: { binding: string };
    ratelimits?: Array<{ name: string; namespace_id: string }>;
    d1_databases?: Array<{ binding: string; database_name?: string; database_id: string }>;
    kv_namespaces?: Array<{ binding: string; id: string }>;
  };
}

function loadWranglerConfig(relPath: string): WranglerConfig {
  const fullPath = path.resolve(process.cwd(), relPath);
  const raw = fs.readFileSync(fullPath, 'utf8');
  return JSON.parse(stripJsonComments(raw)) as WranglerConfig;
}

describe('Cloudflare Workers Previews configuration (wrangler.jsonc & wrangler.app.jsonc)', () => {
  const configs = ['wrangler.jsonc', 'deploy/cloudflare/wrangler.app.jsonc'] as const;

  for (const relPath of configs) {
    it(`${relPath} defines an isolated previews block for wrangler preview`, () => {
      const cfg = loadWranglerConfig(relPath);
      expect(cfg.name).toBe('caelus');
      expect(cfg.build?.command).toBe('node scripts/cf-workers-build.mjs');
      expect(cfg.previews).toBeDefined();

      // Workers AI binding present in previews
      expect(cfg.previews?.ai?.binding).toBe(cfg.ai?.binding);

      // D1 binding present and strictly isolated from production database_id
      const prodDb = cfg.d1_databases?.find((d) => d.binding === 'DB');
      const prevDb = cfg.previews?.d1_databases?.find((d) => d.binding === 'DB');
      expect(prodDb?.database_id).toBeTruthy();
      expect(prevDb?.database_id).toBeTruthy();
      expect(prevDb?.database_id).not.toBe(prodDb?.database_id);
      expect(prevDb?.database_id).not.toContain('REPLACE_ME');

      // KV binding present and strictly isolated from production namespace id
      const prodKv = cfg.kv_namespaces?.find((k) => k.binding === 'SHIP_PHOTOS');
      const prevKv = cfg.previews?.kv_namespaces?.find((k) => k.binding === 'SHIP_PHOTOS');
      expect(prodKv?.id).toBeTruthy();
      expect(prevKv?.id).toBeTruthy();
      expect(prevKv?.id).not.toBe(prodKv?.id);
      expect(prevKv?.id).not.toContain('REPLACE_ME');

      // Rate limiter binding present with distinct namespace_id
      const prodRl = cfg.ratelimits?.find((r) => r.name === 'AI_RATE_LIMITER');
      const prevRl = cfg.previews?.ratelimits?.find((r) => r.name === 'AI_RATE_LIMITER');
      expect(prodRl?.namespace_id).toBeTruthy();
      expect(prevRl?.namespace_id).toBeTruthy();
      expect(prevRl?.namespace_id).not.toBe(prodRl?.namespace_id);
    });
  }

  it('keeps root wrangler.jsonc and deploy/cloudflare/wrangler.app.jsonc preview IDs synchronized', () => {
    const rootCfg = loadWranglerConfig('wrangler.jsonc');
    const appCfg = loadWranglerConfig('deploy/cloudflare/wrangler.app.jsonc');

    expect(rootCfg.previews?.d1_databases?.[0]?.database_id).toBe(
      appCfg.previews?.d1_databases?.[0]?.database_id
    );
    expect(rootCfg.previews?.kv_namespaces?.[0]?.id).toBe(
      appCfg.previews?.kv_namespaces?.[0]?.id
    );
    expect(rootCfg.previews?.ratelimits?.[0]?.namespace_id).toBe(
      appCfg.previews?.ratelimits?.[0]?.namespace_id
    );
  });
});
