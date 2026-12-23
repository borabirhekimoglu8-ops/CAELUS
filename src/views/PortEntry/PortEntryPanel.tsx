import { useCallback, useEffect, useMemo, useState } from 'react';
import type {
  Bilingual,
  EcaVerdict,
  RequirementItem,
  RequirementStatus,
  ShipCategory,
} from '../../domain/portEntry/requirementsEngine';
import type { RuleSourceState } from '../../domain/regulations/ruleSources';
import { CertificateTracker } from './CertificateTracker';
import { PortAgentList, type PortAgentRow } from './PortAgentList';
import { assertContract, EdgeAgenciesReplySchema } from '../../contracts/agencies';
import { PortEntrySituationCard } from './PortEntrySituationCard';
import { PortEtaCard } from './PortEtaCard';
import { KahinCard } from './KahinCard';
import { isKahinLang } from './kahin/words';
import { useI18n } from '../../i18n';
import { PortGlobalIntelSection } from './PortGlobalIntelSection';
import { PortEvidencePanel } from './PortEvidencePanel';
import type { TwinSeaContext, VoyageEtaResponse } from '../../data/voyageClient';
import { readBrowserFeatureFlags } from '../../domain/flags/featureFlags';

/**
 * Port-entry dossier: pick a port of call for the IMO in the studio and see the certificates,
 * documents, notifications and crew qualifications that apply there, each with its legal basis and
 * source, plus agents found near the port. Unknown stays unknown; nothing is filled in.
 */

type Src = 'wikidata' | 'digitraffic-ais' | 'manual' | 'none';
interface Fact<T> {
  value: T | null;
  source: Src;
}

export interface PortEntryResponse {
  ok: boolean;
  error?: string;
  imo: number;
  vessel: {
    name: Fact<string>;
    flagIso2: Fact<string>;
    grossTonnage: Fact<number>;
    lengthMeters: Fact<number>;
    buildYear: Fact<number>;
    category: Fact<ShipCategory>;
    registryShipType: string | null;
    sources: Array<{ id: string; url: string }>;
  };
  port: {
    unlocode: string;
    name: string | null;
    countryIso2: string;
    lat: number | null;
    lon: number | null;
    found: boolean;
    authority: { name: string; url: string; country: string } | null;
    pscRegime: { name: string; url: string } | null;
  };
  eca: EcaVerdict;
  notes: Bilingual[];
  requirements: Array<RequirementItem & { sourceCheck?: RuleSourceState }>;
  summary: { required: number; conditional: number; upcoming: number; unknown: number };
  verifyAt: Array<{ id: string; label: string; url: string; loginRequired: boolean }>;
  fetchedAtUtc: string;
}

/** Says when the official source last changed and whether the rule was compared with that text. */
function ruleSourceText(check: RuleSourceState, lang: Lang): string {
  const { state, officialVersion, reviewedVersion, checkedUtc } = check;
  const checked = checkedUtc?.slice(0, 10) ?? '';
  if (lang === 'tr') {
    if (state === 'needs_review')
      return `Gözden geçirilmeli: resmî metin ${officialVersion} tarihinde değişti, kural ${reviewedVersion} tarihli hâline göre.`;
    if (state === 'current') return `Resmî metin son kez ${officialVersion} tarihinde değişti (denetim ${checked}).`;
    if (state === 'manual_only') return `Kaynak otomatik denetlenemiyor. Kuralın yazıldığı tarih: ${reviewedVersion}.`;
    return `Kaynağın güncel olup olmadığı şu an bilinmiyor.${checked ? ` Kaynak en son ${checked} tarihinde okunabildi.` : ''} Kuralın yazıldığı tarih: ${reviewedVersion}.`;
  }
  if (state === 'needs_review')
    return `Needs review: the official text changed on ${officialVersion}; this rule follows the text as of ${reviewedVersion}.`;
  if (state === 'current') return `The official text last changed on ${officialVersion} (checked ${checked}).`;
  if (state === 'manual_only') return `This source cannot be checked automatically. Rule written on ${reviewedVersion}.`;
  return `Whether the source has changed is not known right now.${checked ? ` It was last read on ${checked}.` : ''} Rule written on ${reviewedVersion}.`;
}

