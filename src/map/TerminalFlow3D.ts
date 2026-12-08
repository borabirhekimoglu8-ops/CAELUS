import { PolygonLayer, TripsLayer } from './mapLayerDescriptor';
import type { GlobalPort } from '../contracts';
import { pickLocaleText } from '../i18n/activeLocale';

export interface TerminalFlowInput {
  port: GlobalPort;
  queuedCars: number;
  queuedPassengers: number;
  marshallingLaneCount: number;
  passportBoothCount: number;
  avgPassportCheckSecondsPerPax: number;
  rampVehiclesPerHourCapacity: number;
}

export interface TerminalFlowBottleneckResult {
  carBoardingMinutes: number;
  passengerPassportMinutes: number;
  totalTurnaroundMinutes: number;
  bottleneckStage: 'passport_booths' | 'vessel_ramp' | 'marshalling_lanes' | 'balanced';
  laneStreams: Array<{
    laneId: string;
    kind: 'vehicle_lane' | 'pax_walkway';
    waypoints: [number, number][];
    timestamps: number[];
  }>;
  boothPolygons: Array<{ id: string; polygon: [number, number][]; utilizationPct: number }>;
  advisoryTr: string;
}

function offsetMeters(center: [number, number], eastM: number, northM: number): [number, number] {
  const cosLat = Math.max(0.15, Math.cos((center[1] * Math.PI) / 180));
  return [
    Number((center[0] + eastM / (111320 * cosLat)).toFixed(6)),
    Number((center[1] + northM / 110540).toFixed(6)),
  ];
}

/**
 * Modül 15 — Liman İçi 3B Araç Şeritleri, Pasaport Gişeleri ve Gemi Rampası Biniş Akış İkizi:
 * Kuyruk teorisiyle darboğaz aşamasını hesaplar ve rıhtım-gemi arası canlı 3B akış çizgilerini üretir.
 */
