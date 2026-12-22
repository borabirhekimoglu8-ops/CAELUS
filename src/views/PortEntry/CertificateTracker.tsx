import { useEffect, useMemo, useState } from 'react';
import {
  CERTIFICATE_KINDS,
  assessCertificates,
  type CertificateState,
  type ShipCertificate,
} from '../../domain/portEntry/certificateTracker';
import type { RequirementItem } from '../../domain/portEntry/requirementsEngine';
import { addShipCertificate, loadShipCertificates, removeShipCertificate } from '../../data/browserCertificateStore';

/**
 * Certificate expiry tracking for one ship at one port of call. The user enters the certificates the
 * ship holds; they are compared with what the port requires and with the arrival date. Entries stay
 * in this browser; nothing is filled in for the user.
 */

type Lang = 'tr' | 'en';

const COPY: Record<Lang, Record<string, string>> = {
  tr: {
    title: 'Sertifika takibi',
    intro: 'Gemideki sertifikaları asıllarından girin. Limanın istediği belgelerle ve varış tarihiyle karşılaştırılır. Kayıtlar yalnızca bu tarayıcıda saklanır.',
    arrival: 'Tahmini varış (ETA)',
    ref: 'Karşılaştırma tarihi',
    allGood: 'Bu liman için girilen sertifikalarda sorun yok.',
    nothingEntered: 'Henüz sertifika girilmedi. Liman için gerekenler aşağıda "girilmedi" olarak listelenir.',
    shipIntro: 'Gemideki sertifikaları asıllarından girin. Kayıtlar yalnızca bu tarayıcıda saklanır.',
    shipNothing: 'Henüz sertifika girilmedi.',
    add: 'Sertifika ekle',
    kind: 'Sertifika türü',
    pickKind: 'Tür seçin',
    other: 'Diğer (adını yazın)',
    customTitle: 'Sertifika adı',
    number: 'Belge no',
    issuedBy: 'Düzenleyen (bayrak / klas)',
    issuedOn: 'Düzenleme tarihi',
    expiresOn: 'Bitiş tarihi',
    save: 'Kaydet',
    cancel: 'Vazgeç',
    remove: 'Sil',
    required: 'Limanın istedikleri',
    others: 'Diğer girilen sertifikalar',
    conditional: 'koşullu',
    unknownReq: 'gereklilik belirsiz',
    upcoming: 'yakında yürürlükte',
    days: 'gün',
    st_expired: 'Süresi dolmuş',
    st_expires_before_arrival: 'Varıştan önce bitiyor',
    st_expires_soon: 'Varıştan sonra 30 gün içinde bitiyor',
    st_no_expiry_date: 'Bitiş tarihi girilmedi',
    st_valid: 'Geçerli',
    st_missing: 'Girilmedi (gerekli)',
    st_not_entered: 'Girilmedi',
    until: 'bitiş',
    missingCount: 'Liman için gerekli olup girilmeyen sertifika',
    noExpiry: 'süresiz',
  },
  en: {
    title: 'Certificate tracking',
    intro: 'Enter the certificates on board from the originals. They are compared with what the port requires and with the arrival date. Entries are kept in this browser only.',
    arrival: 'Estimated arrival (ETA)',
    ref: 'Compared against',
    allGood: 'No problems with the certificates entered for this port.',
    nothingEntered: 'No certificates entered yet. What the port requires is listed below as "not entered".',
    shipIntro: 'Enter the certificates on board from the originals. Entries are kept in this browser only.',
    shipNothing: 'No certificates entered yet.',
    add: 'Add certificate',
    kind: 'Certificate type',
    pickKind: 'Pick a type',
    other: 'Other (type its name)',
    customTitle: 'Certificate name',
    number: 'Certificate no.',
    issuedBy: 'Issued by (flag / class)',
    issuedOn: 'Issue date',
    expiresOn: 'Expiry date',
    save: 'Save',
    cancel: 'Cancel',
    remove: 'Delete',
    required: 'Required at this port',
    others: 'Other certificates entered',
    conditional: 'conditional',
    unknownReq: 'requirement uncertain',
    upcoming: 'coming into force',
    days: 'days',
    st_expired: 'Expired',
    st_expires_before_arrival: 'Expires before arrival',
    st_expires_soon: 'Expires within 30 days of arrival',
    st_no_expiry_date: 'No expiry date entered',
    st_valid: 'Valid',
    st_missing: 'Not entered (required)',
    st_not_entered: 'Not entered',
    until: 'expires',
    missingCount: 'Required here but not entered',
    noExpiry: 'no expiry',
  },
};

const TONE: Record<CertificateState, string> = {
  expired: '#F2A3A3',
  missing: '#F2A3A3',
  expires_before_arrival: '#F2A3A3',
  expires_soon: '#F5D58A',
  no_expiry_date: '#F5D58A',
  not_entered: '#8CA2B3',
  valid: '#9fe8c4',
};

