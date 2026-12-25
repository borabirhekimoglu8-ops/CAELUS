import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  CAELUS_FEATURE_FLAGS,
  REMOTE_FLAGS_STORAGE_KEY,
  readBrowserFeatureFlags,
  syncRemoteFeatureFlags,
} from '../../src/domain/flags/featureFlags';
import { onRequestGet as flagsGet } from '../../functions/api/v1/flags';

function memoryStorage(init: Record<string, string> = {}) {
  const m = new Map(Object.entries(init));
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), map: m };
}

describe('Prompt 18.1: feature flags from KV', () => {
  it('lists the Prompt 18 flags and the Prompt 19 core_model_next switch', () => {
    for (const f of ['new_menu', 'ocean_intro', 'sea_twin_beta', 'sea_layers', 'core_model_next', 'doc_drop_review', 'compare_mode', 'saved_filters', 'night_city_lights', 'company_white_label', 'route_alternatives', 'ship_voice', 'fuel_emissions', 'ship_collab', 'crisis_room', 'agency_one_click', 'photo_damage_note', 'captain_voice', 'ar_table', 'scenario_simulator', 'public_showcase', 'fleet_drafts', 'sentinel1_ghost_lights', 'gnss_safety_warning', 'native_station', 'native_bridge', 'native_alerts']) {
      expect(CAELUS_FEATURE_FLAGS).toContain(f);
    }
    const defaults = readBrowserFeatureFlags('', memoryStorage());
    expect(defaults.compare_mode).toBe(true);
    expect(defaults.crisis_room).toBe(true);
    expect(defaults.captain_voice).toBe(true);
    expect(defaults.ar_table).toBe(true);
    expect(defaults.route_alternatives).toBe(true);
    expect(defaults.public_showcase).toBe(true);
    expect(defaults.fleet_drafts).toBe(true);
    expect(defaults.ship_voice).toBe(true);
    expect(defaults.fuel_emissions).toBe(true);
    expect(defaults.ship_collab).toBe(true);
    expect(defaults.agency_one_click).toBe(true);
    expect(defaults.sea_layers).toBe(true);
    expect(defaults.photo_damage_note).toBe(true);
    expect(defaults.sentinel1_ghost_lights).toBe(true);
    expect(defaults.gnss_safety_warning).toBe(true);
    expect(defaults.world_stage).toBe(true);
    expect(defaults.scenario_simulator).toBe(true);
    expect(defaults.saved_filters).toBe(true);
    expect(defaults.night_city_lights).toBe(true);
    expect(defaults.company_white_label).toBe(true);
    expect(defaults.native_station).toBe(true);
    expect(defaults.native_bridge).toBe(true);
    expect(defaults.native_alerts).toBe(true);

    // Kill-switch overrides cleanly disable rollout and native desktop flags without a deploy.
    const disabled = readBrowserFeatureFlags(
      '?flags=-world_stage,-sentinel1_ghost_lights,-gnss_safety_warning,-sea_layers,-photo_damage_note,-native_station,-native_bridge,-native_alerts',
      memoryStorage()
    );
    expect(disabled.world_stage).toBe(false);
    expect(disabled.sentinel1_ghost_lights).toBe(false);
    expect(disabled.gnss_safety_warning).toBe(false);
    expect(disabled.sea_layers).toBe(false);
    expect(disabled.photo_damage_note).toBe(false);
    expect(disabled.native_station).toBe(false);
    expect(disabled.native_bridge).toBe(false);
    expect(disabled.native_alerts).toBe(false);
  });

  it('reads flags from the CAELUS_FLAGS KV key without a deploy (including kill-switch false)', async () => {
    const kv = {
      get: async (key: string) =>
        key === 'flags:v1'
          ? new TextEncoder().encode(
              '{"sea_twin_beta":true,"sea_layers":false,"photo_damage_note":false,"native_station":false,"native_bridge":false,"native_alerts":false}'
            ).buffer
          : null,
    };
    const res = await flagsGet({ request: new Request('https://app.caelusmaritime.dev/api/v1/flags'), env: { CAELUS_FLAGS: kv }, params: {} } as never);
    const body = (await res.json()) as { flags: Record<string, boolean>; source: string };
    expect(body.source).toBe('kv');
    expect(body.flags.sea_twin_beta).toBe(true);
    expect(body.flags.sea_layers).toBe(false);
    expect(body.flags.photo_damage_note).toBe(false);
    expect(body.flags.native_station).toBe(false);
    expect(body.flags.native_bridge).toBe(false);
    expect(body.flags.native_alerts).toBe(false);
  });

  it('keeps the server flags for the next visit, under local and URL overrides', async () => {
    const st = memoryStorage();
    const fakeFetch = (async () =>
      new Response(JSON.stringify({ ok: true, flags: { sea_twin_beta: true, core_model_next: true, bogus: true } }), {
        headers: { 'content-type': 'application/json' },
      })) as unknown as typeof fetch;
    const flags = await syncRemoteFeatureFlags(fakeFetch, st);
    expect(flags?.sea_twin_beta).toBe(true);
    expect(st.map.get(REMOTE_FLAGS_STORAGE_KEY)).not.toContain('bogus');
    expect(readBrowserFeatureFlags('', st).sea_twin_beta).toBe(true);
    // A local override still wins over the server value…
    st.setItem('caelus_flag_sea_twin_beta', '0');
    expect(readBrowserFeatureFlags('', st).sea_twin_beta).toBe(false);
    // …and the URL wins over both.
    expect(readBrowserFeatureFlags('?flags=sea_twin_beta', st).sea_twin_beta).toBe(true);
  });

  it('returns null and changes nothing when the server is unreachable', async () => {
    const st = memoryStorage();
    const failing = (async () => {
      throw new Error('offline');
    }) as unknown as typeof fetch;
    expect(await syncRemoteFeatureFlags(failing, st)).toBeNull();
    expect(st.map.size).toBe(0);
  });

  it('binds CAELUS_FLAGS in production and previews of both Worker configs', () => {
    for (const file of ['wrangler.jsonc', 'deploy/cloudflare/wrangler.app.jsonc']) {
      const text = readFileSync(resolve(__dirname, '../..', file), 'utf8');
      expect(text.match(/"binding": "CAELUS_FLAGS"/g)?.length, file).toBe(2);
    }
  });
});
