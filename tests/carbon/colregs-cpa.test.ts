import { describe, it, expect } from 'vitest';
import {
  buildColregsCpaLayers,
  evaluateColregsCpaTarget,
  type AisTargetVessel,
  type OwnShipKinematicState,
} from '../../src/map/ColregsCpaLayer';
import {
  buildVisibilityRadarLayers,
  computeEblVrmFromMapCoordinate,
  evaluateVisibilityAndRadar,
} from '../../src/map/VisibilityRadarLayer';
import {
  buildEcoAcousticZoneLayers,
  evaluateEcoAcousticImpact,
} from '../../src/map/EcoAcousticZoneLayer';
import {
  buildTerminalFlow3DLayers,
  evaluateTerminalBoardingFlow3D,
} from '../../src/map/TerminalFlow3D';
import { resolveGlobalPortStrict } from '../../src/map/SeaRouteAdapter';

describe('CARBON GATE 3 — COLREGs CPA/TCPA, X/S-Band Radar (EBL/VRM), IMO PSSA Akustik & 3B Terminal Akışı', () => {
  const own: OwnShipKinematicState = {
    position: [23.6, 37.85],
    cogDeg: 0,
    sogKnots: 16,
    loaMeters: 150,
    beamMeters: 24,
    draftMeters: 9.0,
  };

  it('1. COLREGs Kural 14/15/17 CPA/TCPA ve Give-Way / Stand-On kararlarını doğru hesaplar', () => {
    const cosLat = Math.cos((37.85 * Math.PI) / 180);
    const twoNmLon = 2.0 / (60 * cosLat);
    const twoNmLat = 2.0 / 60;

    const stbdTarget: AisTargetVessel = {
      mmsi: '240100200',
      name: 'SARONIC CARRIER',
      position: [own.position[0] + twoNmLon, own.position[1] + twoNmLat],
      cogDeg: 270,
      sogKnots: 16,
      loaMeters: 145,
      vesselTypeTr: 'Konteyner Gemisi',
    };

    const stbd = evaluateColregsCpaTarget(own, stbdTarget);
    expect(stbd.cpaNm).toBeLessThan(0.1);
    expect(stbd.tcpaMinutes).toBeCloseTo(7.5, 1);
    expect(stbd.riskLevel).toBe('critical');
    expect(stbd.responsibility).toBe('give_way');

    const layers = buildColregsCpaLayers([stbd], false);
    expect(layers.length).toBeLessThanOrEqual(3);
  });

  it('2. Sis Görüş Mesafesi (Kural 19), X-Band/S-Band yağış zayıflaması ve EBL/VRM ölçümü çalışır', () => {
    const xBandHeavyRain = evaluateVisibilityAndRadar({
      ownShipCoord: own.position,
      ownShipHeadingDeg: 0,
      meteorologicalVisibilityNm: 0.6, // Yoğun sis -> Kural 19 aktif
      precipitationMmPerHour: 22,
      radarBand: 'X_BAND_3CM',
      eblVrm: { eblBearingDeg: 45, vrmRangeNm: 2.5 },
      targetCoords: [[23.62, 37.88]],
    });

    const sBandHeavyRain = evaluateVisibilityAndRadar({
      ownShipCoord: own.position,
      ownShipHeadingDeg: 0,
      meteorologicalVisibilityNm: 0.6,
      precipitationMmPerHour: 22,
      radarBand: 'S_BAND_10CM',
      eblVrm: { eblBearingDeg: 45, vrmRangeNm: 2.5 },
    });

    expect(xBandHeavyRain.restrictedVisibilityRule19Active).toBe(true);
    expect(xBandHeavyRain.rainClutterAttenuationDb).toBeGreaterThan(
      sBandHeavyRain.rainClutterAttenuationDb
    );
    expect(xBandHeavyRain.recommendedBand).toBe('S_BAND_10CM');

    const dragged = computeEblVrmFromMapCoordinate([23.6, 37.85], [23.6, 37.95]);
    expect(dragged.eblBearingDeg).toBeCloseTo(0, 0);
    expect(dragged.vrmRangeNm).toBeCloseTo(6.0, 0);
    expect(buildVisibilityRadarLayers(
      {
        ownShipCoord: own.position,
        ownShipHeadingDeg: 0,
        meteorologicalVisibilityNm: 0.6,
        radarBand: 'X_BAND_3CM',
        eblVrm: dragged,
      },
      xBandHeavyRain
    )).toHaveLength(3);
  });

  it('3. IMO PSSA / Deniz Memelisi su altı akustik gürültü katmanı ve 3B terminal akışı çalışır', () => {
    // Bonifacio Boğazı PSSA içinde 21 knot seyir -> kavitasyon ve yavaşlama uyarısı
    const eco = evaluateEcoAcousticImpact({
      shipCoord: [9.2, 41.3],
      shipSpeedKnots: 21,
      loaMeters: 165,
    });
    expect(eco.cavitationInceptionExceeded).toBe(true);
    expect(eco.speedReductionRequired).toBe(true);
    expect(eco.recommendedEcoSpeedKnots).toBe(10.0);
    expect(buildEcoAcousticZoneLayers(eco)).toHaveLength(2);

    const piraeus = resolveGlobalPortStrict('GRPIR');
    const flow = evaluateTerminalBoardingFlow3D({
      port: piraeus,
      queuedCars: 140,
      queuedPassengers: 620,
      marshallingLaneCount: 4,
      passportBoothCount: 3, // Az gişe -> pasaport darboğazı
      avgPassportCheckSecondsPerPax: 28,
      rampVehiclesPerHourCapacity: 260,
    });
    expect(flow.bottleneckStage).toBe('passport_booths');
    expect(buildTerminalFlow3DLayers(flow, 42)).toHaveLength(2);
  });
});
