import React, { useCallback, useEffect, useState } from 'react';
import { Building2, KeyRound, LogOut, Trash2, UserPlus, Users } from 'lucide-react';
import { useI18n } from '../../i18n';
import {
  CompanyApiError,
  companyApi,
  type ApiUser,
  type CompanyDetail,
  type CompanyInvite,
  type CompanyMember,
  type MyCompany,
} from '../../data/companyApi';
import { COMPANY_ROLES, roleAtLeast, type CompanyRole } from '../../domain/company/shipFields';
import { computeProfileCompleteness, type CompletenessGap } from '../../domain/company/profileCompleteness';
import { activeCompanyBrandStore } from '../../domain/company/whiteLabelTheme';
import { computeFleetShowcase } from '../../domain/company/fleetShowcase';
import { readBrowserFeatureFlags } from '../../domain/flags/featureFlags';
import { PublicShowcaseSettings } from '../../components/company/PublicShowcaseSettings';
import { FleetDraftsPanel, type FleetDraftsApi } from '../../components/fleet/FleetDraftsPanel';
import { fetchLiveTrafficVessels } from '../../services/liveMaritimeFeeds';
import { loadAllShipCertificates } from '../../data/browserCertificateStore';
import { loadKnownUnlocodes } from '../../data/knownUnlocodes';
import type { ApiShip } from '../../data/companyApi';
import { CompetitorOverlapCard } from './CompetitorOverlapCard';

/**
 * Company ecosystem, stage 1 of Fleet Studio: sign in, set up the company profile,
 * and manage who works in it (owner / admin / fleet manager / viewer).
 * Everything is stored server-side (Cloudflare D1); nothing is pre-filled from a list.
 */

type Copy = {
  signIn: string; register: string; email: string; password: string; displayName: string; submitSignIn: string; submitRegister: string;
  passwordHint: string; signedInAs: string; logout: string; noCompany: string; createCompany: string; joinCompany: string; inviteCode: string; join: string;
  legalName: string; shortCode: string; country: string; city: string; address: string; homePort: string; imoCompanyNo: string; taxNo: string;
  website: string; companyEmail: string; phone: string; brandColor: string; logo: string; save: string; saved: string; edit: string; cancel: string;
  activeCompany: string; team: string; invite: string; inviteNote: string; createInvite: string; inviteShownOnce: string; pendingInvites: string;
  revoke: string; remove: string; leave: string; yourRole: string; anotherCompany: string; storageMissing: string; profile: string; expires: string;
  memberShips: string; noMemberShips: string; assignShips: string; imoLabel: string;
  showcase: string; totalDwt: string; avgAge: string; years: string; knownFor: string; unknown: string; flags: string; registryPorts: string; shipTypes: string; homePortShort: string; numberLocale: string;
  roles: Record<CompanyRole, string>; roleHelp: Record<CompanyRole, string>; errors: Record<string, string>;
  completeness: string; completenessDone: string; missingLogo: string; missingShips: string; shipsMissingCerts: string; shipsMissingData: string; emptyField: string;
};

