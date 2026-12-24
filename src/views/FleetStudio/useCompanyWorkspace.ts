/**
 * The company a person works in: their session, its profile and logo, who works in it and the invitations.
 * The card in the old Fleet Studio and the redrawn company page both stand on it.
 */
import { useCallback, useEffect, useState } from 'react';
import {
  companyApi,
  type ApiShip,
  type ApiUser,
  type CompanyDetail,
  type CompanyInvite,
  type CompanyMember,
  type MyCompany,
} from '../../data/companyApi';
import { roleAtLeast, type CompanyRole } from '../../domain/company/shipFields';
import { activeCompanyBrandStore } from '../../domain/company/whiteLabelTheme';

export interface ActiveCompanyContext {
  user: ApiUser;
  company: CompanyDetail;
  role: CompanyRole;
  logoDataUrl: string | null;
}

function blobToDataUrl(b: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(b);
  });
}

export function useCompanyWorkspace({ fleetShips, onActiveCompanyChange }: {
  /** Ships of the active company when the caller already has them. */
  readonly fleetShips?: ApiShip[];
  readonly onActiveCompanyChange: (ctx: ActiveCompanyContext | null) => void;
}) {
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
  const [error, setError] = useState<unknown>(null);

  const fail = useCallback((e: unknown) => setError(e ?? new Error('UNKNOWN')), []);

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

  /** Every change goes through here; true when the server took it. */
  const run = async (fn: () => Promise<void>): Promise<boolean> => {
    setError(null);
    try {
      await fn();
      return true;
    } catch (e) {
      fail(e);
      return false;
    }
  };

  const enter = (r: { user: ApiUser; companies: MyCompany[] }) => {
    setUser(r.user);
    setCompanies(r.companies);
    setActiveId(r.companies[0]?.id ?? null);
  };
  const cid = company?.id ?? '';
  const tell = (next: CompanyDetail, logoDataUrl: string | null) => {
    setCompany(next);
    if (user && role) onActiveCompanyChange({ user, company: next, role, logoDataUrl });
  };

  return {
    loading, user, companies, activeId, company, role, logoUrl, ships, members, invites, newInvite, error, clearError: () => setError(null),
    choose: (id: string) => {
      // A code shown for one company does not belong to the next.
      setNewInvite(null);
      setActiveId(id);
    },
    login: (email: string, password: string) => run(async () => enter(await companyApi.login(email, password))),
    register: (email: string, password: string, name: string) => run(async () => enter(await companyApi.register(email, password, name))),
    logout: () =>
      run(async () => {
        await companyApi.logout();
        setUser(null);
        setCompanies([]);
        setActiveId(null);
      }),
    join: (code: string, then?: (name: string) => void) =>
      run(async () => {
        const r = await companyApi.acceptInvite(code.trim());
        await refreshMe(r.company.id);
        then?.(r.company.legal_name);
      }),
    create: (values: Record<string, string>, then?: (name: string) => void) =>
      run(async () => {
        const r = await companyApi.createCompany(values);
        await refreshMe(r.company.id);
        then?.(r.company.legal_name);
      }),
    update: (values: Record<string, string>) =>
      run(async () => {
        tell((await companyApi.updateCompany(cid, values)).company, logoUrl);
        await refreshMe(cid);
      }),
    uploadLogo: (file: File) =>
      run(async () => {
        const r = await companyApi.uploadLogo(cid, file);
        const dataUrl = await blobToDataUrl(file);
        setLogoUrl(dataUrl);
        tell(r.company, dataUrl);
      }),
    changeRole: (uid: string, next: CompanyRole) => run(async () => setMembers((await companyApi.setRole(cid, uid, next)).members)),
    removeMember: (uid: string) =>
      run(async () => {
        await companyApi.removeMember(cid, uid);
        if (uid === user?.id) await refreshMe(null);
        else setMembers((ms) => ms.filter((x) => x.user_id !== uid));
      }),
    assignShips: (uid: string, shipIds: string[]) => run(async () => setMembers((await companyApi.setMemberShips(cid, uid, shipIds)).members)),
    invite: (as: CompanyRole, note: string) =>
      run(async () => {
        setNewInvite((await companyApi.createInvite(cid, as, note)).invite);
        setInvites((await companyApi.invites(cid)).invites);
      }),
    revokeInvite: (id: string) => run(async () => setInvites((await companyApi.revokeInvite(cid, id)).invites)),
  };
}
