// @vitest-environment node
import { describe, it, expect, afterEach } from 'vitest';
// @ts-ignore — fast-formula-parser tip bildirimi içermez
import FormulaParser from 'fast-formula-parser';
import {
  computeLaytime,
  fmtUsd,
  isSundayDay,
  parseIsoDateToDay,
  parseLocalIso,
  minutesToIso,
  formatDuration,
  LAYTIME_DISCLAIMER_TR,
  MIN_PER_DAY,
  type LaytimeInput,
} from '../../src/engines/laytime/laytime';
import { LAYTIME_DEFAULT_SCENARIO, laytimeBoardSection } from '../../src/engines/laytime/boardSection';
import { laytimeLineEvidence } from '../../src/engines/laytime/evidence';
import { buildLaytimeInvoicePdf } from '../../src/engines/laytime/invoicePdf';
import { nodeFontLoader } from '../../src/exports/pdfFontsNode';
import { setActiveLocale } from '../../src/i18n/activeLocale';
import { buildTestContext, TEST_NOW } from '../helpers/caelusTestContext';
import { PDFDocument } from 'pdf-lib';

/** Sade senaryo: işlem başlangıcı esaslı, olay yok. */
function base(over: Partial<LaytimeInput> = {}): LaytimeInput {
  return {
    norIso: '2026-03-02T00:00',
    noticeHours: 6,
    startMode: 'commencement',
    commencementIso: '2026-03-02T08:00',
    completionIso: '2026-03-14T20:00',
    allowance: { mode: 'fixed_hours', hours: 240 },
    basis: 'SHINC',
    weatherWorking: false,
    holidaysIso: [],
    events: [],
    onceOnDemurrage: false,
    demurrageRateUsdPerDay: 20000,
    despatchMode: 'none',
    ...over,
  };
}

describe('laytime motoru — zaman yardımcıları', () => {
  afterEach(() => {
    setActiveLocale('en');
  });

  it('ISO ↔ dakika gidiş-dönüş, geçersizler NaN', () => {
    const m = parseLocalIso('2026-11-16T08:30');
    expect(minutesToIso(m)).toBe('2026-11-16T08:30');
    expect(Number.isNaN(parseLocalIso('2026-02-30T10:00'))).toBe(true);
    expect(Number.isNaN(parseLocalIso('2026-02-10 10:00'))).toBe(true);
    expect(Number.isNaN(parseLocalIso('2026-02-10T25:00'))).toBe(true);
  });
  it('Pazar kontrolü UTC tarihinden', () => {
    expect(isSundayDay(parseIsoDateToDay('2026-11-22'))).toBe(true);
    expect(isSundayDay(parseIsoDateToDay('2026-11-23'))).toBe(false);
    expect(isSundayDay(parseIsoDateToDay('1970-01-04'))).toBe(true);
  });
  it('fmtUsd en-US default & tr-TR', () => {
    expect(fmtUsd(50000)).toBe('$50,000');
    expect(fmtUsd(1234.5)).toBe('$1,234.50');
    expect(fmtUsd(-20000)).toBe('−$20,000');
    try {
      setActiveLocale('tr');
      expect(fmtUsd(50000)).toBe('50.000 $');
      expect(fmtUsd(1234.5)).toBe('1.234,50 $');
      expect(fmtUsd(-20000)).toBe('−20.000 $');
    } finally {
      setActiveLocale('en');
    }
  });
});

