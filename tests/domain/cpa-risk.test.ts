import { describe, it, expect } from "vitest";
import {
  assessCpaRisk,
  filterRiskCardsByHorizon,
  filterRiskCardsByRiskLevel,
  sortRiskCardsByCpa,
  sortRiskCardsByTcpa,
  type CpaRiskCard,
  type CpaRiskInput,
} from "../../src/domain/cpaRisk/cpaRisk";
import {
  type OwnShipKinematicState,
  type AisTargetVessel,
  evaluateColregsCpaTarget,
} from "../../src/map/ColregsCpaLayer";
import { type SeaTwinHorizon } from "../../src/domain/seaTwin/accuracy";
import { type SeaTwinAreaId } from "../../src/domain/seaTwin/areas";
import { type ProjectionMethod } from "../../src/domain/seaTwin/project";
import { type AccuracyBucket } from "../../src/domain/seaTwin/accuracy";

const OWN_SHIP: OwnShipKinematicState = {
  position: [28.9, 41.0] as [number, number],
  cogDeg: 0,
  sogKnots: 12,
  loaMeters: 150,
  beamMeters: 24,
  draftMeters: 9.0,
};

function makeAisTarget(
  mmsi: string,
  name: string,
  position: [number, number],
  cogDeg: number,
  sogKnots: number,
  loaMeters = 100
): AisTargetVessel {
  return { mmsi, name, position, cogDeg, sogKnots, loaMeters, vesselTypeTr: "Cargo" };
}

function makeSeaTwinVessel(
  mmsi: string,
  name: string,
  lat: number,
  lon: number,
  sogKn: number | null,
  cogDeg: number | null,
  area: SeaTwinAreaId,
  reportedAtMs: number,
  destination: string | null = null,
  navStatus: number = 0
) {
  return {
    mmsi,
    name,
    lat,
    lon,
    sogKn,
    cogDeg,
    destination,
    reportedAtMs,
    navStatus,
    area,
  };
}

function makeAccuracy(
  area: SeaTwinAreaId,
  horizonH: SeaTwinHorizon,
  method: ProjectionMethod | "all",
  n = 100,
  p50Nm = 0.35,
  p90Nm = 0.72
) {
  const bucket: AccuracyBucket = {
    area,
    horizonH,
    method,
    n,
    p50Nm,
    p90Nm,
    baselineP50Nm: 0.55,
    baselineP90Nm: 1.1,
    firstScoredAtUtc: "2026-01-01T00:00:00.000Z",
    lastScoredAtUtc: new Date().toISOString(),
  };
  return {
    generatedAtUtc: new Date().toISOString(),
    firstRunAtUtc: "2026-01-01T00:00:00.000Z",
    runs: 50,
    minSamplesToShow: 50,
    sampleRetentionDays: 8,
    buckets: [bucket, { ...bucket, method: "all" as const }],
    measuredHorizons: { [area]: [horizonH] },
  };
}

function makeInput(
  overrides: Partial<CpaRiskInput> = {}
): CpaRiskInput {
  const nowMs = Date.now();
  return {
    ownShip: OWN_SHIP,
    liveAisTargets: [
      makeAisTarget("240100200", "SARONIC CARRIER", [28.95, 41.1], 270, 16, 145),
      makeAisTarget("240200300", "AEGEAN SPIRIT", [28.85, 41.05], 180, 14, 160),
    ],
    seaTwinVessels: [],
    seaTwinAccuracy: makeAccuracy("bosphorus_approaches", 1, "stationary"),
    projectionContext: {},
    nowMs,
    horizonH: 1,
    flags: { sea_twin_beta: true },
    ...overrides,
  };
}

// Helper to create test cards with proper types
function makeTestCard(overrides: Partial<CpaRiskCard> = {}): CpaRiskCard {
  return {
    mmsi: "1",
    name: "A",
    cpaNm: 1,
    tcpaMinutes: 10,
    method: "colregs_live",
    errorBand: null,
    source: "live_ais_colregs",
    timestamp: "",
    horizonH: 1,
    area: "bosphorus_approaches",
    riskLevel: "critical",
    situation: "head_on",
    responsibility: "give_way",
    ...overrides,
  };
}

