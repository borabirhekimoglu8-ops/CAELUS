/**
 * CAELUS OS · Dalga 2 · Modül 4 — Çoklu Gemi Filo Atama Çözücüsü (HiGHS MILP, gerçek WASM)
 *
 * Karar değişkenleri:
 *   x[v,r] ∈ ℤ≥0  : gemi v'nin hat r üzerinde haftalık gidiş-dönüş sayısı
 *   y[v,r] ∈ {0,1}: gemi v hat r'ye atandı mı
 *   z[v]   ∈ {0,1}: gemi v bu hafta aktif mi
 * Amaç: max Σ kâr[v,r]·x[v,r] − Σ konumlandırma[v,r]·y[v,r] − Σ aktivasyon[v]·z[v]
 * Kısıtlar:
 *   (zaman)  Σ_r RT[v,r]·x[v,r] ≤ 168 − bakım[v]                  (havuzdaki gemi ⇒ 0)
 *   (STCW)   Σ_r RT[v,r]·x[v,r] ≤ vardiyaSeti[v] · 91
 *            STCW A-VIII/1: herhangi 7 günde ≥ 77 saat dinlenme ⇒ kişi başı ≤ 91 saat çalışma.
 *            Doğrusal vekil: geminin işletme saati, vardiya ekibi sayısı × 91 saati aşamaz.
 *   (rıhtım) Σ_{v,r: p ∈ r} x[v,r] ≤ haftalıkRıhtımSlotu[p]
 *   (hat)    minSefer[r] ≤ Σ_v x[v,r] ≤ maksSefer[r]               (kamu hizmeti yükümlülüğü)
 *   (bağ)    x[v,r] ≤ U[v,r]·y[v,r],  y[v,r] ≤ z[v],  Σ_r y[v,r] ≤ maksHat·z[v]
 *   (uyum)   LOA/su çekimi liman sınırını aşan (v,r) çiftleri modelden çıkarılır.
 * HiGHS çözümü bağımsız TypeScript doğrulayıcısıyla yeniden denetlenir (gstack QA kapısı).
 * HiGHS yüklenemezse sahte sonuç üretilmez: durum 'SolverUnavailable' döner.
 */
import { roundTo } from '../../domain/math/stats';
import { pickLocaleText } from '../../i18n/activeLocale';
import { installWorkerRpc } from './worker-rpc';
import { emscriptenWasmOptions, fetchWasmBytes } from '../../platform/workerWasmAsset';

export const STCW_MAX_WORK_HOURS_PER_7_DAYS = 168 - 77; // 91 saat
export const HOURS_PER_WEEK = 168;

export interface MilpVessel {
  id: string;
  name: string;
  paxCapacity: number;
  serviceSpeedKnots: number;
  fuelTonsPerSeaHour: number;
  loaMeters: number;
  draftMeters: number;
  crewWatchSets: number;
  maintenanceHoursThisWeek: number;
  inDrydock?: boolean;
  activationCostEurPerWeek?: number;
}

export interface MilpRoute {
  id: string;
  name: string;
  originPortId: string;
  destinationPortId: string;
  distanceNm: number;
  turnaroundHoursPerCall: number;
  expectedPaxPerDeparture: number;
  fareEurPerPax: number;
  portDuesEurPerCall: number;
  minWeeklyRoundTrips: number;
  maxWeeklyRoundTrips: number;
}

export interface MilpPort {
  id: string;
  maxLoaMeters: number;
  maxDraftMeters: number;
  weeklyBerthSlots: number;
}

export interface FleetMilpInput {
  vessels: MilpVessel[];
  routes: MilpRoute[];
  ports: MilpPort[];
  fuelPriceEurPerTon: number;
  maxRoutesPerVessel?: number;
  /** Anahtar: `${vesselId}|${routeId}` */
  positioningCostEur?: Record<string, number>;
  timeLimitSeconds?: number;
}

export interface FleetAssignment {
  vesselId: string;
  routeId: string;
  weeklyRoundTrips: number;
  hoursUsed: number;
  profitEur: number;
}

export interface FleetMilpResult {
  status: 'Optimal' | 'Infeasible' | 'SolverUnavailable' | 'Error' | string;
  solver: 'HiGHS-WASM';
  objectiveEur: number | null;
  assignments: FleetAssignment[];
  vesselHours: { vesselId: string; hoursUsed: number; timeCapHours: number; stcwCapHours: number }[];
  portSlotsUsed: { portId: string; used: number; cap: number }[];
  excludedPairs: { vesselId: string; routeId: string; reasonTr: string }[];
  verification: { feasible: boolean; violations: string[]; recomputedObjectiveEur: number | null };
  lpModel: string;
  elapsedMs: number;
  message?: string;
}