describe('laytime motoru — bilinen örnek', () => {
  it('10 gün izin, 12,5 gün kullanım, 20.000 $/gün → 2,5 gün × 20.000 = 50.000 $', () => {
    const r = computeLaytime(base());
    expect(r.valid).toBe(true);
    expect(r.allowedMin).toBe(10 * MIN_PER_DAY);
    expect(r.countedMin).toBe(12.5 * MIN_PER_DAY);
    expect(r.laytimeUsedMin).toBe(10 * MIN_PER_DAY);
    expect(r.demurrageMin).toBe(2.5 * MIN_PER_DAY);
    expect(r.demurrageDays).toBeCloseTo(2.5, 10);
    expect(r.demurrageAmountUsd).toBe(50000);
    expect(r.despatchAmountUsd).toBe(0);
    expect(r.netUsd).toBe(50000);
    expect(r.expiryIso).toBe('2026-03-12T08:00');
  });

  it('aynı girdi → aynı çıktı (deterministik)', () => {
    expect(computeLaytime(base())).toEqual(computeLaytime(base()));
  });

  it('miktar ÷ oran ile izin verilen süre', () => {
    const r = computeLaytime(
      base({ allowance: { mode: 'rate', quantityMt: 30000, ratePerDayMt: 3000 } })
    );
    expect(r.allowedMin).toBe(10 * MIN_PER_DAY);
    const r2 = computeLaytime(
      base({ allowance: { mode: 'rate', quantityMt: 25000, ratePerDayMt: 4000 } })
    );
    expect(r2.allowedMin).toBe(Math.round(6.25 * MIN_PER_DAY));
  });
});

describe('laytime motoru — NOR + kabul süresi', () => {
  it('varsayılan 6 saat: NOR 02:00 → laytime 08:00', () => {
    const r = computeLaytime(
      base({ startMode: 'nor_plus_notice', norIso: '2026-03-02T02:00', commencementIso: undefined })
    );
    expect(r.laytimeStartIso).toBe('2026-03-02T08:00');
    expect(r.countedMin).toBe(12.5 * MIN_PER_DAY);
  });
  it('bildirim süresi parametre: 12 saat', () => {
    const r = computeLaytime(
      base({ startMode: 'nor_plus_notice', norIso: '2026-03-02T02:00', noticeHours: 12, commencementIso: undefined })
    );
    expect(r.laytimeStartIso).toBe('2026-03-02T14:00');
  });
  it('işlem başlangıcı seçeneği NOR+süreyi yok sayar', () => {
    const r = computeLaytime(base({ norIso: '2026-03-01T00:00' }));
    expect(r.laytimeStartIso).toBe('2026-03-02T08:00');
  });
});

describe('laytime motoru — SHINC / SHEX / WWD', () => {
  // Cumartesi 21.11.2026 08:00 → Pazartesi 23.11.2026 08:00 (48 saat), Pazar = 22.11
  const weekend = {
    commencementIso: '2026-11-21T08:00',
    completionIso: '2026-11-23T08:00',
  };
  it('SHEX: Pazar günü düşülür', () => {
    const r = computeLaytime(base({ ...weekend, basis: 'SHEX' }));
    expect(r.excludedMin).toBe(24 * 60);
    expect(r.excludedByReason.sunday).toBe(24 * 60);
    expect(r.laytimeUsedMin).toBe(24 * 60);
  });
  it('SHINC: Pazar dahil sayılır', () => {
    const r = computeLaytime(base({ ...weekend, basis: 'SHINC' }));
    expect(r.excludedMin).toBe(0);
    expect(r.laytimeUsedMin).toBe(48 * 60);
  });
  it('SHINC − SHEX farkı tam Pazar kadardır', () => {
    const a = computeLaytime(base({ basis: 'SHINC' }));
    const b = computeLaytime(base({ basis: 'SHEX' }));
    // 02.03.2026 08:00 → 14.03.2026 20:00 arasında 08.03 Pazar vardır
    expect(a.countedMin - b.countedMin).toBe(24 * 60);
    expect(b.demurrageAmountUsd).toBe(a.demurrageAmountUsd - 20000);
  });
  it('girilen tatil SHEX\'te düşülür, SHINC\'te düşülmez', () => {
    const hol = { ...weekend, commencementIso: '2026-11-24T08:00', completionIso: '2026-11-26T08:00', holidaysIso: ['2026-11-25'] };
    expect(computeLaytime(base({ ...hol, basis: 'SHEX' })).excludedByReason.holiday).toBe(24 * 60);
    expect(computeLaytime(base({ ...hol, basis: 'SHINC' })).excludedMin).toBe(0);
  });
  it('WWD: kötü hava yalnızca weatherWorking açıkken düşülür', () => {
    const events = [
      { id: 'w', labelTr: 'Yağmur', startIso: '2026-03-04T10:00', endIso: '2026-03-04T16:00', kind: 'bad_weather' as const },
    ];
    const on = computeLaytime(base({ events, weatherWorking: true }));
    const off = computeLaytime(base({ events, weatherWorking: false }));
    expect(on.excludedByReason.weather).toBe(360);
    expect(off.excludedMin).toBe(0);
    expect(on.eventRows[0].effect).toBe('excluded');
    expect(off.eventRows[0].effect).toBe('counts');
  });
  it('sayılmayan olay her esasta düşülür; çalışma olayı düşülmez', () => {
    const events = [
      { id: 'x', labelTr: 'Gemi arızası', startIso: '2026-03-04T10:00', endIso: '2026-03-04T12:00', kind: 'excluded' as const },
      { id: 'y', labelTr: 'Yükleme', startIso: '2026-03-05T10:00', endIso: '2026-03-05T12:00', kind: 'working' as const },
    ];
    const r = computeLaytime(base({ events }));
    expect(r.excludedByReason.event).toBe(120);
    expect(r.eventRows.map((e) => e.effect)).toEqual(['excluded', 'counts']);
  });
  it('pencere dışı olay etkisizdir', () => {
    const events = [
      { id: 'o', labelTr: 'Erken', startIso: '2026-02-01T10:00', endIso: '2026-02-01T12:00', kind: 'excluded' as const },
    ];
    const r = computeLaytime(base({ events }));
    expect(r.excludedMin).toBe(0);
    expect(r.eventRows[0].effect).toBe('outside');
  });
});

