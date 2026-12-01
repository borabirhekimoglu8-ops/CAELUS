/**
 * Çakışmasız gün içi sefer tarifesi — saf, deterministik.
 *
 * Model: İki limanlı (A ↔ B) gidiş-dönüş hattı, her limanda TEK rıhtım.
 *   Bir çağrı (liman uğrağı) rıhtımı [varış, varış + kalış) aralığında işgal eder;
 *   kalış = MAX(dönüş süresi, rıhtım slot süresi).
 *   İlk kalkıştan önce gemi A rıhtımında [kalkış − kalış, kalkış) aralığında bekler.
 *   İki çağrı, aralarındaki boşluk güvenlik aralığından küçükse ÇAKIŞIR.
 * Çözücü: gemileri sırayla yerleştirir; çakışan geminin ilk kalkışını 1 dk adımlarla
 *   (en fazla bir tam çevrim) öteleyerek çakışmasız ilk uygun kalkışı bulur.
 */

export type PortSide = 'A' | 'B';

export interface ScheduleInput {
  ships: number;
  oneWayMin: number;
  turnaroundMin: number;
  /** İlk geminin ilk kalkışı (gün başından dk). */
  firstDepartureMin: number;
  serviceWindowStartMin: number;
  serviceWindowEndMin: number;
  /** Her limanda rıhtım/mendirek slot süresi (dk). */
  berthSlotMin: number;
  /** İki rıhtım işgali arasındaki asgari güvenlik aralığı (dk). */
  safetyGapMin: number;
  /** İsteğe bağlı: gemiler arası hedef aralık (dk). Yoksa çevrim / gemi sayısı. */
  targetHeadwayMin?: number | null;
}

export interface BerthOccupancy {
  port: PortSide;
  ship: number;
  startMin: number;
  endMin: number;
  /** 'dep0' = ilk kalkış öncesi bekleme, 'call' = varış uğrağı. */
  kind: 'initial' | 'call';
}

export interface ScheduleTrip {
  /** 1'den başlayan, kalkışa göre sıralı sefer numarası. */
  tripNo: number;
  ship: number;
  from: PortSide;
  to: PortSide;
  departureMin: number;
  arrivalMin: number;
  berthStartMin: number;
  berthEndMin: number;
}

export interface ConflictPair {
  port: PortSide;
  a: BerthOccupancy;
  b: BerthOccupancy;
  /** Aralıklar arası boşluk (negatif = üst üste biniyor). */
  gapMin: number;
}

export interface PortProof {
  port: PortSide;
  occupancyCount: number;
  /** Kontrol edilen çift sayısı: n·(n−1)/2 */
  pairsChecked: number;
  conflicts: number;
  /** Sıralı komşu aralıklar arasındaki en küçük boşluk (dk); tek işgal varsa null. */
  minGapMin: number | null;
}

export interface ScheduleResult {
  input: ScheduleInput;
  dwellMin: number;
  cycleMin: number;
  headwayMin: number;
  /** Her geminin planlanan (kaydırmasız) ve yerleştirilen ilk kalkışı. */
  ships: { ship: number; nominalDepartureMin: number; departureMin: number; shiftMin: number }[];
  rawConflicts: number;
  trips: ScheduleTrip[];
  occupancies: BerthOccupancy[];
  conflicts: ConflictPair[];
  proof: PortProof[];
  totalPairsChecked: number;
  totalShiftMin: number;
  /** Çakışma kalmadıysa true. */
  conflictFree: boolean;
  /** Bazı gemiler için çakışmasız yer bulunamadı. */
  infeasibleShips: number[];
}

function occupanciesForShip(ship: number, firstDep: number, input: ScheduleInput, dwell: number): {
  trips: Omit<ScheduleTrip, 'tripNo'>[];
  occ: BerthOccupancy[];
} {
  const trips: Omit<ScheduleTrip, 'tripNo'>[] = [];
  const occ: BerthOccupancy[] = [];
  occ.push({ port: 'A', ship, startMin: firstDep - dwell, endMin: firstDep, kind: 'initial' });
  const legCycle = input.oneWayMin + dwell;
  let from: PortSide = 'A';
  for (let k = 0; ; k++) {
    const dep = firstDep + k * legCycle;
    if (dep > input.serviceWindowEndMin) break;
    if (k > 4000) break; // güvenlik sınırı
    const to: PortSide = from === 'A' ? 'B' : 'A';
    const arr = dep + input.oneWayMin;
    trips.push({
      ship,
      from,
      to,
      departureMin: dep,
      arrivalMin: arr,
      berthStartMin: arr,
      berthEndMin: arr + dwell,
    });
    occ.push({ port: to, ship, startMin: arr, endMin: arr + dwell, kind: 'call' });
    from = to;
  }
  return { trips, occ };
}

export function occupanciesConflict(a: BerthOccupancy, b: BerthOccupancy, gap: number): boolean {
  if (a.port !== b.port) return false;
  return a.startMin < b.endMin + gap && b.startMin < a.endMin + gap;
}

export function gapBetween(a: BerthOccupancy, b: BerthOccupancy): number {
  return Math.max(a.startMin - b.endMin, b.startMin - a.endMin);
}

