/** The company and its team: the account, the profile, the fleet in figures, who works here, invitations and the public page. */
import { useMemo, useState, type FormEvent } from 'react';
import { PublicShowcaseSettings } from '../../components/company/PublicShowcaseSettings';
import { loadAllShipCertificates } from '../../data/browserCertificateStore';
import { CompanyApiError, type CompanyDetail, type CompanyMember } from '../../data/companyApi';
import { computeFleetShowcase } from '../../domain/company/fleetShowcase';
import { computeProfileCompleteness, type CompletenessGap } from '../../domain/company/profileCompleteness';
import { COMPANY_ROLES, roleAtLeast, type CompanyRole } from '../../domain/company/shipFields';
import type { CaelusFeatureFlagMap } from '../../domain/flags/featureFlags';
import { useI18n } from '../../i18n';
import type { SeaPlace } from '../../sea/useSeaHere';
import { CompetitorOverlapCard } from '../../views/FleetStudio/CompetitorOverlapCard';
import { FleetDraftsForCompany } from '../../views/FleetStudio/CompanyWorkspace';
import { useCompanyWorkspace } from '../../views/FleetStudio/useCompanyWorkspace';
import { COMPANY_COPY, PROFILE_KEYS, type CompanyCopy, type ProfileKey } from './companyCopy';
import { HorizonPage, PageField, PageRows, PageSection } from './HorizonPage';
import { useHorizonWords } from './words';

type Workspace = ReturnType<typeof useCompanyWorkspace>;
const FIELD_TYPES: Partial<Record<ProfileKey, string>> = { website: 'url', email: 'email', phone: 'tel' };
const DEFAULT_COLOUR = '#1E3A5F';
/** The page itself needs no word of a change: it reads the same state it changes. */
const nobody = () => undefined;

const isProfileKey = (key: string): key is ProfileKey => (PROFILE_KEYS as readonly string[]).includes(key);

/** What went wrong, in words; a refused form names the fields to look at. */
export function companyProblem(err: unknown, copy: CompanyCopy): string {
  if (!(err instanceof CompanyApiError)) return copy.errors.NETWORK;
  const text = copy.errors[err.code] ?? copy.failed(err.code);
  const fields = Object.keys((err.body.errors as Record<string, string> | undefined) ?? {});
  return fields.length > 0 ? `${text} ${fields.map((f) => (isProfileKey(f) ? copy.fields[f] : f)).join(', ')}` : text;
}

/** Papers and figures of the ships first: a port asks for them. The company's own fields come after. */
const GAP_ORDER: Record<CompletenessGap['kind'], number> = { ship_certificates: 0, ship_data: 1, no_ships: 2, company_field: 3, logo: 4 };
const gapName = (gap: CompletenessGap, copy: CompanyCopy) =>
  gap.kind === 'company_field' ? copy.fields[gap.field as ProfileKey]
  : gap.kind === 'ship_certificates' ? copy.certificates(gap.count)
  : gap.kind === 'ship_data' ? copy.shipData(gap.count)
  : copy.gaps[gap.kind];

