import { useEffect, useMemo, useState } from 'react';
import { certificateKind, isIsoDate, latestOfKind, type ShipCertificate } from '../../domain/portEntry/certificateTracker';
import { loadShipCertificates, SHIP_CERTIFICATES_CHANGED } from '../../data/browserCertificateStore';
import { askKahin, KAHIN_PROGRAM_SHA256, loadKahinProgram, type KahinAnswer, type KahinPlan } from '../../rattle/kahin';

/**
 * Kâhin for one port call: the smallest upset that breaks the plan. The arrival time and the wave come
 * from the arrival estimate, the certificates from what the user entered, and the rest is typed here.
 * The Rattle program does the reckoning. A rule with a missing number is shown as unknown.
 */

type Lang = 'tr' | 'en';

const COPY = {
  tr: {
    title: 'Kâhin: bu planı ne bozar?',
    intro: 'Planı bozan en küçük aksaklığı bulur. Boş bıraktığınız alanın kuralı "bilinmiyor" kalır.',
    opens: 'Rıhtım açılışı (UTC)',
    closes: 'Rıhtım kapanışı (UTC)',
    stay: 'Limanda kalış (saat)',
    draft: 'Geminin su çekimi (m)',
    margin: 'Omurga altında istenen pay (m)',
    depth: 'Rıhtım derinliği (m)',
    waveLimit: 'İzin verilen en yüksek dalga (m)',
    loading: 'Hesaplanıyor...',
    failed: 'Hesaplanamadı. Kâhin programı yüklenemedi ya da çalışmadı.',
    badInput: 'Hesaplanamadı. Girilen sayılardan biri geçerli aralığın dışında.',
    tooMany: 'Hesaplanamadı. Kâhin en fazla 32 belgeyle çalışır.',
    unknown: 'bilinmiyor',
    needs: 'eksik',
    least: 'Planı bozan en kısa gecikme',
    alreadyDelay: 'Bu plan gecikme olmadan da bozuk',
    byWindow: 'rıhtım kapanıyor',
    partly: 'Yalnızca bir gecikme kuralı hesaplanabildi, diğeri daha önce bozulabilir.',
    window: 'Rıhtım kapanışını kaçırtan gecikme',
    certDelay: 'Belge süresini aşan gecikme',
    certStay: 'Belge süresini aşan ek kalış',
    water: 'Omurga payını bozan su alçalması',
    wave: 'Dalga sınırını aşan yükselme',
    already: 'şimdiden bozuk',
    eta: 'Tahmini varış',
    waveNow: 'Varışta beklenen dalga',
    certs: 'İlk biten belge',
    noCerts: 'girilmiş belge yok',
    noDate: 'bitiş tarihi girilmemiş',
    days: 'gün',
    hours: 'sa',
    minutes: 'dk',
    fEta: 'tahmini varış',
    fOpens: 'rıhtım açılışı',
    fCloses: 'rıhtım kapanışı',
    fStay: 'kalış süresi',
    fCerts: 'belge bitiş tarihi',
    fDraft: 'su çekimi',
    fMargin: 'omurga payı',
    fDepth: 'derinlik',
    fWave: 'dalga tahmini',
    fWaveLimit: 'dalga sınırı',
    why: 'Neden?',
    how: 'Hesabı Rattle dilinde yazılmış program bu cihazda yapar; girdiğiniz bilgiler hiçbir yere gönderilmez. Kuralların matematiği bilgisayarla ispatlandı: bulunan aksaklık planı bozar, daha küçüğü bozmaz. Programın kendisi ispatlanmadı, ispatlı tanımla aynı sonucu verdiği 300 örnekle denendi.',
    limits: 'Yalnızca girdiğiniz belgeler sayılır ve belge, bitiş gününün sonuna kadar (UTC) geçerli kabul edilir. Gelgit, akıntı ve bekleme süresi hesaba katılmaz. Karar için liman ve acente teyidi gerekir.',
    program: 'Program özeti (SHA-256)',
    other: 'Diğer belge',
  },
  en: {
    title: 'Kâhin: what would break this plan?',
    intro: 'Finds the smallest upset that breaks the plan. A rule whose field you leave empty stays "unknown".',
    opens: 'Berth opens (UTC)',
    closes: 'Berth closes (UTC)',
    stay: 'Stay in port (hours)',
    draft: 'Ship’s draught (m)',
    margin: 'Clearance wanted under the keel (m)',
    depth: 'Depth at the berth (m)',
    waveLimit: 'Highest wave allowed (m)',
    loading: 'Working it out...',
    failed: 'Could not be worked out. The Kâhin program did not load or did not run.',
    badInput: 'Could not be worked out. One of the numbers is out of range.',
    tooMany: 'Could not be worked out. Kâhin takes 32 certificates at most.',
    unknown: 'unknown',
    needs: 'missing',
    least: 'Shortest delay that breaks the plan',
    alreadyDelay: 'This plan is broken even without a delay',
    byWindow: 'the berth closes',
    partly: 'Only one delay rule could be worked out; the other may break sooner.',
    window: 'Delay that misses the berth closing',
    certDelay: 'Delay that outlasts a certificate',
    certStay: 'Extra stay that outlasts a certificate',
    water: 'Fall in water that breaks the clearance',
    wave: 'Rise in waves that passes the limit',
    already: 'broken already',
    eta: 'Estimated arrival',
    waveNow: 'Waves expected on arrival',
    certs: 'Certificate that ends first',
    noCerts: 'no certificate entered',
    noDate: 'no expiry date entered',
    days: 'd',
    hours: 'h',
    minutes: 'min',
    fEta: 'estimated arrival',
    fOpens: 'berth opening',
    fCloses: 'berth closing',
    fStay: 'stay',
    fCerts: 'certificate expiry',
    fDraft: 'draught',
    fMargin: 'clearance',
    fDepth: 'depth',
    fWave: 'wave forecast',
    fWaveLimit: 'wave limit',
    why: 'Why?',
    how: 'A program written in Rattle works this out on this device; what you enter is sent nowhere. The mathematics of the rules is proved by computer: the upset found breaks the plan, and a smaller one does not. The program itself is not proved; it was tested on 300 cases to give the same answers as the proved definition.',
    limits: 'Only the certificates you entered count, and each is taken as valid to the end of its last day (UTC). Tide, current and waiting time are not included. Confirm with the port and the agent before you decide.',
    program: 'Program digest (SHA-256)',
    other: 'Other certificate',
  },
} satisfies Record<Lang, Record<string, string>>;