interface Pair {
  v: number;
  r: number;
  rtHours: number;
  profitPerRt: number;
  ub: number;
  posCost: number;
}

let highsPromise: Promise<any | null> | null = null;

async function loadHighs(): Promise<any | null> {
  if (!highsPromise) {
    highsPromise = (async () => {
      try {
        const mod = await (import('highs') as Promise<any>);
        const loader = mod.default || mod;
        const isNode = typeof process !== 'undefined' && !!(process as any).versions?.node;
        if (isNode) return await loader();
        const { default: highsWasmUrl } = await import('highs/runtime?url');
        const bytes = await fetchWasmBytes(highsWasmUrl);
        return await loader(emscriptenWasmOptions(highsWasmUrl, bytes));
      } catch {
        return null;
      }
    })();
  }
  return highsPromise;
}

function fmt(n: number): string {
  // LP biçimi üstel gösterimi sevmez; sabit 6 ondalık.
  return Math.abs(n) < 1e-9 ? '0' : n.toFixed(6);
}

function linear(terms: { coef: number; name: string }[]): string {
  const parts: string[] = [];
  for (const t of terms) {
    if (Math.abs(t.coef) < 1e-12) continue;
    const sign = t.coef < 0 ? '-' : '+';
    parts.push(`${parts.length === 0 && sign === '+' ? '' : sign + ' '}${fmt(Math.abs(t.coef))} ${t.name}`);
  }
  return parts.length ? parts.join(' ') : '0 dummy0';
}

export function roundTripHours(v: MilpVessel, r: MilpRoute): number {
  return (2 * r.distanceNm) / v.serviceSpeedKnots + 2 * r.turnaroundHoursPerCall;
}

export function roundTripProfitEur(v: MilpVessel, r: MilpRoute, fuelPrice: number): number {
  const paxPerDeparture = Math.min(v.paxCapacity, r.expectedPaxPerDeparture);
  const revenue = 2 * paxPerDeparture * r.fareEurPerPax;
  const fuel = ((2 * r.distanceNm) / v.serviceSpeedKnots) * v.fuelTonsPerSeaHour * fuelPrice;
  const dues = 2 * r.portDuesEurPerCall;
  return revenue - fuel - dues;
}

function vesselCaps(v: MilpVessel): { timeCap: number; stcwCap: number } {
  return {
    timeCap: v.inDrydock ? 0 : Math.max(0, HOURS_PER_WEEK - v.maintenanceHoursThisWeek),
    stcwCap: Math.max(0, v.crewWatchSets) * STCW_MAX_WORK_HOURS_PER_7_DAYS,
  };
}

function validate(input: FleetMilpInput): void {
  if (input.vessels.length < 3 || input.vessels.length > 10) {
    throw new RangeError(pickLocaleText({ tr: 'Filo 3–10 gemi olmalıdır', en: 'Fleet must contain 3–10 vessels' }));
  }
  if (input.routes.length < 1) {
    throw new RangeError(pickLocaleText({ tr: 'En az bir hat gerekli', en: 'At least one route is required' }));
  }
  const portIds = new Set(input.ports.map((p) => p.id));
  for (const r of input.routes) {
    if (!portIds.has(r.originPortId) || !portIds.has(r.destinationPortId)) {
      throw new RangeError(pickLocaleText({ tr: `Hat ${r.id}: bilinmeyen liman`, en: `Route ${r.id}: unknown port` }));
    }
    if (r.minWeeklyRoundTrips > r.maxWeeklyRoundTrips) {
      throw new RangeError(pickLocaleText({ tr: `Hat ${r.id}: min > maks sefer`, en: `Route ${r.id}: min > max sailings` }));
    }
  }
  for (const v of input.vessels) {
    if (!(v.serviceSpeedKnots > 0)) {
      throw new RangeError(pickLocaleText({ tr: `Gemi ${v.id}: hız > 0 olmalı`, en: `Vessel ${v.id}: speed must be > 0` }));
    }
  }
}

