/**
 * Prompt 23.5: review card for a dropped SOF, ship certificate or charter party. Shows each value
 * read from the document with the line it came from; the user corrects what is wrong and only then
 * saves it to the fleet records (SOF store, certificate store, charter party store).
 */
import React, { useMemo, useState } from 'react';
import { useI18n } from '../../i18n';
import { CERTIFICATE_KINDS } from '../../domain/portEntry/certificateTracker';
import type { DroppedDocumentExtraction, Found } from '../../domain/documents/droppedDocumentExtractor';
import { addShipCertificate } from '../../data/browserCertificateStore';
import { saveCharterParty } from '../../data/browserCharterPartyStore';
import { createBimcoSof } from '../../data/globalAgencySofClient';

const COPY = {
  tr: {
    title: { sof: 'Olaylar tutanağı (SOF) okundu', certificate: 'Sertifika okundu', charter_party: 'Çarter sözleşmesi okundu' },
    intro: 'Belgeden okunan değerler aşağıda. Yanlış olanı düzeltin; kaydetmeden önce hiçbir şey saklanmaz.',
    fromDoc: 'Belgede', notInDoc: 'belgede yok', save: 'Onayla ve kaydet', cancel: 'Vazgeç', saving: 'Kaydediliyor...',
    imo: 'IMO', vessel: 'Gemi', unlocode: 'Liman (UN/LOCODE)', kind: 'Sertifika türü', other: 'Listede yok (adını yazın)', certTitle: 'Sertifika adı',
    number: 'Belge no', issuedBy: 'Düzenleyen', issuedOn: 'Düzenlenme tarihi', expiresOn: 'Geçerlilik bitişi',
    form: 'Form', cpDate: 'C/P tarihi', laycanFrom: 'Laycan başlangıcı', laycanTo: 'Laycan bitişi', demurrage: 'Demuraj', despatch: 'Despatch',
    laytime: 'Laytime', owners: 'Armatör', charterers: 'Kiracı', clauses: 'Maddeler', perDay: 'gün', perHour: 'saat',
    events: 'Olaylar', localTime: 'belgede yerel saat (LT); kaydedilen saat belgede yazdığı gibidir',
    needImo: 'Kaydetmek için 7 haneli IMO gerekli.', needPort: 'SOF için UN/LOCODE gerekli (ör. GRPIR).',
    savedSof: '{n} olaylı SOF kaydedildi.', savedCert: 'Sertifika gemi kaydına eklendi.', savedCp: 'Çarter şartları kaydedildi.',
  },
  en: {
    title: { sof: 'Statement of facts read', certificate: 'Certificate read', charter_party: 'Charter party read' },
    intro: 'These values were read from the document. Correct anything wrong; nothing is kept until you save.',
    fromDoc: 'In document', notInDoc: 'not in document', save: 'Confirm and save', cancel: 'Cancel', saving: 'Saving...',
    imo: 'IMO', vessel: 'Ship', unlocode: 'Port (UN/LOCODE)', kind: 'Certificate type', other: 'Not listed (type its name)', certTitle: 'Certificate name',
    number: 'Number', issuedBy: 'Issued by', issuedOn: 'Issued on', expiresOn: 'Valid until',
    form: 'Form', cpDate: 'C/P date', laycanFrom: 'Laycan from', laycanTo: 'Laycan to', demurrage: 'Demurrage', despatch: 'Despatch',
    laytime: 'Laytime', owners: 'Owners', charterers: 'Charterers', clauses: 'Clauses', perDay: 'day', perHour: 'hour',
    events: 'Events', localTime: 'local time (LT) in the document; saved as written',
    needImo: 'A 7-digit IMO is needed to save.', needPort: 'A UN/LOCODE is needed for a SOF (e.g. GRPIR).',
    savedSof: 'SOF with {n} events saved.', savedCert: 'Certificate added to the ship record.', savedCp: 'Charter terms saved.',
  },
};

type Draft = Record<string, string>;

const val = (f: Found<string> | null) => f?.value ?? '';