const COPY: Record<'tr' | 'en', Copy> = {
  tr: {
    signIn: 'Giriş yap', register: 'Hesap oluştur', email: 'E-posta', password: 'Şifre', displayName: 'Ad soyad', submitSignIn: 'Giriş yap', submitRegister: 'Hesabı oluştur',
    passwordHint: 'En az 10 karakter', signedInAs: 'Oturum', logout: 'Çıkış', noCompany: 'Henüz bir şirkete bağlı değilsiniz. Şirket profilinizi kurun ya da size verilen davet koduyla katılın.',
    createCompany: 'Şirket profili kur', joinCompany: 'Davet koduyla katıl', inviteCode: 'Davet kodu (CAE-...)', join: 'Katıl',
    legalName: 'Resmi şirket adı', shortCode: 'Kısa kod', country: 'Ülke (ISO, örn. TR)', city: 'Şehir', address: 'Adres', homePort: 'Ana liman (UN/LOCODE, örn. TRIST)',
    imoCompanyNo: 'IMO şirket numarası (7 hane)', taxNo: 'Vergi no', website: 'Web sitesi (https://...)', companyEmail: 'Şirket e-postası', phone: 'Telefon', brandColor: 'Marka rengi', logo: 'Logo',
    save: 'Kaydet', saved: 'Kaydedildi', edit: 'Profili düzenle', cancel: 'Vazgeç', activeCompany: 'Şirket', team: 'Ekip ve roller', invite: 'Kişi davet et', inviteNote: 'Not (örn. kişinin adı)',
    createInvite: 'Davet kodu oluştur', inviteShownOnce: 'Bu kodu davet ettiğiniz kişiye iletin. Kod yalnızca şimdi gösterilir, 14 gün geçerlidir.', pendingInvites: 'Bekleyen davetler',
    revoke: 'İptal', remove: 'Çıkar', leave: 'Şirketten ayrıl', yourRole: 'Rolünüz', anotherCompany: 'Başka şirket kur / katıl', storageMissing: 'Şirket veritabanı bu sunucuda bağlı değil.',
    profile: 'Şirket profili', expires: 'son',
    memberShips: 'Sorumlu olduğu gemiler', noMemberShips: 'Gemi atanmadı', assignShips: 'Gemi ata', imoLabel: 'IMO',
    showcase: 'Filo vitrini', totalDwt: 'Toplam DWT', avgAge: 'Ortalama filo yaşı', years: 'yıl', knownFor: '{k}/{n} gemide girilmiş', unknown: 'bilinmiyor',
    flags: 'Bayraklar', registryPorts: 'Sicil limanları', shipTypes: 'Gemi tipleri', homePortShort: 'Ana liman', numberLocale: 'tr-TR',
    completeness: 'Profil', completenessDone: 'Profil tamam', missingLogo: 'logo yok', missingShips: 'henüz gemi yok', shipsMissingCerts: '{n} geminin sertifikası eksik',
    shipsMissingData: '{n} geminin temel bilgisi eksik', emptyField: '{field} boş',
    roles: { owner: 'Sahip', admin: 'Yönetici', fleet_manager: 'Filo sorumlusu', viewer: 'İzleyici' },
    roleHelp: {
      owner: 'Her şey; yöneticileri atar, şirketi silebilir',
      admin: 'Şirket profili, ekip ve davetler; gemileri siler',
      fleet_manager: 'Gemi bilgilerini ve fotoğraflarını girer, düzenler',
      viewer: 'Şirketi ve filoyu yalnızca görüntüler',
    },
    errors: {
      WRONG_EMAIL_OR_PASSWORD: 'E-posta veya şifre hatalı.', EMAIL_ALREADY_REGISTERED: 'Bu e-posta zaten kayıtlı, giriş yapın.', VALIDATION_FAILED: 'Bazı alanlar hatalı.',
      INVITE_NOT_VALID: 'Davet kodu geçersiz, kullanılmış ya da süresi dolmuş.', ALREADY_A_MEMBER: 'Zaten bu şirketin üyesisiniz.', COMPANY_NEEDS_AN_OWNER: 'Şirketin en az bir sahibi kalmalı.',
      ONLY_OWNER_CAN_CHANGE_ADMINS: 'Yöneticileri yalnızca şirket sahibi değiştirebilir.', ONLY_OWNER_CAN_INVITE_ADMINS: 'Yönetici davetini yalnızca şirket sahibi yapabilir.',
      ROLE_TOO_LOW: 'Bu işlem için rolünüz yetmiyor.', COMPANY_STORAGE_NOT_CONFIGURED: 'Şirket veritabanı bu sunucuda bağlı değil.', IMAGE_MUST_BE_JPEG_PNG_OR_WEBP: 'Logo JPG, PNG veya WebP olmalı.',
      IMAGE_TOO_LARGE: 'Dosya çok büyük.', NETWORK: 'Sunucuya ulaşılamadı.', SHIP_NOT_IN_COMPANY: 'Bu gemi şirketin filosunda değil.',
    },
  },
  en: {
    signIn: 'Sign in', register: 'Create account', email: 'Email', password: 'Password', displayName: 'Full name', submitSignIn: 'Sign in', submitRegister: 'Create account',
    passwordHint: 'At least 10 characters', signedInAs: 'Signed in', logout: 'Sign out', noCompany: 'You are not in a company yet. Set up your company profile, or join with an invite code you were given.',
    createCompany: 'Set up company profile', joinCompany: 'Join with invite code', inviteCode: 'Invite code (CAE-...)', join: 'Join',
    legalName: 'Legal company name', shortCode: 'Short code', country: 'Country (ISO, e.g. TR)', city: 'City', address: 'Address', homePort: 'Home port (UN/LOCODE, e.g. TRIST)',
    imoCompanyNo: 'IMO company number (7 digits)', taxNo: 'Tax number', website: 'Website (https://...)', companyEmail: 'Company email', phone: 'Phone', brandColor: 'Brand colour', logo: 'Logo',
    save: 'Save', saved: 'Saved', edit: 'Edit profile', cancel: 'Cancel', activeCompany: 'Company', team: 'Team and roles', invite: 'Invite someone', inviteNote: 'Note (e.g. their name)',
    createInvite: 'Create invite code', inviteShownOnce: 'Send this code to the person you invited. It is shown only now and is valid for 14 days.', pendingInvites: 'Pending invites',
    revoke: 'Revoke', remove: 'Remove', leave: 'Leave company', yourRole: 'Your role', anotherCompany: 'Set up / join another company', storageMissing: 'The company database is not connected on this server.',
    profile: 'Company profile', expires: 'until',
    memberShips: 'Ships looked after', noMemberShips: 'No ship assigned', assignShips: 'Assign ships', imoLabel: 'IMO',
    showcase: 'Fleet showcase', totalDwt: 'Total DWT', avgAge: 'Average fleet age', years: 'yrs', knownFor: 'entered for {k} of {n} ships', unknown: 'unknown',
    flags: 'Flags', registryPorts: 'Ports of registry', shipTypes: 'Ship types', homePortShort: 'Home port', numberLocale: 'en-GB',
    completeness: 'Profile', completenessDone: 'Profile complete', missingLogo: 'no logo', missingShips: 'no ships yet', shipsMissingCerts: '{n} ship(s) missing certificates',
    shipsMissingData: '{n} ship(s) missing key details', emptyField: '{field} empty',
    roles: { owner: 'Owner', admin: 'Admin', fleet_manager: 'Fleet manager', viewer: 'Viewer' },
    roleHelp: {
      owner: 'Everything; appoints admins, can delete the company',
      admin: 'Company profile, team and invites; can delete ships',
      fleet_manager: 'Enters and edits ship details and photos',
      viewer: 'Can only view the company and fleet',
    },
    errors: {
      WRONG_EMAIL_OR_PASSWORD: 'Wrong email or password.', EMAIL_ALREADY_REGISTERED: 'This email is already registered, sign in instead.', VALIDATION_FAILED: 'Some fields are not valid.',
      INVITE_NOT_VALID: 'The invite code is invalid, used or expired.', ALREADY_A_MEMBER: 'You are already a member of this company.', COMPANY_NEEDS_AN_OWNER: 'The company must keep at least one owner.',
      ONLY_OWNER_CAN_CHANGE_ADMINS: 'Only the owner can change admins.', ONLY_OWNER_CAN_INVITE_ADMINS: 'Only the owner can invite admins.',
      ROLE_TOO_LOW: 'Your role does not allow this.', COMPANY_STORAGE_NOT_CONFIGURED: 'The company database is not connected on this server.', IMAGE_MUST_BE_JPEG_PNG_OR_WEBP: 'The logo must be JPG, PNG or WebP.',
      IMAGE_TOO_LARGE: 'The file is too large.', NETWORK: 'Could not reach the server.', SHIP_NOT_IN_COMPANY: 'That ship is not in this company fleet.',
    },
  },
};

