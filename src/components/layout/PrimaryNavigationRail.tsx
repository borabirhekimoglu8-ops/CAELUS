import React, { useEffect, useState } from "react";
import {
  Globe2,
  Ship,
  Building2,
  ClipboardCheck,
  TrendingUp,
  Compass,
  Newspaper,
  Database,
  Sparkles,
  PanelLeftOpen,
  PanelLeftClose,
  Pin,
  Clock,
  FileBadge,
  Route,
  Box,
} from "lucide-react";
import { useI18n } from "../../i18n";
import {
  computeMenuBadges,
  computeMenuHeadingOrder,
  headingForDomain,
  MENU_COPY_BY_LOCALE,
  MENU_HEADING_GROUPS,
  type MenuBadgeCountsInput,
  type MenuHeadingId,
  type MenuPersonaId,
  type NavRecentEntry,
} from "../../domain/navigation/menuModel";
import { CaelusCoreSearchBar } from "../command/CaelusCoreSearchBar";
import {
  getCoreFaceState,
  subscribeCoreFaceState,
  type CoreFaceState,
} from "../../domain/oceanIntro/coreFaceEvents";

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

export interface SelectedShipMenuSummary {
  readonly imo: string;
  readonly name: string;
}

interface PrimaryNavigationRailProps {
  activeDomain: PrimaryDomainId;
  expanded: boolean;
  onToggleExpanded: () => void;
  onSelectDomain: (domain: PrimaryDomainId) => void;
  /** Feature flag `new_menu` (Task 11 PR 1). Defaults to true. */
  newMenuEnabled?: boolean;
  /** Feature flag `ocean_intro` (Task 11 PR 5). Defaults to true. */
  oceanIntroEnabled?: boolean;
  menuPersona?: MenuPersonaId;
  badgeCounts?: MenuBadgeCountsInput;
  selectedShip?: SelectedShipMenuSummary | null;
  favourites?: readonly PrimaryDomainId[];
  recents?: readonly NavRecentEntry[];
  onToggleFavourite?: (domain: PrimaryDomainId) => void;
  onSelectRecent?: (entry: NavRecentEntry) => void;
  onOpenQuickJump?: (initialQuery?: string) => void;
  onSubmitCoreQuery?: (rawQuery: string) => void;
  onClickHomeLogo?: () => void;
  onShipShortcutCerts?: () => void;
  onShipShortcutRoute?: () => void;
  onShipShortcutTwin?: () => void;
}

const DOMAIN_ICONS: Record<PrimaryDomainId, React.ComponentType<{ size?: number }>> = {
  globe: Globe2,
  fleet: Ship,
  worldmonitor: Compass,
  ports_authorities: Building2,
  manifests_commercial: ClipboardCheck,
  executive_finance: TrendingUp,
  market_watch: Newspaper,
  local_vault: Database,
  assistant: Sparkles,
};

const HEADING_ICONS: Record<MenuHeadingId, React.ComponentType<{ size?: number }>> = {
  filo: Ship,
  sefer: Route,
  sirket: Building2,
};

/**
 * CAELUS OS — Task 11 PR 1 (`new_menu`) Collapsible 3-Heading Navigation Rail
 *
 * Three headings: Filo / Sefer / Şirket (ordered by active role) with real-data badges,
 * sacred ~28px top logo with slow external breathing halo, top Çekirdek search box,
 * selected-ship context block (Sertifikalar / Rota / İkiz), pinned favourites (max 4),
 * last 3 visited ships/ports, hover-expand icon rail, and thin gold active bar.
 * Legacy 5-section layout remains cleanly preserved when `?flags=new_menu=0`.
 */
