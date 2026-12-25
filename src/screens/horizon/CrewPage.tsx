/** The crew: a week of watches drawn by hand against the rest rules, and the documents each post needs. */
import { useMemo, useRef, useState, type PointerEvent } from 'react';
import { useI18n } from '../../i18n';
import { useNow } from '../../platform/CaelusContext';
import type { SeaPlace } from '../../sea/useSeaHere';
import { localDayNumber } from '../../engines/financeCrewSeason/dateUtil';
import { restResultEvidence } from '../../engines/financeCrewSeason/evidence';
import { PLAN_HOURS, REST_RULES, REST_TEMPLATES, checkRestCompliance, planFromTemplate, type RestTemplateId } from '../../engines/financeCrewSeason/restHours';
import {
  CREW_ROLES,
  createBlankCrewRoleRecord,
  evaluateMember,
  getVaultCrewRoster,
  setVaultCrewRoster,
  summarizeRoster,
  type CrewDocId,
  type CrewMemberRecord,
  type MemberEvaluation,
} from '../../engines/financeCrewSeason/stcw';
import { CREW_COPY } from './crewCopy';
import { useHorizonWords } from './words';
import { HorizonPage, PageField, PageRows, PageSection } from './HorizonPage';

const HOURS = Array.from({ length: 25 }, (_, h) => h);
const DAYS = [0, 1, 2, 3, 4, 5, 6];
const clock = (h: number) => `${String(h).padStart(2, '0')}.00`;
/** Every hour from `from` to `to` on the chosen days; past midnight it goes on into the next day. */
const paint = (plan: readonly boolean[], days: readonly number[], from: number, to: number, watch: boolean): boolean[] => {
  const next = [...plan];
  const length = to > from ? to - from : to + 24 - from;
  for (const day of days) for (let k = 0; k < length; k += 1) next[(day * 24 + from + k) % PLAN_HOURS] = watch;
  return next;
};

function Week({ plan, names, label, onPaint }: {
  readonly plan: readonly boolean[];
  readonly names: readonly string[];
  readonly label: string;
  readonly onPaint: (hour: number, watch: boolean) => void;
}) {
  const brush = useRef<boolean | null>(null);
  const hourAt = (e: PointerEvent<HTMLElement>): number | null => {
    const cell = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-hour]');
    return cell && e.currentTarget.contains(cell) ? Number(cell.dataset.hour) : null;
  };
  const down = (e: PointerEvent<HTMLElement>) => {
    const hour = hourAt(e);
    if (hour === null) return;
    brush.current = !plan[hour];
    onPaint(hour, brush.current);
  };
  const move = (e: PointerEvent<HTMLElement>) => {
    const hour = brush.current === null ? null : hourAt(e);
    if (hour !== null && brush.current !== null && plan[hour] !== brush.current) onPaint(hour, brush.current);
  };
  const lift = () => {
    brush.current = null;
  };
  return (
    <div className="hp-week" dir="ltr" role="img" aria-label={label} data-testid="crew-week" onPointerDown={down} onPointerMove={move} onPointerUp={lift} onPointerCancel={lift} onPointerLeave={lift}>
      {DAYS.map((d) => (
        <div key={d}>
          <span>{names[d]}</span>
          {HOURS.slice(0, 24).map((h) => <i key={h} data-hour={d * 24 + h} data-watch={plan[d * 24 + h] || undefined} />)}
        </div>
      ))}
      <p>{[0, 6, 12, 18].map((h) => <span key={h}>{clock(h)}</span>)}</p>
    </div>
  );
}

