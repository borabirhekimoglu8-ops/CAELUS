import React, { useEffect, useRef } from 'react';
import { X } from 'lucide-react';

/**
 * Veri durumu merkezi: ekranda görünen her bilgi hangi kaynaktan geliyor ve şu an ne durumda.
 * Canlı, son kayıt (zamanıyla), bekleniyor ya da bağlı değil. Hiçbir durum uydurulmaz:
 * satırlar yalnız ana ekranın zaten okuduğu gerçek durumdan kurulur.
 */
export type DataSourceState = 'live' | 'cached' | 'waiting' | 'off' | 'local';

export interface DataSourceRow {
  id: string;
  name: string;
  state: DataSourceState;
  /** Gösterilen verinin alındığı an (ISO), varsa. */
  asOf: string | null;
  /** Kısa açıklama: kaynak adı ya da kayıt sayısı. */
  detail?: string;
}

interface DataStatusCopy {
  open: string;
  title: string;
  lead: string;
  state: Record<DataSourceState, string>;
  asOf: (when: string) => string;
  rule: string;
  close: string;
}

const TR: DataStatusCopy = {
  open: 'Veri durumu',
  title: 'Veri durumu',
  lead: 'Ekrandaki her bilginin kaynağı ve şu anki durumu.',
  state: { live: 'Canlı', cached: 'Son kayıt', waiting: 'Bekleniyor', off: 'Bağlı değil', local: 'Bu tarayıcıda' },
  asOf: (w) => `alındı: ${w}`,
  rule: 'Bağlı olmayan kaynak boş görünür. CAELUS eksik veriyi tahminle doldurmaz.',
  close: 'Kapat',
};

const EN: DataStatusCopy = {
  open: 'Data status',
  title: 'Data status',
  lead: 'Where each piece of information on screen comes from, and its state right now.',
  state: { live: 'Live', cached: 'Last record', waiting: 'Waiting', off: 'Not connected', local: 'In this browser' },
  asOf: (w) => `fetched ${w}`,
  rule: 'A source that is not connected stays empty. CAELUS never fills missing data with guesses.',
  close: 'Close',
};

export function dataStatusCopy(locale: string): DataStatusCopy {
  return locale === 'tr' ? TR : EN;
}

const DOT: Record<DataSourceState, string> = {
  live: '#7FD1A8',
  cached: '#E5CE9F',
  waiting: '#8A94A3',
  off: '#5A616C',
  local: '#9FB3C9',
};

export const DataStatusDialog: React.FC<{ locale: string; rows: DataSourceRow[]; onClose: () => void }> = ({
  locale,
  rows,
  onClose,
}) => {
  const copy = dataStatusCopy(locale);
  const closeRef = useRef<HTMLButtonElement>(null);
  const fmt = (iso: string) => {
    const d = new Date(iso);
    return Number.isNaN(d.getTime())
      ? iso
      : d.toLocaleString(locale === 'tr' ? 'tr-TR' : 'en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
  };

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      data-testid="data-status-backdrop"
      onClick={onClose}
      style={{ position: 'fixed', inset: 0, zIndex: 80, background: 'rgba(0, 0, 0, 0.7)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px' }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="data-status-title"
        data-testid="data-status-dialog"
        onClick={(e) => e.stopPropagation()}
        style={{ width: 'min(600px, 100%)', maxHeight: '90vh', overflowY: 'auto', background: '#0A0D12', border: '1px solid #333842', color: '#FFFFFF', padding: '24px' }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px' }}>
          <h2 id="data-status-title" style={{ margin: 0, fontSize: '22px', fontWeight: 600 }}>
            {copy.title}
          </h2>
          <button
            ref={closeRef}
            type="button"
            data-testid="data-status-close"
            onClick={onClose}
            aria-label={copy.close}
            className="caelus-btn-ghost"
            style={{ width: '36px', height: '36px', padding: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
          >
            <X size={16} />
          </button>
        </div>
        <p style={{ margin: '10px 0 16px', fontSize: '15px', color: '#D8DDE4', lineHeight: 1.55 }}>{copy.lead}</p>
        <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: '2px' }}>
          {rows.map((r) => (
            <li
              key={r.id}
              data-testid={`data-status-row-${r.id}`}
              data-state={r.state}
              style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: '4px 12px', padding: '10px 0', borderBottom: '1px solid #1C2028' }}
            >
              <span style={{ fontSize: '14px', fontWeight: 600 }}>{r.name}</span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '13px', color: '#D8DDE4' }}>
                <span aria-hidden="true" style={{ width: '8px', height: '8px', borderRadius: '50%', background: DOT[r.state] }} />
                {copy.state[r.state]}
              </span>
              <span className="caelus-telemetry-num" style={{ gridColumn: '1 / -1', fontSize: '12.5px', color: '#8A94A3' }}>
                {[r.detail, r.asOf ? copy.asOf(fmt(r.asOf)) : null].filter(Boolean).join(' · ')}
              </span>
            </li>
          ))}
        </ul>
        <p style={{ margin: '16px 0 0', fontSize: '13px', color: '#B4BCC6', lineHeight: 1.5 }}>{copy.rule}</p>
      </div>
    </div>
  );
};