describe('laytime motoru — once on demurrage', () => {
  // Cuma 20.11.2026 08:00 → Salı 24.11.2026 08:00 (96 saat); izin 24 saat; SHEX
  const sc = (once: boolean) =>
    computeLaytime(
      base({
        commencementIso: '2026-11-20T08:00',
        completionIso: '2026-11-24T08:00',
        allowance: { mode: 'fixed_hours', hours: 24 },
        basis: 'SHEX',
        onceOnDemurrage: once,
      })
    );
  it('seçenek kapalı: demurrage döneminde Pazar yine düşülür', () => {
    const r = sc(false);
    expect(r.expiryIso).toBe('2026-11-21T08:00');
    expect(r.demurrageMin).toBe(48 * 60);
    expect(r.excludedMin).toBe(24 * 60);
  });
  it('seçenek açık: laytime bittikten sonra hiçbir dışlama düşülmez', () => {
    const r = sc(true);
    expect(r.demurrageMin).toBe(72 * 60);
    expect(r.excludedMin).toBe(0);
    expect(r.ignoredExclusionMin).toBe(24 * 60);
    expect(r.demurrageAmountUsd).toBe(60000);
  });
  it('laytime içindeki dışlama seçenekten bağımsız düşülür', () => {
    const r = computeLaytime(
      base({
        commencementIso: '2026-11-21T08:00', // Cumartesi
        completionIso: '2026-11-24T08:00',
        allowance: { mode: 'fixed_hours', hours: 48 },
        basis: 'SHEX',
        onceOnDemurrage: true,
      })
    );
    expect(r.excludedMin).toBe(24 * 60); // Pazar laytime içinde
    expect(r.expiryIso).toBe('2026-11-24T08:00'); // Cmt 16 sa + Pzt 24 sa + Salı 08:00 = 48 sa
  });
});

describe('laytime motoru — despatch', () => {
  it('yarı oran: 2 gün kazanç × 10.000 = 20.000 $', () => {
    const r = computeLaytime(
      base({ completionIso: '2026-03-10T08:00', despatchMode: 'half' })
    );
    expect(r.demurrageMin).toBe(0);
    expect(r.savedMin).toBe(2 * MIN_PER_DAY);
    expect(r.despatchRateUsdPerDay).toBe(10000);
    expect(r.despatchAmountUsd).toBe(20000);
    expect(r.netUsd).toBe(-20000);
    expect(r.expiryIso).toBeNull();
  });
  it('özel despatch oranı', () => {
    const r = computeLaytime(
      base({ completionIso: '2026-03-10T08:00', despatchMode: 'custom', despatchRateUsdPerDay: 7500 })
    );
    expect(r.despatchAmountUsd).toBe(15000);
  });
  it('despatch yok: fatura satırı üretilmez', () => {
    const r = computeLaytime(base({ completionIso: '2026-03-10T08:00' }));
    expect(r.lines.some((l) => l.id === 'despatch')).toBe(false);
    expect(r.despatchAmountUsd).toBe(0);
  });
  it('demurrage varken despatch ödenmez', () => {
    const r = computeLaytime(base({ despatchMode: 'half' }));
    expect(r.despatchAmountUsd).toBe(0);
  });
});

