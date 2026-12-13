// @ts-ignore — fast-formula-parser tip bildirimi içermez
import FormulaParser from 'fast-formula-parser';
import { describe, expect, it } from 'vitest';
import { buildTestContext, TEST_NOW } from './helpers/caelusTestContext';
import type { BoardTable } from '../src/platform/types';
import {
  bucketCounts,
  bucketOf,
  buildCalendar,
  dayToIso,
  evaluateAllCertificates,
  evaluateCertificate,
  todayIstanbulDay,
  todayIstanbulIso,
  addMonthsIso,
  CERT_DEFS,
} from '../src/engines/classFleet/certificates';
import {
  DRYDOCK_SCENARIO_ORDER,
  evaluateDrydockScenario,
} from '../src/engines/classFleet/drydock';
import {
  buildFitMatrix,
  classifyFit,
  defaultRequiredUkc,
  evaluatePortFit,
  fitCounts,
} from '../src/engines/classFleet/fit';
import {
  IACS_CURRENT_MEMBERS,
  IACS_FORMER_MEMBERS,
  IACS_MEMBERS,
  filterIacsMembers,
  iacsFeeProfile,
} from '../src/engines/classFleet/iacs';
import { evaluateClassAndMaintenanceCosts } from '../src/commercial/salesAndClassMaintenance';
import { VERIFIED_MARITIME_PORTS } from '../src/data/portsRegistry';
import { TEST_HSC_VESSEL } from './fixtures/vesselTestFixtures';
import { classFleetBoardSections, classFleetBriefingItems } from '../src/screens/classFleet/board';
import { CLASS_FLEET_GROUP } from '../src/screens/classFleet';

/** Tablonun formüllü hücrelerini (başlık = 1. satır) yeniden hesaplar. */
export function recomputeTable(table: BoardTable): { address: string; formula: string; cached: unknown; recomputed: unknown }[] {
  // Ayrıştırıcı yeniden girişli değildir: formül hücreleri soldan sağa sırayla, sonuçlar önbelleğe alınarak hesaplanır.
  const computed = new Map<string, unknown>();
  const grid = (r: number, c: number): unknown => {
    if (r === 1) return table.headersTr[c - 1];
    const cell = table.rows[r - 2]?.[c - 1];
    if (cell && typeof cell === 'object') return computed.get(`${r}:${c}`);
    return cell ?? null;
  };
  const parser: any = new FormulaParser({
    onCell: (ref: { row: number; col: number }) => grid(ref.row, ref.col),
  });
  const out: { address: string; formula: string; cached: unknown; recomputed: unknown }[] = [];
  const cols = table.headersTr.length;
  for (let j = 0; j < cols; j += 1) {
    table.rows.forEach((row, i) => {
      const cell = row[j];
      if (cell && typeof cell === 'object') {
        const recomputed = parser.parse(cell.formula, { row: i + 2, col: j + 1 });
        computed.set(`${i + 2}:${j + 1}`, recomputed);
        out.push({
          address: `${String.fromCharCode(65 + j)}${i + 2}`,
          formula: cell.formula,
          cached: cell.result,
          recomputed,
        });
      }
    });
  }
  return out;
}

