/**
 * Teknik olgunluk (TRL) kanıt modeli.
 *
 * İLKE: Yalnızca ölçülebilir, depodan türetilen kanıt gösterilir. TRL "öz değerlendirme"dir;
 * kanıtın desteklemediği bir seviye iddia edilmez (TRL 5+ için gerçek ortam doğrulaması gerekir).
 */

import { pickLocaleText } from '../i18n/activeLocale';

export interface TrlEvidence {
  generatedAtIso: string;
  /** Automated test file and test case (it/test) counts — from repository scan. */
  testFiles: number;
  testCases: number;
  /** Last automated test run (if present): passed/total. */
  lastRun?: { passed: number; failed: number; total: number; atIso: string } | null;
  /** Pure computation engine files (src/engines + src/core). */
  engineFiles: number;
  /** Source line count (src/**). */
  sourceLines: number;
  /** Screen / component file count (tsx). */
  componentFiles: number;
}

export interface TrlLevel {
  level: number;
  titleTr: string;
  titleEn: string;
  met: boolean;
  evidenceTr: string;
  evidenceEn: string;
}

/** TRL 3–5 self-assessment derived from repository evidence. */
export function assessTrl(ev: TrlEvidence | null): { claimed: number; levels: TrlLevel[]; basisTr: string; basisEn: string } {
  const hasTests = !!ev && ev.testCases >= 20;
  const lastRunGreen = !!ev?.lastRun && ev.lastRun.failed === 0 && ev.lastRun.total > 0;

  const l3En = ev ? `${ev.engineFiles} pure deterministic computation engine files.` : 'No evidence file.';
  const l4En = ev
    ? `${ev.testCases} automated tests (${ev.testFiles} files)${
        ev.lastRun ? `; last run ${ev.lastRun.passed}/${ev.lastRun.total} passed` : '; no last-run record'
      }.`
    : 'No evidence file.';
  const l5En = 'No field pilot with real vessel/port data has been run; this level is not claimed.';
  const basisEn =
    'Self-assessment; evidence is derived from repository scan and automated test runs, not an independent audit.';

  const levels: TrlLevel[] = [
    {
      level: 3,
      titleTr: pickLocaleText({ tr: 'Analitik kavram kanıtı', en: 'Analytical proof of concept' }),
      titleEn: 'Analytical proof of concept',
      met: !!ev && ev.engineFiles >= 3,
      evidenceTr: pickLocaleText({
        tr: ev ? `${ev.engineFiles} saf hesap motoru dosyası (deterministik).` : 'Kanıt dosyası yok.',
        en: l3En,
      }),
      evidenceEn: l3En,
    },
    {
      level: 4,
      titleTr: pickLocaleText({
        tr: 'Laboratuvar ortamında bileşen/alt sistem doğrulaması',
        en: 'Component/subsystem validation in a laboratory environment',
      }),
      titleEn: 'Component/subsystem validation in a laboratory environment',
      met: hasTests && lastRunGreen,
      evidenceTr: pickLocaleText({
        tr: ev
          ? `${ev.testCases} otomatik test (${ev.testFiles} dosya)${
              ev.lastRun ? `; son koşu ${ev.lastRun.passed}/${ev.lastRun.total} geçti` : '; son koşu kaydı yok'
            }.`
          : 'Kanıt dosyası yok.',
        en: l4En,
      }),
      evidenceEn: l4En,
    },
    {
      level: 5,
      titleTr: pickLocaleText({
        tr: 'İlgili ortamda doğrulama',
        en: 'Validation in a relevant environment',
      }),
      titleEn: 'Validation in a relevant environment',
      met: false,
      evidenceTr: pickLocaleText({
        tr: 'Gerçek gemi/liman verisiyle saha pilotu yapılmadı; bu seviye iddia edilmez.',
        en: l5En,
      }),
      evidenceEn: l5En,
    },
  ];
  const claimed = levels.filter((l) => l.met).reduce((m, l) => Math.max(m, l.level), 2);
  return {
    claimed,
    levels,
    basisTr: pickLocaleText({
      tr: 'Öz değerlendirmedir; kanıt depo taraması ve otomatik test koşusundan türetilir, bağımsız denetim değildir.',
      en: basisEn,
    }),
    basisEn,
  };
}

export async function loadTrlEvidence(url = '/generated/evidence.json'): Promise<TrlEvidence | null> {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const j = (await res.json()) as TrlEvidence;
    return typeof j?.testCases === 'number' ? j : null;
  } catch {
    return null;
  }
}