describe('laytime motoru — pro-rata', () => {
  it('1 gün 6 sa 30 dk demurrage = 1,270833 gün × 24.000 = 30.500 $', () => {
    const r = computeLaytime(
      base({
        allowance: { mode: 'fixed_hours', hours: 240 },
        completionIso: '2026-03-13T14:30',
        demurrageRateUsdPerDay: 24000,
      })
    );
    expect(r.demurrageMin).toBe(1 * 1440 + 6 * 60 + 30);
    expect(r.demurrageDays).toBeCloseTo(1.2708333, 6);
    expect(r.demurrageAmountUsd).toBe(30500);
    expect(formatDuration(r.demurrageMin)).toBe('1 d 6 h 30 min');
  });
  it('1 dakika hassasiyeti', () => {
    const r = computeLaytime(base({ completionIso: '2026-03-12T08:01', demurrageRateUsdPerDay: 1440 }));
    expect(r.demurrageMin).toBe(1);
    expect(r.demurrageAmountUsd).toBe(1);
  });
});

describe('laytime motoru — zaman aşımı uyarısı', () => {
  const claim = (evaluationIso: string) => ({ deadlineDays: 90, warnDays: 14, evaluationIso });
  it('süre var', () => {
    const r = computeLaytime(base({ claim: claim('2026-03-20T00:00') }));
    expect(r.timeBar?.state).toBe('ok');
    expect(r.timeBar?.deadlineIso).toBe('2026-06-12T20:00');
    expect(r.timeBar?.assumptionTr).toContain('Assumption');
  });
  it('uyarı eşiği içinde', () => {
    const r = computeLaytime(base({ claim: claim('2026-06-05T00:00') }));
    expect(r.timeBar?.state).toBe('warning');
  });
  it('süre doldu', () => {
    const r = computeLaytime(base({ claim: claim('2026-06-13T00:00') }));
    expect(r.timeBar?.state).toBe('expired');
    expect(r.timeBar?.remainingMin).toBeLessThan(0);
  });
  it('talep tanımlı değilse uyarı yok', () => {
    expect(computeLaytime(base()).timeBar).toBeNull();
  });
});

describe('laytime motoru — geçersiz girdi', () => {
  it('bitiş başlangıçtan önce', () => {
    const r = computeLaytime(base({ completionIso: '2026-03-01T00:00' }));
    expect(r.valid).toBe(false);
    expect(r.errors.length).toBeGreaterThan(0);
    expect(r.lines).toEqual([]);
  });
  it('oran sıfır / geçersiz tarih', () => {
    expect(computeLaytime(base({ allowance: { mode: 'rate', quantityMt: 100, ratePerDayMt: 0 } })).valid).toBe(false);
    expect(computeLaytime(base({ norIso: 'x', startMode: 'nor_plus_notice' })).valid).toBe(false);
  });
  it('geçersiz tatil ve olay uyarı üretir ama hesap sürer', () => {
    const r = computeLaytime(
      base({
        holidaysIso: ['2026-13-40'],
        events: [{ id: 'b', labelTr: 'Bozuk', startIso: '2026-03-04T10:00', endIso: '2026-03-04T09:00', kind: 'excluded' }],
      })
    );
    expect(r.valid).toBe(true);
    expect(r.warnings.length).toBe(2);
  });
  it('izin sıfır: başlangıçtan itibaren demurrage', () => {
    const r = computeLaytime(base({ allowance: { mode: 'fixed_hours', hours: 0 } }));
    expect(r.demurrageMin).toBe(12.5 * MIN_PER_DAY);
    expect(r.expiryIso).toBe('2026-03-02T08:00');
  });
});