export function CompanyPage({ place, flags, onBack }: {
  readonly place: SeaPlace | null;
  readonly flags: CaelusFeatureFlagMap;
  readonly onBack: () => void;
}) {
  const copy = useHorizonWords('company', COMPANY_COPY);
  const ws = useCompanyWorkspace({ onActiveCompanyChange: nobody });
  const [adding, setAdding] = useState(false);
  const [savedId, setSavedId] = useState<string | null>(null);
  const { loading, user, companies, company, role, ships, error } = ws;
  const filled = useMemo(() => {
    if (!company) return null;
    const imosWithCertificates = new Set(loadAllShipCertificates().map((c) => c.imo));
    return computeProfileCompleteness({ company: { ...company }, hasLogo: company.has_logo, ships, imosWithCertificates });
  }, [company, ships]);

  const entering = !user;
  const starting = !entering && (companies.length === 0 || adding);
  const storage = error instanceof CompanyApiError && error.code === 'COMPANY_STORAGE_NOT_CONFIGURED';
  const lost = Boolean(error) && !storage && !entering && !starting && !company;
  const gaps = filled ? [...filled.gaps].sort((a, b) => GAP_ORDER[a.kind] - GAP_ORDER[b.kind]).slice(0, 3).map((g) => gapName(g, copy)) : [];
  const title = loading ? copy.reading : entering ? copy.question : starting ? copy.start : (company?.legal_name ?? (lost ? copy.unread : copy.reading));
  const lead =
    loading ? null
    : entering ? copy.questionLead
    : starting ? copy.startLead
    : lost ? copy.unreadLead
    : !filled ? null
    : filled.percent === 100 ? copy.complete
    : `${copy.percent(filled.percent)} ${copy.missing} ${gaps.join(', ')}${filled.gaps.length > gaps.length ? '…' : '.'}`;

  return (
    <HorizonPage testId="company-page" screen="company_team" title={title} place={place} onBack={onBack} lead={<p data-testid="company-lead">{lead}</p>}>
      {Boolean(error) && <p role="alert" className="hp-late" data-testid="company-workspace-error">{companyProblem(error, copy)}</p>}
      {!loading && entering && <Entrance ws={ws} copy={copy} />}
      {starting && <Start ws={ws} copy={copy} onDone={() => setAdding(false)} onCancel={companies.length > 0 ? () => setAdding(false) : null} />}
      {!entering && !starting && company && role && (
        <>
          <Profile key={`${company.id}:${company.updated_at}`} ws={ws} company={company} canEdit={roleAtLeast(role, 'admin')} saved={savedId === company.id} onSaved={() => setSavedId(company.id)} copy={copy} />
          {ships.length > 0 && <Fleet ws={ws} copy={copy} />}
          <Team ws={ws} role={role} copy={copy} />
          {roleAtLeast(role, 'admin') && <Invitations key={company.id} ws={ws} role={role} copy={copy} />}
          {/* These bring their own words and work; the page only lends them its look. */}
          <PageSection title={copy.work} testId="company-work">
            <div className="hp-old">
              {flags.fleet_drafts && <FleetDraftsForCompany companyId={company.id} role={role} />}
              <CompetitorOverlapCard companyId={company.id} shipCount={ships.length} />
              {flags.public_showcase && <PublicShowcaseSettings companyId={company.id} companyName={company.legal_name} role={role} />}
            </div>
          </PageSection>
        </>
      )}
      {user && (
        <PageSection title={copy.account} testId="company-account">
          <PageRows rows={[{ name: copy.signedIn, value: user.display_name, note: user.email }]} />
          {companies.length > 1 && !starting && (
            <PageField name={copy.company}>
              <select data-testid="company-active-select" value={ws.activeId ?? ''} onChange={(e) => ws.choose(e.target.value)}>
                {companies.map((c) => <option key={c.id} value={c.id}>{`${c.legal_name}, ${copy.roles[c.role][0]}`}</option>)}
              </select>
            </PageField>
          )}
          <div className="hp-row">
            {!starting && <button type="button" className="hp-word" data-testid="company-another" onClick={() => { ws.clearError(); setAdding(true); }}>{copy.another}</button>}
            <button type="button" className="hp-word" data-testid="company-logout-btn" onClick={() => { setAdding(false); void ws.logout(); }}>{copy.signOut}</button>
          </div>
        </PageSection>
      )}
    </HorizonPage>
  );
}

const Pick = <T extends string>({ name, options, value, testId, onChange }: { readonly name: string; readonly options: readonly (readonly [T, string])[]; readonly value: T; readonly testId: string; readonly onChange: (v: T) => void }) => (
  <div className="hp-tabs" role="group" aria-label={name}>
    {options.map(([id, label]) => <button key={id} type="button" data-testid={`${testId}-${id}`} aria-pressed={id === value} onClick={() => onChange(id)}>{label}</button>)}
  </div>
);