describe('Klas ve filo — sertifika kovaları', () => {
  it('kova sınırları kapsayıcıdır: -1, 0, 30, 31, 60, 61, 90, 91, süresiz', () => {
    expect(bucketOf(-1)).toBe('expired');
    expect(bucketOf(0)).toBe('d30');
    expect(bucketOf(30)).toBe('d30');
    expect(bucketOf(31)).toBe('d60');
    expect(bucketOf(60)).toBe('d60');
    expect(bucketOf(61)).toBe('d90');
    expect(bucketOf(90)).toBe('d90');
    expect(bucketOf(91)).toBe('later');
    expect(bucketOf(null)).toBe('later');
  });

  it('bugün Europe/Istanbul gününe göre hesaplanır ve ctx.now() ile deterministiktir', () => {
    expect(todayIstanbulIso(TEST_NOW)).toBe('2026-12-01');
    // 22:00 UTC = ertesi gün 01:00 İstanbul
    expect(todayIstanbulIso(new Date('2026-12-01T22:00:00Z'))).toBe('2026-12-02');
    const a = evaluateAllCertificates(TEST_NOW);
    const b = evaluateAllCertificates(TEST_NOW);
    expect(a.map((e) => e.daysRemaining)).toEqual(b.map((e) => e.daysRemaining));
  });

  it('tam 30/60/90. günlerde ve dolmuş tarihte doğru kovaya düşer', () => {
    const today = todayIstanbulDay(TEST_NOW);
    const def = CERT_DEFS.find((d) => d.id === 'pssc')!;
    const bucketAt = (n: number) => evaluateCertificate(def, dayToIso(today + n), today).bucket;
    expect(bucketAt(-1)).toBe('expired');
    expect(bucketAt(30)).toBe('d30');
    expect(bucketAt(31)).toBe('d60');
    expect(bucketAt(60)).toBe('d60');
    expect(bucketAt(90)).toBe('d90');
    expect(bucketAt(91)).toBe('later');
    expect(evaluateCertificate(def, dayToIso(today + 45), today).daysRemaining).toBe(45);
  });

  it('düzenlenen tarih kovaları değiştirir; kova sayıları toplamı sertifika sayısına eşit', () => {
    const base = bucketCounts(evaluateAllCertificates(TEST_NOW));
    const total = Object.values(base).reduce((s, n) => s + n, 0);
    expect(total).toBe(CERT_DEFS.length);
    const edited = bucketCounts(evaluateAllCertificates(TEST_NOW, { pssc: '2026-12-10' }));
    expect(edited.d30).toBe(base.d30 + (evaluateAllCertificates(TEST_NOW).find((e) => e.def.id === 'pssc')!.bucket === 'd30' ? 0 : 1));
    expect(Object.values(edited).reduce((s, n) => s + n, 0)).toBe(total);
    // geçersiz tarih yok sayılır
    expect(bucketCounts(evaluateAllCertificates(TEST_NOW, { pssc: 'bozuk' }))).toEqual(base);
  });

  it('yıllık sörvey penceresi yıldönümü ±3 ay', () => {
    const e = evaluateAllCertificates(TEST_NOW).find((x) => x.def.id === 'class')!;
    // bitiş 2028-09-13 → yıldönümleri 2026-09-13 (pencere 2026-06-13 … 2026-12-13)
    expect(e.window?.kind).toBe('annual');
    expect(e.window?.anniversaryIso).toBe('2026-09-13');
    expect(e.window?.openIso).toBe(addMonthsIso('2026-09-13', -3));
    expect(e.window?.closeIso).toBe(addMonthsIso('2026-09-13', 3));
    expect(e.window?.status).toBe('open');
  });

  it('ay ekleme ay sonuna sıkıştırır ve takvim 12 ay üretir', () => {
    expect(addMonthsIso('2028-02-29', 12)).toBe('2029-02-28');
    const cal = buildCalendar(evaluateAllCertificates(TEST_NOW), TEST_NOW, 12);
    expect(cal).toHaveLength(12);
    expect(cal[0].key).toBe('2026-12');
    expect(cal[11].key).toBe('2027-11');
  });
});