describe('laytime — varsayılan örnek senaryo ve kanıt', () => {
  it('SHEX + WWD + once: 10 gün izin, 27 saat demurrage = 22.500 $', () => {
    const r = computeLaytime(LAYTIME_DEFAULT_SCENARIO);
    expect(r.valid).toBe(true);
    expect(r.allowedMin).toBe(10 * MIN_PER_DAY);
    expect(r.excludedMin).toBe(33 * 60); // Pazar 24 sa + yağmur 6 sa + vinç 3 sa
    expect(r.expiryIso).toBe('2026-11-27T17:00');
    expect(r.demurrageMin).toBe(27 * 60);
    expect(r.demurrageAmountUsd).toBe(22500);
  });
  it('kanıt sayıları ekrandaki hesapla aynı', () => {
    const r = computeLaytime(LAYTIME_DEFAULT_SCENARIO);
    const ev = laytimeLineEvidence(r, 'demurrage');
    expect(ev.resultValue).toBe(fmtUsd(r.demurrageAmountUsd));
    expect(ev.inputs.some((i) => String(i.value).includes(r.demurrageMin.toLocaleString('en-US')))).toBe(true);
    const net = laytimeLineEvidence(r, 'net');
    expect(net.resultValue).toBe(fmtUsd(r.netUsd));
  });
});

describe('laytime — kurul bölümü', () => {
  it('canlı formüller fast-formula-parser ile aynı sonucu verir', () => {
    const sec = laytimeBoardSection(buildTestContext());
    expect(sec.id).toBe('laytime_summary');
    expect(sec.provenance.kind).toBe('model');
    expect(sec.provenance.reliability).toBeLessThanOrEqual(65);
    expect(sec.table).toBeTruthy();
    const rows = sec.table!.rows;
    expect(rows.length).toBe(3);
    const flat = (args: unknown[]): number[] =>
      args
        .map((a) => (a && typeof a === 'object' && 'value' in (a as object) ? (a as { value: unknown }).value : a))
        .flat(Infinity)
        .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
    rows.forEach((row, idx) => {
      const sheetRow = idx + 2;
      const cell = row[5] as { formula: string; result: number };
      expect(typeof cell).toBe('object');
      expect(cell.formula).toContain(`C${sheetRow}`);
      const parser: any = new FormulaParser({
        functions: {
          MIN: (...a: unknown[]) => Math.min(...flat(a)),
          MAX: (...a: unknown[]) => Math.max(...flat(a)),
        },
        onCell: (ref: { row: number; col: number }) => {
          const v = rows[ref.row - 2]?.[ref.col - 1];
          return typeof v === 'number' ? v : null;
        },
      });
      const out = parser.parse(cell.formula, { sheet: 'S', row: sheetRow, col: 6 });
      expect(out).toBeCloseTo(cell.result, 2);
    });
    expect(rows[0][0]).toBe('SHINC');
  });
  it('kullanılan formül işlevleri izinli kümeden', () => {
    const sec = laytimeBoardSection(buildTestContext());
    const f = (sec.table!.rows[0][5] as { formula: string }).formula;
    const fns = f.match(/[A-Z]{2,}(?=\()/g) ?? [];
    expect(fns.every((n) => ['SUM', 'ROUND', 'MIN', 'MAX', 'IF'].includes(n))).toBe(true);
  });
});

describe('laytime — fatura PDF', () => {
  it('geçerli PDF üretir (Türkçe karakterler, fontLoader)', async () => {
    const r = computeLaytime({ ...LAYTIME_DEFAULT_SCENARIO, despatchMode: 'half' });
    const bytes = await buildLaytimeInvoicePdf(r, {
      fontLoader: nodeFontLoader,
      now: TEST_NOW,
      referenceTr: 'Örnek sefer — Varsayım',
    });
    expect(Buffer.from(bytes.slice(0, 5)).toString('latin1')).toBe('%PDF-');
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBeGreaterThanOrEqual(1);
    expect(LAYTIME_DISCLAIMER_TR).toContain('Not legal or operational advice.');
  });
  it('geçersiz sonuç için hata fırlatır', async () => {
    const r = computeLaytime(base({ completionIso: '2026-01-01T00:00' }));
    await expect(buildLaytimeInvoicePdf(r, { fontLoader: nodeFontLoader })).rejects.toThrow();
  });
});