export function useCompanyCopy(): Copy {
  const { locale } = useI18n();
  return locale.startsWith('tr') ? COPY.tr : COPY.en;
}

export function describeApiError(err: unknown, copy: Copy): string {
  if (err instanceof CompanyApiError) {
    const fieldErrors = err.body.errors as Record<string, string> | undefined;
    const base = copy.errors[err.code] ?? err.code;
    return fieldErrors ? `${base} (${Object.keys(fieldErrors).join(', ')})` : base;
  }
  return copy.errors.NETWORK;
}

export interface ActiveCompanyContext {
  user: ApiUser;
  company: CompanyDetail;
  role: CompanyRole;
  logoDataUrl: string | null;
}

const COMPANY_FORM_FIELDS: Array<{ key: string; label: keyof Copy; required?: boolean; type?: string }> = [
  { key: 'legal_name', label: 'legalName', required: true },
  { key: 'short_code', label: 'shortCode' },
  { key: 'country_iso2', label: 'country' },
  { key: 'city', label: 'city' },
  { key: 'address', label: 'address' },
  { key: 'home_port_unlocode', label: 'homePort' },
  { key: 'imo_company_number', label: 'imoCompanyNo' },
  { key: 'tax_number', label: 'taxNo' },
  { key: 'website', label: 'website', type: 'url' },
  { key: 'email', label: 'companyEmail', type: 'email' },
  { key: 'phone', label: 'phone', type: 'tel' },
];

const FIELD_LABEL: Record<string, keyof Copy> = {
  legal_name: 'legalName', country_iso2: 'country', city: 'city', address: 'address', home_port_unlocode: 'homePort',
  website: 'website', email: 'companyEmail', phone: 'phone',
};

function describeGap(gap: CompletenessGap, copy: Copy): string {
  switch (gap.kind) {
    case 'company_field': {
      const label = String(copy[FIELD_LABEL[gap.field] ?? 'legalName']).replace(/\s*\(.*\)$/, '');
      return copy.emptyField.replace('{field}', label);
    }
    case 'logo':
      return copy.missingLogo;
    case 'no_ships':
      return copy.missingShips;
    case 'ship_certificates':
      return copy.shipsMissingCerts.replace('{n}', String(gap.count));
    case 'ship_data':
      return copy.shipsMissingData.replace('{n}', String(gap.count));
  }
}

/** Prompt 22.6: "Profil %60 · 3 geminin sertifikası eksik", from what the company entered. */
/** Prompt 22.7: two-letter avatar from the member's own name, no photo invented. */
export function memberInitials(name: string, fallback: string): string {
  const parts = (name || fallback).trim().split(/\s+/).filter(Boolean);
  const letters = parts.length > 1 ? [parts[0][0], parts[parts.length - 1][0]] : [...(parts[0] ?? '?')].slice(0, 2);
  return letters.join('').toLocaleUpperCase('tr');
}

export const ProfileCompletenessMeter: React.FC<{ company: Record<string, unknown>; hasLogo: boolean; ships: ApiShip[]; copy: Copy }> = ({ company, hasLogo, ships, copy }) => {
  const imos = new Set(loadAllShipCertificates().map((c) => c.imo));
  const r = computeProfileCompleteness({ company, hasLogo, ships, imosWithCertificates: imos });
  // Fleet gaps first: they block port entry; then the company fields.
  const order = (g: CompletenessGap) => (g.kind === 'ship_certificates' ? 0 : g.kind === 'ship_data' ? 1 : g.kind === 'no_ships' ? 2 : g.kind === 'logo' ? 4 : 3);
  const gaps = [...r.gaps].sort((a, b) => order(a) - order(b));
  const shown = gaps.slice(0, 3).map((g) => describeGap(g, copy));
  return (
    <div data-testid="company-profile-completeness" data-percent={r.percent} style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px', color: '#E5E5E5' }}>
        <strong className="caelus-telemetry-num">{r.percent === 100 ? copy.completenessDone : `${copy.completeness} %${r.percent}`}</strong>
        {shown.length > 0 && <span style={{ color: '#A3A3A3' }}>{shown.join(' · ')}{gaps.length > 3 ? ' …' : ''}</span>}
      </div>
      <div role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={r.percent} aria-label={copy.completeness} style={{ height: '4px', background: '#1A1A1A' }}>
        <div style={{ width: `${r.percent}%`, height: '100%', background: r.percent === 100 ? '#10B981' : '#C9A227' }} />
      </div>
    </div>
  );
};

