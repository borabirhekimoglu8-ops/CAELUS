/**
 * The frame of the horizon design around every screen (K1b step 2): the emblem, Emergency, Search
 * and Menu on top, and four main places, which sit in the top bar on a desk and along the bottom on
 * a phone. Everything the old top bar, rail and tab bar did is in the menu or one press behind it.
 */
import { useEffect, useMemo, useState } from 'react';
import './frame.css';
import {
  computeMenuBadges,
  type MenuBadgeCountsInput,
  type MenuBadgeDisplay,
  type PrimaryDomainId,
} from '../../domain/navigation/menuModel';
import {
  getCoreFaceState,
  subscribeCoreFaceState,
  type CoreFaceState,
} from '../../domain/oceanIntro/coreFaceEvents';
import {
  placeForDomain,
  placeOfScreen,
  readPins,
  readVisited,
  recordVisited,
  togglePin,
  type FramePlace,
} from '../../domain/navigation/workScreens';
import type { WorkPageId } from '../../domain/navigation/workPage';
import type { CompanyWhiteLabelBrand } from '../../domain/company/whiteLabelTheme';
import { CompanyCoBrandBadge } from '../brand/CompanyCoBrandBadge';
import { PortholeEmblem } from '../brand/PortholeEmblem';
import { HorizonMenu, type HorizonMenuProps } from './HorizonMenu';
import { useFrameCopy } from './frameCopy';

interface HorizonFrameProps
  extends Omit<HorizonMenuProps, 'pins' | 'visited' | 'onTogglePin' | 'onSettings' | 'onClose'> {
  readonly activeDomain: PrimaryDomainId;
  /** The passage screen is open, whatever domain it reports. */
  readonly inPassage: boolean;
  /** The redrawn work screen that is open, if one is. */
  readonly page: WorkPageId | null;
  readonly badgeCounts: MenuBadgeCountsInput;
  readonly companyBrand: CompanyWhiteLabelBrand | null;
  /** Feature flag `ocean_intro`: drives the living emblem halo (`core:thinking` / `core:answering`). */
  readonly oceanIntroEnabled?: boolean;
  readonly onHome: () => void;
  readonly onPlace: (place: FramePlace) => void;
  readonly onEmergency: () => void;
}

const PLACES: readonly FramePlace[] = ['filo', 'sefer', 'cekirdek', 'sirket'];

const badgeOf = (badges: MenuBadgeDisplay, place: FramePlace) => (place === 'cekirdek' ? null : badges[place]);

/** True once the page under the bar has scrolled, so the bar needs its own ground to stay readable. */
function useScrolled(resetOn: string): boolean {
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    setScrolled(false);
    const onScroll = (e: Event) => {
      const el = e.target;
      // Only the page itself: a list or a text box scrolling inside it says nothing about the bar.
      if (el instanceof HTMLElement && el.closest('.caelus-workspace-main') && el.clientHeight > window.innerHeight * 0.6) {
        setScrolled(el.scrollTop > 8);
      }
    };
    document.addEventListener('scroll', onScroll, { capture: true, passive: true });
    return () => document.removeEventListener('scroll', onScroll, { capture: true });
  }, [resetOn]);
  return scrolled;
}

export function HorizonFrame({
  activeDomain,
  inPassage,
  page,
  badgeCounts,
  companyBrand,
  oceanIntroEnabled = true,
  onHome,
  onPlace,
  onEmergency,
  ...menu
}: HorizonFrameProps) {
  const copy = useFrameCopy();
  const [open, setOpen] = useState(false);
  const [pins, setPins] = useState(readPins);
  const [visited, setVisited] = useState(readVisited);
  const [coreFaceState, setCoreFaceState] = useState<CoreFaceState>(() => getCoreFaceState());
  const onHomeSea = activeDomain === 'globe' && !inPassage && !page;
  const scrolled = useScrolled(`${activeDomain}|${inPassage}|${page}`);
  const badges = useMemo(() => computeMenuBadges(badgeCounts), [badgeCounts]);
  const place = page ? placeOfScreen(page) : placeForDomain(activeDomain, inPassage);

  useEffect(() => {
    if (!oceanIntroEnabled) {
      setCoreFaceState('idle');
      return;
    }
    setCoreFaceState(getCoreFaceState());
    return subscribeCoreFaceState(setCoreFaceState);
  }, [oceanIntroEnabled]);

  const { current } = menu;
  useEffect(() => {
    if (current) setVisited((v) => recordVisited(v, current));
  }, [current]);

  const { onSearch } = menu;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const at = e.target;
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
      if (at instanceof HTMLElement && (at.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(at.tagName))) return;
      e.preventDefault();
      onSearch('');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onSearch]);

  const modes = [
    menu.redaction.on ? { name: copy.redaction[0], off: menu.redaction.toggle } : null,
    menu.board.on ? { name: copy.board[0], off: menu.board.toggle } : null,
  ].filter((m) => m !== null);

  return (
    <>
      <header className="hf-bar caelus-no-print" data-testid="horizon-frame" data-over-sea={(onHomeSea || page || activeDomain === 'fleet') && !scrolled ? 'true' : undefined}>
        <button type="button" className="hf-emblem" data-testid="header-caelus-logo" aria-label={copy.home} aria-current={onHomeSea ? 'page' : undefined} onClick={onHome}>
          <span
            className="caelus-rail-logo-halo"
            data-testid="rail-sacred-logo-halo"
            data-core-state={oceanIntroEnabled ? coreFaceState : 'idle'}
            style={{ display: 'inline-flex', width: '44px', height: '44px' }}
          >
            <PortholeEmblem size={44} alt="" imgTestId="rail-sacred-logo" testId="header-porthole-emblem" />
          </span>
        </button>
        {companyBrand && <CompanyCoBrandBadge brand={companyBrand} />}
        <nav className="hf-places" data-testid="frame-places" aria-label={copy.placesAria}>
          {PLACES.map((id) => {
            const badge = badgeOf(badges, id);
            return (
              <button key={id} type="button" data-testid={`nav-heading-${id}`} aria-current={place === id ? 'page' : undefined} onClick={() => onPlace(id)}>
                {copy.places[id]}
                {badge && <small data-testid={`nav-badge-${id}`} data-tone={badge.tone}>{badge.text}</small>}
              </button>
            );
          })}
        </nav>
        <div className="hf-acts">
          <button type="button" data-testid="topbar-crisis-btn" onClick={onEmergency}>{copy.emergency}</button>
          <button type="button" data-testid="topbar-cmd-os-btn" onClick={() => onSearch('')}>{copy.search}</button>
          <button type="button" data-testid="frame-menu-btn" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}>{copy.menu}</button>
        </div>
      </header>

      {modes.length > 0 && (
        <button type="button" className="hf-modes caelus-no-print" data-testid="frame-modes-off" onClick={() => modes.forEach((m) => m.off())}>
          {copy.modesOn(modes.map((m) => m.name).join(', '))}
        </button>
      )}

      {open && (
        <HorizonMenu
          {...menu}
          pins={pins}
          visited={visited}
          onTogglePin={(id) => setPins((p) => togglePin(p, id))}
          onSettings={() => menu.onOpen('settings')}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}
