import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronDown, ChevronUp, Wrench } from "lucide-react";
import { useI18n, type CaelusLocale } from "../../i18n";

export interface TopBarTool {
  testId: string;
  label: string;
  aria: string;
  icon: React.ReactNode;
  active: boolean;
  onOpen: () => void;
}

const COPY: Record<CaelusLocale, { label: string; aria: string }> = {
  tr: { label: "Araçlar", aria: "Hesap ve karşılaştırma araçlarını aç" },
  en: { label: "Tools", aria: "Open the calculation and comparison tools" },
  el: { label: "Εργαλεία", aria: "Άνοιγμα εργαλείων υπολογισμού και σύγκρισης" },
  fr: { label: "Outils", aria: "Ouvrir les outils de calcul et de comparaison" },
};

const BUTTON_STYLE: React.CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  gap: "5px",
  height: "32px",
  padding: "0 10px",
  fontSize: "12px",
  borderRadius: "0px",
  flexShrink: 0,
};

/**
 * Drawer tools of the top bar. One tool keeps its own button; two or more share a single menu,
 * because side by side they pushed the bar past the screen edge and over the logo.
 */
export const TopBarToolsMenu: React.FC<{ tools: TopBarTool[] }> = ({ tools }) => {
  const { locale } = useI18n();
  const copy = COPY[locale] ?? COPY.en;
  const [open, setOpen] = useState(false);
  const hostRef = useRef<HTMLDivElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      const target = e.target as Node;
      if (!hostRef.current?.contains(target) && !menuRef.current?.contains(target)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDocClick);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (tools.length === 0) return null;

  if (tools.length === 1) {
    const tool = tools[0];
    return (
      <button
        type="button"
        data-testid={tool.testId}
        aria-pressed={tool.active}
        aria-label={tool.aria}
        title={tool.aria}
        onClick={tool.onOpen}
        className={tool.active ? "caelus-btn-primary" : "caelus-btn-ghost"}
        style={BUTTON_STYLE}
      >
        {tool.icon}
        <span className="caelus-topbar-sm-hide">{tool.label}</span>
      </button>
    );
  }

  const anyActive = tools.some((tool) => tool.active);
  return (
    <div ref={hostRef} style={{ position: "relative", flexShrink: 0 }}>
      <button
        type="button"
        data-testid="topbar-tools-menu-btn"
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label={copy.aria}
        title={copy.aria}
        onClick={() => setOpen((v) => !v)}
        className={anyActive ? "caelus-btn-primary" : "caelus-btn-ghost"}
        style={BUTTON_STYLE}
      >
        <Wrench size={13} />
        <span className="caelus-topbar-desktop-only">{copy.label}</span>
        {open ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
      </button>
      {/* In a portal: the top bar clips its children (overflow hidden + contain), so the menu was invisible inside it. */}
      {open && createPortal(
        <div
          ref={menuRef}
          role="menu"
          data-testid="topbar-tools-menu"
          className="caelus-glass-float"
          style={{
            position: "fixed",
            top: "64px",
            right: "18px",
            minWidth: "256px",
            padding: "6px",
            zIndex: 9650,
            display: "flex",
            flexDirection: "column",
            gap: "4px",
          }}
        >
          {tools.map((tool) => (
            <button
              key={tool.testId}
              type="button"
              role="menuitem"
              data-testid={tool.testId}
              aria-label={tool.aria}
              title={tool.aria}
              className="caelus-primary-rail-item"
              style={{ color: "var(--caelus-ink-primary)" }}
              onClick={() => {
                setOpen(false);
                tool.onOpen();
              }}
            >
              {tool.icon}
              <span>{tool.label}</span>
            </button>
          ))}
        </div>,
        document.body,
      )}
    </div>
  );
};