export const PrimaryNavigationRail: React.FC<PrimaryNavigationRailProps> = ({
  activeDomain,
  expanded,
  onToggleExpanded,
  onSelectDomain,
  newMenuEnabled = true,
  oceanIntroEnabled = true,
  menuPersona = "fleet_manager",
  badgeCounts = { fleetCount: 0, activeVoyageCount: 0, openIngestCount: 0, warningCount: 0 },
  selectedShip = null,
  favourites = [],
  recents = [],
  onToggleFavourite,
  onSelectRecent,
  onOpenQuickJump,
  onSubmitCoreQuery,
  onClickHomeLogo,
  onShipShortcutCerts,
  onShipShortcutRoute,
  onShipShortcutTwin,
}) => {
  const { locale, t, tf } = useI18n();
  const copy = MENU_COPY_BY_LOCALE[locale] ?? MENU_COPY_BY_LOCALE.en;
  const [hoverExpanded, setHoverExpanded] = useState(false);
  const [focusedHeading, setFocusedHeading] = useState<MenuHeadingId | null>(null);
  const [coreFaceState, setCoreFaceState] = useState<CoreFaceState>(() => getCoreFaceState());

  useEffect(() => {
    if (!oceanIntroEnabled) {
      setCoreFaceState("idle");
      return;
    }
    setCoreFaceState(getCoreFaceState());
    return subscribeCoreFaceState(setCoreFaceState);
  }, [oceanIntroEnabled]);

  const effectivelyExpanded = expanded || hoverExpanded;

  // Legacy 5-group layout retained behind `?flags=new_menu=0` for safe rollback & before/after diffs
  if (!newMenuEnabled) {
    const legacyDomains: Array<{ id: PrimaryDomainId; label: string }> = [
      { id: "globe", label: t("nav.passage") },
      { id: "fleet", label: t("nav.fleet_studio") },
      { id: "ports_authorities", label: t("nav.agencies") },
      { id: "manifests_commercial", label: t("nav.manifests") },
      { id: "executive_finance", label: t("nav.executive") },
      { id: "worldmonitor", label: t("nav.worldmonitor") },
      { id: "market_watch", label: t("nav.market_watch") },
      { id: "local_vault", label: t("nav.gbrain") },
      { id: "assistant", label: t("nav.assistant") },
    ];
    const legacySections: Array<{ key: "plan" | "watch" | "ports" | "reports" | "lab"; ids: PrimaryDomainId[] }> = [
      { key: "plan", ids: ["globe", "fleet"] },
      { key: "watch", ids: ["worldmonitor", "market_watch"] },
      { key: "ports", ids: ["ports_authorities", "manifests_commercial"] },
      { key: "reports", ids: ["executive_finance", "local_vault"] },
      { key: "lab", ids: ["assistant"] },
    ];
    return (
      <nav
        aria-label={tf("rail-aria")}
        data-testid="primary-navigation-rail"
        data-menu-mode="legacy"
        data-expanded={expanded ? "true" : "false"}
        className="caelus-primary-rail caelus-rail caelus-no-print"
      >
        <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
          {legacySections.map((section, i) => (
            <div
              key={section.key}
              role="group"
              aria-label={tf(`rail-section-${section.key}`)}
              data-testid={`primary-rail-section-${section.key}`}
              style={{ display: "flex", flexDirection: "column", gap: "4px" }}
            >
              <div
                className="caelus-primary-rail-divider"
                data-testid={i === 1 ? "primary-rail-more-divider" : undefined}
                style={i === 0 ? { borderTop: "none", marginTop: 0, paddingTop: 0 } : undefined}
              >
                <span className="caelus-primary-rail-label caelus-primary-rail-more-label">
                  {tf(`rail-section-${section.key}`)}
                </span>
              </div>
              {section.ids.map((id) => {
                const Icon = DOMAIN_ICONS[id];
                const label = legacyDomains.find((d) => d.id === id)?.label ?? id;
                const active = activeDomain === id;
                return (
                  <button
                    key={id}
                    type="button"
                    data-testid={`primary-rail-${id}`}
                    data-rail-tier="primary"
                    aria-current={active ? "page" : undefined}
                    title={label}
                    aria-label={label}
                    className="caelus-primary-rail-item"
                    onClick={() => onSelectDomain(id)}
                  >
                    <Icon size={17} />
                    <span className="caelus-primary-rail-label">{label}</span>
                  </button>
                );
              })}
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
  }

  const orderedHeadings = computeMenuHeadingOrder(menuPersona);
  const badges = computeMenuBadges(badgeCounts);
  const activeHeading = headingForDomain(activeDomain);

  return (
    <nav
      aria-label={tf("rail-aria")}
      data-testid="primary-navigation-rail"
      data-menu-mode="new_menu"
      data-menu-persona={menuPersona}
      data-expanded={expanded ? "true" : "false"}
      data-hover-expanded={!expanded && hoverExpanded ? "true" : "false"}
      className="caelus-primary-rail caelus-rail caelus-no-print"
      onMouseEnter={() => {
        if (!expanded) setHoverExpanded(true);
      }}
      onMouseLeave={() => {
        setHoverExpanded(false);
        setFocusedHeading(null);
      }}
    >
      {/* Never shrinks: on a short screen the rail scrolls instead of sliding under the toggle. */}
      <div style={{ display: "flex", flexDirection: "column", gap: "8px", flexShrink: 0 }}>
        {/* 1. Sacred ~28px Logo with slow external breathing halo (SVG untouched) */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: effectivelyExpanded ? "space-between" : "center",
            gap: "8px",
            padding: "2px 4px 6px",
            borderBottom: "1px solid var(--caelus-border-subtle)",
          }}
        >
          <button
            type="button"
            data-testid="rail-sacred-logo-btn"
            aria-label={tf("header-brand-wordmark")}
            title={tf("header-brand-wordmark")}
            onClick={() => {
              if (onClickHomeLogo) onClickHomeLogo();
              else onSelectDomain("globe");
            }}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "8px",
              border: "none",
              background: "transparent",
              padding: 0,
              cursor: "pointer",
            }}
          >
            <span
              className="caelus-rail-logo-halo"
              data-testid="rail-sacred-logo-halo"
              data-core-state={oceanIntroEnabled ? coreFaceState : "idle"}
            >
              <img
                src="/brand/caelus-logo.svg"
                alt="CAELUS"
                data-testid="rail-sacred-logo"
                width={28}
                height={28}
                style={{ display: "block", position: "relative", zIndex: 1 }}
              />
            </span>
            {effectivelyExpanded && (
              <span
                className="caelus-telemetry-num"
                style={{
                  fontSize: "12px",
                  fontWeight: 700,
                  letterSpacing: "0.2em",
                  color: "var(--caelus-gold-text, #F5E7C6)",
                }}
              >
                {tf("header-brand-wordmark")}
              </span>
            )}
          </button>
        </div>

        {/* 2. Top Çekirdek search box (same reusable component as PR 3) + 1-click CAELUS Çekirdek */}
        <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
          <CaelusCoreSearchBar
            compact={!effectivelyExpanded}
            onOpenQuickJump={(q) => onOpenQuickJump?.(q)}
            onOpenCore={() => onSelectDomain("assistant")}
            onSubmitIntent={onSubmitCoreQuery}
          />
          <button
            type="button"
            data-testid="primary-rail-assistant"
            data-rail-tier="primary"
            aria-current={activeDomain === "assistant" ? "page" : undefined}
            title={copy.coreOpenLabel}
            aria-label={copy.coreOpenLabel}
            className="caelus-primary-rail-item"
            onClick={() => onSelectDomain("assistant")}
          >
            <Sparkles size={16} style={{ color: "var(--caelus-gold, #C4A66F)", flexShrink: 0 }} />
            <span className="caelus-primary-rail-label">{copy.coreOpenLabel}</span>
          </button>
        </div>

        {/* 3. Selected-Ship Context Block (Sertifikalar / Rota / İkiz) — Hover-Invariant Height */}
        {selectedShip && expanded && (
          <div
            data-testid="rail-selected-ship-context"
            style={{
              padding: "8px",
              border: "1px solid rgba(196, 166, 111, 0.34)",
              borderLeft: "2px solid var(--caelus-gold, #C4A66F)",
              background: "var(--caelus-surface)",
              display: "flex",
              flexDirection: "column",
              gap: "6px",
            }}
          >
            <div
              style={{
                fontSize: "10px",
                fontWeight: 700,
                letterSpacing: "0.1em",
                textTransform: "uppercase",
                color: "var(--caelus-gold-text, #F5E7C6)",
              }}
            >
              {copy.shipContextTitle}
            </div>
            <div
              className="caelus-telemetry-num"
              style={{
                fontSize: "12px",
                fontWeight: 700,
                color: "var(--caelus-ink-primary)",
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}
              title={`${selectedShip.name} · IMO ${selectedShip.imo}`}
            >
              {selectedShip.name}
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: "4px" }}>
              <button
                type="button"
                data-testid="rail-ship-shortcut-certs"
                className="caelus-btn-ghost"
                style={{ fontSize: "10.5px", padding: "4px 2px", display: "inline-flex", alignItems: "center", justifyContent: "center", gap: "3px" }}
                onClick={() => (onShipShortcutCerts ? onShipShortcutCerts() : onSelectDomain("fleet"))}
              >
                <FileBadge size={11} />
                <span>{copy.shipShortcutCerts}</span>
              </button>
              <button
                type="button"
                data-testid="rail-ship-shortcut-route"
                className="caelus-btn-ghost"
                style={{ fontSize: "10.5px", padding: "4px 2px", display: "inline-flex", alignItems: "center", justifyContent: "center", gap: "3px" }}
                onClick={() => (onShipShortcutRoute ? onShipShortcutRoute() : onSelectDomain("globe"))}
              >
                <Route size={11} />
                <span>{copy.shipShortcutRoute}</span>
              </button>
              <button
                type="button"
                data-testid="rail-ship-shortcut-twin"
                className="caelus-btn-ghost"
                style={{ fontSize: "10.5px", padding: "4px 2px", display: "inline-flex", alignItems: "center", justifyContent: "center", gap: "3px" }}
                onClick={() => (onShipShortcutTwin ? onShipShortcutTwin() : onSelectDomain("fleet"))}
              >
                <Box size={11} />
                <span>{copy.shipShortcutTwin}</span>
              </button>
            </div>
          </div>
        )}
        {selectedShip && !expanded && (
          <div
            data-testid={effectivelyExpanded ? "rail-selected-ship-context" : "rail-selected-ship-badge"}
            style={{
              height: "36px",
              minHeight: "36px",
              padding: effectivelyExpanded ? "0 6px" : "0",
              border: "1px solid rgba(196, 166, 111, 0.34)",
              borderLeft: "2px solid var(--caelus-gold, #C4A66F)",
              background: "var(--caelus-surface)",
              display: "flex",
              alignItems: "center",
              justifyContent: effectivelyExpanded ? "space-between" : "center",
              gap: "4px",
              overflow: "hidden",
            }}
            title={`${selectedShip.name} · IMO ${selectedShip.imo}`}
          >
            {effectivelyExpanded ? (
              <>
                <span
                  className="caelus-telemetry-num"
                  style={{
                    fontSize: "11px",
                    fontWeight: 700,
                    color: "var(--caelus-ink-primary)",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                    minWidth: 0,
                    flex: "1 1 auto",
                  }}
                >
                  {selectedShip.name}
                </span>
                <div style={{ display: "inline-flex", alignItems: "center", gap: "2px", flexShrink: 0 }}>
                  <button
                    type="button"
                    data-testid="rail-ship-shortcut-certs"
                    aria-label={copy.shipShortcutCerts}
                    title={copy.shipShortcutCerts}
                    className="caelus-btn-ghost"
                    style={{ width: "24px", height: "24px", padding: 0, display: "inline-flex", alignItems: "center", justifyContent: "center" }}
                    onClick={() => (onShipShortcutCerts ? onShipShortcutCerts() : onSelectDomain("fleet"))}
                  >
                    <FileBadge size={11} />
                  </button>
                  <button
                    type="button"
                    data-testid="rail-ship-shortcut-route"
                    aria-label={copy.shipShortcutRoute}
                    title={copy.shipShortcutRoute}
                    className="caelus-btn-ghost"
                    style={{ width: "24px", height: "24px", padding: 0, display: "inline-flex", alignItems: "center", justifyContent: "center" }}
                    onClick={() => (onShipShortcutRoute ? onShipShortcutRoute() : onSelectDomain("globe"))}
                  >
                    <Route size={11} />
                  </button>
                  <button
                    type="button"
                    data-testid="rail-ship-shortcut-twin"
                    aria-label={copy.shipShortcutTwin}
                    title={copy.shipShortcutTwin}
                    className="caelus-btn-ghost"
                    style={{ width: "24px", height: "24px", padding: 0, display: "inline-flex", alignItems: "center", justifyContent: "center" }}
                    onClick={() => (onShipShortcutTwin ? onShipShortcutTwin() : onSelectDomain("fleet"))}
                  >
                    <Box size={11} />
                  </button>
                </div>
              </>
            ) : (
              <Ship size={15} style={{ color: "var(--caelus-gold, #C4A66F)" }} />
            )}
          </div>
        )}

        {/* 4. Three Role-Ordered Headings: Filo / Sefer / Şirket */}
        <div
          data-testid="rail-three-headings"
          style={{ display: "flex", flexDirection: "column", gap: "6px" }}
        >
          {orderedHeadings.map((headingId, idx) => {
            const group = MENU_HEADING_GROUPS[headingId];
            const HeadingIcon = HEADING_ICONS[headingId];
            const isActiveHeading = activeHeading === headingId;
            const isSubOpen = isActiveHeading || focusedHeading === headingId;
            const badge = badges[headingId];

            return (
              <div
                key={headingId}
                role="group"
                aria-label={copy.headings[headingId]}
                data-testid={`nav-group-${headingId}`}
                data-sub-open={isSubOpen ? "true" : "false"}
                onMouseEnter={() => setFocusedHeading(headingId)}
                onFocus={() => setFocusedHeading(headingId)}
                style={{
                  display: "flex",
                  flexDirection: "column",
                  gap: "2px",
                  paddingTop: idx === 0 ? 0 : "6px",
                  borderTop: idx === 0 ? "none" : "1px solid var(--caelus-border-subtle)",
                }}
              >
                <button
                  type="button"
                  data-testid={`nav-heading-${headingId}`}
                  data-active={isActiveHeading ? "true" : "false"}
                  aria-label={copy.headings[headingId]}
                  title={copy.headings[headingId]}
                  className="caelus-primary-rail-heading"
                  onClick={() => {
                    setFocusedHeading(headingId);
                    onSelectDomain(group.domains[0]);
                  }}
                >
                  <span style={{ display: "inline-flex", alignItems: "center", gap: "6px", minWidth: 0 }}>
                    {!effectivelyExpanded && <HeadingIcon size={13} />}
                    <span className="caelus-primary-rail-label">{copy.headings[headingId]}</span>
                  </span>
                  {badge && effectivelyExpanded && (
                    <span
                      data-testid={`nav-badge-${headingId}`}
                      className="caelus-telemetry-num"
                      style={{
                        fontSize: "11px",
                        fontWeight: 700,
                        padding: "1px 5px",
                        border: `1px solid ${badge.tone === "alert" ? "var(--caelus-status-advisory-fg)" : "var(--caelus-border-strong)"}`,
                        color: badge.tone === "alert" ? "var(--caelus-status-advisory-fg)" : "var(--caelus-gold-text, #F5E7C6)",
                        background: badge.tone === "alert" ? "var(--caelus-status-advisory-bg)" : "var(--caelus-surface)",
                      }}
                    >
                      {badge.text}
                    </span>
                  )}
                </button>

                {/* Sub-steps: always mounted in a stable vertical column (0px hover coordinate shift, <= 1 click) */}
                <div
                  data-testid={`nav-substeps-${headingId}`}
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    gap: "3px",
                    paddingLeft: effectivelyExpanded ? "4px" : 0,
                  }}
                >
                  {group.domains.map((domainId) => {
                    const Icon = DOMAIN_ICONS[domainId];
                    const label = copy.domainLabels[domainId];
                    const active = activeDomain === domainId;
                    const pinned = favourites.includes(domainId);

                    return (
                      <div
                        key={domainId}
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: "2px",
                          minHeight: "30px",
                        }}
                      >
                        <button
                          type="button"
                          data-testid={`primary-rail-${domainId}`}
                          data-rail-tier="primary"
                          aria-current={active ? "page" : undefined}
                          title={label}
                          aria-label={label}
                          className="caelus-primary-rail-item"
                          style={{ minHeight: "30px" }}
                          onClick={() => onSelectDomain(domainId)}
                        >
                          <Icon size={15} />
                          <span className="caelus-primary-rail-label">{label}</span>
                        </button>
                        {effectivelyExpanded && onToggleFavourite && (
                          <button
                            type="button"
                            data-testid={`rail-pin-${domainId}`}
                            aria-pressed={pinned}
                            aria-label={pinned ? copy.unpinAria : copy.pinAria}
                            title={pinned ? copy.unpinAria : copy.pinAria}
                            onClick={() => onToggleFavourite(domainId)}
                            style={{
                              width: "24px",
                              height: "24px",
                              flexShrink: 0,
                              display: "inline-flex",
                              alignItems: "center",
                              justifyContent: "center",
                              border: "1px solid transparent",
                              background: "transparent",
                              color: pinned ? "var(--caelus-gold, #C4A66F)" : "var(--caelus-ink-muted)",
                              opacity: isSubOpen || pinned ? 1 : 0.35,
                              cursor: "pointer",
                            }}
                          >
                            <Pin size={12} />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>

        {/* 5. Pinned Favourites (max 4, shown only when populated) */}
        {effectivelyExpanded && favourites.length > 0 && (
          <div
            data-testid="rail-favourites-group"
            style={{
              paddingTop: "6px",
              borderTop: "1px solid var(--caelus-border-subtle)",
              display: "flex",
              flexDirection: "column",
              gap: "3px",
            }}
          >
            <div
              style={{
                fontSize: "10.5px",
                fontWeight: 700,
                letterSpacing: "0.1em",
                textTransform: "uppercase",
                color: "var(--caelus-ink-muted)",
                padding: "0 8px",
                display: "flex",
                alignItems: "center",
                gap: "5px",
              }}
            >
              <Pin size={10} />
              <span>{copy.favouritesHeading}</span>
            </div>
            {favourites.slice(0, 4).map((domainId) => {
              const Icon = DOMAIN_ICONS[domainId];
              const label = copy.domainLabels[domainId];
              return (
                <button
                  key={`fav-${domainId}`}
                  type="button"
                  data-testid={`rail-fav-${domainId}`}
                  className="caelus-primary-rail-item"
                  style={{ minHeight: "28px", fontSize: "11.5px" }}
                  onClick={() => onSelectDomain(domainId)}
                >
                  <Icon size={13} />
                  <span className="caelus-primary-rail-label">{label}</span>
                </button>
              );
            })}
          </div>
        )}

        {/* 6. Recent Ships & Ports (last 3 real visited items, hidden when empty) */}
        {effectivelyExpanded && recents.length > 0 && (
          <div
            data-testid="rail-recents-group"
            style={{
              paddingTop: "6px",
              borderTop: "1px solid var(--caelus-border-subtle)",
              display: "flex",
              flexDirection: "column",
              gap: "3px",
            }}
          >
            <div
              style={{
                fontSize: "10.5px",
                fontWeight: 700,
                letterSpacing: "0.1em",
                textTransform: "uppercase",
                color: "var(--caelus-ink-muted)",
                padding: "0 8px",
                display: "flex",
                alignItems: "center",
                gap: "5px",
              }}
            >
              <Clock size={10} />
              <span>{copy.recentsHeading}</span>
            </div>
            {recents.slice(0, 3).map((rec) => (
              <button
                key={`${rec.kind}-${rec.id}`}
                type="button"
                data-testid={`rail-recent-${rec.kind}-${rec.id}`}
                className="caelus-primary-rail-item"
                style={{ minHeight: "28px", fontSize: "11.5px" }}
                onClick={() => onSelectRecent?.(rec)}
              >
                {rec.kind === "ship" ? <Ship size={13} /> : <Globe2 size={13} />}
                <span className="caelus-primary-rail-label">
                  {`${rec.label} · ${rec.sublabel}`}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Bottom Collapse / Pin-Expand Toggle */}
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