describe("Track A3a - CPA/TCPA Risk Cards (assessCpaRisk)", () => {
  it("produces risk cards for live AIS targets using evaluateColregsCpaTarget", () => {
    const input = makeInput();
    const cards = assessCpaRisk(input);

    expect(cards.length).toBe(2);
    for (const card of cards) {
      expect(card.mmsi).toBeTruthy();
      expect(card.name).toBeTruthy();
      expect(card.cpaNm).toBeGreaterThanOrEqual(0);
      expect(card.tcpaMinutes).toBeGreaterThanOrEqual(0);
      expect(card.method).toBe("colregs_live");
      expect(card.errorBand).toBeNull();
      expect(card.source).toBe("live_ais_colregs");
      expect(card.horizonH).toBe(1);
      expect(card.area).toBe("live");
      expect(card.timestamp).toBeTruthy();
      expect(["critical", "warning", "safe"]).toContain(card.riskLevel);
      expect(["head_on", "crossing_starboard", "crossing_port", "overtaking", "overtaken", "safe_pass"]).toContain(card.situation);
      expect(["give_way", "stand_on", "monitor"]).toContain(card.responsibility);
    }
  });

  it("correctly calculates CPA/TCPA for head-on situation (Rule 14)", () => {
    const own: OwnShipKinematicState = {
      position: [28.9, 41.0] as [number, number],
      cogDeg: 0,
      sogKnots: 12,
      loaMeters: 150,
      beamMeters: 24,
      draftMeters: 9.0,
    };
    const target = makeAisTarget(
      "240100200",
      "HEAD ON TARGET",
      [own.position[0], own.position[1] + 0.5 / 60] as [number, number],
      180,
      12,
      140
    );
    const assessment = evaluateColregsCpaTarget(own, target);
    expect(assessment.cpaNm).toBeLessThanOrEqual(0.5);
    expect(assessment.tcpaMinutes).toBeGreaterThan(0);
    expect(assessment.situation).toBe("head_on");
    expect(assessment.responsibility).toBe("give_way");
    expect(assessment.riskLevel).toBe("critical");
  });

  it("correctly calculates CPA/TCPA for crossing starboard (Rule 15)", () => {
    const own: OwnShipKinematicState = {
      position: [28.9, 41.0] as [number, number],
      cogDeg: 0,
      sogKnots: 12,
      loaMeters: 150,
      beamMeters: 24,
      draftMeters: 9.0,
    };
    const cosLat = Math.cos((41.0 * Math.PI) / 180);
    const target = makeAisTarget(
      "240200300",
      "CROSSING STARBOARD",
      [own.position[0] + 0.5 / (60 * cosLat), own.position[1] + 0.5 / 60],
      270,
      16,
      145
    );
    const assessment = evaluateColregsCpaTarget(own, target);
    expect(assessment.situation).toBe("crossing_starboard");
    expect(assessment.responsibility).toBe("give_way");
  });

  it("produces sea_twin_projected cards when sea_twin_beta is enabled and band is measured", () => {
    const nowMs = Date.now();
    const input = makeInput({
      seaTwinVessels: [
        makeSeaTwinVessel("563118400", "GLOBAL EXPRESS", 41.1, 28.95, 18, 270, "bosphorus_approaches", nowMs - 300000),
      ],
      seaTwinAccuracy: makeAccuracy("bosphorus_approaches", 1, "dead_reckoning", 100, 0.35, 0.72),
      horizonH: 1,
      flags: { sea_twin_beta: true },
    });

    const cards = assessCpaRisk(input);
    const projected = cards.filter((c) => c.source === "sea_twin_projected");
    expect(projected.length).toBe(1);
    expect(projected[0].errorBand).not.toBeNull();
    expect(projected[0].errorBand!.n).toBe(100);
    expect(projected[0].errorBand!.p50Nm).toBe(0.35);
    expect(projected[0].errorBand!.p90Nm).toBe(0.72);
    expect(projected[0].method).toBe("dead_reckoning");
  });

  it("does NOT produce sea_twin_projected card when band for horizon is not measured", () => {
    const nowMs = Date.now();
    const accuracy = makeAccuracy("bosphorus_approaches", 1, "dead_reckoning", 10, 0.35, 0.72);
    accuracy.buckets = accuracy.buckets.filter((b) => b.n < 50);
    accuracy.measuredHorizons["bosphorus_approaches"] = [];

    const input = makeInput({
      seaTwinVessels: [
        makeSeaTwinVessel("563118400", "GLOBAL EXPRESS", 41.1, 28.95, 18, 270, "bosphorus_approaches", nowMs - 300000),
      ],
      seaTwinAccuracy: accuracy,
      horizonH: 1,
      flags: { sea_twin_beta: true },
    });

    const cards = assessCpaRisk(input);
    const projected = cards.filter((c) => c.source === "sea_twin_projected");
    expect(projected.length).toBe(0);
  });

  it("does NOT produce sea_twin_projected card when sea_twin_beta is disabled", () => {
    const nowMs = Date.now();
    const input = makeInput({
      seaTwinVessels: [
        makeSeaTwinVessel("563118400", "GLOBAL EXPRESS", 41.1, 28.95, 18, 270, "bosphorus_approaches", nowMs - 300000),
      ],
      seaTwinAccuracy: makeAccuracy("bosphorus_approaches", 1, "stationary"),
      horizonH: 1,
      flags: { sea_twin_beta: false },
    });

    const cards = assessCpaRisk(input);
    const projected = cards.filter((c) => c.source === "sea_twin_projected");
    expect(projected.length).toBe(0);
    const live = cards.filter((c) => c.source === "live_ais_colregs");
    expect(live.length).toBe(2);
  });

  it("returns empty array for invalid horizon", () => {
    const input = makeInput({ horizonH: 999 as SeaTwinHorizon });
    const cards = assessCpaRisk(input);
    expect(cards.length).toBe(0);
  });

  it("filters cards by horizon", () => {
    const cards = [
      makeTestCard({ horizonH: 1 }),
      makeTestCard({ horizonH: 6, riskLevel: "warning", situation: "crossing_starboard" }),
    ];
    const filtered = filterRiskCardsByHorizon(cards, 1);
    expect(filtered.length).toBe(1);
    expect(filtered[0].horizonH).toBe(1);
  });

  it("filters cards by risk level", () => {
    const cards = [
      makeTestCard({ riskLevel: "critical" }),
      makeTestCard({ riskLevel: "warning", situation: "crossing_starboard" }),
    ];
    const filtered = filterRiskCardsByRiskLevel(cards, "critical");
    expect(filtered.length).toBe(1);
    expect(filtered[0].riskLevel).toBe("critical");
  });

  it("sorts cards by CPA ascending", () => {
    const cards = [
      makeTestCard({ cpaNm: 2.5, tcpaMinutes: 10, riskLevel: "warning", situation: "crossing_starboard" }),
      makeTestCard({ cpaNm: 0.3, tcpaMinutes: 20, riskLevel: "critical", situation: "head_on" }),
    ];
    const sorted = sortRiskCardsByCpa(cards);
    expect(sorted[0].cpaNm).toBe(0.3);
    expect(sorted[1].cpaNm).toBe(2.5);
  });

  it("sorts cards by TCPA ascending", () => {
    const cards = [
      makeTestCard({ cpaNm: 1, tcpaMinutes: 25, riskLevel: "warning", situation: "crossing_starboard" }),
      makeTestCard({ cpaNm: 2, tcpaMinutes: 5, riskLevel: "critical", situation: "head_on" }),
    ];
    const sorted = sortRiskCardsByTcpa(cards);
    expect(sorted[0].tcpaMinutes).toBe(5);
    expect(sorted[1].tcpaMinutes).toBe(25);
  });

  it("includes both MMSI and name in each card", () => {
    const input = makeInput();
    const cards = assessCpaRisk(input);
    for (const card of cards) {
      expect(card.mmsi).toMatch(/^\d{9}$/);
      expect(card.name.length).toBeGreaterThan(0);
    }
  });

  it("includes projection method, error band, source and time in each card", () => {
    const nowMs = Date.now();
    const input = makeInput({
      seaTwinVessels: [
        makeSeaTwinVessel("563118400", "GLOBAL EXPRESS", 41.1, 28.95, 18, 270, "bosphorus_approaches", nowMs - 300000),
      ],
      seaTwinAccuracy: makeAccuracy("bosphorus_approaches", 1, "dead_reckoning", 200, 0.28, 0.58),
      horizonH: 1,
      flags: { sea_twin_beta: true },
    });

    const cards = assessCpaRisk(input);
    const projected = cards.filter((c) => c.source === "sea_twin_projected");
    expect(projected.length).toBe(1);
    const card = projected[0];
    expect(card.method).toBe("dead_reckoning");
    expect(card.errorBand).not.toBeNull();
    expect(card.source).toBe("sea_twin_projected");
    expect(new Date(card.timestamp).getTime()).toBeLessThanOrEqual(nowMs + 1000);
  });
});