export function evaluateTerminalBoardingFlow3D(
  input: TerminalFlowInput
): TerminalFlowBottleneckResult {
  const lanes = Math.max(1, input.marshallingLaneCount);
  const booths = Math.max(1, input.passportBoothCount);
  const rampCapPerHr = Math.max(20, input.rampVehiclesPerHourCapacity);

  const laneDischargeCarsPerHr = lanes * 55;
  const effectiveCarRatePerHr = Math.min(rampCapPerHr, laneDischargeCarsPerHr);
  const carBoardingMinutes = Number(
    ((Math.max(0, input.queuedCars) / effectiveCarRatePerHr) * 60).toFixed(1)
  );

  const paxRatePerHr = (booths * 3600) / Math.max(8, input.avgPassportCheckSecondsPerPax);
  const passengerPassportMinutes = Number(
    ((Math.max(0, input.queuedPassengers) / paxRatePerHr) * 60).toFixed(1)
  );

  const totalTurnaroundMinutes = Number(
    Math.max(15, carBoardingMinutes, passengerPassportMinutes).toFixed(1)
  );

  let bottleneckStage: TerminalFlowBottleneckResult['bottleneckStage'] = 'balanced';
  if (passengerPassportMinutes > carBoardingMinutes + 6) {
    bottleneckStage = 'passport_booths';
  } else if (carBoardingMinutes > passengerPassportMinutes + 6) {
    bottleneckStage = rampCapPerHr <= laneDischargeCarsPerHr ? 'vessel_ramp' : 'marshalling_lanes';
  }

  const berthOrigin: [number, number] = [input.port.lon, input.port.lat];
  const laneStreams: TerminalFlowBottleneckResult['laneStreams'] = [];

  for (let i = 0; i < Math.min(4, lanes); i++) {
    const lateralOffsetM = (i - (Math.min(4, lanes) - 1) * 0.5) * 9;
    const gateStart = offsetMeters(berthOrigin, -165, lateralOffsetM - 45);
    const boothMid = offsetMeters(berthOrigin, -85, lateralOffsetM * 0.6 - 18);
    const rampThreshold = offsetMeters(berthOrigin, -12, lateralOffsetM * 0.2);
    laneStreams.push({
      laneId: `veh-lane-${i + 1}`,
      kind: 'vehicle_lane',
      waypoints: [gateStart, boothMid, rampThreshold, berthOrigin],
      timestamps: [0, 35, 70, 100],
    });
  }

  // Yolcu pasaport koridoru
  laneStreams.push({
    laneId: 'pax-schengen-corridor',
    kind: 'pax_walkway',
    waypoints: [
      offsetMeters(berthOrigin, -140, 42),
      offsetMeters(berthOrigin, -70, 28),
      offsetMeters(berthOrigin, -18, 12),
      berthOrigin,
    ],
    timestamps: [0, 40, 75, 100],
  });

  const boothUtilization = Math.min(99, Math.round((passengerPassportMinutes / 45) * 100));
  const boothCenter = offsetMeters(berthOrigin, -78, 26);
  const boothPolygons = [
    {
      id: `passport-terminal-${input.port.unlocode}`,
      utilizationPct: boothUtilization,
      polygon: [
        offsetMeters(boothCenter, -16, -10),
        offsetMeters(boothCenter, 16, -10),
        offsetMeters(boothCenter, 16, 10),
        offsetMeters(boothCenter, -16, 10),
        offsetMeters(boothCenter, -16, -10),
      ],
    },
  ];

  const advisoryTr =
    bottleneckStage === 'passport_booths'
      ? pickLocaleText({
          tr: `Darboğaz: Pasaport Gişeleri (${passengerPassportMinutes} dk) — Ek biyometrik gişe açılması önerilir.`,
          en: `Bottleneck: Passport Control Booths (${passengerPassportMinutes} min) — Opening additional biometric lanes is advised.`,
        })
      : bottleneckStage === 'vessel_ramp'
        ? pickLocaleText({
            tr: `Darboğaz: Gemi Rampa Geçişi (${carBoardingMinutes} dk) — Ağır vasıta ve binek şeritlerini ayırın.`,
            en: `Bottleneck: Vessel Ramp Transit (${carBoardingMinutes} min) — Separate heavy commercial and passenger car lanes.`,
          })
        : pickLocaleText({
            tr: `Terminal akışı dengeli: Tahmini toplam liman dönüş süresi ${totalTurnaroundMinutes} dk.`,
            en: `Balanced terminal flow: Estimated total port turnaround ${totalTurnaroundMinutes} min.`,
          });

  return {
    carBoardingMinutes,
    passengerPassportMinutes,
    totalTurnaroundMinutes,
    bottleneckStage,
    laneStreams,
    boothPolygons,
    advisoryTr,
  };
}

/**
 * Rıhtım araç/yolcu biniş akış çizgilerini ve 3B pasaport gişe bloğunu 2 toplu katmanla çizer.
 */
export function buildTerminalFlow3DLayers(
  flow: TerminalFlowBottleneckResult,
  animTimeMod100: number,
  nightMode = false
): any[] {
  return [
    new PolygonLayer({
      id: 'terminal-3d-passport-booths',
      data: flow.boothPolygons,
      extruded: true,
      getPolygon: (d: any) => d.polygon,
      getElevation: 14,
      getFillColor: (d: any) =>
        d.utilizationPct > 80 ? [185, 51, 28, 185] : [12, 83, 155, 165],
      getLineColor: [229, 206, 159, 230],
      lineWidthMinPixels: 1.5,
    }),
    new TripsLayer({
      id: 'terminal-3d-boarding-flow-streams',
      data: flow.laneStreams,
      getPath: (d: any) => d.waypoints,
      getTimestamps: (d: any) => d.timestamps,
      getColor: (d: any) =>
        d.kind === 'pax_walkway'
          ? [229, 206, 159]
          : nightMode
            ? [224, 118, 62]
            : [64, 198, 255],
      widthMinPixels: 3.5,
      trailLength: 32,
      currentTime: animTimeMod100 % 100,
    }),
  ];
}
