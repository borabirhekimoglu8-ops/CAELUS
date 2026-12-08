import {
  computePassengerQueue,
  type PassengerQueueInput,
  type PassengerQueueResult,
} from './queueing';
import { pickLocaleText } from '../../i18n/activeLocale';

/**
 * Liman dönüş (turnaround) süresi motoru — saf, deterministik.
 *
 * Kritik yol = Yanaşma + MAX(yolcu yolu, araç yolu, ikmal/atık yolu) + Güvenlik kontrolü + Kalkış hazırlığı
 *   Yolcu yolu = İndirme + Bindirme + Kuyruk gecikmesi
 *   Araç yolu  = Araç sayısı × araç başına dk (boşaltma + yükleme)
 * Dönüş süresi = MAX(kritik yol, asgari güvenli süre)
 */

export interface TurnaroundAssumptions {
  berthingMin: number;
  disembarkMin: number;
  boardingMin: number;
  /** Araç başına boşaltma+yükleme süresi (dk). */
  vehicleMinPerCar: number;
  supplyWasteMin: number;
  securityCheckMin: number;
  departurePrepMin: number;
  /** Asgari güvenli dönüş süresi (dk) — işletmenin kendi emniyet kuralı. */
  minSafeMin: number;
}

export const DEFAULT_TURNAROUND_ASSUMPTIONS: TurnaroundAssumptions = {
  berthingMin: 4,
  disembarkMin: 12,
  boardingMin: 12,
  vehicleMinPerCar: 0.4,
  supplyWasteMin: 8,
  securityCheckMin: 3,
  departurePrepMin: 3,
  minSafeMin: 20,
};

export interface TurnaroundInput {
  assumptions: TurnaroundAssumptions;
  carCount: number;
  queue: PassengerQueueInput;
  /** Tarifede planlanan dönüş süresi (slot) — kaçırılan slot uyarısı için. */
  plannedSlotMin: number;
}

export interface TurnaroundComponent {
  id: 'berthing' | 'disembark' | 'boarding' | 'queue' | 'vehicle' | 'supply' | 'security' | 'departure';
  labelTr: string;
  minutes: number;
  /** Kritik yolda mı? */
  onCriticalPath: boolean;
}

export interface TurnaroundResult {
  queue: PassengerQueueResult;
  components: TurnaroundComponent[];
  passengerPathMin: number;
  vehiclePathMin: number;
  supplyPathMin: number;
  /** Yolcu / araç / ikmal yollarından en uzunu. */
  parallelBlockMin: number;
  parallelWinnerTr: string;
  criticalPathMin: number;
  minSafeMin: number;
  /** Nihai dönüş süresi = MAX(kritik yol, asgari güvenli). */
  turnaroundMin: number;
  plannedSlotMin: number;
  slotOverrunMin: number;
  missedSlot: boolean;
}

export function computeTurnaround(input: TurnaroundInput): TurnaroundResult {
  const a = input.assumptions;
  const queue = computePassengerQueue({ ...input.queue, windowMin: a.disembarkMin });
  const queueDelay = queue.queueDelayMin;

  const passengerPathMin = a.disembarkMin + a.boardingMin + queueDelay;
  const vehiclePathMin = Math.max(0, input.carCount) * a.vehicleMinPerCar;
  const supplyPathMin = a.supplyWasteMin;

  const parallelBlockMin = Math.max(passengerPathMin, vehiclePathMin, supplyPathMin);
  const parallelWinnerTr =
    parallelBlockMin === passengerPathMin
      ? pickLocaleText({ tr: 'yolcu yolu', en: 'passenger path' })
      : parallelBlockMin === vehiclePathMin
        ? pickLocaleText({ tr: 'araç yolu', en: 'vehicle path' })
        : pickLocaleText({ tr: 'ikmal / atık yolu', en: 'supply / waste path' });
  const criticalPathMin = a.berthingMin + parallelBlockMin + a.securityCheckMin + a.departurePrepMin;
  const turnaroundMin = Math.max(criticalPathMin, a.minSafeMin);

  const paxWins = parallelBlockMin === passengerPathMin;
  const vehWins = !paxWins && parallelBlockMin === vehiclePathMin;
  const supWins = !paxWins && !vehWins;

  const components: TurnaroundComponent[] = [
    {
      id: 'berthing',
      labelTr: pickLocaleText({ tr: 'Yanaşma', en: 'Berthing & mooring' }),
      minutes: a.berthingMin,
      onCriticalPath: true,
    },
    {
      id: 'disembark',
      labelTr: pickLocaleText({ tr: 'Yolcu indirme', en: 'Passenger disembarkation' }),
      minutes: a.disembarkMin,
      onCriticalPath: paxWins,
    },
    {
      id: 'boarding',
      labelTr: pickLocaleText({ tr: 'Yolcu bindirme', en: 'Passenger embarkation' }),
      minutes: a.boardingMin,
      onCriticalPath: paxWins,
    },
    {
      id: 'queue',
      labelTr: pickLocaleText({ tr: 'Pasaport / vize kuyruğu', en: 'Passport / visa queue' }),
      minutes: queueDelay,
      onCriticalPath: paxWins,
    },
    {
      id: 'vehicle',
      labelTr: pickLocaleText({ tr: 'Araç boşaltma-yükleme', en: 'Vehicle discharge & loading' }),
      minutes: vehiclePathMin,
      onCriticalPath: vehWins,
    },
    {
      id: 'supply',
      labelTr: pickLocaleText({ tr: 'İkmal ve atık', en: 'Stores & waste reception' }),
      minutes: supplyPathMin,
      onCriticalPath: supWins,
    },
    {
      id: 'security',
      labelTr: pickLocaleText({ tr: 'Güvenlik kontrolü', en: 'Security & ISPS check' }),
      minutes: a.securityCheckMin,
      onCriticalPath: true,
    },
    {
      id: 'departure',
      labelTr: pickLocaleText({ tr: 'Kalkış hazırlığı', en: 'Departure readiness' }),
      minutes: a.departurePrepMin,
      onCriticalPath: true,
    },
  ];

  const slotOverrunMin = Math.max(0, turnaroundMin - input.plannedSlotMin);
  return {
    queue,
    components,
    passengerPathMin,
    vehiclePathMin,
    supplyPathMin,
    parallelBlockMin,
    parallelWinnerTr,
    criticalPathMin,
    minSafeMin: a.minSafeMin,
    turnaroundMin,
    plannedSlotMin: input.plannedSlotMin,
    slotOverrunMin,
    missedSlot: slotOverrunMin > 1e-9,
  };
}

/** Varsayılan kuyruk girdileri (ekran ve kurul paketi ortak kullanır). */
export const DEFAULT_QUEUE_ASSUMPTIONS = {
  passportServiceSec: 25,
  schengenExtraSec: 15,
  visaSharePct: 10,
  visaServiceSec: 120,
  passportDesks: 4,
  visaDesks: 2,
  targetWaitMin: 15,
  maxExceedProb: 0.2,
} as const;

export function defaultQueueInput(args: {
  paxCapacity: number;
  loadFactorPct: number;
  schengenGate: boolean;
  windowMin?: number;
}): PassengerQueueInput {
  const window = args.windowMin ?? DEFAULT_TURNAROUND_ASSUMPTIONS.disembarkMin;
  return {
    paxDisembarking: Math.round((args.paxCapacity * args.loadFactorPct) / 100),
    windowMin: window,
    schengenGate: args.schengenGate,
    ...DEFAULT_QUEUE_ASSUMPTIONS,
  };
}