describe('Additional CPA/TCPA tests', () => {
  it('returns empty array when no live AIS targets', () => {
    const input = makeInput({ liveAisTargets: [], seaTwinVessels: [], flags: { sea_twin_beta: false } });
    const cards = assessCpaRisk(input);
    expect(cards.length).toBe(0);
  });

  it('correctly calculates CPA/TCPA for crossing port (Rule 15)', () => {
    const own: OwnShipKinematicState = {
      position: [28.9, 41.0] as [number, number],
      cogDeg: 0,
      sogKnots: 12,
      loaMeters: 150,
      beamMeters: 24,
      draftMeters: 9.0,
    };
    const cosLat = Math.cos((41.0 * Math.PI) / 180);
    const target = makeAisTarget(
      '240300400',
      'CROSSING PORT',
      [own.position[0] - 0.5 / (60 * cosLat), own.position[1] + 0.5 / 60] as [number, number],
      90,
      16,
      145
    );
    const assessment = evaluateColregsCpaTarget(own, target);
    expect(assessment.situation).toBe('crossing_port');
    expect(assessment.responsibility).toBe('stand_on');
  });

  it('correctly calculates CPA/TCPA for overtaking situation (Rule 13)', () => {
    const own: OwnShipKinematicState = {
      position: [28.9, 41.0] as [number, number],
      cogDeg: 0,
      sogKnots: 15,
      loaMeters: 150,
      beamMeters: 24,
      draftMeters: 9.0,
    };
    const target = makeAisTarget(
      '240400500',
      'SLOW AHEAD',
      [own.position[0], own.position[1] + 0.5 / 60] as [number, number],
      0,
      5,
      140
    );
    const assessment = evaluateColregsCpaTarget(own, target);
    expect(assessment.situation).toBe('overtaking');
    expect(assessment.responsibility).toBe('give_way');
  });

  it('correctly calculates CPA/TCPA for overtaken situation (Rule 13)', () => {
    const own: OwnShipKinematicState = {
      position: [28.9, 41.0] as [number, number],
      cogDeg: 0,
      sogKnots: 5,
      loaMeters: 150,
      beamMeters: 24,
      draftMeters: 9.0,
    };
    const target = makeAisTarget(
      '240500600',
      'FAST FROM ASTERN',
      [own.position[0], own.position[1] - 0.5 / 60] as [number, number],
      0,
      15,
      140
    );
    const assessment = evaluateColregsCpaTarget(own, target);
    expect(assessment.situation).toBe('overtaken');
    expect(assessment.responsibility).toBe('stand_on');
  });
});
