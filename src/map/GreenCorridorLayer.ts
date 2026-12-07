import { ScatterplotLayer } from './mapLayerDescriptor';

export interface GreenPortFacility {
  unlocode: string;
  portNameTr: string;
  coord: [number, number];
  hasOpsShorePower: boolean; // IEC/IEEE 80005-1 Yüksek Gerilim Kıyı Elektriği
  opsCapacityMw: number;
  opsVoltageKv: number;
  hasLngBunkering: boolean;
  hasGreenMethanol: boolean;
  hasGreenAmmoniaOrH2: boolean;
}

export const GLOBAL_GREEN_CORRIDOR_PORTS: readonly GreenPortFacility[] = [
  {
    unlocode: 'NLRTM',
    portNameTr: 'Rotterdam (OPS + Biyo-LNG + Yeşil Metanol)',
    coord: [4.1325, 51.9525],
    hasOpsShorePower: true,
    opsCapacityMw: 35.0,
    opsVoltageKv: 11.0,
    hasLngBunkering: true,
    hasGreenMethanol: true,
    hasGreenAmmoniaOrH2: true,
  },
  {
    unlocode: 'SGSIN',
    portNameTr: 'Singapur Tuas (LNG + Yeşil Metanol İkmal Merkezi)',
    coord: [103.8222, 1.2644],
    hasOpsShorePower: true,
    opsCapacityMw: 24.0,
    opsVoltageKv: 6.6,
    hasLngBunkering: true,
    hasGreenMethanol: true,
    hasGreenAmmoniaOrH2: true,
  },
  {
    unlocode: 'CNSHA',
    portNameTr: 'Şanghay Yangshan (Kıyı Elektriği + LNG)',
    coord: [122.0645, 30.6265],
    hasOpsShorePower: true,
    opsCapacityMw: 40.0,
    opsVoltageKv: 6.6,
    hasLngBunkering: true,
    hasGreenMethanol: true,
    hasGreenAmmoniaOrH2: false,
  },
  {
    unlocode: 'DEHAM',
    portNameTr: 'Hamburg (Kıyı Elektriği + Yeşil Metanol)',
    coord: [9.9325, 53.5395],
    hasOpsShorePower: true,
    opsCapacityMw: 28.0,
    opsVoltageKv: 11.0,
    hasLngBunkering: true,
    hasGreenMethanol: true,
    hasGreenAmmoniaOrH2: false,
  },
  {
    unlocode: 'USLAX',
    portNameTr: 'Los Angeles AMP (Zorunlu Kıyı Elektriği + LNG)',
    coord: [-118.262, 33.7288],
    hasOpsShorePower: true,
    opsCapacityMw: 45.0,
    opsVoltageKv: 6.6,
    hasLngBunkering: true,
    hasGreenMethanol: true,
    hasGreenAmmoniaOrH2: false,
  },
  {
    unlocode: 'KRPUS',
    portNameTr: 'Busan Yeni Limanı (OPS + LNG + Metanol)',
    coord: [128.8295, 35.0785],
    hasOpsShorePower: true,
    opsCapacityMw: 22.0,
    opsVoltageKv: 6.6,
    hasLngBunkering: true,
    hasGreenMethanol: true,
    hasGreenAmmoniaOrH2: false,
  },
  {
    unlocode: 'GRPIR',
    portNameTr: 'Pire (Yolcu/Kruvaziyer Kıyı Elektriği + LNG)',
    coord: [23.6418, 37.9422],
    hasOpsShorePower: true,
    opsCapacityMw: 16.0,
    opsVoltageKv: 11.0,
    hasLngBunkering: true,
    hasGreenMethanol: false,
    hasGreenAmmoniaOrH2: false,
  },
  {
    unlocode: 'TRIST',
    portNameTr: 'İstanbul (Yolcu Terminali Kıyı Elektriği)',
    coord: [28.6925, 40.9785],
    hasOpsShorePower: true,
    opsCapacityMw: 12.0,
    opsVoltageKv: 11.0,
    hasLngBunkering: false,
    hasGreenMethanol: false,
    hasGreenAmmoniaOrH2: false,
  },
];