describe('Klas ve filo — havuzlama toplamı mevcut motorla tutarlı', () => {
  const vessel = TEST_HSC_VESSEL;
  it('Baz / İyimser / Ağır Bakım yıllık toplamı motorun toplamına eşit', () => {
    for (const s of ['optimistic', 'baseline', 'conservative_overhaul'] as const) {
      const eng = evaluateClassAndMaintenanceCosts({ vessel, societyId: vessel.classificationSociety, scenario: s });
      const r = evaluateDrydockScenario({ vessel, societyId: vessel.classificationSociety, scenario: s, dailyMarginEur: 18665 });
      expect(r.annual.totalAnnualMaintenanceEur).toBe(eng.totalAnnualMaintenanceEur);
      expect(r.lines.reduce((sum, l) => sum + l.eur, 0)).toBeCloseTo(eng.totalAnnualMaintenanceEur, 0);
      expect(r.year1TotalEur).toBe(eng.totalAnnualMaintenanceEur + r.revenueLossPerDockEur);
    }
  });

  it('gelir kaybı = gün × günlük marj; ertele/erken ek kalem ve pencere uyarısı', () => {
    const base = { vessel, societyId: vessel.classificationSociety, dailyMarginEur: 1000 } as const;
    const b = evaluateDrydockScenario({ ...base, scenario: 'baseline' });
    expect(b.revenueLossPerDockEur).toBe(b.dockDays * 1000);
    const d = evaluateDrydockScenario({ ...base, scenario: 'defer', deferMonths: 6 });
    expect(d.adjustment?.eur).toBeGreaterThan(0);
    expect(d.windowExceeded).toBe(true);
    expect(d.year1TotalEur).toBe(b.year1TotalEur + d.adjustment!.eur);
    expect(evaluateDrydockScenario({ ...base, scenario: 'defer', deferMonths: 3 }).windowExceeded).toBe(false);
    const e = evaluateDrydockScenario({ ...base, scenario: 'early', earlyMonths: 3 });
    expect(e.adjustment?.eur).toBe(Math.round((b.annual.annualDryDockHullCoatingsEur * 3) / 12));
    expect(e.windowExceeded).toBe(false);
  });

  it('5 yıllık projeksiyon: kümülatif = yıllık toplamların toplamı, artış uygulanır', () => {
    const r = evaluateDrydockScenario({
      vessel,
      societyId: vessel.classificationSociety,
      scenario: 'baseline',
      dailyMarginEur: 500,
      escalationPct: 10,
    });
    expect(r.years).toHaveLength(5);
    expect(r.years.reduce((s, y) => s + y.totalEur, 0)).toBe(r.cumulative5yEur);
    expect(r.years[1].maintenanceEur).toBe(Math.round(r.annual.totalAnnualMaintenanceEur * 1.1));
    expect(DRYDOCK_SCENARIO_ORDER).toHaveLength(5);
  });
});

describe('Klas ve filo — gemi–liman uyumu', () => {
  const ship = { loaMeters: 40, draftMeters: 1.5, requiredUkcMeters: 1.2 };
  const port = (loa: number, depth: number) => ({
    unlocode: 'XX', name: 'Test', country: 'TR', maxLoaMeters: loa, maxDepthMeters: depth,
  });
  it('marjlar ve sınıflandırma sınırları', () => {
    const r = evaluatePortFit(ship, port(65, 6.8));
    expect(r.loaMarginMeters).toBe(25);
    expect(r.depthMarginMeters).toBe(4.1);
    expect(r.verdict).toBe('ok');
    expect(classifyFit(-0.01, 5)).toBe('incompatible');
    expect(classifyFit(5, 0.5)).toBe('ok');
    expect(classifyFit(4.99, 5)).toBe('marginal');
    expect(classifyFit(10, 0.49)).toBe('marginal');
    expect(classifyFit(10, -0.1)).toBe('incompatible');
    expect(evaluatePortFit(ship, port(39, 6)).verdict).toBe('incompatible');
    expect(evaluatePortFit(ship, port(60, 2.5)).verdict).toBe('incompatible');
    expect(defaultRequiredUkc('catamaran_hsc')).toBe(1.2);
    expect(defaultRequiredUkc('ro_pax')).toBe(1.6);
  });

  it('rota limanları en üstte; sayımlar toplamı liman sayısı', () => {
    const m = buildFitMatrix(ship, VERIFIED_MARITIME_PORTS, ['GRSMI', 'TRSEF']);
    expect(m[0].port.unlocode).toBe('GRSMI');
    expect(m[1].port.unlocode).toBe('TRSEF');
    const c = fitCounts(m);
    expect(c.ok + c.marginal + c.incompatible).toBe(VERIFIED_MARITIME_PORTS.length);
  });
});

