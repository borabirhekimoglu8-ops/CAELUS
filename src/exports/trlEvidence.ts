/**
 * Teknik olgunluk (TRL) kanıt modeli.
 *
 * İLKE: Yalnızca ölçülebilir, depodan türetilen kanıt gösterilir. TRL "öz değerlendirme"dir;
 * kanıtın desteklemediği bir seviye iddia edilmez (TRL 5+ için gerçek ortam doğrulaması gerekir).
 */

export interface TrlEvidence {
  generatedAtIso: string;
  /** Otomatik test dosyası ve test (it/test) sayısı — depo taramasından. */
  testFiles: number;
  testCases: number;
  /** Son otomatik test koşusu (varsa): geçen/toplam. */
  lastRun?: { passed: number; failed: number; total: number; atIso: string } | null;
  /** Saf hesap motoru dosyaları (src/engines + src/core). */
  engineFiles: number;
  /** Kaynak satır sayısı (src/**). */
  sourceLines: number;
  /** Ekran / bileşen dosyası sayısı (tsx). */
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

/** Kanıt dosyasından TRL 3–5 değerlendirmesi. */
export function assessTrl(ev: TrlEvidence | null): { claimed: number; levels: TrlLevel[]; basisTr: string; basisEn: string } {
  const hasTests = !!ev && ev.testCases >= 20;
  const lastRunGreen = !!ev?.lastRun && ev.lastRun.failed === 0 && ev.lastRun.total > 0;
  const levels: TrlLevel[] = [
    {
      level: 3,
      titleTr: 'Analitik kavram kanıtı',
      titleEn: 'Analytical proof of concept',
      met: !!ev && ev.engineFiles >= 3,
      evidenceTr: ev ? `${ev.engineFiles} saf hesap motoru dosyası (deterministik).` : 'Kanıt dosyası yok.',
      evidenceEn: ev ? `${ev.engineFiles} pure deterministic computation engine files.` : 'No evidence file.',
    },
    {
      level: 4,
      titleTr: 'Laboratuvar ortamında bileşen/alt sistem doğrulaması',
      titleEn: 'Component/subsystem validation in a laboratory environment',
      met: hasTests && lastRunGreen,
      evidenceTr: ev
        ? `${ev.testCases} otomatik test (${ev.testFiles} dosya)${
            ev.lastRun ? `; son koşu ${ev.lastRun.passed}/${ev.lastRun.total} geçti` : '; son koşu kaydı yok'
          }.`
        : 'Kanıt dosyası yok.',
      evidenceEn: ev
        ? `${ev.testCases} automated tests (${ev.testFiles} files)${
            ev.lastRun ? `; last run ${ev.lastRun.passed}/${ev.lastRun.total} passed` : '; no last-run record'
          }.`
        : 'No evidence file.',
    },
    {
      level: 5,
      titleTr: 'İlgili ortamda doğrulama',
      titleEn: 'Validation in a relevant environment',
      met: false,
      evidenceTr: 'Gerçek gemi/liman verisiyle saha pilotu yapılmadı; bu seviye iddia edilmez.',
      evidenceEn: 'No field pilot with real vessel/port data has been run; this level is not claimed.',
    },
  ];
  const claimed = levels.filter((l) => l.met).reduce((m, l) => Math.max(m, l.level), 2);
  return {
    claimed,
    levels,
    basisTr:
      'Öz değerlendirmedir; kanıt depo taraması ve otomatik test koşusundan türetilir, bağımsız denetim değildir.',
    basisEn:
      'Self-assessment; evidence is derived from repository scan and automated test runs, not an independent audit.',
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
