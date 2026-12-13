import React, { useMemo, useRef, useState } from 'react';
import { useI18n } from '../i18n';
import {
  EXPIRY_WARNING_DAYS,
  SAMPLE_MANIFEST_CSV,
  checkManifest,
  maskDocNo,
  parseDate,
  parseManifestCsv,
  type ManifestIssueKind,
} from '../intake/manifestCheck';

/**
 * Yolcu listesi kontrolü: CSV'yi tarayıcıda okur, sefer gününe göre sorunları gösterir.
 * Hiçbir veri gönderilmez ya da saklanmaz; sayfa kapanınca liste gider.
 */
interface PanelCopy {
  title: string;
  lead: string;
  privacy: string;
  sample: string;
  file: string;
  paste: string;
  pastePlaceholder: string;
  sailing: string;
  clear: string;
  missingColumns: string;
  total: (n: number) => string;
  withIssues: (n: number) => string;
  allClear: string;
  nationalities: string;
  line: string;
  name: string;
  doc: string;
  problem: string;
  issue: Record<ManifestIssueKind, string>;
  sampleNote: string;
}

const TR: PanelCopy = {
  title: 'Yolcu listesi kontrolü',
  lead: 'CSV yolcu listesini sefer gününe göre kontrol eder: eksik belge, süresi dolan belge, hatalı tarih ve iki kez yazılan belge numarası.',
  privacy: 'Liste bu tarayıcıdan çıkmaz ve kaydedilmez. Belge numarasının yalnız son üç hanesi görünür.',
  sample: 'Örnek listeyi yükle',
  file: 'CSV dosyası seç',
  paste: 'Ya da listeyi buraya yapıştır',
  pastePlaceholder: 'Ad Soyad;Uyruk;Belge No;Doğum Tarihi;Geçerlilik',
  sailing: 'Sefer günü',
  clear: 'Listeyi temizle',
  missingColumns: 'Ad ya da belge numarası sütunu bulunamadı. İlk satırda sütun adları olmalı.',
  total: (n) => `${n} yolcu`,
  withIssues: (n) => `${n} yolcuda kontrol gereken bir durum var`,
  allClear: 'Kontrol gereken bir durum yok.',
  nationalities: 'Uyruklar',
  line: 'Satır',
  name: 'Ad',
  doc: 'Belge',
  problem: 'Durum',
  issue: {
    missing_name: 'Ad yok',
    missing_doc: 'Belge numarası yok',
    bad_date: 'Tarih okunamadı',
    expired: 'Belgenin süresi sefer gününden önce dolmuş',
    expires_soon: `Belge sefer gününden sonraki ${EXPIRY_WARNING_DAYS} gün içinde doluyor`,
    duplicate_doc: 'Bu belge numarası listede iki kez var',
  },
  sampleNote: 'Örnek listedeki kişiler uydurmadır.',
};