function Entrance({ ws, copy }: { readonly ws: Workspace; readonly copy: CompanyCopy }) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [typed, setTyped] = useState({ name: '', email: '', password: '' });
  const fresh = mode === 'register';
  const enter = (e: FormEvent) => {
    e.preventDefault();
    void (fresh ? ws.register(typed.email, typed.password, typed.name) : ws.login(typed.email, typed.password));
  };
  return (
    <PageSection title={copy.account} testId="company-auth">
      <Pick name={copy.account} testId="company-auth-tab" options={[['login', copy.signIn], ['register', copy.newAccount]]} value={mode} onChange={(m) => { ws.clearError(); setMode(m); }} />
      <form data-testid="company-auth-form" onSubmit={enter}>
        <div className="hp-form">
          {fresh && (
            <PageField name={copy.name}>
              <input type="text" required autoComplete="name" data-testid="company-auth-name" value={typed.name} onChange={(e) => setTyped({ ...typed, name: e.target.value })} />
            </PageField>
          )}
          <PageField name={copy.email}>
            <input type="email" required autoComplete="email" data-testid="company-auth-email" value={typed.email} onChange={(e) => setTyped({ ...typed, email: e.target.value })} />
          </PageField>
          <PageField name={copy.password}>
            <input
              type="password"
              required
              minLength={fresh ? 10 : 1}
              autoComplete={fresh ? 'new-password' : 'current-password'}
              placeholder={fresh ? copy.passwordHint : undefined}
              data-testid="company-auth-password"
              value={typed.password}
              onChange={(e) => setTyped({ ...typed, password: e.target.value })}
            />
          </PageField>
        </div>
        <button type="submit" className="hp-act" data-testid="company-auth-submit">{fresh ? copy.open : copy.enter}</button>
      </form>
    </PageSection>
  );
}

function Start({ ws, copy, onDone, onCancel }: { readonly ws: Workspace; readonly copy: CompanyCopy; readonly onDone: () => void; readonly onCancel: (() => void) | null }) {
  const [mode, setMode] = useState<'new' | 'code'>('new');
  const [typed, setTyped] = useState('');
  const joining = mode === 'code';
  const go = (e: FormEvent) => {
    e.preventDefault();
    void (joining ? ws.join(typed) : ws.create({ legal_name: typed.trim(), brand_color: DEFAULT_COLOUR })).then((ok) => {
      if (ok) onDone();
    });
  };
  return (
    <PageSection title={copy.company} note={joining ? null : copy.openNote} testId="company-onboarding">
      <Pick name={copy.company} testId="company-start" options={[['new', copy.newCompany], ['code', copy.haveCode]]} value={mode} onChange={(m) => { ws.clearError(); setTyped(''); setMode(m); }} />
      <form data-testid={joining ? 'company-join-form' : 'company-create-form'} onSubmit={go}>
        <div className="hp-form">
          <PageField name={joining ? copy.code : copy.fields.legal_name}>
            <input type="text" required autoComplete={joining ? 'off' : 'organization'} placeholder={joining ? 'CAE-…' : undefined} data-testid={joining ? 'company-join-code' : 'company-field-legal_name'} value={typed} onChange={(e) => setTyped(e.target.value)} />
          </PageField>
        </div>
        <div className="hp-row">
          <button type="submit" className="hp-act" data-testid="company-start-submit">{joining ? copy.join : copy.openCompany}</button>
          {onCancel && <button type="button" className="hp-word" data-testid="company-start-cancel" onClick={() => { ws.clearError(); onCancel(); }}>{copy.back}</button>}
        </div>
      </form>
    </PageSection>
  );
}

