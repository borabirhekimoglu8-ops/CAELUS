import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { certificateKind, isIsoDate, latestOfKind, type ShipCertificate } from '../../domain/portEntry/certificateTracker';
import { loadShipCertificates, SHIP_CERTIFICATES_CHANGED } from '../../data/browserCertificateStore';
import { askKahin, KAHIN_PROGRAM_SHA256, loadKahinProgram, type KahinAnswer, type KahinPlan } from '../../rattle/kahin';
import { SeaCanvas } from '../../components/caelus/SeaCanvas';
import { useSpeech, useVoiceChoice } from '../../components/caelus/useSpeech';
import { anyBroken, FIELDS, KAHIN_TEXT, metres, whatToSay, type Field, type Lang } from './kahin/words';
import './kahin/kahin.css';

/**
 * Kâhin for one port call: the smallest upset that breaks the plan, told by a speaking sea that asks for
 * what it needs, one question at a time. The arrival time and the wave come
 * from the arrival estimate, the certificates from what the user entered, and the rest is typed here.
 * The Rattle program does the reckoning. A rule with a missing number is shown as unknown.
 */


const EMPTY: Record<Field, string> = { opens: '', closes: '', stay: '', draft: '', margin: '', depth: '', waveLimit: '' };
const isTime = (field: Field) => field === 'opens' || field === 'closes';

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

/** Last UTC minute of a certificate's expiry day, or null when undated; shared by every Kâhin view. */
export const certificateEndOfDayMs = (cert: ShipCertificate): number | null =>
  isIsoDate(cert.expiresOn) ? Date.parse(`${cert.expiresOn}T23:59:00Z`) : null;

type Result = { answer: KahinAnswer } | { problem: 'failed' | 'badInput' | 'tooMany' };

