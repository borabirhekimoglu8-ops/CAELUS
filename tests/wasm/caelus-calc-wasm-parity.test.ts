// @vitest-environment node
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  evaluateHydromechEtaWasm,
  evaluateRouteFeasibilityWasm,
  evaluateVesselRouteMatchWasm,
  getCaelusCalcWasmVersion,
  initCaelusCalcWasmWithBytes,
  loadPortEntryRuleCatalogWasm,
} from '../../src/wasm/caelusCalcWasm';

const REPO_ROOT = path.resolve(__dirname, '../..');
const WASM_PATH = path.join(REPO_ROOT, 'public/generated/caelus-calc/caelus_calc_wasm_bg.wasm');
const MANIFEST_PATH = path.join(REPO_ROOT, 'public/generated/caelus-calc/manifest.json');
const FIXTURES_PATH = path.join(REPO_ROOT, 'tests/fixtures/caelus-calc-parity-fixtures.json');

describe('caelus_calc_wasm native <-> WASM parity (prompt 26.6 / 18.6)', () => {
  it('matches the manifest SHA-256 and produces identical outputs to native Rust on shared fixtures', async () => {
    const wasmBytes = fs.readFileSync(WASM_PATH);
    const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8')) as {
      wasm_sha256: string;
      wasm_raw_bytes: number;
      wasm_gzip_bytes: number;
    };
    const actualSha = crypto.createHash('sha256').update(wasmBytes).digest('hex');
    expect(actualSha).toBe(manifest.wasm_sha256);
    expect(wasmBytes.byteLength).toBe(manifest.wasm_raw_bytes);
    expect(manifest.wasm_gzip_bytes).toBeLessThan(200_000);

    await initCaelusCalcWasmWithBytes(wasmBytes);
    expect(await getCaelusCalcWasmVersion()).toBe('0.4.0');

    const fixtures = JSON.parse(fs.readFileSync(FIXTURES_PATH, 'utf8')) as {
      routeFeasibilitySat: Record<string, unknown>;
      routeFeasibilityStorm: Record<string, unknown>;
      hydromechEta: Record<string, unknown>;
      vesselRouteMatchPass: Record<string, unknown>;
      expected: {
        routeFeasibilitySat: {
          feasible: boolean;
          departure_ms: number;
          arrival_ms: number;
          total_fuel_t: number;
          first_leg_speed_kn: number;
        };
        hydromechEta: {
          sog_knots: number;
          eta_hours: number;
          total_fuel_mt: number;
          co2_mt: number;
        };
        vesselRouteMatchPass: {
          squat_mm: number;
          ukc_margin_mm: number;
          voyage_hours_milli: number;
          fuel_burn_kg: number;
          co2_kg: number;
          ets_cost_cents: number;
          net_tce_per_day_cents: number;
          composite_score_bp: number;
        };
        ruleCatalogCount: number;
        ruleCatalogFirstId: string;
      };
    };

    // 1. Route feasibility SAT & UNSAT (storm)
    const routeSat = await evaluateRouteFeasibilityWasm(fixtures.routeFeasibilitySat);
    expect(routeSat.feasible).toBe(true);
    expect(routeSat.violated_rules).toEqual([]);
    expect(routeSat.plan?.rechecked_in_rust).toBe(true);
    expect(routeSat.plan?.departure_ms).toBe(fixtures.expected.routeFeasibilitySat.departure_ms);
    expect(routeSat.plan?.arrival_ms).toBe(fixtures.expected.routeFeasibilitySat.arrival_ms);
    expect(routeSat.plan?.total_fuel_t).toBeCloseTo(
      fixtures.expected.routeFeasibilitySat.total_fuel_t,
      9
    );
    expect(routeSat.plan?.legs[0].speed_kn).toBeCloseTo(
      fixtures.expected.routeFeasibilitySat.first_leg_speed_kn,
      9
    );

    const routeStorm = await evaluateRouteFeasibilityWasm(fixtures.routeFeasibilityStorm);
    expect(routeStorm.feasible).toBe(false);
    expect(routeStorm.violated_rules).toEqual(['ROUTE_LEG_2_WEATHER']);
    expect(routeStorm.plan).toBeNull();

    // 2. Hydromech ETA & fuel math
    const hydro = await evaluateHydromechEtaWasm(fixtures.hydromechEta);
    expect(hydro.sog_knots).toBeCloseTo(fixtures.expected.hydromechEta.sog_knots, 9);
    expect(hydro.eta_hours).toBeCloseTo(fixtures.expected.hydromechEta.eta_hours, 9);
    expect(hydro.total_fuel_mt).toBeCloseTo(fixtures.expected.hydromechEta.total_fuel_mt, 9);
    expect(hydro.co2_mt).toBeCloseTo(fixtures.expected.hydromechEta.co2_mt, 9);

    // 3. 4-gate vessel-route suitability & Net TCE
    const match = await evaluateVesselRouteMatchWasm(fixtures.vesselRouteMatchPass);
    expect(match.all_gates_passed).toBe(true);
    expect(match.primary_failure).toBe('None');
    expect(match.squat_mm).toBe(fixtures.expected.vesselRouteMatchPass.squat_mm);
    expect(match.ukc_margin_mm).toBe(fixtures.expected.vesselRouteMatchPass.ukc_margin_mm);
    expect(match.voyage_hours_milli).toBe(fixtures.expected.vesselRouteMatchPass.voyage_hours_milli);
    expect(match.fuel_burn_kg).toBe(fixtures.expected.vesselRouteMatchPass.fuel_burn_kg);
    expect(match.co2_kg).toBe(fixtures.expected.vesselRouteMatchPass.co2_kg);
    expect(match.ets_cost_cents).toBe(fixtures.expected.vesselRouteMatchPass.ets_cost_cents);
    expect(match.net_tce_per_day_cents).toBe(
      fixtures.expected.vesselRouteMatchPass.net_tce_per_day_cents
    );
    expect(match.composite_score_bp).toBe(fixtures.expected.vesselRouteMatchPass.composite_score_bp);

    // 4. Port-entry rule catalog
    const catalog = await loadPortEntryRuleCatalogWasm();
    expect(catalog.rules).toHaveLength(fixtures.expected.ruleCatalogCount);
    expect(catalog.rules.some((r) => r.id === fixtures.expected.ruleCatalogFirstId)).toBe(true);
  });
});