type AgencyRow = PortAgentRow;

interface PortHit {
  unlocode: string;
  name: string;
  country: string;
  functionCode?: string;
}

type Lang = 'tr' | 'en';

const COPY: Record<Lang, Record<string, string>> = {
  tr: {
    needImo: 'Önce geçerli bir IMO girin.',
    port: 'Varış limanı',
    portPh: 'Liman adı veya UN/LOCODE (ör. Rotterdam, NLRTM)',
    loading: 'Resmi kayıtlar ve kurallar okunuyor...',
    failed: 'Gereklilikler alınamadı',
    ship: 'Gemi',
    unknownVal: 'bilinmiyor',
    srcWikidata: 'Wikidata',
    srcAis: 'AIS kaydı',
    srcManual: 'elle girildi',
    gt: 'Gros tonaj',
    len: 'Boy',
    flag: 'Bayrak',
    built: 'İnşa yılı',
    type: 'Tip',
    fillMissing: 'Kayıtta olmayan bilgiyi girin; sonuç buna göre yeniden hesaplanır:',
    authority: 'Ulusal otorite',
    psc: 'Liman devleti kontrolü',
    required: 'Gerekli',
    conditional: 'Koşullu',
    upcoming: 'Yakında',
    unknown: 'Bilgi eksik',
    missing: 'Eksik',
    from: 'yürürlük',
    groups_certificate: 'Sertifikalar',
    groups_insurance: 'Sigorta belgeleri',
    groups_document: 'Gemide bulunacak belgeler',
    groups_notification: 'Varış öncesi bildirimler',
    groups_crew: 'Mürettebat yeterlikleri',
    groups_operational: 'Limanda uyulacak kurallar',
    national: 'Bu motor ulusal ve yerel liman kurallarının tamamını kapsamaz. Ek şartlar için ulusal otoriteye bakın.',
    verify: 'Kaynağında doğrulayın',
    login: 'üyelik gerekir',
    agents: 'Limandaki acenteler',
    agentsLoading: 'Acente kayıtları aranıyor...',
    agentsNone: 'Açık kayıtlarda bu liman için acente bulunamadı.',
    agentsRegistryTr: 'Yetkili acente listesi: UAB Gemi Acenteleri Bilgi Sistemi',
    eca: 'Emisyon kontrol alanı',
    ecaIn: 'içinde',
    ecaOut: 'dışında',
    ecaUnknown: 'belirsiz',
    pickType: 'Tip seçin',
  },
  en: {
    needImo: 'Enter a valid IMO first.',
    port: 'Port of call',
    portPh: 'Port name or UN/LOCODE (e.g. Rotterdam, NLRTM)',
    loading: 'Reading official records and rules...',
    failed: 'Could not load requirements',
    ship: 'Ship',
    unknownVal: 'unknown',
    srcWikidata: 'Wikidata',
    srcAis: 'AIS record',
    srcManual: 'entered by you',
    gt: 'Gross tonnage',
    len: 'Length',
    flag: 'Flag',
    built: 'Built',
    type: 'Type',
    fillMissing: 'Enter what the records do not hold; the result is recalculated:',
    authority: 'National authority',
    psc: 'Port State Control',
    required: 'Required',
    conditional: 'Conditional',
    upcoming: 'Upcoming',
    unknown: 'Missing data',
    missing: 'Missing',
    from: 'from',
    groups_certificate: 'Certificates',
    groups_insurance: 'Insurance certificates',
    groups_document: 'Documents on board',
    groups_notification: 'Pre-arrival notifications',
    groups_crew: 'Crew qualifications',
    groups_operational: 'Rules in port',
    national: 'This engine does not cover every national and local port rule. Check the national authority for additional requirements.',
    verify: 'Verify at source',
    login: 'login required',
    agents: 'Agents at this port',
    agentsLoading: 'Searching agent records...',
    agentsNone: 'No agents found for this port in open registries.',
    agentsRegistryTr: 'Licensed agents: Turkish Ministry ship agency registry',
    eca: 'Emission Control Area',
    ecaIn: 'inside',
    ecaOut: 'outside',
    ecaUnknown: 'uncertain',
    pickType: 'Pick type',
  },
};