const WARN: CertificateState[] = ['expired', 'expires_before_arrival', 'expires_soon', 'no_expiry_date', 'missing'];

function localToday(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function fmtDate(iso: string, lang: Lang): string {
  const [y, m, d] = iso.split('-');
  return lang === 'tr' ? `${d}.${m}.${y}` : `${d}/${m}/${y}`;
}

const EMPTY = { kind: '', customTitle: '', number: '', issuedBy: '', issuedOn: '', expiresOn: '' };

export function CertificateTracker(props: { imo: string; requirements: RequirementItem[]; lang: Lang; today?: string; /** `false` when opened from a ship, with no port call to compare with. */ port?: boolean }) {
  const { imo, requirements, lang } = props;
  const c = COPY[lang];
  const today = props.today ?? localToday();
  const [certs, setCerts] = useState<ShipCertificate[]>(() => loadShipCertificates(imo));
  const [arrival, setArrival] = useState('');
  const [form, setForm] = useState(EMPTY);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => setCerts(loadShipCertificates(imo)), [imo]);

  const result = useMemo(
    () => assessCertificates({ requirements, certificates: certs, today, arrival: arrival || null }),
    [requirements, certs, today, arrival]
  );

  const reqTitle = (id: string) => requirements.find((r) => r.id === id)?.title[lang] ?? id;
  const warnings = [
    ...result.checks.flatMap((ch) => ch.kinds.filter((k) => WARN.includes(k.state)).map((k) => ({ key: `${ch.requirementId}:${k.kind.id}`, title: k.kind.title[lang], state: k.state, cert: k.certificate, daysLeft: k.daysLeft }))),
    ...result.other.filter((o) => WARN.includes(o.state)).map((o) => ({ key: o.certificate.id, title: o.kind?.title[lang] ?? o.certificate.customTitle ?? o.certificate.kind, state: o.state, cert: o.certificate, daysLeft: o.daysLeft })),
  ].sort((a, b) => WARN.indexOf(a.state) - WARN.indexOf(b.state));

  const missingCount = warnings.filter((w) => w.state === 'missing').length;

  const expiryText = (cert: ShipCertificate | null, daysLeft: number | null, noExpiry?: boolean) => {
    if (!cert) return null;
    if (!cert.expiresOn) return noExpiry ? c.noExpiry : null;
    return `${c.until} ${fmtDate(cert.expiresOn, lang)}${daysLeft != null ? ` (${daysLeft} ${c.days})` : ''}`;
  };

  const save = () => {
    try {
      addShipCertificate(imo, form);
      setCerts(loadShipCertificates(imo));
      setForm(EMPTY);
      setError(null);
      setOpen(false);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      const [tr, en] = msg.split(' / ');
      setError(lang === 'tr' ? tr : (en ?? tr));
    }
  };

  const remove = (id: string) => {
    removeShipCertificate(id);
    setCerts(loadShipCertificates(imo));
  };

  const row = (key: string, title: string, state: CertificateState, extra: string | null, sub: string | null, cert: ShipCertificate | null) => (
    <div key={key} data-testid={`cert-row-${key}`} data-state={state}
      style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'baseline', borderLeft: `2px solid ${TONE[state]}`, padding: '3px 0 3px 10px' }}>
      <span style={{ display: 'flex', flexDirection: 'column', gap: 1, minWidth: 0 }}>
        <span style={{ fontSize: 12.5, color: '#E9F0F5' }}>{title}</span>
        {sub && <span style={{ fontSize: 12, color: '#8CA2B3' }}>{sub}</span>}
      </span>
      <span style={{ display: 'flex', gap: 8, alignItems: 'baseline', whiteSpace: 'nowrap' }}>
        <span style={{ fontSize: 12, color: TONE[state] }}>{`${c[`st_${state}`]}${extra ? ` · ${extra}` : ''}`}</span>
        {cert && (
          <button type="button" onClick={() => remove(cert.id)} aria-label={`${c.remove} ${title}`}
            style={{ all: 'unset', cursor: 'pointer', fontSize: 12, color: '#5FA9C9' }}>{c.remove}</button>
        )}
      </span>
    </div>
  );

  const input = (key: keyof typeof EMPTY, label: string, type = 'text') => (
    <label style={{ display: 'flex', flexDirection: 'column', gap: 3, fontSize: 12, color: '#8CA2B3' }}>
      {label}
      <input type={type} aria-label={label} value={form[key]} onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))} style={{ padding: '6px 8px' }} />
    </label>
  );

  return (
    <section data-testid="port-entry-certificates" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <h4 style={{ margin: '4px 0 0', fontSize: 12, fontWeight: 650, color: '#B6C6D2' }}>{c.title}</h4>
      <span style={{ fontSize: 12, color: '#8CA2B3' }}>{props.port === false ? c.shipIntro : c.intro}</span>

      <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, fontSize: 12, color: '#B6C6D2' }}>
        {c.arrival}
        <input type="date" aria-label={c.arrival} data-testid="cert-arrival" value={arrival} min={today} onChange={(e) => setArrival(e.target.value)} style={{ padding: '5px 8px' }} />
      </label>
      <span style={{ fontSize: 12, color: '#5E7587' }}>{`${c.ref}: ${fmtDate(result.referenceDate, lang)}`}</span>

      <div data-testid="cert-warnings" style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        {certs.length === 0 && <span style={{ fontSize: 12, color: '#8CA2B3' }}>{props.port === false ? c.shipNothing : c.nothingEntered}</span>}
        {certs.length > 0 && warnings.length === 0 && <span style={{ fontSize: 12, color: '#9fe8c4' }}>{c.allGood}</span>}
        {certs.length > 0 && warnings.filter((w) => w.state !== 'missing').map((w) => (
          <span key={w.key} data-testid="cert-warning" data-state={w.state} style={{ fontSize: 12, color: TONE[w.state] }}>
            {`${c[`st_${w.state}`]}: ${w.title}${w.cert?.expiresOn ? ` (${fmtDate(w.cert.expiresOn, lang)})` : ''}`}
          </span>
        ))}
        {certs.length > 0 && missingCount > 0 && (
          <span data-testid="cert-warning" data-state="missing" style={{ fontSize: 12, color: TONE.missing }}>
            {`${c.missingCount}: ${missingCount}`}
          </span>
        )}
      </div>

      {result.checks.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <span style={{ fontSize: 12, fontWeight: 650, color: '#B6C6D2' }}>{c.required}</span>
          {result.checks.flatMap((ch) =>
            ch.kinds.map((k) => {
              const qual = ch.requirementStatus === 'conditional' ? c.conditional : ch.requirementStatus === 'unknown' ? c.unknownReq : ch.requirementStatus === 'upcoming' ? c.upcoming : null;
              const sub = [ch.kinds.length > 1 ? reqTitle(ch.requirementId) : null, qual, k.certificate?.number].filter(Boolean).join(' · ') || null;
              return row(`${ch.requirementId}-${k.kind.id}`, k.kind.title[lang], k.state, expiryText(k.certificate, k.daysLeft, k.kind.noExpiry), sub, k.certificate);
            })
          )}
        </div>
      )}

      {result.other.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <span style={{ fontSize: 12, fontWeight: 650, color: '#B6C6D2' }}>{c.others}</span>
          {result.other.map((o) =>
            row(o.certificate.id, o.kind?.title[lang] ?? o.certificate.customTitle ?? o.certificate.kind, o.state, expiryText(o.certificate, o.daysLeft, o.kind?.noExpiry), o.certificate.number, o.certificate)
          )}
        </div>
      )}

      {!open && (
        <button type="button" data-testid="cert-add-open" onClick={() => setOpen(true)}
          style={{ alignSelf: 'flex-start', padding: '6px 12px', border: '1px solid #2A4358', background: 'transparent', color: '#9CD8F0', fontSize: 12, cursor: 'pointer' }}>
          {c.add}
        </button>
      )}
      {open && (
        <div data-testid="cert-form" style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 6, border: '1px solid #22394D', padding: 8 }}>
          <label style={{ gridColumn: '1 / -1', display: 'flex', flexDirection: 'column', gap: 3, fontSize: 12, color: '#8CA2B3' }}>
            {c.kind}
            <select aria-label={c.kind} value={form.kind} onChange={(e) => setForm((f) => ({ ...f, kind: e.target.value }))} style={{ padding: '6px 8px' }}>
              <option value="">{c.pickKind}</option>
              {CERTIFICATE_KINDS.map((k) => (
                <option key={k.id} value={k.id}>{k.title[lang]}</option>
              ))}
              <option value="other">{c.other}</option>
            </select>
          </label>
          {form.kind === 'other' && <div style={{ gridColumn: '1 / -1' }}>{input('customTitle', c.customTitle)}</div>}
          {input('number', c.number)}
          {input('issuedBy', c.issuedBy)}
          {input('issuedOn', c.issuedOn, 'date')}
          {input('expiresOn', c.expiresOn, 'date')}
          {error && <span role="alert" style={{ gridColumn: '1 / -1', fontSize: 12, color: '#F2A3A3' }}>{error}</span>}
          <div style={{ gridColumn: '1 / -1', display: 'flex', gap: 8 }}>
            <button type="button" data-testid="cert-save" onClick={save}
              style={{ padding: '6px 12px', border: '1px solid rgba(74,222,154,0.55)', background: 'rgba(74,222,154,0.08)', color: '#9fe8c4', fontSize: 12, cursor: 'pointer' }}>{c.save}</button>
            <button type="button" onClick={() => { setOpen(false); setError(null); setForm(EMPTY); }}
              style={{ padding: '6px 12px', border: '1px solid #2A4358', background: 'transparent', color: '#8CA2B3', fontSize: 12, cursor: 'pointer' }}>{c.cancel}</button>
          </div>
        </div>
      )}
    </section>
  );
}
