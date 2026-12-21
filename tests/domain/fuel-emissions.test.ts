import { describe, expect, it } from 'vitest';
import { computeFuelEmissions, FUEL_EMISSIONS_SOURCES } from '../../src/domain/emissions/fuelEmissions';
import { FUEL_CF, projectCiiTrajectory } from '../../src/domain/regulations/cii-trajectory-2035';

describe('Prompt 27 A.6: fuel and emissions', () => {
  it('returns nothing when no fuel is entered (no estimated consumption)', () => {
    expect(computeFuelEmissions({ entries: [], year: 2026 })).toBeNull();
    expect(
      computeFuelEmissions({ entries: [{ fuel: 'HFO', tonnes: 0 }, { fuel: 'LNG', tonnes: -4 }, { fuel: 'MDO_MGO', tonnes: Number.NaN }], year: 2026 })
    ).toBeNull();
  });

  it('multiplies each fuel by its IMO C_F and adds repeated fuels together', () => {
    const r = computeFuelEmissions({
      entries: [
        { fuel: 'HFO', tonnes: 100 },
        { fuel: 'MDO_MGO', tonnes: 10 },
        { fuel: 'HFO', tonnes: 50 },
      ],
      year: 2026,
    });
    expect(r).not.toBeNull();
    expect(r!.lines.map((l) => l.fuel)).toEqual(['HFO', 'MDO_MGO']);
    expect(r!.lines[0]).toMatchObject({ tonnes: 150, cf: FUEL_CF.HFO, co2Tonnes: 467.1 });
    expect(r!.lines[1]).toMatchObject({ tonnes: 10, cf: 3.206, co2Tonnes: 32.06 });
    expect(r!.totalFuelTonnes).toBe(160);
    expect(r!.totalCo2Tonnes).toBeCloseTo(499.16, 6);
  });

  it('leaves the CII out and names what is missing', () => {
    const r = computeFuelEmissions({ entries: [{ fuel: 'HFO', tonnes: 10 }], year: 2026, distanceNm: 500 });
    expect(r!.cii).toBeNull();
    expect(r!.missingForCii).toEqual(['shipType', 'capacity']);
  });

  it('matches the CII module for the same ship and year', () => {
    const input = { shipType: 'bulk_carrier' as const, capacity: 50_000, distanceNm: 60_000, fuel: 6_000 };
    const r = computeFuelEmissions({
      entries: [{ fuel: 'HFO', tonnes: input.fuel }],
      shipType: input.shipType,
      capacity: input.capacity,
      distanceNm: input.distanceNm,
      year: 2026,
    })!;
    const traj = projectCiiTrajectory({
      shipType: input.shipType,
      capacity: input.capacity,
      baselineYear: 2026,
      startYear: 2026,
      endYear: 2026,
      annualDistanceNm: input.distanceNm,
      annualFuelTonnes: { HFO: input.fuel },
      fuelPriceEurPerTon: 0,
      euEtsPriceEurPerTco2: 0,
      euEtsCoverageShare: 0,
      retrofits: [],
      discountRatePct: 0,
    });
    const row = traj.rows.find((x) => x.year === 2026)!;
    expect(r.cii).not.toBeNull();
    expect(r.cii!.capacityMetric).toBe('DWT');
    expect(r.cii!.attained).toBeCloseTo(row.attainedCiiNoAction, 2);
    expect(r.cii!.required).toBeCloseTo(row.requiredCii, 2);
    expect(r.cii!.grade).toBe(row.gradeNoAction);
    expect(r.cii!.z).toBe(11);
    expect(r.cii!.zSource).toBe('adopted');
  });

  it('marks years after 2030 as not adopted by IMO', () => {
    const r = computeFuelEmissions({
      entries: [{ fuel: 'LNG', tonnes: 1_000 }],
      shipType: 'cruise_passenger',
      capacity: 90_000,
      distanceNm: 40_000,
      year: 2032,
    })!;
    expect(r.cii!.capacityMetric).toBe('GT');
    expect(r.cii!.zSource).toBe('extrapolated');
  });

  it('names an IMO source for every factor it uses', () => {
    for (const s of Object.values(FUEL_EMISSIONS_SOURCES)) expect(s).toMatch(/^IMO MEPC\.\d+\(\d+\)/);
  });
});