export function buildFleetLp(input: FleetMilpInput): { lp: string; pairs: Pair[]; excluded: FleetMilpResult['excludedPairs'] } {
  validate(input);
  const portById = new Map(input.ports.map((p) => [p.id, p]));
  const pairs: Pair[] = [];
  const excluded: FleetMilpResult['excludedPairs'] = [];
  input.vessels.forEach((v, vi) => {
    const { timeCap, stcwCap } = vesselCaps(v);
    input.routes.forEach((r, ri) => {
      const o = portById.get(r.originPortId)!;
      const d = portById.get(r.destinationPortId)!;
      if (v.loaMeters > Math.min(o.maxLoaMeters, d.maxLoaMeters)) {
        excluded.push({
          vesselId: v.id,
          routeId: r.id,
          reasonTr: pickLocaleText({ tr: 'Gemi boyu (LOA) liman sınırını aşıyor', en: 'Vessel length (LOA) exceeds port limit' }),
        });
        return;
      }
      if (v.draftMeters > Math.min(o.maxDraftMeters, d.maxDraftMeters)) {
        excluded.push({
          vesselId: v.id,
          routeId: r.id,
          reasonTr: pickLocaleText({ tr: 'Su çekimi liman derinliğini aşıyor', en: 'Vessel draft exceeds port depth limit' }),
        });
        return;
      }
      const rt = roundTripHours(v, r);
      const ub = Math.max(0, Math.min(r.maxWeeklyRoundTrips, Math.floor(Math.min(timeCap, stcwCap) / rt + 1e-9)));
      if (ub === 0) {
        excluded.push({
          vesselId: v.id,
          routeId: r.id,
          reasonTr: pickLocaleText({
            tr: 'Haftalık zaman/STCW kapasitesi bir gidiş-dönüşe yetmiyor',
            en: 'Weekly time/STCW capacity is insufficient for one round trip',
          }),
        });
        return;
      }
      pairs.push({ v: vi, r: ri, rtHours: rt, profitPerRt: roundTripProfitEur(v, r, input.fuelPriceEurPerTon), ub, posCost: input.positioningCostEur?.[`${v.id}|${r.id}`] ?? 0 });
    });
  });

  const xn = (p: Pair) => `x_${p.v}_${p.r}`;
  const yn = (p: Pair) => `y_${p.v}_${p.r}`;
  const zn = (vi: number) => `z_${vi}`;
  const maxRoutes = input.maxRoutesPerVessel ?? 1;
  const usedVessels = [...new Set(pairs.map((p) => p.v))].sort((a, b) => a - b);

  const obj = linear([
    ...pairs.map((p) => ({ coef: p.profitPerRt, name: xn(p) })),
    ...pairs.map((p) => ({ coef: -p.posCost, name: yn(p) })),
    ...usedVessels.map((vi) => ({ coef: -(input.vessels[vi].activationCostEurPerWeek ?? 0), name: zn(vi) })),
  ]);

  const rows: string[] = [];
  for (const vi of usedVessels) {
    const vp = pairs.filter((p) => p.v === vi);
    const { timeCap, stcwCap } = vesselCaps(input.vessels[vi]);
    const hrs = linear(vp.map((p) => ({ coef: p.rtHours, name: xn(p) })));
    rows.push(` time_${vi}: ${hrs} <= ${fmt(timeCap)}`);
    rows.push(` stcw_${vi}: ${hrs} <= ${fmt(stcwCap)}`);
    rows.push(` nroutes_${vi}: ${linear([...vp.map((p) => ({ coef: 1, name: yn(p) })), { coef: -maxRoutes, name: zn(vi) }])} <= 0`);
    for (const p of vp) {
      rows.push(` link_${p.v}_${p.r}: ${xn(p)} - ${p.ub} ${yn(p)} <= 0`);
      rows.push(` act_${p.v}_${p.r}: ${yn(p)} - ${zn(vi)} <= 0`);
    }
  }
  input.ports.forEach((port, pi) => {
    const touching = pairs.filter((p) => {
      const r = input.routes[p.r];
      return r.originPortId === port.id || r.destinationPortId === port.id;
    });
    if (touching.length) rows.push(` berth_${pi}: ${linear(touching.map((p) => ({ coef: 1, name: xn(p) })))} <= ${port.weeklyBerthSlots}`);
  });
  input.routes.forEach((r, ri) => {
    const rp = pairs.filter((p) => p.r === ri);
    if (rp.length === 0) {
      if (r.minWeeklyRoundTrips > 0) rows.push(` pso_${ri}: 0 dummy0 >= ${r.minWeeklyRoundTrips}`);
      return;
    }
    const sum = linear(rp.map((p) => ({ coef: 1, name: xn(p) })));
    rows.push(` rmax_${ri}: ${sum} <= ${r.maxWeeklyRoundTrips}`);
    if (r.minWeeklyRoundTrips > 0) rows.push(` rmin_${ri}: ${sum} >= ${r.minWeeklyRoundTrips}`);
  });
  if (rows.length === 0) rows.push(' empty: 0 dummy0 <= 0');

  const lp = [
    'Maximize',
    ` obj: ${obj}`,
    'Subject To',
    ...rows,
    'Bounds',
    ...pairs.map((p) => ` 0 <= ${xn(p)} <= ${p.ub}`),
    ' 0 <= dummy0 <= 0',
    ...(pairs.length ? ['General', ` ${pairs.map(xn).join(' ')}`] : []),
    ...(pairs.length || usedVessels.length ? ['Binary', ` ${[...pairs.map(yn), ...usedVessels.map(zn)].join(' ')}`] : []),
    'End',
  ].join('\n');
  return { lp, pairs, excluded };
}