/** Keyed by the company's last change, so that what the server kept is what the fields show. */
function Profile({ ws, company, canEdit, saved, onSaved, copy }: {
  readonly ws: Workspace;
  readonly company: CompanyDetail;
  readonly canEdit: boolean;
  readonly saved: boolean;
  readonly onSaved: () => void;
  readonly copy: CompanyCopy;
}) {
  const [typed, setTyped] = useState<Record<string, string>>(() => ({
    ...Object.fromEntries(PROFILE_KEYS.map((k) => [k, company[k] ?? ''])),
    // A colour nobody chose stays unchosen when the rest is saved.
    brand_color: company.brand_color ?? '',
  }));
  const [saving, setSaving] = useState(false);
  const logo = ws.logoUrl && <img className="hp-logo" src={ws.logoUrl} alt={copy.logoAlt} />;
  if (!canEdit) {
    return (
      <PageSection title={copy.profile} note={copy.profileRead} testId="company-profile-card">
        {logo}
        <PageRows rows={PROFILE_KEYS.map((k) => ({ name: copy.fields[k], value: company[k] || copy.unknown }))} />
      </PageSection>
    );
  }
  const changed = PROFILE_KEYS.some((k) => typed[k] !== (company[k] ?? '')) || typed.brand_color !== (company.brand_color ?? '');
  const save = (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    void ws.update(typed).then((ok) => {
      setSaving(false);
      if (ok) onSaved();
    });
  };
  return (
    <PageSection title={copy.profile} note={copy.profileNote} testId="company-profile-card">
      <form data-testid="company-edit-form" onSubmit={save}>
        <div className="hp-form">
          {PROFILE_KEYS.map((k) => (
            <PageField key={k} name={copy.fields[k]}>
              <input type={FIELD_TYPES[k] ?? 'text'} required={k === 'legal_name'} placeholder={copy.hints[k]} data-testid={`company-field-${k}`} value={typed[k]} onChange={(e) => setTyped({ ...typed, [k]: e.target.value })} />
            </PageField>
          ))}
          <PageField name={copy.colour}>
            <input type="color" data-testid="company-field-brand_color" value={typed.brand_color || DEFAULT_COLOUR} onChange={(e) => setTyped({ ...typed, brand_color: e.target.value })} />
          </PageField>
        </div>
        <div className="hp-row">
          {logo}
          <label className="hp-word">
            {copy.logo}
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              data-testid="company-logo-input"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file) void ws.uploadLogo(file);
              }}
            />
          </label>
        </div>
        <button type="submit" className="hp-act" data-testid="company-edit-form-submit" disabled={!changed || saving}>{copy.save}</button>
        {saved && !changed && <p role="status" data-testid="company-saved">{copy.saved}</p>}
      </form>
    </PageSection>
  );
}

function Fleet({ ws: { ships, company }, copy }: { readonly ws: Workspace; readonly copy: CompanyCopy }) {
  const { locale } = useI18n();
  const f = computeFleetShowcase(ships, new Date().getFullYear());
  const number = (n: number) => n.toLocaleString(locale);
  const list = (items: readonly { name: string; count: number }[]) => items.map((i) => (i.count > 1 ? `${i.name} ×${i.count}` : i.name)).join(', ') || copy.unknown;
  const partly = (known: number) => (known > 0 && known < f.shipCount ? copy.knownFor(known, f.shipCount) : null);
  return (
    <PageSection title={copy.fleet} note={copy.fleetNote} testId="company-fleet-showcase">
      <PageRows
        rows={[
          { name: copy.deadweight, value: f.totalDwt === null ? copy.unknown : `${number(f.totalDwt)} t`, note: partly(f.dwtKnownFor) },
          { name: copy.age, value: f.averageAgeYears === null ? copy.unknown : copy.years(number(f.averageAgeYears)), note: partly(f.ageKnownFor) },
          { name: copy.fields.home_port_unlocode, value: company?.home_port_unlocode || copy.unknown },
          { name: copy.flags, value: list(f.flags.map((x) => ({ name: x.iso2, count: x.count }))) },
          { name: copy.registry, value: list(f.registryPorts) },
          { name: copy.types, value: list(f.shipTypes) },
        ]}
      />
    </PageSection>
  );
}

function Team({ ws, role, copy }: { readonly ws: Workspace; readonly role: CompanyRole; readonly copy: CompanyCopy }) {
  return (
    <PageSection title={copy.team} note={copy.teamNote} testId="company-team">
      <ul className="hp-list">
        {ws.members.map((m) => <Member key={m.user_id} member={m} ws={ws} role={role} copy={copy} />)}
      </ul>
      <PageRows rows={COMPANY_ROLES.map((r) => ({ name: copy.roles[r][0], value: '', note: copy.roles[r][1] }))} />
    </PageSection>
  );
}