function initialDraft(x: DroppedDocumentExtraction): Draft {
  const base: Draft = { imo: val(x.imo), vessel: val(x.vesselName) };
  if (x.kind === 'sof') return { ...base, unlocode: val(x.unlocode) };
  if (x.kind === 'certificate')
    return {
      ...base,
      kind: x.certificateKind?.value ?? 'other',
      certTitle: x.certificateKind ? '' : val(x.title),
      number: val(x.number),
      issuedBy: val(x.issuedBy),
      issuedOn: val(x.issuedOn),
      expiresOn: val(x.expiresOn),
    };
  const rate = (r: typeof x.demurrage) => (r ? `${r.value.currency} ${r.value.amount}` : '');
  return {
    ...base,
    form: val(x.form),
    cpDate: val(x.cpDate),
    laycanFrom: val(x.laycanFrom),
    laycanTo: val(x.laycanTo),
    demurrage: rate(x.demurrage),
    despatch: rate(x.despatch),
    laytime: val(x.laytime),
    owners: val(x.owners),
    charterers: val(x.charterers),
  };
}

function sourceLine(x: DroppedDocumentExtraction, key: string): string | null {
  const map = x as unknown as Record<string, Found<unknown> | null | undefined>;
  const alias: Record<string, string> = { vessel: 'vesselName', kind: 'certificateKind', certTitle: 'title' };
  const f = map[alias[key] ?? key];
  return f && typeof f === 'object' && 'line' in f ? f.line : null;
}

function parseRate(text: string, per: 'day' | 'hour'): { amount: number; currency: string; per: 'day' | 'hour' } | null {
  const m = /^\s*([A-Z]{3})\s*([\d.]+)\s*$/i.exec(text);
  if (!m) return null;
  const amount = Number(m[2]);
  return Number.isFinite(amount) && amount > 0 ? { amount, currency: m[1].toUpperCase(), per } : null;
}