/** Bağımsız doğrulayıcı — HiGHS çıktısını tüm kısıtlara karşı yeniden kontrol eder. */
export function verifyFleetPlan(input: FleetMilpInput, assignments: FleetAssignment[], tol = 1e-6): { feasible: boolean; violations: string[]; objective: number } {
  const violations: string[] = [];
  const maxRoutes = input.maxRoutesPerVessel ?? 1;
  let objective = 0;
  for (const v of input.vessels) {
    const mine = assignments.filter((a) => a.vesselId === v.id && a.weeklyRoundTrips > 0);
    const route = (id: string) => input.routes.find((r) => r.id === id)!;
    const hours = mine.reduce((s, a) => s + roundTripHours(v, route(a.routeId)) * a.weeklyRoundTrips, 0);
    const { timeCap, stcwCap } = vesselCaps(v);
    if (hours > timeCap + tol) {
      violations.push(pickLocaleText({ tr: `${v.id}: zaman ${hours.toFixed(2)} > ${timeCap}`, en: `${v.id}: hours ${hours.toFixed(2)} > ${timeCap}` }));
    }
    if (hours > stcwCap + tol) violations.push(`${v.id}: STCW ${hours.toFixed(2)} > ${stcwCap}`);
    if (mine.length > maxRoutes) {
      violations.push(pickLocaleText({ tr: `${v.id}: ${mine.length} hat > ${maxRoutes}`, en: `${v.id}: ${mine.length} routes > ${maxRoutes}` }));
    }
    if (mine.length > 0) objective -= v.activationCostEurPerWeek ?? 0;
    for (const a of mine) {
      if (!Number.isInteger(a.weeklyRoundTrips)) {
        violations.push(pickLocaleText({ tr: `${v.id}/${a.routeId}: tam sayı değil`, en: `${v.id}/${a.routeId}: not an integer` }));
      }
      objective += roundTripProfitEur(v, route(a.routeId), input.fuelPriceEurPerTon) * a.weeklyRoundTrips;
      objective -= input.positioningCostEur?.[`${v.id}|${a.routeId}`] ?? 0;
    }
  }
  for (const p of input.ports) {
    const used = assignments
      .filter((a) => {
        const r = input.routes.find((x) => x.id === a.routeId)!;
        return r.originPortId === p.id || r.destinationPortId === p.id;
      })
      .reduce((s, a) => s + a.weeklyRoundTrips, 0);
    if (used > p.weeklyBerthSlots + tol) {
      violations.push(pickLocaleText({ tr: `${p.id}: rıhtım ${used} > ${p.weeklyBerthSlots}`, en: `${p.id}: berth slots ${used} > ${p.weeklyBerthSlots}` }));
    }
  }
  for (const r of input.routes) {
    const n = assignments.filter((a) => a.routeId === r.id).reduce((s, a) => s + a.weeklyRoundTrips, 0);
    if (n > r.maxWeeklyRoundTrips + tol) {
      violations.push(pickLocaleText({ tr: `${r.id}: ${n} > maks ${r.maxWeeklyRoundTrips}`, en: `${r.id}: ${n} > max ${r.maxWeeklyRoundTrips}` }));
    }
    if (n < r.minWeeklyRoundTrips - tol) violations.push(`${r.id}: ${n} < min ${r.minWeeklyRoundTrips}`);
  }
  return { feasible: violations.length === 0, violations, objective };
}