export function KahinCard(props: { imo: string; lang: Lang; etaUtc: string | null; waveM: number | null }) {
  const { imo, lang, etaUtc, waveM } = props;
  const { copy: c, locale } = KAHIN_TEXT[lang];
  const [form, setForm] = useState(EMPTY);
  const [certs, setCerts] = useState<ShipCertificate[]>([]);
  const [result, setResult] = useState<Result | null>(null);
  const [skipped, setSkipped] = useState<Field[]>([]);
  const [last, setLast] = useState<{ field: Field; skipped: boolean } | null>(null);
  const [draft, setDraft] = useState('');
  /** Whether the user is answering in a row: the next question's field then takes the focus. */
  const [flowing, setFlowing] = useState(false);
  const [aloud, toggleVoice] = useVoiceChoice();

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
      certificateEndsMs: certs.map(certificateEndOfDayMs),
    };
  }, [etaUtc, waveM, form, certs]);

  useEffect(() => {
    let stale = false;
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

  const answer = result && 'answer' in result ? result.answer : null;
  const duration = (total: number) => {
    const parts: Array<[number, string]> = [
      [Math.floor(total / 1440), c.days],
      [Math.floor((total % 1440) / 60), c.hours],
      [total % 60, c.minutes],
    ];
    return parts.filter(([n]) => n > 0).map(([n, unit]) => `${n.toLocaleString(locale)} ${unit}`).join(' ');
  };
  const certTitle = (cert: ShipCertificate) => certificateKind(cert.kind)?.title[lang === 'tr' ? 'tr' : 'en'] ?? cert.customTitle ?? c.other;
  const first = answer?.firstCertificate != null ? certs[answer.firstCertificate] : null;
  const undated = certs.filter((cert) => certificateEndOfDayMs(cert) === null);

  const missing = (...fields: Array<[unknown, string]>) => fields.filter(([v]) => v === null).map(([, name]) => name);
  const certsKnown = certs.length > 0 && undated.length === 0 ? true : null;
  const certNeeds = missing([plan.etaMs, c.fEta], [plan.windowOpensMs, c.fOpens], [plan.stayHours, c.fStay], [certsKnown, c.fCerts]);

  const valueOf = (field: Field, text: string) => (isTime(field) ? instant(text) : number(text));
  const next = FIELDS.find((field) => valueOf(field, form[field]) === null && !skipped.includes(field)) ?? null;
  const etaText =
    plan.etaMs === null
      ? null
      : `${new Date(plan.etaMs).toLocaleString(locale, { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' })} UTC`;
  const problem = result && 'problem' in result ? c[result.problem] : null;
  const speech = answer
    ? whatToSay(
        {
          answer,
          arrival: etaText,
          waveKnown: waveM !== null,
          certificateCount: certs.length,
          certificatesDated: undated.length === 0,
          certificate: first ? certTitle(first) : null,
          last,
          next,
        },
        lang
      )
    : '';
  const { said, letter, hasVoice, again, problem: voiceProblem } = useSpeech(speech, locale, aloud);
  const above = (n: number | null) => (n !== null && n > 0 ? n : null);
  const [draught, depth] = [above(number(form.draft)), above(number(form.depth))];

  const clean = (field: Field, text: string) => (isTime(field) ? text : text.replace(/[^\d.,]/g, ''));
  const tell = (e: FormEvent) => {
    e.preventDefault();
    if (!next || valueOf(next, draft) === null) return;
    setForm((f) => ({ ...f, [next]: draft }));
    setLast({ field: next, skipped: false });
    setFlowing(true);
    setDraft('');
  };
  const skip = () => {
    if (!next) return;
    setSkipped((s) => [...s, next]);
    setLast({ field: next, skipped: true });
    setDraft('');
  };

  const row = (id: string, label: string, value: string, tone = '') => (
    <div key={id} data-testid={`kahin-${id}`} className="kahin-row">
      <span>{label}</span>
      <span className={`${tone} ${value.length < 24 ? 'is-short' : ''}`}>{value}</span>
    </div>
  );
  const rules: Array<[string, string, number | null, (n: number) => string, string[]]> = answer
    ? [
        ['window', c.window, answer.windowDelayMin, duration, missing([plan.etaMs, c.fEta], [plan.windowClosesMs, c.fCloses])],
        ['certificate-delay', c.certDelay, answer.certificateDelayMin, duration, certNeeds],
        ['certificate-stay', c.certStay, answer.certificateStayMin, duration, certNeeds],
        ['water', c.water, answer.waterLossCm, (n) => metres(n, lang), missing([plan.draftM, c.fDraft], [plan.marginM, c.fMargin], [plan.depthM, c.fDepth])],
        ['wave', c.wave, answer.waveRiseCm, (n) => metres(n, lang), missing([plan.waveM, c.fWave], [plan.waveLimitM, c.fWaveLimit])],
      ]
    : [];
  const known = rules.filter(([, , n]) => n !== null);
  const unknown = rules.filter(([, , n]) => n === null);
  const least = answer?.leastDelayMin ?? null;
  const reason = answer?.leastDelayRule === 'window' ? c.byWindow : first ? certTitle(first) : '';

  return (
    <section data-testid="port-entry-kahin" className="kahin" aria-label={c.title}>
      <div className="kahin-head">
        <h4>{c.title}</h4>
        <div className="kahin-voice">
          {aloud && hasVoice && (
            <button type="button" className="kahin-plain" onClick={again}>
              {c.listen}
            </button>
          )}
          <button type="button" className="kahin-plain" aria-pressed={aloud} onClick={toggleVoice}>
            {aloud ? c.soundOff : c.soundOn}
          </button>
        </div>
      </div>
      <SeaCanvas
        state={{ waveM, depthM: depth, draftM: draught, alarm: problem || (answer && anyBroken(answer)) ? 1 : 0 }}
        letter={letter}
        keel={draught === null ? null : `${c.keelMark} ${metres(draught * 100, lang)}`}
        bed={depth === null ? null : `${c.bedMark} ${metres(depth * 100, lang)}`}
      />
      <div className="kahin-body">
        {problem ? (
          <p data-testid="kahin-problem" role="alert" className="kahin-says">{problem}</p>
        ) : (
          <p className="kahin-says">
            <span className="kahin-hidden" data-testid="kahin-speech" aria-live="polite">{speech || c.loading}</span>
            <span aria-hidden="true">
              {speech.slice(0, said)}
              <span className="unsaid">{speech.slice(said)}</span>
            </span>
          </p>
        )}
        {aloud && hasVoice === false && <p className="kahin-note">{c.noVoice}</p>}
        {aloud && voiceProblem && <p className="kahin-note">{`${c.voiceProblem} (${voiceProblem})`}</p>}
        {next ? (
          <form className="kahin-ask" onSubmit={tell}>
            <input
              key={next}
              // eslint-disable-next-line jsx-a11y/no-autofocus -- only after the user has answered the question before
              autoFocus={flowing}
              data-testid="kahin-answer"
              aria-label={c[next]}
              type={isTime(next) ? 'datetime-local' : 'text'}
              inputMode={isTime(next) ? undefined : 'decimal'}
              placeholder={isTime(next) ? undefined : c[next]}
              autoComplete="off"
              value={draft}
              onChange={(e) => setDraft(clean(next, e.target.value))}
            />
            <button type="submit" className="kahin-act" disabled={valueOf(next, draft) === null}>{c.tell}</button>
            <button type="button" className="kahin-plain" onClick={skip}>{c.skip}</button>
          </form>
        ) : (
          skipped.length > 0 && (
            <button type="button" className="kahin-plain" onClick={() => { setSkipped([]); setLast(null); }}>{c.again}</button>
          )
        )}

        {answer && (
          <>
            <div data-testid="kahin-least" className="kahin-least">
              <span>{c.least}</span>
              <strong className={least === null ? 'is-unknown' : least === 0 ? 'is-broken' : ''}>{least === null ? c.unknown : least === 0 ? c.already : duration(least)}</strong>
              {reason && least !== null && <span>{reason}</span>}
              {answer.delayRulesKnown === 1 && <span className="is-partly">{c.partly}</span>}
            </div>
            {known.map(([id, label, n, show]) => (n === 0 ? row(id, label, c.already, 'is-broken') : row(id, label, show(n!))))}
          </>
        )}

        <details data-testid="kahin-all">
          <summary>{c.all}</summary>
          {row('eta', c.eta, etaText ?? c.unknown)}
          {row('wave-now', c.waveNow, waveM === null ? c.unknown : `${waveM.toLocaleString(locale)} m`)}
          {row('first-certificate', c.certs, certs.length === 0 ? c.noCerts : undated.length > 0 ? `${c.noDate}: ${undated.map(certTitle).join(', ')}` : first ? `${certTitle(first)}, ${first.expiresOn}` : c.unknown)}
          <div className="kahin-fields">
            {FIELDS.map((field) => (
              <label key={field} className={isTime(field) ? 'is-time' : undefined}>
                {c[field]}
                <input
                  data-testid={`kahin-input-${field}`}
                  type={isTime(field) ? 'datetime-local' : 'text'}
                  inputMode={isTime(field) ? undefined : 'decimal'}
                  autoComplete="off"
                  value={form[field]}
                  onChange={(e) => {
                    const { value } = e.target;
                    setForm((f) => ({ ...f, [field]: clean(field, value) }));
                    setLast({ field, skipped: false });
                    setFlowing(false);
                  }}
                />
              </label>
            ))}
          </div>
        </details>
        {unknown.length > 0 && (
          <details data-testid="kahin-unknown">
            <summary>{c.notYet}</summary>
            {unknown.map(([id, label, , , needs]) => row(id, label, needs.length > 0 ? `${c.unknown} (${c.needs}: ${needs.join(', ')})` : c.unknown, 'is-unknown'))}
          </details>
        )}
        <details>
          <summary>{c.why}</summary>
          <p>{c.how}</p>
          <p>{c.limits}</p>
          <p>{`${c.program}: ${KAHIN_PROGRAM_SHA256}`}</p>
        </details>
      </div>
    </section>
  );
}