export interface GreenBerthSavingsResult {
  portHasOps: boolean;
  avoidedDieselFuelKg: number;
  avoidedCo2Tons: number;
  euEtsCarbonSavedEur: number;
  netBerthEnergyDiffEur: number;
}

/**
 * Rıhtımda yardımcı jeneratör yerine Kıyı Elektriği (OPS) kullanıldığında
 * sağlanan CO2 ve AB ETS karbon maliyeti tasarrufunu hesaplar.
 */
export function evaluateGreenBerthSavings(params: {
  destinationUnlocode: string;
  berthHours: number;
  auxPowerKw?: number;
  etsPriceEurPerTonCo2?: number;
}): GreenBerthSavingsResult {
  const facility = GLOBAL_GREEN_CORRIDOR_PORTS.find(
    (f) => f.unlocode === params.destinationUnlocode.toUpperCase()
  );
  if (!facility || !facility.hasOpsShorePower) {
    return {
      portHasOps: false,
      avoidedDieselFuelKg: 0,
      avoidedCo2Tons: 0,
      euEtsCarbonSavedEur: 0,
      netBerthEnergyDiffEur: 0,
    };
  }

  const auxKw = Math.max(80, params.auxPowerKw ?? 420);
  const hours = Math.max(0.5, params.berthHours);
  const kwh = auxKw * hours;
  const avoidedDieselFuelKg = Number((kwh * 0.215).toFixed(1));
  const avoidedCo2Tons = Number(((avoidedDieselFuelKg * 3.206) / 1000).toFixed(3));
  const etsRate = params.etsPriceEurPerTonCo2 ?? 86;
  const euEtsCarbonSavedEur = Number((avoidedCo2Tons * etsRate).toFixed(2));
  const dieselCostEur = (avoidedDieselFuelKg / 1000) * 840;
  const gridOpsCostEur = kwh * 0.16;
  const netBerthEnergyDiffEur = Number(
    (dieselCostEur + euEtsCarbonSavedEur - gridOpsCostEur).toFixed(2)
  );

  return {
    portHasOps: true,
    avoidedDieselFuelKg,
    avoidedCo2Tons,
    euEtsCarbonSavedEur,
    netBerthEnergyDiffEur,
  };
}

/**
 * Kıyı Elektriği (OPS), LNG ve Yeşil Metanol ikmal noktalarını 2 hafif katmanla çizer.
 */
export function buildGreenCorridorLayers(
  facilities: readonly GreenPortFacility[] = GLOBAL_GREEN_CORRIDOR_PORTS,
  nightMode = false
): any[] {
  return [
    new ScatterplotLayer({
      id: 'green-corridor-outer-halo',
      data: facilities,
      getPosition: (d: GreenPortFacility) => d.coord,
      getFillColor: (d: GreenPortFacility) =>
        d.hasGreenMethanol
          ? [46, 168, 128, 55]
          : nightMode
            ? [200, 125, 75, 48]
            : [12, 83, 155, 55],
      stroked: true,
      getLineColor: (d: GreenPortFacility) =>
        d.hasGreenMethanol ? [94, 224, 178, 210] : [229, 206, 159, 195],
      lineWidthMinPixels: 1.5,
      getRadius: 15,
      radiusUnits: 'pixels',
    }),
    new ScatterplotLayer({
      id: 'green-corridor-ops-bunkering-nodes',
      data: facilities,
      pickable: true,
      getPosition: (d: GreenPortFacility) => d.coord,
      getFillColor: (d: GreenPortFacility) =>
        d.hasGreenMethanol ? [64, 204, 156, 240] : [229, 206, 159, 235],
      getRadius: 5.5,
      radiusUnits: 'pixels',
    }),
  ];
}