const TYPE_LABEL: Record<ShipCategory, Bilingual> = {
  passenger: { tr: 'Yolcu gemisi', en: 'Passenger ship' },
  oil_tanker: { tr: 'Petrol tankeri', en: 'Oil tanker' },
  chemical_tanker: { tr: 'Kimyasal tankeri', en: 'Chemical tanker' },
  gas_carrier: { tr: 'Gaz taşıyıcı', en: 'Gas carrier' },
  tanker: { tr: 'Tanker (yük türü belirtilmemiş)', en: 'Tanker (cargo not stated)' },
  bulk_carrier: { tr: 'Dökme yük gemisi', en: 'Bulk carrier' },
  container: { tr: 'Konteyner gemisi', en: 'Container ship' },
  general_cargo: { tr: 'Genel yük gemisi', en: 'General cargo ship' },
  ro_ro_cargo: { tr: 'Ro-Ro / araç taşıyıcı', en: 'Ro-ro / vehicle carrier' },
  offshore: { tr: 'Offshore gemisi', en: 'Offshore ship' },
  other_cargo: { tr: 'Yük gemisi', en: 'Cargo ship' },
  unknown: { tr: 'Bilinmiyor', en: 'Unknown' },
};

const STATUS_TONE: Record<RequirementStatus, { fg: string; border: string; bg: string }> = {
  required: { fg: '#9fe8c4', border: 'rgba(74,222,154,0.55)', bg: 'rgba(74,222,154,0.08)' },
  conditional: { fg: '#F5D58A', border: 'rgba(245,213,138,0.5)', bg: 'rgba(245,213,138,0.06)' },
  upcoming: { fg: '#9CD8F0', border: 'rgba(77,208,225,0.5)', bg: 'rgba(77,208,225,0.06)' },
  unknown: { fg: '#F2A3A3', border: 'rgba(242,163,163,0.5)', bg: 'rgba(242,163,163,0.06)' },
  not_required: { fg: '#8CA2B3', border: '#2A4358', bg: 'transparent' },
};

const GROUP_ORDER: RequirementItem['group'][] = ['certificate', 'insurance', 'document', 'crew', 'notification', 'operational'];

const MISSING_LABEL: Record<string, Bilingual> = {
  grossTonnage: { tr: 'gros tonaj', en: 'gross tonnage' },
  lengthMeters: { tr: 'boy', en: 'length' },
  category: { tr: 'gemi tipi', en: 'ship type' },
  buildYear: { tr: 'inşa yılı', en: 'build year' },
  flagIso2: { tr: 'bayrak', en: 'flag' },
  coordinates: { tr: 'liman konumu', en: 'port position' },
};

export function buildRequirementsUrl(
  imo: string,
  unlocode: string,
  manual: { gt: string; type: string; flag: string; loa: string; built: string }
): string {
  const p = new URLSearchParams({ imo, unlocode });
  for (const [k, v] of Object.entries(manual)) if (v.trim()) p.set(k, v.trim());
  return `/api/v1/port-entry/requirements?${p.toString()}`;
}

const isJsdom = () => typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent || '');

