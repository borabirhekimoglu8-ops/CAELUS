import { describe, it, expect } from 'vitest';
import {
  buildColregsCpaLayers,
  evaluateColregsCpaTarget,
  synthesizeCorridorAisTraffic,
  type AisTargetVessel,
  type OwnShipKinematicState,
} from '../../src/map/ColregsCpaLayer';
import { getPortByUnlocode } from '../../src/data/portsRegistry';
import { computeMaritimeSeaRoute } from '../../src/routing/maritimeSeaRouter';

describe('CARBON DALGA 2 — COLREGs 3B CPA/TCPA Çarpışma Konileri ve Manevra Kararları', () => {
  const ownShip: OwnShipKinematicState = {
    position: [28.95, 41.0],
    cogDeg: 0, // Tam kuzeye 15 knot
    sogKnots: 15,
    loaMeters: 140,
    beamMeters: 22,
    draftMeters: 8.5,
  };

  it('1. Kural 14 Pruva Pruvaya (Head-On) karşılaşmada kritik CPA yakalar ve sancağa dönüş (Give-Way) verir', () => {
    const headOnTarget: AisTargetVessel = {
      mmsi: '271000111',
      name: 'BOSPORUS STAR',
      position: [28.95, 41.06], // 3.6 NM tam pruvada
      cogDeg: 180, // Tam güneye 15 knot (bağıl hız 30 knot -> TCPA = 7.2 dk, CPA = 0 NM)
      sogKnots: 15,
      loaMeters: 160,
      vesselTypeTr: 'Konteyner Gemisi',
    };

    const res = evaluateColregsCpaTarget(ownShip, headOnTarget);
    expect(res.cpaNm).toBeLessThan(0.05);
    expect(res.tcpaMinutes).toBeCloseTo(7.2, 1);
    expect(res.riskLevel).toBe('critical');
    expect(res.situation).toBe('head_on');
    expect(res.responsibility).toBe('give_way');
    expect(res.recommendedTurnHeadingDeg).toBeGreaterThan(ownShip.cogDeg);
  });

  it('2. Kural 15 Sancaktan Aykırı Kesişmede Give-Way, İskeleden Aykırı Kesişmede Stand-On üretir', () => {
    // 2 NM doğuda (sancak 90°), batıya (270°) 15 knot hızla kesişen hedef; biz de 2 NM güneydeyiz -> aynı anda kesişim!
    const cosLat = Math.cos((41.0 * Math.PI) / 180);
    const twoNmLon = 2.0 / (60 * cosLat);
    const twoNmLat = 2.0 / 60;

    const starboardCrosser: AisTargetVessel = {
      mmsi: '240999111',
      name: 'AEGEAN TRADER',
      position: [ownShip.position[0] + twoNmLon, ownShip.position[1] + twoNmLat],
      cogDeg: 270,
      sogKnots: 15,
      loaMeters: 130,
      vesselTypeTr: 'Kuru Yük Gemisi',
    };

    const stbdRes = evaluateColregsCpaTarget(ownShip, starboardCrosser);
    expect(stbdRes.cpaNm).toBeLessThan(0.1);
    expect(stbdRes.tcpaMinutes).toBeCloseTo(8.0, 1);
    expect(stbdRes.situation).toBe('crossing_starboard');
    expect(stbdRes.responsibility).toBe('give_way');

    const portCrosser: AisTargetVessel = {
      mmsi: '240999222',
      name: 'IONIAN SPIRIT',
      position: [ownShip.position[0] - twoNmLon, ownShip.position[1] + twoNmLat],
      cogDeg: 90,
      sogKnots: 15,
      loaMeters: 130,
      vesselTypeTr: 'Ro-Ro Gemisi',
    };

    const portRes = evaluateColregsCpaTarget(ownShip, portCrosser);
    expect(portRes.cpaNm).toBeLessThan(0.1);
    expect(portRes.situation).toBe('crossing_port');
    expect(portRes.responsibility).toBe('stand_on');
  });

  it('3. Kural 13 Yetişme durumunda arkadan hızlı yaklaşan gemiye Give-Way sorumluluğu atar ve 3 toplu katman üretir', () => {
    const slowAheadShip: AisTargetVessel = {
      mmsi: '271000888',
      name: 'COASTAL BARGE',
      position: [28.95, 41.025], // 1.5 NM önümüzde aynı rotada 6 knot ile gidiyor
      cogDeg: 0,
      sogKnots: 6,
      loaMeters: 90,
      vesselTypeTr: 'Koster',
    };

    const res = evaluateColregsCpaTarget(ownShip, slowAheadShip);
    expect(res.situation).toBe('overtaking');
    expect(res.responsibility).toBe('give_way');

    const route = computeMaritimeSeaRoute(
      getPortByUnlocode('NLRTM')!,
      getPortByUnlocode('SGSIN')!,
      20
    );
    const { ownShip: synOwn, targets } = synthesizeCorridorAisTraffic(route, 0.35);
    const batch = targets.map((t) => evaluateColregsCpaTarget(synOwn, t));
    const layers = buildColregsCpaLayers(batch, true);

    expect(layers.length).toBeLessThanOrEqual(3);
    expect(layers.some((l) => l.id === 'colregs-ais-targets')).toBe(true);
  });
});
