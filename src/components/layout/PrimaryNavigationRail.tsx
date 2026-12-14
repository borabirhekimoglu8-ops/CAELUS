import React from "react";
import {
  Globe2,
  Ship,
  Building2,
  ClipboardCheck,
  TrendingUp,
  Compass,
  Newspaper,
  Database,
  Mic,
  PanelLeftOpen,
  PanelLeftClose,
} from "lucide-react";
import { useI18n } from "../../i18n";

export type PrimaryDomainId =
  | "globe"
  | "fleet"
  | "ports_authorities"
  | "manifests_commercial"
  | "executive_finance"
  | "worldmonitor"
  | "market_watch"
  | "local_vault"
  | "assistant";

interface PrimaryNavigationRailProps {
  activeDomain: PrimaryDomainId;
  expanded: boolean;
  onToggleExpanded: () => void;
  onSelectDomain: (domain: PrimaryDomainId) => void;
}

/**
 * CAELUS OS — Single-Level Left Collapsible Primary Navigation Rail (56px <-> 220px, CLS = 0)
 * Dokuz alan beş bölümde: Planla, İzle, Limanlar, Raporlar, Laboratuvar.
 */
export const PrimaryNavigationRail: React.FC<PrimaryNavigationRailProps> = ({
  activeDomain,
  expanded,
  onToggleExpanded,
  onSelectDomain,
}) => {
  const { t, tf } = useI18n();

  const domains: Array<{
    id: PrimaryDomainId;
    label: string;
    icon: React.ComponentType<{ size?: number }>;
  }> = [
    { id: "globe", label: t("nav.passage"), icon: Globe2 },
    { id: "fleet", label: t("nav.fleet_studio"), icon: Ship },
    { id: "ports_authorities", label: t("nav.agencies"), icon: Building2 },
    { id: "manifests_commercial", label: t("nav.manifests"), icon: ClipboardCheck },
    { id: "executive_finance", label: t("nav.executive"), icon: TrendingUp },
    { id: "worldmonitor", label: t("nav.worldmonitor"), icon: Compass },
    { id: "market_watch", label: t("nav.market_watch"), icon: Newspaper },
    { id: "local_vault", label: t("nav.gbrain"), icon: Database },
    { id: "assistant", label: t("nav.assistant"), icon: Mic },
  ];

  // Beş bölüm: her alan tek bir işe bağlı. Hiçbir alan silinmedi, yalnız gruplandı.
  const SECTIONS: Array<{ key: "plan" | "watch" | "ports" | "reports" | "lab"; ids: PrimaryDomainId[] }> = [
    { key: "plan", ids: ["globe", "fleet"] },
    { key: "watch", ids: ["worldmonitor", "market_watch"] },
    { key: "ports", ids: ["ports_authorities", "manifests_commercial"] },
    { key: "reports", ids: ["executive_finance", "local_vault"] },
    { key: "lab", ids: ["assistant"] },
  ];

  const renderItem = (item: (typeof domains)[number]) => {
    const Icon = item.icon;
    const active = activeDomain === item.id;
    return (
      <button
        key={item.id}
        type="button"
        data-testid={`primary-rail-${item.id}`}
        data-rail-tier="primary"
        aria-current={active ? "page" : undefined}
        title={item.label}
        aria-label={item.label}
        className="caelus-primary-rail-item"
        onClick={() => onSelectDomain(item.id)}
      >
        <Icon size={17} />
        <span className="caelus-primary-rail-label">{item.label}</span>
      </button>
    );
  };

  return (
    <nav
      aria-label={tf("rail-aria")}
      data-testid="primary-navigation-rail"
      data-expanded={expanded ? "true" : "false"}
      className="caelus-primary-rail caelus-rail caelus-no-print"
    >
      <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
        {SECTIONS.map((section, i) => (
          <div key={section.key} role="group" aria-label={tf(`rail-section-${section.key}`)} data-testid={`primary-rail-section-${section.key}`} style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
            <div
              className="caelus-primary-rail-divider"
              data-testid={i === 1 ? "primary-rail-more-divider" : undefined}
              style={i === 0 ? { borderTop: "none", marginTop: 0, paddingTop: 0 } : undefined}
            >
              <span className="caelus-primary-rail-label caelus-primary-rail-more-label">{tf(`rail-section-${section.key}`)}</span>
            </div>
            {section.ids
              .map((id) => domains.find((d) => d.id === id))
              .filter((d): d is (typeof domains)[number] => Boolean(d))
              .map(renderItem)}
          </div>
        ))}
      </div>

      <button
        type="button"
        data-testid="primary-rail-toggle"
        className="caelus-primary-rail-item"
        onClick={onToggleExpanded}
        title={expanded ? tf("rail-collapse") : tf("rail-expand")}
        aria-label={expanded ? tf("rail-collapse") : tf("rail-expand")}
        aria-expanded={expanded}
      >
        {expanded ? <PanelLeftClose size={16} /> : <PanelLeftOpen size={16} />}
        <span className="caelus-primary-rail-label">
          {expanded ? tf("rail-collapse") : tf("rail-expand")}
        </span>
      </button>
    </nav>
  );
};