function Member({ member: m, ws, role, copy }: { readonly member: CompanyMember; readonly ws: Workspace; readonly role: CompanyRole; readonly copy: CompanyCopy }) {
  const [sure, setSure] = useState(false);
  const self = m.user_id === ws.user?.id;
  const isOwner = role === 'owner';
  const canEdit = roleAtLeast(role, 'admin') && !self && (isOwner || !roleAtLeast(m.role, 'admin'));
  const given = (m.ships ?? []).map((s) => s.id);
  return (
    <li data-testid={`company-member-${m.email}`}>
      {self ? `${m.display_name} (${copy.you})` : m.display_name}
      <small>{`${m.email}, ${copy.roles[m.role][0]}`}</small>
      <small>{m.ships && m.ships.length > 0 ? copy.ships(m.ships.map((s) => s.name).join(', ')) : copy.noShips}</small>
      {canEdit && (
        <PageField name={copy.role}>
          <select data-testid={`company-member-role-${m.email}`} value={m.role} onChange={(e) => void ws.changeRole(m.user_id, e.target.value as CompanyRole)}>
            {COMPANY_ROLES.filter((r) => isOwner || !roleAtLeast(r, 'admin')).map((r) => <option key={r} value={r}>{copy.roles[r][0]}</option>)}
          </select>
        </PageField>
      )}
      <div className="hp-row">
        {roleAtLeast(role, 'fleet_manager') && ws.ships.length > 0 && (
          <details data-testid={`company-member-assign-${m.email}`}>
            <summary className="hp-word">{copy.giveShips}</summary>
            {ws.ships.map((s) => (
              <label key={s.id} className="hp-switch">
                <span>{s.name}<small>{`IMO ${s.imo}`}</small></span>
                <input type="checkbox" role="switch" data-testid={`company-assign-${m.email}-${s.imo}`} checked={given.includes(s.id)} onChange={(e) => void ws.assignShips(m.user_id, e.target.checked ? [...given, s.id] : given.filter((id) => id !== s.id))} />
              </label>
            ))}
          </details>
        )}
        {(canEdit || self) && (
          <button type="button" className="hp-word" data-testid={`company-member-remove-${m.email}`} onClick={() => { if (sure) void ws.removeMember(m.user_id); setSure(!sure); }}>
            {sure ? copy.sure : self ? copy.leave : copy.remove}
          </button>
        )}
      </div>
    </li>
  );
}

function Invitations({ ws, role, copy }: { readonly ws: Workspace; readonly role: CompanyRole; readonly copy: CompanyCopy }) {
  const { locale } = useI18n();
  const [as, setAs] = useState<CompanyRole>('fleet_manager');
  const [note, setNote] = useState('');
  const invite = (e: FormEvent) => {
    e.preventDefault();
    void ws.invite(as, note).then((ok) => {
      if (ok) setNote('');
    });
  };
  const made = ws.newInvite;
  return (
    <PageSection title={copy.invite} note={copy.inviteNote} testId="company-invites">
      <form onSubmit={invite}>
        <div className="hp-form">
          <PageField name={copy.role}>
            <select data-testid="company-invite-role" value={as} onChange={(e) => setAs(e.target.value as CompanyRole)}>
              {COMPANY_ROLES.filter((r) => r !== 'owner' && (role === 'owner' || r !== 'admin')).map((r) => <option key={r} value={r}>{copy.roles[r][0]}</option>)}
            </select>
          </PageField>
          <PageField name={copy.note}>
            <input type="text" autoComplete="off" data-testid="company-invite-note" value={note} onChange={(e) => setNote(e.target.value)} />
          </PageField>
        </div>
        <button type="submit" className="hp-word" data-testid="company-invite-create">{copy.makeCode}</button>
      </form>
      {made?.code && (
        <div className="hp-paper" data-testid="company-invite-code" role="status"><strong>{made.code}</strong>{`${copy.roles[made.role][0]}. ${copy.codeOnce}`}</div>
      )}
      {ws.invites.length > 0 && (
        <>
          <p>{copy.pending}</p>
          <ul className="hp-list">
            {ws.invites.map((i) => (
              <li key={i.id} data-testid={`company-invite-${i.id}`}>
                {i.note ? `${i.note}, ${copy.roles[i.role][0]}` : copy.roles[i.role][0]}
                <small>{copy.until(new Date(i.expires_at).toLocaleDateString(locale, { day: 'numeric', month: 'long' }))}</small>
                <button type="button" className="hp-word" data-testid={`company-invite-revoke-${i.id}`} onClick={() => void ws.revokeInvite(i.id)}>{copy.cancel}</button>
              </li>
            ))}
          </ul>
        </>
      )}
    </PageSection>
  );
}