export async function solveFleetAssignment(input: FleetMilpInput): Promise<FleetMilpResult> {
  const t0 = performance.now();
  const { lp, pairs, excluded } = buildFleetLp(input);
  const base: Omit<FleetMilpResult, 'status' | 'objectiveEur' | 'assignments' | 'vesselHours' | 'portSlotsUsed' | 'verification' | 'elapsedMs'> = {
    solver: 'HiGHS-WASM',
    excludedPairs: excluded,
    lpModel: lp,
  };
  const empty = { objectiveEur: null, assignments: [], vesselHours: [], portSlotsUsed: [], verification: { feasible: false, violations: [], recomputedObjectiveEur: null } };
  const highs = await loadHighs();
  if (!highs) {
    return {
      ...base,
      ...empty,
      status: 'SolverUnavailable',
      elapsedMs: performance.now() - t0,
      message: pickLocaleText({
        tr: 'HiGHS WASM yüklenemedi; sahte sonuç üretilmedi.',
        en: 'HiGHS WASM failed to load; no synthetic result produced.',
      }),
    };
  }
  let sol: any;
  try {
    sol = highs.solve(lp, { time_limit: input.timeLimitSeconds ?? 10, output_flag: false });
  } catch (err: any) {
    highsPromise = null; // highs-js hata sonrası örneği yeniden kur
    return { ...base, ...empty, status: 'Error', elapsedMs: performance.now() - t0, message: String(err?.message || err) };
  }
  if (sol?.Status !== 'Optimal') {
    return {
      ...base,
      ...empty,
      status: String(sol?.Status ?? 'Error'),
      elapsedMs: performance.now() - t0,
      message: pickLocaleText({
        tr: 'Model optimal çözüm üretmedi (kısıtları gözden geçirin).',
        en: 'Model did not reach an optimal solution (review constraints).',
      }),
    };
  }
  const assignments: FleetAssignment[] = [];
  for (const p of pairs) {
    const val = Math.round(sol.Columns[`x_${p.v}_${p.r}`]?.Primal ?? 0);
    if (val > 0) {
      assignments.push({
        vesselId: input.vessels[p.v].id,
        routeId: input.routes[p.r].id,
        weeklyRoundTrips: val,
        hoursUsed: roundTo(val * p.rtHours, 3),
        profitEur: roundTo(val * p.profitPerRt, 2),
      });
    }
  }
  const check = verifyFleetPlan(input, assignments);
  const objectiveEur = roundTo(sol.ObjectiveValue, 2);
  if (Math.abs(check.objective - sol.ObjectiveValue) > 1e-3 * Math.max(1, Math.abs(sol.ObjectiveValue))) {
    check.violations.push(
      pickLocaleText({
        tr: `Amaç uyuşmazlığı: HiGHS ${objectiveEur} ≠ doğrulayıcı ${roundTo(check.objective, 2)}`,
        en: `Objective mismatch: HiGHS ${objectiveEur} != verifier ${roundTo(check.objective, 2)}`,
      })
    );
    check.feasible = false;
  }
  return {
    ...base,
    status: 'Optimal',
    objectiveEur,
    assignments,
    vesselHours: input.vessels.map((v) => {
      const { timeCap, stcwCap } = vesselCaps(v);
      return { vesselId: v.id, hoursUsed: roundTo(assignments.filter((a) => a.vesselId === v.id).reduce((s, a) => s + a.hoursUsed, 0), 3), timeCapHours: timeCap, stcwCapHours: stcwCap };
    }),
    portSlotsUsed: input.ports.map((p) => ({
      portId: p.id,
      cap: p.weeklyBerthSlots,
      used: assignments
        .filter((a) => {
          const r = input.routes.find((x) => x.id === a.routeId)!;
          return r.originPortId === p.id || r.destinationPortId === p.id;
        })
        .reduce((s, a) => s + a.weeklyRoundTrips, 0),
    })),
    verification: { feasible: check.feasible, violations: check.violations, recomputedObjectiveEur: roundTo(check.objective, 2) },
    elapsedMs: performance.now() - t0,
  };
}

installWorkerRpc({
  SOLVE_FLEET_MILP: (payload: FleetMilpInput) => solveFleetAssignment(payload),
});