/** Prompt 27 (Part B.2 / 24.2): the review list wired to the company API, certificates and live AIS. */
const FleetDraftsForCompany: React.FC<{ companyId: string; role: CompanyRole }> = ({ companyId, role }) => {
  const api = React.useMemo<FleetDraftsApi>(
    () => ({
      list: async () => (await companyApi.fleetDrafts(companyId)).drafts,
      submit: async (drafts) => {
        const r = await companyApi.submitFleetDrafts(companyId, drafts);
        return { drafts: r.drafts, added: r.added ?? 0 };
      },
      decide: async (id, decision, taskTitle) => (await companyApi.decideFleetDraft(companyId, id, decision, taskTitle)).drafts,
      ships: async () =>
        (await companyApi.ships(companyId)).ships.map((s) => ({
          id: s.id,
          imo: s.imo,
          mmsi: s.mmsi === null || s.mmsi === undefined ? null : String(s.mmsi),
          status: (s.status as string | null | undefined) ?? null,
        })),
      certificates: () => loadAllShipCertificates(),
      knownPorts: loadKnownUnlocodes,
      sightings: async () => {
        const live = await fetchLiveTrafficVessels();
        // A recorded replay is not the ship's current destination.
        if (live.isOfflineCache) return [];
        return live.vessels.map((v) => ({
          mmsi: v.mmsi,
          destination: v.destination || null,
          reportedAtUtc: v.reported_at_utc ?? v.fetched_at,
          source: v.source_name,
        }));
      },
    }),
    [companyId]
  );
  return <FleetDraftsPanel api={api} role={role} />;
};

/** Prompt 22.3: the company's showcase figures, only from ships it entered; gaps read as unknown. */
export const FleetShowcaseCard: React.FC<{ ships: ApiShip[]; homePort: string | null; currentYear: number; copy: Copy }> = ({ ships, homePort, currentYear, copy }) => {
  const f = computeFleetShowcase(ships, currentYear);
  const nf = new Intl.NumberFormat(copy.numberLocale);
  const known = (k: number) => (k < f.shipCount ? ` (${copy.knownFor.replace('{k}', String(k)).replace('{n}', String(f.shipCount))})` : '');
  const list = (items: Array<{ name: string; count: number }>) =>
    items.length ? items.map((i) => (i.count > 1 ? `${i.name} ×${i.count}` : i.name)).join(' · ') : copy.unknown;
  const stat = (testId: string, label: string, value: string, note: string) => (
    <div data-testid={testId} style={{ flex: '1 1 140px', display: 'flex', flexDirection: 'column', gap: '2px' }}>
      <span style={{ fontSize: '11px', color: '#A3A3A3' }}>{label}</span>
      <strong className="caelus-telemetry-num" style={{ fontSize: '16px', color: '#FFFFFF' }}>{value}</strong>
      {note && <span style={{ fontSize: '11px', color: '#737373' }}>{note}</span>}
    </div>
  );
  return (
    <section data-testid="company-fleet-showcase" style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
      <span className="caelus-label-xs">{copy.showcase}</span>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px' }}>
        {stat('showcase-total-dwt', copy.totalDwt, f.totalDwt === null ? copy.unknown : `${nf.format(f.totalDwt)} t`, f.totalDwt === null ? '' : known(f.dwtKnownFor))}
        {stat('showcase-average-age', copy.avgAge, f.averageAgeYears === null ? copy.unknown : `${nf.format(f.averageAgeYears)} ${copy.years}`, f.averageAgeYears === null ? '' : known(f.ageKnownFor))}
        {stat('showcase-home-port', copy.homePortShort, homePort || copy.unknown, '')}
      </div>
      <div style={{ fontSize: '12px', color: '#D4D4D4', lineHeight: 1.6 }}>
        <div data-testid="showcase-flags">{copy.flags}: {list(f.flags.map((x) => ({ name: x.iso2, count: x.count })))}</div>
        <div data-testid="showcase-registry-ports">{copy.registryPorts}: {list(f.registryPorts)}</div>
        <div data-testid="showcase-ship-types">{copy.shipTypes}: {list(f.shipTypes)}</div>
      </div>
    </section>
  );
};

const box: React.CSSProperties = { border: '1px solid #262626', padding: '10px', display: 'flex', flexDirection: 'column', gap: '8px', background: '#05080F' };
const row: React.CSSProperties = { display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' };
const input: React.CSSProperties = { fontSize: '12px', borderRadius: '0px', flex: '1 1 160px', minWidth: 0 };
/** for inputs stacked in a column (a flex-basis there would become the height) */
const inputCol: React.CSSProperties = { fontSize: '12px', borderRadius: '0px', width: '100%', minWidth: 0, boxSizing: 'border-box' };
const btn: React.CSSProperties = { padding: '6px 12px', fontSize: '12px', fontWeight: 700, borderRadius: '0px', whiteSpace: 'nowrap' };

function blobToDataUrl(b: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(b);
  });
}

function CompanyForm({
  copy,
  initial,
  submitLabel,
  onSubmit,
  onCancel,
  testId,
}: {
  copy: Copy;
  initial: Record<string, string>;
  submitLabel: string;
  onSubmit: (values: Record<string, string>) => Promise<void>;
  onCancel?: () => void;
  testId: string;
}) {
  const [values, setValues] = useState<Record<string, string>>(initial);
  const [busy, setBusy] = useState(false);
  return (
    <form
      data-testid={testId}
      onSubmit={(e) => {
        e.preventDefault();
        setBusy(true);
        void onSubmit(values).finally(() => setBusy(false));
      }}
      style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}
    >
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))', gap: '6px' }}>
        {COMPANY_FORM_FIELDS.map((f) => (
          <label key={f.key} style={{ display: 'flex', flexDirection: 'column', gap: '2px', fontSize: '12px', color: '#A3A3A3' }}>
            {copy[f.label] as string}
            <input
              data-testid={`company-field-${f.key}`}
              className="caelus-input"
              type={f.type ?? 'text'}
              required={f.required}
              value={values[f.key] ?? ''}
              onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}
              style={inputCol}
            />
          </label>
        ))}
        <label style={{ display: 'flex', flexDirection: 'column', gap: '2px', fontSize: '12px', color: '#A3A3A3' }}>
          {copy.brandColor}
          <input
            data-testid="company-field-brand_color"
            type="color"
            value={values.brand_color || '#1E3A5F'}
            onChange={(e) => setValues((v) => ({ ...v, brand_color: e.target.value }))}
            style={{ height: '30px', borderRadius: 0, border: '1px solid #262626', background: 'transparent' }}
          />
        </label>
      </div>
      <div style={row}>
        <button type="submit" disabled={busy} className="caelus-btn-primary" data-testid={`${testId}-submit`} style={btn}>
          {submitLabel}
        </button>
        {onCancel && (
          <button type="button" className="caelus-btn-ghost" onClick={onCancel} style={btn}>
            {copy.cancel}
          </button>
        )}
      </div>
    </form>
  );
}

