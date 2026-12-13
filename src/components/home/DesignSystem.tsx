import React, { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';

/**
 * Tasarım sistemi sayfası: CAELUS'un renkleri, yazıları, düğmeleri ve durum rozetleri tek yerde.
 * Renk değerleri sabit yazılmaz; o anki temanın CSS değişkenlerinden canlı okunur,
 * böylece siyah beyaz ve renkli modlarda gerçekte ne kullanıldığı görünür.
 */
interface DesignSystemCopy {
  open: string;
  title: string;
  lead: string;
  colors: string;
  type: string;
  buttons: string;
  status: string;
  primary: string;
  ghost: string;
  cleared: string;
  advisory: string;
  halt: string;
  sample: string;
  close: string;
}

const TR: DesignSystemCopy = {
  open: 'Tasarım sistemi',
  title: 'Tasarım sistemi',
  lead: 'Arayüzde kullanılan renkler, yazılar, düğmeler ve durum rozetleri. Değerler o anki temadan okunur.',
  colors: 'Renkler',
  type: 'Yazı',
  buttons: 'Düğmeler',
  status: 'Durum rozetleri',
  primary: 'Ana düğme',
  ghost: 'İkincil düğme',
  cleared: 'Uygun',
  advisory: 'Dikkat',
  halt: 'Dur',
  sample: 'Çeşme → Sakız · 9 NM · 14 kn',
  close: 'Kapat',
};

const EN: DesignSystemCopy = {
  open: 'Design system',
  title: 'Design system',
  lead: 'The colours, type, buttons and status badges used in the interface. Values are read from the current theme.',
  colors: 'Colours',
  type: 'Type',
  buttons: 'Buttons',
  status: 'Status badges',
  primary: 'Primary button',
  ghost: 'Secondary button',
  cleared: 'Cleared',
  advisory: 'Advisory',
  halt: 'Halt',
  sample: 'Cesme → Chios · 9 NM · 14 kn',
  close: 'Close',
};

export function designSystemCopy(locale: string): DesignSystemCopy {
  return locale === 'tr' ? TR : EN;
}

/** Gösterilen renk değişkenleri; değerleri çalışma anında okunur. */
const COLOR_TOKENS: readonly string[] = [
  '--caelus-canvas',
  '--caelus-surface-solid',
  '--caelus-surface-muted',
  '--caelus-border-strong',
  '--caelus-ink-primary',
  '--caelus-ink-secondary',
  '--caelus-ink-muted',
  '--caelus-accent-cyan',
  '--caelus-nato-navy',
  '--caelus-holo-c2',
  '--caelus-status-cleared-fg',
  '--caelus-status-advisory-fg',
  '--caelus-status-halt-fg',
];

function readTokens(): Array<{ name: string; value: string }> {
  if (typeof window === 'undefined' || typeof getComputedStyle !== 'function') return [];
  const cs = getComputedStyle(document.documentElement);
  return COLOR_TOKENS.map((name) => ({ name, value: cs.getPropertyValue(name).trim() })).filter((t) => t.value);
}

const H3: React.CSSProperties = { margin: '20px 0 8px', fontSize: '13px', fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color: '#E5CE9F' };

export const DesignSystemDialog: React.FC<{ locale: string; onClose: () => void }> = ({ locale, onClose }) => {
  const copy = designSystemCopy(locale);
  const closeRef = useRef<HTMLButtonElement>(null);
  const [tokens] = useState(readTokens);

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const badge = (fg: string, bg: string, label: string) => (
    <span style={{ display: 'inline-flex', alignItems: 'center', height: '26px', padding: '0 10px', fontSize: '12px', fontWeight: 700, color: `var(${fg})`, background: `var(${bg})` }}>{label}</span>
  );

  return (
    <div
      data-testid="design-system-backdrop"
      onClick={onClose}
      style={{ position: 'fixed', inset: 0, zIndex: 80, background: 'rgba(0, 0, 0, 0.7)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px' }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="design-system-title"
        data-testid="design-system-dialog"
        onClick={(e) => e.stopPropagation()}
        style={{ width: 'min(720px, 100%)', maxHeight: '90vh', overflowY: 'auto', background: '#0A0D12', border: '1px solid #333842', color: '#FFFFFF', padding: '24px' }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px' }}>
          <h2 id="design-system-title" style={{ margin: 0, fontSize: '22px', fontWeight: 600 }}>
            {copy.title}
          </h2>
          <button
            ref={closeRef}
            type="button"
            data-testid="design-system-close"
            onClick={onClose}
            aria-label={copy.close}
            className="caelus-btn-ghost"
            style={{ width: '36px', height: '36px', padding: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
          >
            <X size={16} />
          </button>
        </div>
        <p style={{ margin: '10px 0 0', fontSize: '15px', color: '#D8DDE4', lineHeight: 1.55 }}>{copy.lead}</p>

        <h3 style={H3}>{copy.colors}</h3>
        <ul data-testid="design-system-colors" style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: '8px' }}>
          {tokens.map((t) => (
            <li key={t.name} style={{ border: '1px solid #222222' }}>
              <div style={{ height: '44px', background: `var(${t.name})` }} />
              <div className="caelus-telemetry-num" style={{ padding: '6px 8px', fontSize: '11px', color: '#B4BCC6', lineHeight: 1.4 }}>
                <div>{t.name.replace('--caelus-', '')}</div>
                <div style={{ color: '#8A94A3' }}>{t.value}</div>
              </div>
            </li>
          ))}
        </ul>

        <h3 style={H3}>{copy.type}</h3>
        <div style={{ display: 'grid', gap: '6px' }}>
          <div style={{ fontFamily: 'var(--caelus-font-sans)', fontSize: '28px', fontWeight: 600 }}>{copy.sample}</div>
          <div style={{ fontFamily: 'var(--caelus-font-sans)', fontSize: '15px', color: '#D8DDE4' }}>{copy.sample}</div>
          <div className="caelus-telemetry-num" style={{ fontFamily: 'var(--caelus-font-mono)', fontSize: '13px', color: '#B4BCC6' }}>{copy.sample}</div>
        </div>

        <h3 style={H3}>{copy.buttons}</h3>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
          <button type="button" className="caelus-btn-primary" style={{ height: '40px', padding: '0 16px', fontSize: '13px' }}>
            {copy.primary}
          </button>
          <button type="button" className="caelus-btn-ghost" style={{ height: '40px', padding: '0 16px', fontSize: '13px' }}>
            {copy.ghost}
          </button>
        </div>

        <h3 style={H3}>{copy.status}</h3>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
          {badge('--caelus-status-cleared-fg', '--caelus-status-cleared-bg', copy.cleared)}
          {badge('--caelus-status-advisory-fg', '--caelus-status-advisory-bg', copy.advisory)}
          {badge('--caelus-status-halt-fg', '--caelus-status-halt-bg', copy.halt)}
        </div>
      </div>
    </div>
  );
};
