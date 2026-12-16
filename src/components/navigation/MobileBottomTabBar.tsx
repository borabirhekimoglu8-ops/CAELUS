/**
 * CAELUS Task 11 PR 6 — Mobile-First Bottom Tab Bar (`Filo / Sefer / Çekirdek / Şirket`)
 *
 * Shared component designed for both the responsive mobile web shell (`<= 760px`)
 * and Task 12's Android/iOS Tauri 2 native build.
 *
 * - Renders the 4 canonical tabs with the exact same real-data badges from `computeMenuBadges`.
 * - Shows a compact 2-tap sub-bar for the active heading (`Filo`, `Sefer`, or `Şirket`)
 *   so every one of the 9 primary domains stays reachable in <= 2 taps on mobile.
 * - Subscribes to `coreFaceEvents` so the `Çekirdek` tab reflects live thinking/answering state.
 * - Zero hardcoded strings (`MOBILE_BRIDGE_COPY_BY_LOCALE` + `MENU_COPY_BY_LOCALE`).
 */
import React, { useEffect, useMemo, useState } from 'react';
import { Building2, Route, Ship, Sparkles } from 'lucide-react';
import { useI18n } from '../../i18n';
import {
  computeMenuBadges,
  headingForDomain,
  MENU_COPY_BY_LOCALE,
  MENU_HEADING_GROUPS,
  type MenuBadgeCountsInput,
  type MenuHeadingId,
} from '../../domain/navigation/menuModel';
import {
  MOBILE_BRIDGE_COPY_BY_LOCALE,
  type MobileTabId,
} from '../../domain/mobile/mobileBridgeCopy';
import {
  getCoreFaceState,
  subscribeCoreFaceState,
  type CoreFaceState,
} from '../../domain/oceanIntro/coreFaceEvents';
import type { PrimaryDomainId } from '../layout/PrimaryNavigationRail';

export interface MobileBottomTabBarProps {
  readonly activeDomain: PrimaryDomainId;
  readonly badgeCounts: MenuBadgeCountsInput;
  readonly oceanIntroEnabled?: boolean;
  readonly onSelectDomain: (domain: PrimaryDomainId) => void;
}

const HEADING_DEFAULT_DOMAIN: Record<MenuHeadingId, PrimaryDomainId> = {
  filo: 'globe',
  sefer: 'ports_authorities',
  sirket: 'executive_finance',
};

const TAB_ORDER: readonly MobileTabId[] = ['filo', 'sefer', 'cekirdek', 'sirket'];

const TAB_ICONS: Record<MobileTabId, React.ComponentType<{ size?: number }>> = {
  filo: Ship,
  sefer: Route,
  cekirdek: Sparkles,
  sirket: Building2,
};

export const MobileBottomTabBar: React.FC<MobileBottomTabBarProps> = ({
  activeDomain,
  badgeCounts,
  oceanIntroEnabled = true,
  onSelectDomain,
}) => {
  const { locale } = useI18n();
  const copy = MOBILE_BRIDGE_COPY_BY_LOCALE[locale] ?? MOBILE_BRIDGE_COPY_BY_LOCALE.en;
  const menuCopy = MENU_COPY_BY_LOCALE[locale] ?? MENU_COPY_BY_LOCALE.en;

  const activeHeading = headingForDomain(activeDomain);
  const activeTab: MobileTabId = activeDomain === 'assistant' ? 'cekirdek' : activeHeading ?? 'filo';

  const [openSubHeading, setOpenSubHeading] = useState<MenuHeadingId | null>(null);
  const [coreFaceState, setCoreFaceState] = useState<CoreFaceState>(() => getCoreFaceState());

  useEffect(() => {
    if (!oceanIntroEnabled) {
      setCoreFaceState('idle');
      return;
    }
    setCoreFaceState(getCoreFaceState());
    return subscribeCoreFaceState(setCoreFaceState);
  }, [oceanIntroEnabled]);

  useEffect(() => {
    if (activeDomain === 'assistant') {
      setOpenSubHeading(null);
    }
  }, [activeDomain]);

  const badges = useMemo(() => computeMenuBadges(badgeCounts), [badgeCounts]);

  const handleTapTab = (tabId: MobileTabId) => {
    if (tabId === 'cekirdek') {
      setOpenSubHeading(null);
      onSelectDomain('assistant');
      return;
    }
    const headingId: MenuHeadingId = tabId;
    if (activeTab === tabId) {
      setOpenSubHeading((prev) => (prev === headingId ? null : headingId));
      return;
    }
    setOpenSubHeading(headingId);
    onSelectDomain(HEADING_DEFAULT_DOMAIN[headingId]);
  };

  const subDomains = openSubHeading ? MENU_HEADING_GROUPS[openSubHeading].domains : [];

  return (
    <nav
      className="caelus-mobile-bottom-nav caelus-no-print"
      data-testid="mobile-bottom-tab-bar"
      aria-label={copy.mobileNavAria}
    >
      {openSubHeading && subDomains.length > 0 && (
        <div
          className="caelus-mobile-subbar"
          data-testid="mobile-heading-subbar"
          role="group"
          aria-label={copy.mobileSubNavAria}
        >
          {subDomains.map((domId) => {
            const selected = activeDomain === domId;
            return (
              <button
                key={domId}
                type="button"
                data-testid={`mobile-subtab-${domId}`}
                aria-current={selected ? 'page' : undefined}
                className="caelus-mobile-subtab-btn"
                data-active={selected ? 'true' : 'false'}
                onClick={() => {
                  onSelectDomain(domId);
                  setOpenSubHeading(null);
                }}
              >
                <span>{menuCopy.domainLabels[domId]}</span>
              </button>
            );
          })}
        </div>
      )}

      <div className="caelus-mobile-tabs-row">
        {TAB_ORDER.map((tabId) => {
          const Icon = TAB_ICONS[tabId];
          const isActive = activeTab === tabId;
          const badge =
            tabId === 'filo'
              ? badges.filo
              : tabId === 'sefer'
                ? badges.sefer
                : tabId === 'sirket'
                  ? badges.sirket
                  : null;
          const tabLabel = copy.tabs[tabId];
          return (
            <button
              key={tabId}
              type="button"
              data-testid={`mobile-tab-${tabId}`}
              data-active={isActive ? 'true' : 'false'}
              data-core-state={tabId === 'cekirdek' ? coreFaceState : undefined}
              aria-current={isActive ? 'page' : undefined}
              aria-expanded={tabId !== 'cekirdek' ? openSubHeading === tabId : undefined}
              aria-label={tabLabel}
              className="caelus-mobile-tab-btn"
              onClick={() => handleTapTab(tabId)}
            >
              <span className="caelus-mobile-tab-icon-wrap">
                <Icon size={17} />
                {badge && (
                  <span
                    data-testid={`mobile-tab-badge-${tabId}`}
                    data-tone={badge.tone}
                    className="caelus-mobile-tab-badge caelus-telemetry-num"
                  >
                    {badge.text}
                  </span>
                )}
              </span>
              <span className="caelus-mobile-tab-label">{tabLabel}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
};