function Post({ evaluation: e, open, onOpen, onChange, onRemove }: {
  readonly evaluation: MemberEvaluation;
  readonly open: boolean;
  readonly onOpen: () => void;
  readonly onChange: (next: CrewMemberRecord) => void;
  readonly onRemove: () => void;
}) {
  const copy = useHorizonWords('crew', CREW_COPY);
  const { member, seaTime, nearest } = e;
  const missing = e.docs.filter((d) => d.status.band === 'missing').length;
  const urgent = e.worstBand === 'expired' || e.worstBand === 'd30';
  const day = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString(copy.locale, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  const write = (id: CrewDocId, part: 'expiryIso' | 'issueIso', value: string) =>
    onChange({ ...member, docs: { ...member.docs, [id]: { expiryIso: '', ...member.docs[id], [part]: value } } });
  const days = (value: string) => (value.trim() === '' || !Number.isFinite(Number(value)) || Number(value) < 0 ? null : Math.round(Number(value)));

  return (
    <li data-testid={`crew-post-${member.roleId}`} data-urgent={urgent || undefined}>
      <button type="button" aria-expanded={open} aria-controls={`crew-d-${member.roleId}`} onClick={onOpen}>
        <span>
          {e.roleNameTr}
          <small>{[nearest?.daysLeft == null ? null : nearest.daysLeft < 0 ? `${nearest.nameTr}: ${copy.past(-nearest.daysLeft)}` : copy.nearest(nearest.nameTr, nearest.daysLeft), missing > 0 ? copy.missing(missing) : null].filter(Boolean).join('. ')}</small>
        </span>
      </button>
      <div id={`crew-d-${member.roleId}`} hidden={!open} data-testid={`crew-detail-${member.roleId}`}>
        {open && (
          <>
            <div className="hp-form">
              {e.docs.map((d) => (
                <div key={d.docId}>
                  <PageField name={`${d.nameTr}, ${copy.expiry}`}>
                    <input type="date" data-testid={`crew-${member.roleId}-${d.docId}`} value={d.enteredExpiryIso} onChange={(ev) => write(d.docId, 'expiryIso', ev.target.value)} />
                  </PageField>
                  <small data-testid={`crew-${member.roleId}-${d.docId}-left`} className={d.status.tone === 'risk' ? 'hp-late' : undefined}>
                    {d.daysLeft === null ? d.status.labelTr : d.daysLeft < 0 ? copy.past(-d.daysLeft) : copy.left(d.daysLeft)}. {d.regTr}
                  </small>
                  {d.docId === 'medical' && (
                    <PageField name={`${d.nameTr}, ${copy.issued}`}>
                      <input type="date" value={member.docs.medical?.issueIso ?? ''} onChange={(ev) => write('medical', 'issueIso', ev.target.value)} />
                    </PageField>
                  )}
                  {d.medicalOverMax && <small>{copy.capped(day(d.effectiveExpiryIso))}</small>}
                </div>
              ))}
            </div>
            <h3>{copy.seaTime}</h3>
            <div className="hp-form">
              <PageField name={copy.total}>
                <input inputMode="numeric" data-testid={`crew-${member.roleId}-sea`} value={member.totalSeaDays ?? ''} onChange={(ev) => onChange({ ...member, totalSeaDays: days(ev.target.value) })} />
              </PageField>
              <PageField name={copy.inRank}>
                <input inputMode="numeric" data-testid={`crew-${member.roleId}-rank`} value={member.rankSeaDays ?? ''} onChange={(ev) => onChange({ ...member, rankSeaDays: days(ev.target.value) })} />
              </PageField>
            </div>
            <p data-testid={`crew-${member.roleId}-next`}>
              {seaTime.nextCertTr === null ? null : seaTime.meets === null ? copy.unknownDays : seaTime.meets ? copy.met(seaTime.nextCertTr) : copy.short(seaTime.nextCertTr, seaTime.shortfallDays ?? 0)}
            </p>
            <small>{[seaTime.ruleTr, seaTime.requiredTotalDays === null ? null : copy.needs(seaTime.requiredTotalDays, seaTime.reducedRuleApplied), seaTime.basisTr].filter(Boolean).join(' ')}</small>
            <button type="button" className="hp-word" data-testid={`crew-${member.roleId}-remove`} onClick={onRemove}>{copy.remove}</button>
          </>
        )}
      </div>
    </li>
  );
}

export function CrewPage({ place, onBack }: { readonly place: SeaPlace | null; readonly onBack: () => void }) {
  const { locale } = useI18n();
  const copy = useHorizonWords('crew', CREW_COPY);
  const today = localDayNumber(useNow()());
  const [plan, setPlan] = useState<readonly boolean[]>(() => planFromTemplate('on6off6'));
  const [pattern, setPattern] = useState<RestTemplateId | null>('on6off6');
  const [repeats, setRepeats] = useState(true);
  const [range, setRange] = useState({ day: 'all', from: 8, to: 12 });
  const [roster, setRoster] = useState(getVaultCrewRoster);
  const [open, setOpen] = useState<string | null>(null);

  // The engines word their findings in the app's language, so a change of language works them out again.
  const rest = useMemo(() => checkRestCompliance(plan, { cyclic: repeats }), [plan, repeats, locale]); // eslint-disable-line react-hooks/exhaustive-deps
  const posts = roster.map((m) => evaluateMember(m, today));
  const sum = summarizeRoster(posts);
  const names = useMemo(() => DAYS.map((d) => new Date(Date.UTC(2024, 0, 1 + d)).toLocaleDateString(copy.locale, { weekday: 'short', timeZone: 'UTC' })), [copy]);
  const free = CREW_ROLES.filter((r) => !roster.some((m) => m.roleId === r.id));
  const how = restResultEvidence(rest, pattern ? copy.pattern[pattern] : copy.week);

  const draw = (next: readonly boolean[], from: RestTemplateId | null = null) => {
    setPlan(next);
    setPattern(from);
  };
  const keep = (next: CrewMemberRecord[]) => {
    setVaultCrewRoster(next);
    setRoster(next);
  };
  const setHours = (watch: boolean) => draw(paint(plan, range.day === 'all' ? DAYS : [Number(range.day)], range.from, range.to, watch));

  return (
    <HorizonPage
      testId="crew-page"
      screen="crew_stcw"
      title={sum.expired > 0 ? copy.expired(sum.expired) : rest.compliant ? copy.rested : copy.tired}
      lead={<p data-testid="crew-lead">{copy.lead(rest.totalRestHours, rest.minRestIn24hWindow)}</p>}
      place={place}
      onBack={onBack}
    >
      <PageSection title={copy.week} note={copy.weekNote}>
        <div className="hp-tabs" role="group" aria-label={copy.patterns}>
          {REST_TEMPLATES.map((t) => (
            <button key={t.id} type="button" title={t.labelTr} data-testid={`crew-pattern-${t.id}`} aria-pressed={pattern === t.id} onClick={() => draw(planFromTemplate(t.id), t.id)}>
              {copy.pattern[t.id]}
            </button>
          ))}
        </div>
        <Week plan={plan} names={names} label={copy.picture(rest.totalWorkHours, rest.totalRestHours)} onPaint={(hour, watch) => { setPlan((p) => p.map((v, i) => (i === hour ? watch : v))); setPattern(null); }} />
        <details data-testid="crew-range">
          <summary className="hp-word">{copy.range}</summary>
          <div className="hp-form">
            <PageField name={copy.day}>
              <select data-testid="crew-range-day" value={range.day} onChange={(e) => setRange({ ...range, day: e.target.value })}>
                <option value="all">{copy.everyDay}</option>
                {DAYS.map((d) => <option key={d} value={d}>{names[d]}</option>)}
              </select>
            </PageField>
            <PageField name={copy.from}>
              <select data-testid="crew-range-from" value={range.from} onChange={(e) => setRange({ ...range, from: Number(e.target.value) })}>
                {HOURS.slice(0, 24).map((h) => <option key={h} value={h}>{clock(h)}</option>)}
              </select>
            </PageField>
            <PageField name={copy.to}>
              <select data-testid="crew-range-to" value={range.to} onChange={(e) => setRange({ ...range, to: Number(e.target.value) })}>
                {HOURS.slice(1).map((h) => <option key={h} value={h}>{clock(h)}</option>)}
              </select>
            </PageField>
          </div>
          <div className="hp-row">
            <button type="button" className="hp-word" data-testid="crew-range-watch" onClick={() => setHours(true)}>{copy.makeWatch}</button>
            <button type="button" className="hp-word" data-testid="crew-range-rest" onClick={() => setHours(false)}>{copy.makeRest}</button>
          </div>
        </details>
        <label className="hp-switch">
          <span>{copy.repeats}</span>
          <input type="checkbox" data-testid="crew-repeats" checked={repeats} onChange={(e) => setRepeats(e.target.checked)} />
        </label>
      </PageSection>

      <PageSection title={copy.rules} note={copy.rulesNote} testId="crew-rules">
        {rest.violations.length > 0 && (
          <ul className="hp-list" data-testid="rest-violations">
            {rest.violations.slice(0, 5).map((v) => (
              <li key={`${v.rule}-${v.startHour}`} data-urgent>{v.ruleTr}<small>{v.detailTr}</small></li>
            ))}
          </ul>
        )}
        {rest.violations.length > 5 && (
          <details>
            <summary className="hp-word">+{rest.violations.length - 5}</summary>
            <ul className="hp-list">
              {rest.violations.slice(5).map((v) => <li key={`${v.rule}-${v.startHour}`}>{v.ruleTr}<small>{v.detailTr}</small></li>)}
            </ul>
          </details>
        )}
        <PageRows
          rows={[
            { name: copy.weekRest, value: copy.hours(rest.totalRestHours), note: copy.atLeast(REST_RULES.minRestIn7d) },
            { name: copy.worst, value: copy.hours(rest.minRestIn24hWindow), note: copy.atLeast(REST_RULES.minRestIn24h) },
            { name: copy.longest, value: copy.hours(rest.longestWorkStretchHours), note: copy.atMost(REST_RULES.maxIntervalBetweenRests) },
            { name: copy.weekWork, value: copy.hours(rest.totalWorkHours) },
          ]}
        />
        <details data-testid="rest-days">
          <summary className="hp-word">{copy.byDay}</summary>
          <PageRows rows={rest.days.map((d) => ({ name: names[d.day]!, value: d.ok ? copy.fine : copy.broken, note: copy.dayLine(d.restHours, d.periodCount) }))} />
        </details>
        <details>
          <summary className="hp-word">{copy.how}</summary>
          <p>{how.formulaTr}</p>
          <p>{how.basisTr}</p>
        </details>
      </PageSection>

      <PageSection title={copy.papers} note={copy.papersNote} testId="crew-papers">
        {posts.length === 0 ? (
          <p data-testid="crew-empty">{copy.noPosts}</p>
        ) : (
          <>
            <PageRows rows={(['expired', 'd30', 'd60', 'd90', 'valid', 'missing'] as const).filter((b) => sum[b] > 0).map((b) => ({ name: copy.counts[b], value: sum[b] }))} />
            <ul className="hp-gauges">
              {posts.map((e) => (
                <Post
                  key={e.member.roleId}
                  evaluation={e}
                  open={open === e.member.roleId}
                  onOpen={() => setOpen(open === e.member.roleId ? null : e.member.roleId)}
                  onChange={(next) => keep(roster.map((m) => (m.roleId === next.roleId ? next : m)))}
                  onRemove={() => keep(roster.filter((m) => m.roleId !== e.member.roleId))}
                />
              ))}
            </ul>
          </>
        )}
        {free.length > 0 && (
          <div className="hp-chips" role="group" aria-label={copy.add}>
            {free.map((r) => (
              <button key={r.id} type="button" data-testid={`crew-add-${r.id}`} onClick={() => { keep([...roster, createBlankCrewRoleRecord(r.id)]); setOpen(r.id); }}>{r.nameTr}</button>
            ))}
          </div>
        )}
      </PageSection>
    </HorizonPage>
  );
}