describe('Klas ve filo — IACS kaydı', () => {
  it('12 güncel üye, TL 12. üye, RS eski üye', () => {
    expect(IACS_CURRENT_MEMBERS).toHaveLength(12);
    expect(IACS_FORMER_MEMBERS.map((m) => m.abbr)).toEqual(['RS']);
    const tl = IACS_MEMBERS.find((m) => m.id === 'TL')!;
    expect(tl.status).toBe('member');
    expect(tl.statusTr).toContain('2023');
    expect(IACS_CURRENT_MEMBERS.some((m) => m.id === 'RS')).toBe(false);
  });
  it('arama aksan duyarsız ve kapsam süzer', () => {
    expect(filterIacsMembers(IACS_MEMBERS, 'turk loydu').map((m) => m.id)).toEqual(['TL']);
    expect(filterIacsMembers(IACS_MEMBERS, 'japonya').map((m) => m.id)).toEqual(['NK']);
    expect(filterIacsMembers(IACS_MEMBERS, 'rus', 'current')).toHaveLength(0);
    expect(filterIacsMembers(IACS_MEMBERS, '', 'all')).toHaveLength(13);
  });
  it('yalnızca beş klas CAELUS ücret katsayısına sahiptir', () => {
    const withFee = IACS_MEMBERS.filter((m) => iacsFeeProfile(m));
    expect(withFee.map((m) => m.id).sort()).toEqual(['BV', 'DNV', 'LR', 'RINA', 'TL']);
  });
});

describe('Klas ve filo — kurul bölümleri ve brifing', () => {
  const ctx = buildTestContext();
  it('grup 5 ekran (P&I panosu dahil), tek modül', () => {
    expect(CLASS_FLEET_GROUP.modules).toHaveLength(1);
    expect(CLASS_FLEET_GROUP.modules[0].moduleId).toBe('class_fleet');
    expect(CLASS_FLEET_GROUP.modules[0].screens.map((s) => s.id)).toEqual(['iacs', 'certs', 'pi', 'drydock', 'fit']);
    for (const s of CLASS_FLEET_GROUP.modules[0].screens) expect(s.tabLabelTr.length).toBeLessThanOrEqual(18);
  });
  it('tüm formüller fast-formula-parser ile sonuçla eşleşir', () => {
    const sections = classFleetBoardSections(ctx);
    expect(sections).toHaveLength(3);
    let n = 0;
    for (const s of sections) {
      expect(s.table).toBeTruthy();
      for (const c of recomputeTable(s.table!)) {
        n += 1;
        if (typeof c.cached === 'number') {
          expect(Math.abs((c.recomputed as number) - c.cached), `${s.id} ${c.address} ${c.formula}`).toBeLessThanOrEqual(0.01);
        } else {
          expect(c.recomputed, `${s.id} ${c.address}`).toBe(c.cached);
        }
      }
    }
    expect(n).toBeGreaterThan(30);
  });
  it('havuz tablosu toplamı motorla tutarlı', () => {
    const sec = classFleetBoardSections(ctx).find((s) => s.id === 'class-fleet-drydock')!;
    const baseRow = sec.table!.rows[1];
    const eng = ctx.maintenance.totalAnnualMaintenanceEur;
    expect(baseRow[1]).toBe(eng);
  });
  it('brifing en çok 3 kalem; dolmuş/≤30 gün sertifika dahil', () => {
    const items = classFleetBriefingItems(ctx);
    expect(items.length).toBeLessThanOrEqual(3);
    const cert = items.find((i) => i.id === 'class-fleet-certs-urgent');
    expect(cert).toBeTruthy();
    expect(cert!.severity).toBe('critical'); // ISSC örneği dolmuş
    expect(cert!.target).toEqual({ moduleId: 'class_fleet', screenId: 'certs' });
    expect(cert!.evidence).toBeTruthy();
    expect(cert!.provenance.kind).toBe('model');
  });
});
