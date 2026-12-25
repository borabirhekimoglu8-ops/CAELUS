import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, Printer, ShieldCheck, Copy, Box, FileCheck2 } from 'lucide-react';
import { useI18n } from '../../i18n';
import { MENU_COPY_BY_LOCALE } from '../../domain/navigation/menuModel';

export interface ScreenExportHandlers {
  onPrintA4: () => void;
  onPrintAuthority: () => void;
  onCopySummary: () => void;
  onOpenStudio3d: () => void;
}

interface ScreenExportMenuProps {
  handlers?: ScreenExportHandlers;
}

/**
 * Replaces the legacy "Raporlar" menu section: every screen exposes a single consistent
 * "Dışa aktar" ("Export") button with the exact existing export actions (<= 2 clicks).
 */
export const ScreenExportMenu: React.FC<ScreenExportMenuProps> = ({ handlers }) => {
  const { locale } = useI18n();
  const copy = MENU_COPY_BY_LOCALE[locale] ?? MENU_COPY_BY_LOCALE.en;
  const [open, setOpen] = useState(false);
  const hostRef = useRef<HTMLDivElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      const target = e.target as Node;
      if (!hostRef.current?.contains(target) && !menuRef.current?.contains(target)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const runAndClose = (fn?: () => void) => {
    setOpen(false);
    if (fn) fn();
    else if (typeof window !== 'undefined') window.print();
  };

  return (
    <div ref={hostRef} style={{ position: 'relative', flexShrink: 0 }}>
      <button
        type="button"
        data-testid="screen-export-btn"
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label={copy.exportAria}
        title={copy.exportAria}
        onClick={() => setOpen((v) => !v)}
        className="caelus-btn-ghost"
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: '6px',
          minHeight: '44px',
          padding: '0 12px',
          fontSize: '14px',
          borderRadius: '0px',
          flexShrink: 0,
        }}
      >
        <Download size={14} />
        <span className="caelus-topbar-desktop-only">{copy.exportLabel}</span>
      </button>

      {/* In a portal: the top bar clips its children (overflow hidden + contain), so the menu was invisible inside it. */}
      {open && createPortal(
        <div
          ref={menuRef}
          role="menu"
          data-testid="screen-export-menu"
          className="caelus-glass-float"
          style={{
            position: 'fixed',
            top: '64px',
            right: '18px',
            minWidth: '272px',
            padding: '8px',
            borderRadius: '0px',
            zIndex: 9650,
            display: 'flex',
            flexDirection: 'column',
            gap: '4px',
          }}
        >
          <button
            type="button"
            role="menuitem"
            data-testid="export-action-a4"
            className="caelus-primary-rail-item"
            style={{ color: 'var(--caelus-ink-primary)', minHeight: '44px', fontSize: '14px', borderRadius: '0px' }}
            onClick={() => runAndClose(handlers?.onPrintA4)}
          >
            <Printer size={15} />
            <span>{copy.exportA4}</span>
          </button>
          <button
            type="button"
            role="menuitem"
            data-testid="export-action-authority"
            className="caelus-primary-rail-item"
            style={{ color: 'var(--caelus-ink-primary)', minHeight: '44px', fontSize: '14px', borderRadius: '0px' }}
            onClick={() => runAndClose(handlers?.onPrintAuthority)}
          >
            <ShieldCheck size={15} />
            <span>{copy.exportAuthority}</span>
          </button>
          <button
            type="button"
            role="menuitem"
            data-testid="export-action-summary"
            className="caelus-primary-rail-item"
            style={{ color: 'var(--caelus-ink-primary)', minHeight: '44px', fontSize: '14px', borderRadius: '0px' }}
            onClick={() => runAndClose(handlers?.onCopySummary)}
          >
            <Copy size={15} />
            <span>{copy.exportSummary}</span>
          </button>
          <button
            type="button"
            role="menuitem"
            data-testid="export-action-studio3d"
            className="caelus-primary-rail-item"
            style={{ color: 'var(--caelus-ink-primary)', minHeight: '44px', fontSize: '14px', borderRadius: '0px' }}
            onClick={() => runAndClose(handlers?.onOpenStudio3d)}
          >
            <Box size={15} />
            <span>{copy.exportStudio3d}</span>
          </button>
          <a
            role="menuitem"
            data-testid="export-action-sbom"
            href="/generated/sbom.cdx.json"
            download="caelus-sbom.cdx.json"
            className="caelus-primary-rail-item"
            style={{ color: 'var(--caelus-ink-primary)', textDecoration: 'none', minHeight: '44px', fontSize: '14px', borderRadius: '0px' }}
            onClick={() => setOpen(false)}
          >
            <FileCheck2 size={15} />
            <span>{copy.exportSbom}</span>
          </a>
        </div>,
        document.body,
      )}
    </div>
  );
};