const EMPTY = { opens: '', closes: '', stay: '', draft: '', margin: '', depth: '', waveLimit: '' };
type Field = keyof typeof EMPTY;

function number(text: string): number | null {
  const t = text.trim().replace(',', '.');
  return /^\d+(\.\d*)?$|^\.\d+$/.test(t) ? Number(t) : null;
}

/** A `datetime-local` value, read as UTC. */
function instant(text: string): number | null {
  const ms = text ? Date.parse(`${text}Z`) : NaN;
  return Number.isNaN(ms) ? null : ms;
}

/**
 * The certificates that can end: of each kind the newest one, as in the certificate list. A kind that
 * has no expiry by its convention is left out unless a date was entered.
 */
export function endingCertificates(all: ShipCertificate[]): ShipCertificate[] {
  const groups = new Map<string, ShipCertificate[]>();
  for (const cert of all) {
    const key = `${cert.kind}|${certificateKind(cert.kind) ? '' : (cert.customTitle ?? cert.id)}`;
    groups.set(key, [...(groups.get(key) ?? []), cert]);
  }
  return [...groups.values()]
    .map((group) => latestOfKind(group, group[0].kind))
    .filter((cert): cert is ShipCertificate => cert !== null && (isIsoDate(cert.expiresOn) || !certificateKind(cert.kind)?.noExpiry));
}

const endOfDay = (cert: ShipCertificate) => (isIsoDate(cert.expiresOn) ? Date.parse(`${cert.expiresOn}T23:59:00Z`) : null);

type Result = { answer: KahinAnswer } | { problem: 'failed' | 'badInput' | 'tooMany' };