export const DroppedDocumentReview: React.FC<{
  filename: string;
  extraction: DroppedDocumentExtraction;
  onDone: (summary: string) => void;
  onCancel: () => void;
}> = ({ filename, extraction, onDone, onCancel }) => {
  const { locale } = useI18n();
  const c = locale.startsWith('tr') ? COPY.tr : COPY.en;
  const [draft, setDraft] = useState<Draft>(() => initialDraft(extraction));
  const [included, setIncluded] = useState<boolean[]>(() => (extraction.kind === 'sof' ? extraction.events.map(() => true) : []));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const fields = useMemo(() => {
    if (extraction.kind === 'sof') return ['imo', 'vessel', 'unlocode'];
    if (extraction.kind === 'certificate') return ['imo', 'vessel', 'kind', 'certTitle', 'number', 'issuedBy', 'issuedOn', 'expiresOn'];
    return ['imo', 'vessel', 'form', 'cpDate', 'laycanFrom', 'laycanTo', 'demurrage', 'despatch', 'laytime', 'owners', 'charterers'];
  }, [extraction.kind]);

  const set = (k: string, v: string) => setDraft((d) => ({ ...d, [k]: v }));
  const label = (k: string) => (c as unknown as Record<string, string>)[k] ?? k;

  const save = async () => {
    setError(null);
    const imo = draft.imo.trim();
    if (!/^\d{7}$/.test(imo)) {
      setError(c.needImo);
      return;
    }
    setBusy(true);
    try {
      if (extraction.kind === 'sof') {
        const unlocode = draft.unlocode.trim().toUpperCase();
        if (!/^[A-Z]{2}[A-Z0-9]{3}$/.test(unlocode)) throw new Error(c.needPort);
        const events = extraction.events.filter((_, i) => included[i]);
        const at = (code: string) => events.find((e) => e.code === code)?.utc ?? null;
        await createBimcoSof({
          vessel_imo: imo,
          unlocode,
          nor_tendered_utc: at('NOR_TENDERED'),
          all_fast_utc: at('ALL_FAST'),
          atd_utc: at('COSP'),
          events: events.map((e) => ({ event_code: e.code, timestamp_utc: e.utc })),
        });
        onDone(c.savedSof.replace('{n}', String(events.length)));
      } else if (extraction.kind === 'certificate') {
        addShipCertificate(imo, {
          kind: draft.kind,
          customTitle: draft.kind === 'other' ? draft.certTitle : null,
          number: draft.number,
          issuedBy: draft.issuedBy,
          issuedOn: draft.issuedOn,
          expiresOn: draft.expiresOn,
        });
        onDone(c.savedCert);
      } else {
        const opt = (k: string) => draft[k]?.trim() || null;
        saveCharterParty({
          imo,
          vesselName: opt('vessel'),
          sourceFile: filename,
          form: opt('form'),
          cpDate: opt('cpDate'),
          laycanFrom: opt('laycanFrom'),
          laycanTo: opt('laycanTo'),
          demurrage: parseRate(draft.demurrage, extraction.demurrage?.value.per ?? 'day'),
          despatch: parseRate(draft.despatch, extraction.despatch?.value.per ?? 'day'),
          laytime: opt('laytime'),
          owners: opt('owners'),
          charterers: opt('charterers'),
          clauses: extraction.clauses,
        });
        onDone(c.savedCp);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const input: React.CSSProperties = { background: '#0A0F1A', border: '1px solid #333', color: '#FFFFFF', padding: '4px 6px', fontSize: '12px', flex: '1 1 180px' };
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={c.title[extraction.kind]}
      data-testid="dropped-document-review"
      data-kind={extraction.kind}
      style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', zIndex: 9800, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px' }}
    >
      <div style={{ background: '#05080F', border: '1px solid #262626', maxWidth: '640px', width: '100%', maxHeight: '90vh', overflowY: 'auto', padding: '14px', display: 'flex', flexDirection: 'column', gap: '8px', color: '#E5E5E5', fontSize: '12px' }}>
        <strong style={{ fontSize: '14px', color: '#FFFFFF' }}>{c.title[extraction.kind]}</strong>
        <span style={{ color: '#A3A3A3' }}>{filename} · {c.intro}</span>
        {fields.map((k) => {
          if (k === 'certTitle' && draft.kind !== 'other') return null;
          const line = sourceLine(extraction, k);
          return (
            <label key={k} style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', alignItems: 'center' }}>
              <span style={{ flex: '0 0 140px', color: '#A3A3A3' }}>{label(k)}</span>
              {k === 'kind' ? (
                <select data-testid="review-field-kind" value={draft.kind} onChange={(e) => set('kind', e.target.value)} style={input}>
                  {CERTIFICATE_KINDS.map((kind) => (
                    <option key={kind.id} value={kind.id}>{locale.startsWith('tr') ? kind.title.tr : kind.title.en}</option>
                  ))}
                  <option value="other">{c.other}</option>
                </select>
              ) : (
                <input data-testid={`review-field-${k}`} value={draft[k] ?? ''} placeholder={c.notInDoc} onChange={(e) => set(k, e.target.value)} style={input} />
              )}
              <span style={{ flex: '1 1 100%', paddingLeft: '146px', color: '#737373' }}>{line ? `${c.fromDoc}: “${line}”` : c.notInDoc}</span>
            </label>
          );
        })}
        {extraction.kind === 'sof' && (
          <div data-testid="review-sof-events" style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            <span style={{ color: '#A3A3A3' }}>{c.events}</span>
            {extraction.events.length === 0 && <span style={{ color: '#737373' }}>{c.notInDoc}</span>}
            {extraction.events.map((e, i) => (
              <label key={`${e.code}-${e.utc}`} style={{ display: 'flex', gap: '6px', alignItems: 'flex-start' }}>
                <input type="checkbox" checked={included[i]} onChange={(ev) => setIncluded((xs) => xs.map((x, j) => (j === i ? ev.target.checked : x)))} />
                <span>
                  <strong>{e.code}</strong> {e.utc.slice(0, 16).replace('T', ' ')}
                  {e.localTime && <span style={{ color: '#C9A227' }}> · {c.localTime}</span>}
                  <br />
                  <span style={{ color: '#737373' }}>{`“${e.line}”`}</span>
                </span>
              </label>
            ))}
          </div>
        )}
        {extraction.kind === 'charter_party' && extraction.clauses.length > 0 && (
          <div data-testid="review-cp-clauses" style={{ color: '#A3A3A3' }}>
            {c.clauses}: {extraction.clauses.map((cl) => `${cl.number}. ${cl.title}`).join(' · ')}
          </div>
        )}
        {error && <span role="alert" data-testid="review-error" style={{ color: '#F87171' }}>{error}</span>}
        <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end' }}>
          <button type="button" className="caelus-btn-ghost" onClick={onCancel} disabled={busy}>{c.cancel}</button>
          <button type="button" data-testid="review-save" className="caelus-btn-ghost" onClick={() => void save()} disabled={busy}>
            {busy ? c.saving : c.save}
          </button>
        </div>
      </div>
    </div>
  );
};