export function PortEntryPanel(props: {
  imo: string;
  defaultUnlocode: string | null;
  locale: string;
  /** Receives the live sea state (at the ship, else at the port) for the 3D twin's motion. */
  onSeaContext?: (ctx: TwinSeaContext | null) => void;
}) {
  const { imo, defaultUnlocode, locale, onSeaContext } = props;
  const lang: Lang = locale === 'tr' ? 'tr' : 'en';
  const { uiLocale } = useI18n();
  const c = COPY[lang];
  const [unlocode, setUnlocode] = useState<string>(defaultUnlocode ?? '');
  const [portQuery, setPortQuery] = useState<string>('');
  const [portHits, setPortHits] = useState<PortHit[]>([]);
  const [manual, setManual] = useState({ gt: '', type: '', flag: '', loa: '', built: '' });
  const [data, setData] = useState<PortEntryResponse | null>(null);
  const [state, setState] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [agents, setAgents] = useState<AgencyRow[] | null>(null);
  const [seaContext, setSeaContext] = useState<TwinSeaContext | null>(null);
  const [estimate, setEstimate] = useState<VoyageEtaResponse | null>(null);
  const kahinOn = useMemo(() => readBrowserFeatureFlags().kahin, []);

  // PortEtaCard calls this from an effect that depends on it: a new function on every render would
  // render without end and keep lazy sections elsewhere on the page from ever appearing.
  const handleSeaContext = useCallback(
    (ctx: TwinSeaContext | null) => {
      setSeaContext(ctx);
      onSeaContext?.(ctx);
    },
    [onSeaContext]
  );

  useEffect(() => {
    if (!unlocode && defaultUnlocode) setUnlocode(defaultUnlocode);
  }, [defaultUnlocode, unlocode]);

  // Port search over the UN/LOCODE index (seaports only: function code position 1).
  useEffect(() => {
    const q = portQuery.trim();
    if (q.length < 2 || isJsdom()) {
      setPortHits([]);
      return;
    }
    let cancelled = false;
    const t = setTimeout(() => {
      void fetch(`/api/ports?q=${encodeURIComponent(q)}&limit=40`)
        .then((r) => (r.ok ? r.json() : null))
        .then((j: { ports?: PortHit[] } | null) => {
          if (cancelled) return;
          const ports = (j?.ports ?? []).filter((p) => !p.functionCode || p.functionCode.startsWith('1'));
          setPortHits(ports.slice(0, 8));
        })
        .catch(() => !cancelled && setPortHits([]));
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [portQuery]);

  const reqUrl = useMemo(
    () => (imo.length === 7 && /^[A-Z]{2}[A-Z0-9]{3}$/.test(unlocode) ? buildRequirementsUrl(imo, unlocode, manual) : null),
    [imo, unlocode, manual]
  );

  useEffect(() => {
    if (!reqUrl || isJsdom()) {
      setData(null);
      setState('idle');
      return;
    }
    let cancelled = false;
    setState('loading');
    const t = setTimeout(() => {
      void fetch(reqUrl)
        .then(async (r) => ((await r.json()) as PortEntryResponse))
        .then((j) => {
          if (cancelled) return;
          if (!j.ok) {
            setState('error');
            return;
          }
          setData(j);
          setState('ready');
        })
        .catch(() => !cancelled && setState('error'));
    }, 350);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [reqUrl]);

  const lat = data?.port.lat ?? null;
  const lon = data?.port.lon ?? null;
  const agentPort = data?.port.unlocode ?? null;
  useEffect(() => {
    if (!agentPort || isJsdom()) {
      setAgents(null);
      return;
    }
    let cancelled = false;
    setAgents(null);
    const p = new URLSearchParams({ unlocode: agentPort, limit: '100' });
    if (lat != null && lon != null) {
      p.set('lat', String(lat));
      p.set('lon', String(lon));
    }
    void fetch(`/api/v1/agencies?${p.toString()}`)
      .then(async (r) => {
        if (!r.ok) return [] as PortAgentRow[];
        const parsed = assertContract(EdgeAgenciesReplySchema, await r.json(), 'GET /api/v1/agencies');
        return parsed.items;
      })
      .then((items) => !cancelled && setAgents(items))
      .catch(() => !cancelled && setAgents([]));
    return () => {
      cancelled = true;
    };
  }, [agentPort, lat, lon]);

  if (imo.length !== 7) {
    return <p style={{ margin: 0, fontSize: 12.5, color: '#8CA2B3' }}>{c.needImo}</p>;
  }

  const srcLabel = (s: Src) => (s === 'wikidata' ? c.srcWikidata : s === 'digitraffic-ais' ? c.srcAis : s === 'manual' ? c.srcManual : '');
  const fact = (label: string, f: Fact<string | number> | undefined, fmt?: (v: string | number) => string) => (
    <div key={label} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 12.5 }}>
      <span style={{ color: '#8CA2B3' }}>{label}</span>
      <span style={{ color: f?.value != null ? '#E9F0F5' : '#F2A3A3', textAlign: 'right' }}>
        {f?.value != null ? (fmt ? fmt(f.value) : String(f.value)) : c.unknownVal}
        {f && f.value != null && f.source !== 'none' ? <span style={{ color: '#5E7587' }}>{`  · ${srcLabel(f.source)}`}</span> : null}
      </span>
    </div>
  );

  const v = data?.vessel;
  const needGt = v && v.grossTonnage.source !== 'wikidata';
  const needType = v && (v.category.value == null || v.category.value === 'tanker' || v.category.source === 'manual');
  const needLen = v && (v.lengthMeters.value == null || v.lengthMeters.source === 'manual');
  const needFlag = v && v.flagIso2.source !== 'wikidata';
  const needBuilt = v && v.buildYear.source !== 'wikidata';
  const visible = (data?.requirements ?? []).filter((r) => r.status !== 'not_required');

  return (
    <div data-testid="port-entry-panel" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <span className="caelus-label-xs">{c.port}{unlocode ? ` · ${unlocode}` : ''}</span>
        <input
          data-testid="port-entry-port-search"
          value={portQuery}
          placeholder={c.portPh}
          onChange={(e) => {
            const val = e.target.value;
            setPortQuery(val);
            const code = val.trim().toUpperCase().replace(/\s+/g, '');
            if (/^[A-Z]{2}[A-Z0-9]{3}$/.test(code)) setUnlocode(code);
          }}
          style={{ padding: '6px 10px' }}
        />
      </label>
      {portHits.length > 0 && (
        <ul role="listbox" style={{ listStyle: 'none', margin: '-8px 0 0', padding: 0, border: '1px solid #22394D' }}>
          {portHits.map((p) => (
            <li key={p.unlocode}>
              <button
                type="button"
                onClick={() => {
                  setUnlocode(p.unlocode);
                  setPortQuery(`${p.name} (${p.unlocode})`);
                  setPortHits([]);
                }}
                style={{ all: 'unset', boxSizing: 'border-box', display: 'flex', justifyContent: 'space-between', width: '100%', padding: '7px 10px', cursor: 'pointer', fontSize: 12.5, color: '#E9F0F5', borderBottom: '1px solid #15293A' }}
              >
                <span>{p.name}</span>
                <span style={{ color: '#8CA2B3', fontVariantNumeric: 'tabular-nums' }}>{p.unlocode}</span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {state === 'loading' && <p style={{ margin: 0, fontSize: 12.5, color: '#8CA2B3' }}>{c.loading}</p>}
      {state === 'error' && <p style={{ margin: 0, fontSize: 12.5, color: '#F2A3A3' }}>{c.failed}</p>}

      {data && v && (
        <>
          <section style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <div style={{ fontSize: 13.5, fontWeight: 650, color: '#E9F0F5' }}>
              {v.name.value ?? `IMO ${data.imo}`}
              <span style={{ color: '#8CA2B3', fontWeight: 500 }}>{`  →  ${data.port.name ?? data.port.unlocode} (${data.port.unlocode})`}</span>
            </div>
            {fact(c.type, { value: v.category.value ? TYPE_LABEL[v.category.value][lang] : null, source: v.category.source })}
            {fact(c.gt, v.grossTonnage, (x) => Number(x).toLocaleString(lang === 'tr' ? 'tr-TR' : 'en-GB'))}
            {fact(c.len, v.lengthMeters, (x) => `${Number(x).toFixed(1)} m`)}
            {fact(c.flag, v.flagIso2)}
            {fact(c.built, v.buildYear)}
          </section>

          {(needGt || needType || needLen || needFlag || needBuilt) && (
            <section data-testid="port-entry-manual" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <span style={{ fontSize: 12, color: '#B6C6D2' }}>{c.fillMissing}</span>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 6 }}>
                {needType && (
                  <select
                    aria-label={c.type}
                    value={manual.type}
                    onChange={(e) => setManual((m) => ({ ...m, type: e.target.value }))}
                    style={{ gridColumn: '1 / -1', padding: '6px 8px' }}
                  >
                    <option value="">{c.pickType}</option>
                    {(Object.keys(TYPE_LABEL) as ShipCategory[])
                      .filter((k) => k !== 'unknown' && k !== 'tanker')
                      .map((k) => (
                        <option key={k} value={k}>
                          {TYPE_LABEL[k][lang]}
                        </option>
                      ))}
                  </select>
                )}
                {needGt && (
                  <input aria-label={c.gt} placeholder={`${c.gt} (GT)`} inputMode="numeric" value={manual.gt}
                    onChange={(e) => setManual((m) => ({ ...m, gt: e.target.value.replace(/[^\d.]/g, '') }))} style={{ padding: '6px 8px' }} />
                )}
                {needLen && (
                  <input aria-label={c.len} placeholder={`${c.len} (m)`} inputMode="decimal" value={manual.loa}
                    onChange={(e) => setManual((m) => ({ ...m, loa: e.target.value.replace(/[^\d.]/g, '') }))} style={{ padding: '6px 8px' }} />
                )}
                {needFlag && (
                  <input aria-label={c.flag} placeholder={`${c.flag} (ISO-2)`} maxLength={2} value={manual.flag}
                    onChange={(e) => setManual((m) => ({ ...m, flag: e.target.value.toUpperCase().replace(/[^A-Z]/g, '') }))} style={{ padding: '6px 8px' }} />
                )}
                {needBuilt && (
                  <input aria-label={c.built} placeholder={c.built} inputMode="numeric" maxLength={4} value={manual.built}
                    onChange={(e) => setManual((m) => ({ ...m, built: e.target.value.replace(/\D/g, '') }))} style={{ padding: '6px 8px' }} />
                )}
              </div>
            </section>
          )}

          <section style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12.5 }}>
            {data.port.authority && (
              <a href={data.port.authority.url} target="_blank" rel="noreferrer" style={{ color: '#9CD8F0' }}>
                {`${c.authority}: ${data.port.authority.name}`}
              </a>
            )}
            {data.port.pscRegime && (
              <a href={data.port.pscRegime.url} target="_blank" rel="noreferrer" style={{ color: '#9CD8F0' }}>
                {`${c.psc}: ${data.port.pscRegime.name}`}
              </a>
            )}
            <span style={{ color: '#8CA2B3' }}>
              {`${c.eca}: ${data.eca.inside === true ? `${c.ecaIn}${data.eca.area ? ` (${data.eca.area})` : ''}` : data.eca.inside === false ? c.ecaOut : c.ecaUnknown}`}
            </span>
          </section>

          <div data-testid="port-entry-summary" style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {(['required', 'conditional', 'upcoming', 'unknown'] as const).map((s) => (
              <span key={s} style={{ fontSize: 12, padding: '3px 8px', border: `1px solid ${STATUS_TONE[s].border}`, color: STATUS_TONE[s].fg, background: STATUS_TONE[s].bg }}>
                {`${c[s]} ${data.summary[s]}`}
              </span>
            ))}
          </div>

          {data.notes.map((n) => (
            <p key={n.en} style={{ margin: 0, fontSize: 12, color: '#F5D58A' }}>{n[lang]}</p>
          ))}

          <CertificateTracker imo={imo} requirements={data.requirements} lang={lang} />

          <PortEntrySituationCard imo={imo} data={data} lang={lang} seaContext={seaContext} />

          {GROUP_ORDER.map((grp) => {
            const rows = visible.filter((r) => r.group === grp);
            if (rows.length === 0) return null;
            return (
              <section key={grp} data-testid={`port-entry-group-${grp}`} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <h4 style={{ margin: '4px 0 0', fontSize: 12, fontWeight: 650, color: '#B6C6D2' }}>{c[`groups_${grp}`]}</h4>
                {rows.map((r) => (
                  <article key={r.id} data-testid={`port-entry-req-${r.id}`} data-status={r.status}
                    style={{ borderLeft: `2px solid ${STATUS_TONE[r.status].border}`, padding: '4px 0 4px 10px', display: 'flex', flexDirection: 'column', gap: 2 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'baseline' }}>
                      <span style={{ fontSize: 12.5, color: '#E9F0F5', fontWeight: 600 }}>{r.title[lang]}</span>
                      <span style={{ fontSize: 12, color: STATUS_TONE[r.status].fg, whiteSpace: 'nowrap' }}>
                        {c[r.status]}
                        {r.status === 'upcoming' && r.effectiveFrom ? ` · ${c.from} ${r.effectiveFrom}` : ''}
                      </span>
                    </div>
                    <span style={{ fontSize: 12, color: '#8CA2B3' }}>{r.reason[lang]}</span>
                    {r.status === 'unknown' && r.missing.length > 0 && (
                      <span style={{ fontSize: 12, color: '#F2A3A3' }}>{`${c.missing}: ${r.missing.map((m) => MISSING_LABEL[m]?.[lang] ?? m).join(', ')}`}</span>
                    )}
                    <a href={r.sourceUrl} target="_blank" rel="noreferrer" style={{ fontSize: 12, color: '#5FA9C9' }}>{r.basis}</a>
                    {r.sourceCheck && (
                      <span
                        data-testid={`port-entry-source-${r.id}`}
                        data-source-state={r.sourceCheck.state}
                        style={{ fontSize: 12, color: r.sourceCheck.state === 'needs_review' ? '#F5D58A' : '#8CA2B3' }}
                      >
                        {ruleSourceText(r.sourceCheck, lang)}
                      </span>
                    )}
                  </article>
                ))}
              </section>
            );
          })}

          <p style={{ margin: 0, fontSize: 12, color: '#8CA2B3' }}>{c.national}</p>

          <section style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
            <h4 style={{ margin: 0, fontSize: 12, fontWeight: 650, color: '#B6C6D2' }}>{c.verify}</h4>
            {data.verifyAt.map((l) => (
              <a key={l.id} href={l.url} target="_blank" rel="noreferrer" style={{ fontSize: 12, color: '#9CD8F0' }}>
                {`${l.label}${l.loginRequired ? ` (${c.login})` : ''}`}
              </a>
            ))}
          </section>

          <PortEtaCard imo={String(data.imo)} port={data.port} lang={lang} onSeaContext={handleSeaContext} onEstimate={setEstimate} />

          {kahinOn && (
            <KahinCard
              key={`${data.imo}-${data.port.unlocode}`}
              imo={String(data.imo)}
              lang={isKahinLang(uiLocale) && uiLocale !== 'en' ? uiLocale : isKahinLang(locale) ? locale : 'en'}
              etaUtc={estimate?.eta.etaUtc ?? null}
              waveM={estimate?.arrival.forecast?.waveHeightM ?? null}
            />
          )}

          <PortGlobalIntelSection
            unlocode={data.port.unlocode}
            portName={data.port.name}
            countryIso2={data.port.countryIso2}
            lat={data.port.lat}
            lon={data.port.lon}
            lang={lang}
          />

          <section data-testid="port-entry-agents" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <h4 style={{ margin: 0, fontSize: 12, fontWeight: 650, color: '#B6C6D2' }}>{c.agents}</h4>
            {data.port.countryIso2 === 'TR' && (
              <a href="https://acente.uab.gov.tr" target="_blank" rel="noreferrer" style={{ fontSize: 12, color: '#9CD8F0' }}>{c.agentsRegistryTr}</a>
            )}
            {agents === null && <span style={{ fontSize: 12, color: '#8CA2B3' }}>{c.agentsLoading}</span>}
            {agents && agents.length === 0 && <span style={{ fontSize: 12, color: '#8CA2B3' }}>{c.agentsNone}</span>}
            {agents && agents.length > 0 && <PortAgentList agents={agents} lang={lang} />}
          </section>

          <PortEvidencePanel
            unlocode={data.port.unlocode}
            portName={data.port.name}
            lat={data.port.lat}
            lon={data.port.lon}
            shipType={v.category.value}
            grossTonnage={v.grossTonnage.value}
            flagIso2={v.flagIso2.value}
            lang={lang}
          />
        </>
      )}
    </div>
  );
}