export function KahinCard(props: { imo: string; lang: Lang; etaUtc: string | null; waveM: number | null }) {
  const { imo, lang, etaUtc, waveM } = props;
  const c = COPY[lang];
  const [form, setForm] = useState(EMPTY);
  const [certs, setCerts] = useState<ShipCertificate[]>([]);
  const [result, setResult] = useState<Result | null>(null);

  useEffect(() => {
    const read = () => setCerts(endingCertificates(loadShipCertificates(imo)));
    read();
    window.addEventListener(SHIP_CERTIFICATES_CHANGED, read);
    return () => window.removeEventListener(SHIP_CERTIFICATES_CHANGED, read);
  }, [imo]);

  const plan = useMemo<KahinPlan>(() => {
    const eta = etaUtc ? Date.parse(etaUtc) : NaN;
    return {
      etaMs: Number.isNaN(eta) ? null : eta,
      windowOpensMs: instant(form.opens),
      windowClosesMs: instant(form.closes),
      stayHours: number(form.stay),
      draftM: number(form.draft),
      marginM: number(form.margin),
      depthM: number(form.depth),
      waveM,
      waveLimitM: number(form.waveLimit),
      certificateEndsMs: certs.map(endOfDay),
    };
  }, [etaUtc, waveM, form, certs]);

  useEffect(() => {
    let stale = false;
    setResult(null);
    loadKahinProgram()
      .then((program): Result => ({ answer: askKahin(program, plan) }))
      .catch((e: unknown): Result => ({
        problem: e instanceof RangeError ? (plan.certificateEndsMs.length > 32 ? 'tooMany' : 'badInput') : 'failed',
      }))
      .then((r) => !stale && setResult(r));
    return () => {
      stale = true;
    };
  }, [plan]);

  const locale = lang === 'tr' ? 'tr-TR' : 'en-GB';
  const answer = result && 'answer' in result ? result.answer : null;
  const duration = (total: number) => {
    const parts: Array<[number, string]> = [
      [Math.floor(total / 1440), c.days],
      [Math.floor((total % 1440) / 60), c.hours],
      [total % 60, c.minutes],
    ];
    return parts.filter(([n]) => n > 0).map(([n, unit]) => `${n.toLocaleString(locale)} ${unit}`).join(' ');
  };
  const metres = (cm: number) => `${(cm / 100).toLocaleString(locale, { minimumFractionDigits: 2 })} m`;
  const certTitle = (cert: ShipCertificate) => certificateKind(cert.kind)?.title[lang] ?? cert.customTitle ?? c.other;
  const first = answer?.firstCertificate != null ? certs[answer.firstCertificate] : null;
  const undated = certs.filter((cert) => endOfDay(cert) === null);

  const missing = (...fields: Array<[unknown, string]>) => fields.filter(([v]) => v === null).map(([, name]) => name);
  const certsKnown = certs.length > 0 && undated.length === 0 ? true : null;
  const certNeeds = missing([plan.etaMs, c.fEta], [plan.windowOpensMs, c.fOpens], [plan.stayHours, c.fStay], [certsKnown, c.fCerts]);

  const row = (id: string, label: string, value: string, tone = '#E9F0F5') => (
    <div key={id} data-testid={`kahin-${id}`} style={{ display: 'flex', justifyContent: 'space-between', gap: 10, fontSize: 12.5 }}>
      <span style={{ color: '#8CA2B3' }}>{label}</span>
      <span style={{ color: tone, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{value}</span>
    </div>
  );
  const rule = (id: string, label: string, n: number | null, show: (n: number) => string, needs: string[]) =>
    n === null
      ? row(id, label, needs.length > 0 ? `${c.unknown} (${c.needs}: ${needs.join(', ')})` : c.unknown, '#8CA2B3')
      : n === 0
        ? row(id, label, c.already, '#F2A3A3')
        : row(id, label, show(n));

  const input = (field: Field, type: 'datetime-local' | 'text') => (
    <label key={field} style={{ display: 'flex', flexDirection: 'column', gap: 3, fontSize: 12, color: '#8CA2B3', minWidth: 0, gridColumn: type === 'text' ? 'auto' : '1 / -1' }}>
      {c[field]}
      <input
        data-testid={`kahin-input-${field}`}
        type={type}
        inputMode={type === 'text' ? 'decimal' : undefined}
        value={form[field]}
        onChange={(e) => {
          const { value } = e.target;
          setForm((f) => ({ ...f, [field]: type === 'text' ? value.replace(/[^\d.,]/g, '') : value }));
        }}
        style={{ padding: '6px 8px', minWidth: 0, width: '100%', boxSizing: 'border-box', border: '1px solid #2A5A78', borderRadius: 0, background: 'transparent', color: '#E9F0F5', colorScheme: 'dark', font: 'inherit' }}
      />
    </label>
  );

  const reason = answer?.leastDelayRule === 'window' ? c.byWindow : first ? certTitle(first) : '';

  return (
    <section data-testid="port-entry-kahin" style={{ display: 'flex', flexDirection: 'column', gap: 6, borderLeft: '2px solid #4DD0E1', paddingLeft: 10 }}>
      <h4 style={{ margin: 0, fontSize: 12, fontWeight: 650, color: '#B6C6D2' }}>{c.title}</h4>
      <span style={{ fontSize: 12, color: '#8CA2B3' }}>{c.intro}</span>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 8, alignItems: 'end' }}>
        {input('opens', 'datetime-local')}
        {input('closes', 'datetime-local')}
        {input('stay', 'text')}
        {input('draft', 'text')}
        {input('margin', 'text')}
        {input('depth', 'text')}
        {input('waveLimit', 'text')}
      </div>
      {row('eta', c.eta, plan.etaMs === null ? c.unknown : `${new Date(plan.etaMs).toLocaleString(locale, { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' })} UTC`)}
      {row('wave-now', c.waveNow, waveM === null ? c.unknown : `${waveM.toLocaleString(locale)} m`)}
      {row('first-certificate', c.certs, certs.length === 0 ? c.noCerts : undated.length > 0 ? `${c.noDate}: ${undated.map(certTitle).join(', ')}` : first ? `${certTitle(first)}, ${first.expiresOn}` : c.unknown)}

      <div aria-live="polite" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {result === null && <span style={{ fontSize: 12, color: '#8CA2B3' }}>{c.loading}</span>}
        {result && 'problem' in result && <span data-testid="kahin-problem" style={{ fontSize: 12, color: '#F2A3A3' }}>{c[result.problem]}</span>}
        {answer && (
          <>
            <div data-testid="kahin-least" style={{ display: 'flex', flexDirection: 'column', gap: 2, padding: '8px 0' }}>
              <span style={{ fontSize: 12, color: '#8CA2B3' }}>{c.least}</span>
              <span style={{ fontSize: 18, fontWeight: 650, color: answer.leastDelayMin === 0 ? '#F2A3A3' : '#E9F0F5', fontVariantNumeric: 'tabular-nums' }}>
                {answer.leastDelayMin === null ? c.unknown : answer.leastDelayMin === 0 ? c.alreadyDelay : duration(answer.leastDelayMin)}
              </span>
              {reason && answer.leastDelayMin !== null && <span style={{ fontSize: 12, color: '#B6C6D2' }}>{reason}</span>}
              {answer.delayRulesKnown === 1 && <span style={{ fontSize: 12, color: '#F5D58A' }}>{c.partly}</span>}
            </div>
            {rule('window', c.window, answer.windowDelayMin, duration, missing([plan.etaMs, c.fEta], [plan.windowClosesMs, c.fCloses]))}
            {rule('certificate-delay', c.certDelay, answer.certificateDelayMin, duration, certNeeds)}
            {rule('certificate-stay', c.certStay, answer.certificateStayMin, duration, certNeeds)}
            {rule('water', c.water, answer.waterLossCm, metres, missing([plan.draftM, c.fDraft], [plan.marginM, c.fMargin], [plan.depthM, c.fDepth]))}
            {rule('wave', c.wave, answer.waveRiseCm, metres, missing([plan.waveM, c.fWave], [plan.waveLimitM, c.fWaveLimit]))}
          </>
        )}
      </div>
      <details style={{ fontSize: 12, color: '#8CA2B3' }}>
        <summary style={{ cursor: 'pointer', color: '#9CD8F0' }}>{c.why}</summary>
        <p style={{ margin: '6px 0 0' }}>{c.how}</p>
        <p style={{ margin: '6px 0 0' }}>{c.limits}</p>
        <p style={{ margin: '6px 0 0', overflowWrap: 'anywhere' }}>{`${c.program}: ${KAHIN_PROGRAM_SHA256}`}</p>
      </details>
    </section>
  );
}