const EN: PanelCopy = {
  title: 'Passenger list check',
  lead: 'Checks a CSV passenger list against the sailing day: missing documents, expired documents, unreadable dates and document numbers listed twice.',
  privacy: 'The list never leaves this browser and is not saved. Only the last three characters of each document number are shown.',
  sample: 'Load sample list',
  file: 'Choose CSV file',
  paste: 'Or paste the list here',
  pastePlaceholder: 'Name;Nationality;Document No;Date of birth;Expiry',
  sailing: 'Sailing day',
  clear: 'Clear list',
  missingColumns: 'No name or document number column found. The first line must hold column names.',
  total: (n) => `${n} passengers`,
  withIssues: (n) => `${n} passengers need a check`,
  allClear: 'Nothing needs a check.',
  nationalities: 'Nationalities',
  line: 'Line',
  name: 'Name',
  doc: 'Document',
  problem: 'Finding',
  issue: {
    missing_name: 'No name',
    missing_doc: 'No document number',
    bad_date: 'Date could not be read',
    expired: 'Document expired before the sailing day',
    expires_soon: `Document expires within ${EXPIRY_WARNING_DAYS} days after the sailing day`,
    duplicate_doc: 'This document number appears twice',
  },
  sampleNote: 'The people in the sample list are made up.',
};

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export const ManifestCheckPanel: React.FC = () => {
  const { locale } = useI18n();
  const copy = locale === 'tr' ? TR : EN;
  const [text, setText] = useState('');
  const [sailing, setSailing] = useState(todayIso());
  const [usedSample, setUsedSample] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const parsed = useMemo(() => (text.trim() ? parseManifestCsv(text) : null), [text]);
  const summary = useMemo(() => {
    const sailingDate = parseDate(sailing) ?? parseDate(todayIso());
    return parsed && parsed.missingColumns.length === 0 && sailingDate ? checkManifest(parsed.rows, sailingDate) : null;
  }, [parsed, sailing]);
  const rowByLine = useMemo(() => new Map((parsed?.rows ?? []).map((r) => [r.line, r])), [parsed]);

  const onFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => {
      setText(typeof reader.result === 'string' ? reader.result : '');
      setUsedSample(false);
    };
    reader.readAsText(f);
    e.target.value = '';
  };

  const clear = () => {
    setText('');
    setUsedSample(false);
    if (fileRef.current) fileRef.current.value = '';
  };

  const box: React.CSSProperties = { background: '#0A0D12', border: '1px solid #333842', padding: '16px', color: '#FFFFFF' };
  const inputStyle: React.CSSProperties = { background: '#000000', color: '#FFFFFF', border: '1px solid #333842', fontSize: '14px' };

  return (
    <section data-testid="manifest-check-panel" aria-labelledby="manifest-check-title" style={{ ...box, display: 'grid', gap: '12px' }}>
      <h3 id="manifest-check-title" style={{ margin: 0, fontSize: '18px', fontWeight: 600 }}>
        {copy.title}
      </h3>
      <p style={{ margin: 0, fontSize: '14px', color: '#D8DDE4', lineHeight: 1.5 }}>{copy.lead}</p>
      <p data-testid="manifest-check-privacy" style={{ margin: 0, fontSize: '13px', color: '#B4BCC6', lineHeight: 1.5 }}>
        {copy.privacy}
      </p>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center' }}>
        <button
          type="button"
          data-testid="manifest-check-sample"
          className="caelus-btn-ghost"
          onClick={() => {
            setText(SAMPLE_MANIFEST_CSV);
            setUsedSample(true);
          }}
          style={{ minHeight: '40px', padding: '0 14px', fontSize: '13px' }}
        >
          {copy.sample}
        </button>
        <label className="caelus-btn-ghost" style={{ minHeight: '40px', padding: '0 14px', fontSize: '13px', display: 'inline-flex', alignItems: 'center', cursor: 'pointer' }}>
          {copy.file}
          <input
            ref={fileRef}
            type="file"
            accept=".csv,text/csv,text/plain"
            data-testid="manifest-check-file"
            onChange={onFile}
            style={{ position: 'absolute', width: '1px', height: '1px', opacity: 0, overflow: 'hidden' }}
          />
        </label>
        <label style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', fontSize: '13px', color: '#B4BCC6' }}>
          {copy.sailing}
          <input
            type="date"
            data-testid="manifest-check-sailing"
            value={sailing}
            onChange={(e) => setSailing(e.target.value)}
            className="caelus-input"
            style={{ ...inputStyle, height: '40px', padding: '0 8px' }}
          />
        </label>
        {text ? (
          <button
            type="button"
            data-testid="manifest-check-clear"
            className="caelus-btn-ghost"
            onClick={clear}
            style={{ minHeight: '40px', padding: '0 14px', fontSize: '13px' }}
          >
            {copy.clear}
          </button>
        ) : null}
      </div>
      <label htmlFor="manifest-check-input" style={{ fontSize: '13px', color: '#B4BCC6' }}>
        {copy.paste}
      </label>
      <textarea
        id="manifest-check-input"
        data-testid="manifest-check-input"
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setUsedSample(false);
        }}
        placeholder={copy.pastePlaceholder}
        rows={4}
        spellCheck={false}
        autoComplete="off"
        className="caelus-input"
        style={{ ...inputStyle, padding: '10px', fontFamily: 'inherit', resize: 'vertical' }}
      />

      {parsed && parsed.missingColumns.length > 0 ? (
        <p role="alert" data-testid="manifest-check-columns" style={{ margin: 0, fontSize: '14px', color: '#E5CE9F' }}>
          {copy.missingColumns}
        </p>
      ) : null}

      {summary ? (
        <div data-testid="manifest-check-result" style={{ display: 'grid', gap: '10px' }}>
          <p style={{ margin: 0, fontSize: '15px', fontWeight: 600 }}>
            {copy.total(summary.total)}
            {' · '}
            <span data-testid="manifest-check-issue-count">
              {summary.withIssues > 0 ? copy.withIssues(summary.withIssues) : copy.allClear}
            </span>
          </p>
          {usedSample ? <p style={{ margin: 0, fontSize: '13px', color: '#8A94A3' }}>{copy.sampleNote}</p> : null}
          <p data-testid="manifest-check-nationalities" style={{ margin: 0, fontSize: '13px', color: '#B4BCC6' }}>
            {`${copy.nationalities}: ${summary.byNationality.map((n) => `${n.code} ${n.count}`).join(' · ')}`}
          </p>
          {summary.issues.length > 0 ? (
            <div style={{ overflowX: 'auto' }}>
              <table data-testid="manifest-check-issues" style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
                <thead>
                  <tr style={{ textAlign: 'left', color: '#8A94A3' }}>
                    <th style={{ padding: '6px 8px', fontWeight: 500 }}>{copy.line}</th>
                    <th style={{ padding: '6px 8px', fontWeight: 500 }}>{copy.name}</th>
                    <th style={{ padding: '6px 8px', fontWeight: 500 }}>{copy.doc}</th>
                    <th style={{ padding: '6px 8px', fontWeight: 500 }}>{copy.problem}</th>
                  </tr>
                </thead>
                <tbody>
                  {summary.issues.map((iss, i) => {
                    const r = rowByLine.get(iss.line);
                    return (
                      <tr key={`${iss.line}-${iss.kind}-${i}`} data-issue={iss.kind} style={{ borderTop: '1px solid #1C2028' }}>
                        <td className="caelus-telemetry-num" style={{ padding: '6px 8px' }}>
                          {iss.line}
                        </td>
                        <td style={{ padding: '6px 8px' }}>{r?.fullName ?? ''}</td>
                        <td className="caelus-telemetry-num" style={{ padding: '6px 8px' }}>
                          {maskDocNo(r?.docNo ?? '')}
                        </td>
                        <td style={{ padding: '6px 8px', color: '#E5CE9F' }}>{copy.issue[iss.kind]}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
};