function findConflicts(occ: readonly BerthOccupancy[], gap: number): ConflictPair[] {
  const out: ConflictPair[] = [];
  for (let i = 0; i < occ.length; i++) {
    for (let j = i + 1; j < occ.length; j++) {
      if (occ[i].ship === occ[j].ship && occ[i].kind === 'initial' && occ[j].kind === 'initial') continue;
      if (occupanciesConflict(occ[i], occ[j], gap)) {
        out.push({ port: occ[i].port, a: occ[i], b: occ[j], gapMin: gapBetween(occ[i], occ[j]) });
      }
    }
  }
  return out;
}

function conflictsAgainst(
  candidate: readonly BerthOccupancy[],
  placed: readonly BerthOccupancy[],
  gap: number
): number {
  let n = 0;
  for (const c of candidate) {
    for (const p of placed) {
      if (occupanciesConflict(c, p, gap)) n++;
    }
  }
  return n;
}

export function buildProof(occ: readonly BerthOccupancy[], gap: number): PortProof[] {
  return (['A', 'B'] as const).map((port) => {
    const list = occ
      .filter((o) => o.port === port)
      .slice()
      .sort((x, y) => x.startMin - y.startMin || x.ship - y.ship);
    const n = list.length;
    let minGap: number | null = null;
    for (let i = 1; i < n; i++) {
      const g = list[i].startMin - list[i - 1].endMin;
      minGap = minGap === null ? g : Math.min(minGap, g);
    }
    return {
      port,
      occupancyCount: n,
      pairsChecked: (n * (n - 1)) / 2,
      conflicts: findConflicts(list, gap).length,
      minGapMin: minGap,
    };
  });
}

export function buildConflictFreeSchedule(raw: ScheduleInput): ScheduleResult {
  const input: ScheduleInput = {
    ...raw,
    ships: Math.max(1, Math.floor(raw.ships)),
    oneWayMin: Math.max(1, raw.oneWayMin),
    turnaroundMin: Math.max(0, raw.turnaroundMin),
    berthSlotMin: Math.max(0, raw.berthSlotMin),
    safetyGapMin: Math.max(0, raw.safetyGapMin),
  };
  const dwell = Math.max(input.turnaroundMin, input.berthSlotMin);
  const cycle = 2 * (input.oneWayMin + dwell);
  const headway =
    input.targetHeadwayMin && input.targetHeadwayMin > 0
      ? input.targetHeadwayMin
      : Math.round(cycle / input.ships);

  // 1) Ham tarife (kaydırmasız)
  const nominal: number[] = [];
  const rawOcc: BerthOccupancy[] = [];
  for (let s = 0; s < input.ships; s++) {
    const d = input.firstDepartureMin + s * headway;
    nominal.push(d);
    rawOcc.push(...occupanciesForShip(s, d, input, dwell).occ);
  }
  const rawConflicts = findConflicts(rawOcc, input.safetyGapMin).length;

  // 2) Sırayla yerleştirme + kaydırma
  const placedOcc: BerthOccupancy[] = [];
  const shipRows: ScheduleResult['ships'] = [];
  const allTrips: Omit<ScheduleTrip, 'tripNo'>[] = [];
  const infeasible: number[] = [];
  for (let s = 0; s < input.ships; s++) {
    let chosen = -1;
    for (let shift = 0; shift <= cycle; shift++) {
      const cand = occupanciesForShip(s, nominal[s] + shift, input, dwell);
      if (conflictsAgainst(cand.occ, placedOcc, input.safetyGapMin) === 0) {
        chosen = shift;
        break;
      }
    }
    if (chosen < 0) {
      infeasible.push(s);
      chosen = 0;
    }
    const final = occupanciesForShip(s, nominal[s] + chosen, input, dwell);
    placedOcc.push(...final.occ);
    allTrips.push(...final.trips);
    shipRows.push({
      ship: s,
      nominalDepartureMin: nominal[s],
      departureMin: nominal[s] + chosen,
      shiftMin: chosen,
    });
  }

  const trips: ScheduleTrip[] = allTrips
    .slice()
    .sort((x, y) => x.departureMin - y.departureMin || x.ship - y.ship)
    .map((t, i) => ({ ...t, tripNo: i + 1 }));

  const conflicts = findConflicts(placedOcc, input.safetyGapMin);
  const proof = buildProof(placedOcc, input.safetyGapMin);
  return {
    input,
    dwellMin: dwell,
    cycleMin: cycle,
    headwayMin: headway,
    ships: shipRows,
    rawConflicts,
    trips,
    occupancies: placedOcc,
    conflicts,
    proof,
    totalPairsChecked: proof.reduce((a, p) => a + p.pairsChecked, 0),
    totalShiftMin: shipRows.reduce((a, r) => a + r.shiftMin, 0),
    conflictFree: conflicts.length === 0,
    infeasibleShips: infeasible,
  };
}

/** 615 → "10:15"; ≥1440 → "00:15 (+1)". */
export function fmtClock(min: number): string {
  const total = Math.round(min);
  const day = Math.floor(total / 1440);
  const m = ((total % 1440) + 1440) % 1440;
  const hh = String(Math.floor(m / 60)).padStart(2, '0');
  const mm = String(m % 60).padStart(2, '0');
  return day > 0 ? `${hh}:${mm} (+${day})` : day < 0 ? `${hh}:${mm} (${day})` : `${hh}:${mm}`;
}

/** "07:30" → 450 (geçersizse null). */
export function parseClock(text: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(text.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const mi = Number(m[2]);
  if (h > 23 || mi > 59) return null;
  return h * 60 + mi;
}
