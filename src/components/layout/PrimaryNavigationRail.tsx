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
 * Dört ana alan üstte; ikincil beş alan "Diğer" başlığı altında, sakin görünümde.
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

  // İlk dört alan günlük işin tamamıdır; diğerleri "Diğer" altında, her zaman tek tıkla erişilebilir.
  const PRIMARY_IDS: PrimaryDomainId[] = ["globe", "fleet", "ports_authorities", "executive_finance"];
  const primaryDomains = domains.filter((d) => PRIMARY_IDS.includes(d.id));
  const secondaryDomains = domains.filter((d) => !PRIMARY_IDS.includes(d.id));

  const renderItem = (item: (typeof domains)[number]) => {
    const Icon = item.icon;
    const active = activeDomain === item.id;
    const secondary = !PRIMARY_IDS.includes(item.id);
    return (
      <button
        key={item.id}
        type="button"
        data-testid={`primary-rail-${item.id}`}
        data-rail-tier={secondary ? "secondary" : "primary"}
        aria-current={active ? "page" : undefined}
        title={item.label}
        aria-label={item.label}
        className="caelus-primary-rail-item"
        onClick={() => onSelectDomain(item.id)}
      >
        <Icon size={secondary ? 15 : 17} />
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
        {primaryDomains.map(renderItem)}

        {/* Aşamalı gösterim: ikincil alanlar silinmedi, "Diğer" başlığı altında sakin görünümde duruyor */}
        <div className="caelus-primary-rail-divider" data-testid="primary-rail-more-divider">
          <span className="caelus-primary-rail-label caelus-primary-rail-more-label">{tf("rail-more")}</span>
        </div>
        {secondaryDomains.map(renderItem)}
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