export const CompanyWorkspace: React.FC<{
  /** Ships of the active company when Fleet Studio already has them (kept in step with the registry). */
  fleetShips?: ApiShip[];
  onActiveCompanyChange: (ctx: ActiveCompanyContext | null) => void;
  onNotify?: (msg: string) => void;
}> = ({ fleetShips, onActiveCompanyChange, onNotify }) => {
  const copy = useCompanyCopy();
  const [ships, setShips] = useState<ApiShip[]>([]);
  const [loading, setLoading] = useState(true);
  const [user, setUser] = useState<ApiUser | null>(null);
  const [companies, setCompanies] = useState<MyCompany[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [company, setCompany] = useState<CompanyDetail | null>(null);
  const [role, setRole] = useState<CompanyRole | null>(null);
  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  const [members, setMembers] = useState<CompanyMember[]>([]);
  const [invites, setInvites] = useState<CompanyInvite[]>([]);
  const [newInvite, setNewInvite] = useState<CompanyInvite | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [auth, setAuth] = useState({ email: '', password: '', display_name: '' });
  const [inviteCode, setInviteCode] = useState('');
  const [inviteRole, setInviteRole] = useState<CompanyRole>('fleet_manager');
  const [inviteNote, setInviteNote] = useState('');
  const [editing, setEditing] = useState(false);
  const [addingCompany, setAddingCompany] = useState(false);

  const fail = useCallback((e: unknown) => setError(describeApiError(e, copy)), [copy]);

  const refreshMe = useCallback(async (preferId?: string | null) => {
    const me = await companyApi.me();
    setUser(me.user);
    setCompanies(me.companies);
    const next = preferId ?? null;
    setActiveId((cur) => {
      const want = next ?? cur;
      if (want && me.companies.some((c) => c.id === want)) return want;
      return me.companies[0]?.id ?? null;
    });
  }, []);

  useEffect(() => {
    void refreshMe()
      .catch(fail)
      .finally(() => setLoading(false));
  }, [refreshMe, fail]);

  // Load the active company, its team and logo; tell Fleet Studio which company is active.
  useEffect(() => {
    if (!user || !activeId) {
      setCompany(null);
      setRole(null);
      onActiveCompanyChange(null);
      activeCompanyBrandStore.set(null);
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const { company: detail, role: myRole } = await companyApi.getCompany(activeId);
        if (cancelled) return;
        setCompany(detail);
        setRole(myRole);
        let logoDataUrl: string | null = null;
        if (detail.has_logo) {
          const res = await fetch(companyApi.logoUrl(detail.id, detail.updated_at), { credentials: 'same-origin' });
          if (res.ok) logoDataUrl = await blobToDataUrl(await res.blob());
        }
        if (cancelled) return;
        setLogoUrl(logoDataUrl);
        onActiveCompanyChange({ user, company: detail, role: myRole, logoDataUrl });
        activeCompanyBrandStore.set({
          companyId: detail.id,
          legalName: detail.legal_name,
          shortCode: detail.short_code,
          brandColor: detail.brand_color,
          accentColor: detail.accent_color,
          logoUrl: logoDataUrl ?? (detail.has_logo ? companyApi.logoUrl(detail.id, detail.updated_at) : null),
        });
        const m = await companyApi.members(activeId);
        if (!cancelled) setMembers(m.members);
        // Ships only feed the completeness meter; a failure here must not hide the profile.
        const fleet = await companyApi.ships(activeId).catch(() => null);
        if (!cancelled && fleet) setShips(fleet.ships);
        if (roleAtLeast(myRole, 'admin')) {
          const inv = await companyApi.invites(activeId);
          if (!cancelled) setInvites(inv.invites);
        } else setInvites([]);
      } catch (e) {
        if (!cancelled) fail(e);
      }
    })();
    return () => {
      cancelled = true;
    };
    // onActiveCompanyChange is a parent callback; re-running on its identity would loop.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, activeId, fail]);

  useEffect(() => {
    if (fleetShips) setShips(fleetShips);
  }, [fleetShips]);

  const run = async (fn: () => Promise<void>) => {
    setError(null);
    try {
      await fn();
    } catch (e) {
      fail(e);
    }
  };

  if (loading) {
    return <div data-testid="company-workspace-loading" style={{ fontSize: '12px', color: '#A3A3A3' }}>…</div>;
  }

  const errorNode = error && (
    <div data-testid="company-workspace-error" role="alert" style={{ fontSize: '12px', color: '#F87171' }}>
      {error}
    </div>
  );

  if (!user) {
    return (
      <div data-testid="company-auth" style={box}>
        <div style={row}>
          {(['login', 'register'] as const).map((m) => (
            <button
              key={m}
              type="button"
              data-testid={`company-auth-tab-${m}`}
              className={authMode === m ? 'caelus-btn-primary' : 'caelus-btn-ghost'}
              onClick={() => setAuthMode(m)}
              style={btn}
            >
              {m === 'login' ? copy.signIn : copy.register}
            </button>
          ))}
        </div>
        <form
          data-testid="company-auth-form"
          onSubmit={(e) => {
            e.preventDefault();
            void run(async () => {
              const r =
                authMode === 'login'
                  ? await companyApi.login(auth.email, auth.password)
                  : await companyApi.register(auth.email, auth.password, auth.display_name);
              setAuth({ email: '', password: '', display_name: '' });
              setUser(r.user);
              setCompanies(r.companies);
              setActiveId(r.companies[0]?.id ?? null);
            });
          }}
          style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}
        >
          {authMode === 'register' && (
            <input data-testid="company-auth-name" className="caelus-input" required placeholder={copy.displayName} value={auth.display_name} onChange={(e) => setAuth({ ...auth, display_name: e.target.value })} style={inputCol} />
          )}
          <input data-testid="company-auth-email" className="caelus-input" type="email" required autoComplete="email" placeholder={copy.email} value={auth.email} onChange={(e) => setAuth({ ...auth, email: e.target.value })} style={inputCol} />
          <input
            data-testid="company-auth-password"
            className="caelus-input"
            type="password"
            required
            minLength={authMode === 'register' ? 10 : 1}
            autoComplete={authMode === 'login' ? 'current-password' : 'new-password'}
            placeholder={authMode === 'register' ? `${copy.password} · ${copy.passwordHint}` : copy.password}
            value={auth.password}
            onChange={(e) => setAuth({ ...auth, password: e.target.value })}
            style={inputCol}
          />
          <button type="submit" data-testid="company-auth-submit" className="caelus-btn-primary" style={btn}>
            {authMode === 'login' ? copy.submitSignIn : copy.submitRegister}
          </button>
        </form>
        {errorNode}
      </div>
    );
  }

  const joinForm = (
    <form
      data-testid="company-join-form"
      onSubmit={(e) => {
        e.preventDefault();
        void run(async () => {
          const r = await companyApi.acceptInvite(inviteCode.trim());
          setInviteCode('');
          setAddingCompany(false);
          await refreshMe(r.company.id);
          onNotify?.(r.company.legal_name);
        });
      }}
      style={row}
    >
      <KeyRound size={13} color="#A3A3A3" />
      <input data-testid="company-join-code" className="caelus-input caelus-telemetry-num" required placeholder={copy.inviteCode} value={inviteCode} onChange={(e) => setInviteCode(e.target.value)} style={input} />
      <button type="submit" className="caelus-btn-ghost" style={btn}>
        {copy.join}
      </button>
    </form>
  );

  const createForm = (
    <CompanyForm
      copy={copy}
      testId="company-create-form"
      initial={{ brand_color: '#1E3A5F' }}
      submitLabel={copy.createCompany}
      onCancel={companies.length ? () => setAddingCompany(false) : undefined}
      onSubmit={(values) =>
        run(async () => {
          const r = await companyApi.createCompany(values);
          setAddingCompany(false);
          await refreshMe(r.company.id);
          onNotify?.(r.company.legal_name);
        })
      }
    />
  );

  const header = (
    <div style={{ ...row, justifyContent: 'space-between', fontSize: '12px', color: '#A3A3A3' }}>
      <span data-testid="company-signed-in-user">
        {copy.signedInAs}: <strong style={{ color: '#FFFFFF' }}>{user.display_name}</strong> · {user.email}
      </span>
      <button
        type="button"
        data-testid="company-logout-btn"
        className="caelus-btn-ghost"
        onClick={() =>
          void run(async () => {
            await companyApi.logout();
            setUser(null);
            setCompanies([]);
            setActiveId(null);
          })
        }
        style={{ ...btn, display: 'inline-flex', gap: '4px', alignItems: 'center' }}
      >
        <LogOut size={11} /> {copy.logout}
      </button>
    </div>
  );

  if (!companies.length || addingCompany) {
    return (
      <div data-testid="company-onboarding" style={box}>
        {header}
        {!companies.length && <div style={{ fontSize: '12px', color: '#D4D4D4' }}>{copy.noCompany}</div>}
        <span className="caelus-label-xs">{copy.createCompany}</span>
        {createForm}
        <span className="caelus-label-xs">{copy.joinCompany}</span>
        {joinForm}
        {errorNode}
      </div>
    );
  }

  const isAdmin = role ? roleAtLeast(role, 'admin') : false;
  // Prompt 27 (Part B.5 / 24.7): public verified fleet showcase settings.
  const publicShowcaseOn = readBrowserFeatureFlags().public_showcase;
  // Prompt 27 (Part B.2 / 24.2): drafts the app prepares from the fleet's records.
  const fleetDraftsOn = readBrowserFeatureFlags().fleet_drafts;
  const isOwner = role === 'owner';
  const canAssignShips = role ? roleAtLeast(role, 'fleet_manager') : false;

  return (
    <div data-testid="company-workspace" style={box}>
      {header}
      <div style={row}>
        <Building2 size={14} color="#FFFFFF" />
        {companies.length > 1 ? (
          <select
            data-testid="company-active-select"
            className="caelus-input"
            value={activeId ?? ''}
            onChange={(e) => setActiveId(e.target.value)}
            style={input}
          >
            {companies.map((c) => (
              <option key={c.id} value={c.id}>
                {c.legal_name} · {copy.roles[c.role]}
              </option>
            ))}
          </select>
        ) : (
          <strong data-testid="company-active-name" style={{ fontSize: '13px', color: '#FFFFFF' }}>
            {company?.legal_name ?? companies[0].legal_name}
          </strong>
        )}
        {role && (
          <span data-testid="company-my-role" className="caelus-telemetry-num" style={{ fontSize: '12px', border: '1px solid #404040', padding: '2px 6px', color: '#E5E5E5' }}>
            {copy.yourRole}: {copy.roles[role]}
          </span>
        )}
        <button type="button" className="caelus-btn-ghost" onClick={() => setAddingCompany(true)} style={btn}>
          {copy.anotherCompany}
        </button>
      </div>

      {company && !editing && (
        <div data-testid="company-profile-card" style={{ display: 'flex', gap: '10px', alignItems: 'flex-start', borderLeft: `3px solid ${company.brand_color ?? '#404040'}`, paddingLeft: '8px' }}>
          {logoUrl && <img src={logoUrl} alt={copy.logo} style={{ width: 48, height: 48, objectFit: 'contain', background: '#FFFFFF' }} />}
          <div style={{ fontSize: '12px', color: '#D4D4D4', lineHeight: 1.6, flex: 1 }}>
            {[
              company.short_code,
              [company.city, company.country_iso2].filter(Boolean).join(', '),
              company.home_port_unlocode,
              company.imo_company_number ? `IMO ${company.imo_company_number}` : null,
              company.tax_number,
            ]
              .filter(Boolean)
              .join(' · ')}
            {company.address && <div>{company.address}</div>}
            <div>{[company.website, company.email, company.phone].filter(Boolean).join(' · ')}</div>
          </div>
          {isAdmin && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
              <button type="button" data-testid="company-edit-btn" className="caelus-btn-ghost" onClick={() => setEditing(true)} style={btn}>
                {copy.edit}
              </button>
              <label className="caelus-btn-ghost" style={{ ...btn, cursor: 'pointer', textAlign: 'center' }}>
                {copy.logo}
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  data-testid="company-logo-input"
                  style={{ display: 'none' }}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f && company)
                      void run(async () => {
                        const r = await companyApi.uploadLogo(company.id, f);
                        setCompany(r.company);
                        const dataUrl = await blobToDataUrl(f);
                        setLogoUrl(dataUrl);
                        if (role) onActiveCompanyChange({ user, company: r.company, role, logoDataUrl: dataUrl });
                      });
                  }}
                />
              </label>
            </div>
          )}
        </div>
      )}

      {company && !editing && ships.length > 0 && (
        <FleetShowcaseCard ships={ships} homePort={company.home_port_unlocode ?? null} currentYear={new Date().getFullYear()} copy={copy} />
      )}

      {company && !editing && (
        <ProfileCompletenessMeter company={company as unknown as Record<string, unknown>} hasLogo={Boolean(company.has_logo)} ships={ships} copy={copy} />
      )}

      {company && !editing && (
        <CompetitorOverlapCard companyId={company.id} shipCount={ships.length} />
      )}

      {company && !editing && role && fleetDraftsOn && <FleetDraftsForCompany companyId={company.id} role={role} />}

      {company && !editing && role && publicShowcaseOn && (
        <PublicShowcaseSettings companyId={company.id} companyName={company.legal_name} role={role} />
      )}

      {company && editing && (
        <CompanyForm
          copy={copy}
          testId="company-edit-form"
          initial={Object.fromEntries(
            [...COMPANY_FORM_FIELDS.map((f) => f.key), 'brand_color'].map((k) => [k, String((company as unknown as Record<string, unknown>)[k] ?? '')])
          )}
          submitLabel={copy.save}
          onCancel={() => setEditing(false)}
          onSubmit={(values) =>
            run(async () => {
              const r = await companyApi.updateCompany(company.id, values);
              setCompany(r.company);
              setEditing(false);
              if (role) onActiveCompanyChange({ user, company: r.company, role, logoDataUrl: logoUrl });
              await refreshMe(company.id);
              onNotify?.(copy.saved);
            })
          }
        />
      )}

      <section data-testid="company-team" style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
        <span className="caelus-label-xs" style={{ display: 'inline-flex', gap: '6px', alignItems: 'center' }}>
          <Users size={12} /> {copy.team}
        </span>
        {members.map((m) => {
          const canEdit = isAdmin && m.user_id !== user.id && (isOwner || !roleAtLeast(m.role, 'admin'));
          return (
            <div key={m.user_id} data-testid={`company-member-${m.email}`} style={{ ...row, fontSize: '12px', borderBottom: '1px solid #1A1A1A', paddingBottom: '4px' }}>
              <span
                aria-hidden="true"
                data-testid={`company-member-avatar-${m.email}`}
                style={{ flex: '0 0 26px', height: '26px', borderRadius: '50%', border: '1px solid #404040', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: '10px', fontWeight: 600, color: '#D4D4D4' }}
              >
                {memberInitials(m.display_name, m.email)}
              </span>
              <span style={{ flex: '1 1 160px', color: '#FFFFFF' }}>
                {m.display_name} <span style={{ color: '#737373' }}>{m.email}</span>
              </span>
              {canEdit ? (
                <select
                  className="caelus-input"
                  data-testid={`company-member-role-${m.email}`}
                  value={m.role}
                  onChange={(e) =>
                    void run(async () => {
                      const r = await companyApi.setRole(company!.id, m.user_id, e.target.value as CompanyRole);
                      setMembers(r.members);
                    })
                  }
                  style={{ ...input, flex: '0 0 150px' }}
                >
                  {COMPANY_ROLES.filter((r) => isOwner || !roleAtLeast(r, 'admin')).map((r) => (
                    <option key={r} value={r}>
                      {copy.roles[r]}
                    </option>
                  ))}
                </select>
              ) : (
                <span title={copy.roleHelp[m.role]} style={{ color: '#D4D4D4' }}>
                  {copy.roles[m.role]}
                </span>
              )}
              {(canEdit || m.user_id === user.id) && (
                <button
                  type="button"
                  className="caelus-btn-ghost"
                  onClick={() =>
                    void run(async () => {
                      await companyApi.removeMember(company!.id, m.user_id);
                      if (m.user_id === user.id) await refreshMe(null);
                      else setMembers((ms) => ms.filter((x) => x.user_id !== m.user_id));
                    })
                  }
                  style={{ ...btn, display: 'inline-flex', gap: '4px', alignItems: 'center' }}
                >
                  <Trash2 size={11} /> {m.user_id === user.id ? copy.leave : copy.remove}
                </button>
              )}
              <div data-testid={`company-member-ships-${m.email}`} style={{ flex: '1 1 100%', display: 'flex', flexWrap: 'wrap', gap: '4px', alignItems: 'center', paddingLeft: '34px' }}>
                <span style={{ color: '#737373' }}>{copy.memberShips}:</span>
                {(m.ships ?? []).length === 0 ? (
                  <span style={{ color: '#737373' }}>{copy.noMemberShips}</span>
                ) : (
                  (m.ships ?? []).map((s) => (
                    <span key={s.id} title={`${copy.imoLabel} ${s.imo}`} style={{ border: '1px solid #404040', borderRadius: '10px', padding: '0 8px', color: '#D4D4D4' }}>
                      {s.name}
                    </span>
                  ))
                )}
                {canAssignShips && ships.length > 0 && (
                  <details data-testid={`company-member-assign-${m.email}`}>
                    <summary style={{ cursor: 'pointer', color: '#A3A3A3' }}>{copy.assignShips}</summary>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '2px', paddingTop: '4px' }}>
                      {ships.map((s) => {
                        const assigned = new Set((m.ships ?? []).map((x) => x.id));
                        return (
                          <label key={s.id} style={{ display: 'inline-flex', gap: '6px', alignItems: 'center', color: '#D4D4D4' }}>
                            <input
                              type="checkbox"
                              checked={assigned.has(s.id)}
                              onChange={(e) =>
                                void run(async () => {
                                  if (e.target.checked) assigned.add(s.id);
                                  else assigned.delete(s.id);
                                  const r = await companyApi.setMemberShips(company!.id, m.user_id, [...assigned]);
                                  setMembers(r.members);
                                })
                              }
                            />
                            {s.name} <span style={{ color: '#737373' }}>{`${copy.imoLabel} ${s.imo}`}</span>
                          </label>
                        );
                      })}
                    </div>
                  </details>
                )}
              </div>
            </div>
          );
        })}
        <ul style={{ margin: 0, paddingLeft: '16px', fontSize: '12px', color: '#A3A3A3', lineHeight: 1.6 }}>
          {COMPANY_ROLES.map((r) => (
            <li key={r}>
              <strong style={{ color: '#D4D4D4' }}>{copy.roles[r]}</strong>: {copy.roleHelp[r]}
            </li>
          ))}
        </ul>
      </section>

      {isAdmin && company && (
        <section data-testid="company-invites" style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
          <span className="caelus-label-xs" style={{ display: 'inline-flex', gap: '6px', alignItems: 'center' }}>
            <UserPlus size={12} /> {copy.invite}
          </span>
          <div style={row}>
            <select data-testid="company-invite-role" className="caelus-input" value={inviteRole} onChange={(e) => setInviteRole(e.target.value as CompanyRole)} style={{ ...input, flex: '0 0 150px' }}>
              {COMPANY_ROLES.filter((r) => r !== 'owner' && (isOwner || r !== 'admin')).map((r) => (
                <option key={r} value={r}>
                  {copy.roles[r]}
                </option>
              ))}
            </select>
            <input className="caelus-input" placeholder={copy.inviteNote} value={inviteNote} onChange={(e) => setInviteNote(e.target.value)} style={input} />
            <button
              type="button"
              data-testid="company-invite-create"
              className="caelus-btn-primary"
              onClick={() =>
                void run(async () => {
                  const r = await companyApi.createInvite(company.id, inviteRole, inviteNote);
                  setNewInvite(r.invite);
                  setInviteNote('');
                  setInvites((await companyApi.invites(company.id)).invites);
                })
              }
              style={btn}
            >
              {copy.createInvite}
            </button>
          </div>
          {newInvite?.code && (
            <div data-testid="company-invite-code" style={{ border: '1px solid #34D399', padding: '6px 8px', fontSize: '12px', color: '#D4D4D4' }}>
              <div className="caelus-telemetry-num" style={{ fontSize: '14px', color: '#34D399', userSelect: 'all' }}>
                {newInvite.code}
              </div>
              {copy.roles[newInvite.role]} · {copy.inviteShownOnce}
            </div>
          )}
          {invites.length > 0 && (
            <div style={{ fontSize: '12px', color: '#A3A3A3' }}>
              {copy.pendingInvites}:
              {invites.map((i) => (
                <div key={i.id} style={row}>
                  <span style={{ flex: 1 }}>
                    {copy.roles[i.role]} {i.note ? `· ${i.note}` : ''} · {copy.expires} {i.expires_at.slice(0, 10)}
                  </span>
                  <button
                    type="button"
                    className="caelus-btn-ghost"
                    onClick={() => void run(async () => setInvites((await companyApi.revokeInvite(company.id, i.id)).invites))}
                    style={btn}
                  >
                    {copy.revoke}
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      )}
      {errorNode}
    </div>
  );
};
