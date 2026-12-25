import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import App from '../src/App';
import { I18nProvider, setActiveLocale } from '../src/i18n';
import { HorizonFrame } from '../src/components/frame/HorizonFrame';
import type { WorkScreenId } from '../src/domain/navigation/workScreens';
import {
  computeMenuBadges,
  computeMenuHeadingOrder,
  MENU_PARITY_MAP,
  recordNavRecent,
  toggleNavFavourite,
} from '../src/domain/navigation/menuModel';
import { WORLD_PORT_GALLERY } from '../src/data/worldPortGallery';
import {
  applyAccessibilityPrefsToDom,
  readAccessibilityPrefs,
} from '../src/theme/accessibilityPrefs';
import { CAELUS_SAPPHIRE_GOLD_PALETTE } from '../src/theme/caelusPalette';

const DEVELOPER_WORD_BAN = [
  /\bLocal Mode\b/i,
  /\bYerel Mod\b/i,
  /\bCTRL\+K\b/,
  /\bNo port chosen yet\b/i,
  /\bTerminal Pending\b/i,
  /\bNo vessel chosen\b/i,
];

describe('Task 11 PR 1 (`new_menu`) — Sacred Logo, Filo/Sefer/Şirket Menu, Role Order, Badges & Function Parity', () => {
  beforeEach(() => {
    window.localStorage.clear();
    setActiveLocale('en');
    window.history.replaceState({}, '', '/');
  });

  afterEach(() => {
    setActiveLocale('en');
    document.documentElement.removeAttribute('data-colorblind');
    document.documentElement.removeAttribute('data-large-text');
  });

  it('keeps public/brand/caelus-logo.svg byte-identical to brand_manifest.json SHA-256 (sacred logo invariant)', () => {
    const root = path.resolve(__dirname, '..');
    const manifest = JSON.parse(
      fs.readFileSync(path.join(root, 'public', 'brand', 'brand_manifest.json'), 'utf8')
    ) as { assets: Array<{ file: string; sha256: string }> };
    const logoEntry = manifest.assets.find((a) => a.file.replace(/\\/g, '/').endsWith('public/brand/caelus-logo.svg'));
    expect(logoEntry).toBeDefined();

    const actualBytes = fs.readFileSync(path.join(root, 'public', 'brand', 'caelus-logo.svg'));
    const actualSha = crypto.createHash('sha256').update(actualBytes).digest('hex');
    expect(actualSha).toBe(logoEntry!.sha256);
  });

  it('orders Filo / Sefer / Şirket by role, formats real-data badges only, and persists max 4 favourites & 3 recents', () => {
    expect(computeMenuHeadingOrder('fleet_manager')).toEqual(['filo', 'sefer', 'sirket']);
    expect(computeMenuHeadingOrder('captain')).toEqual(['sefer', 'filo', 'sirket']);
    expect(computeMenuHeadingOrder('agent')).toEqual(['sefer', 'filo', 'sirket']);
    expect(computeMenuHeadingOrder('finance')).toEqual(['sirket', 'filo', 'sefer']);

    // Zero counts produce null badges (never invented counts)
    expect(computeMenuBadges({ fleetCount: 0, activeVoyageCount: 0, openIngestCount: 0, warningCount: 0 })).toEqual({
      filo: null,
      sefer: null,
      sirket: null,
    });

    // Real non-zero counts produce "3" and "⚠1"
    const liveBadges = computeMenuBadges({ fleetCount: 4, activeVoyageCount: 2, openIngestCount: 1, warningCount: 1 });
    expect(liveBadges.filo?.text).toBe('4');
    expect(liveBadges.sefer?.text).toBe('3');
    expect(liveBadges.sirket?.text).toBe('⚠1');
    expect(liveBadges.sirket?.tone).toBe('alert');

    // Favourites cap at 4
    let favs = toggleNavFavourite([], 'globe');
    favs = toggleNavFavourite(favs, 'fleet');
    favs = toggleNavFavourite(favs, 'ports_authorities');
    favs = toggleNavFavourite(favs, 'manifests_commercial');
    favs = toggleNavFavourite(favs, 'executive_finance');
    expect(favs).toHaveLength(4);
    expect(favs).toContain('executive_finance');

    // Recents cap at 3 and deduplicate
    let recents = recordNavRecent([], { kind: 'port', id: 'NLRTM', label: 'Rotterdam', sublabel: 'NLRTM' });
    recents = recordNavRecent(recents, { kind: 'port', id: 'SGSIN', label: 'Singapore', sublabel: 'SGSIN' });
    recents = recordNavRecent(recents, { kind: 'ship', id: '9074729', label: 'MV TEST', sublabel: 'IMO 9074729' });
    recents = recordNavRecent(recents, { kind: 'port', id: 'USHOU', label: 'Houston', sublabel: 'USHOU' });
    expect(recents).toHaveLength(3);
    expect(recents[0].id).toBe('USHOU');
  });

  it('persists colour-blind-safe palette and large-text accessibility preferences onto <html>', () => {
    applyAccessibilityPrefsToDom({ colorBlindSafe: true, largeText: true });
    expect(document.documentElement.dataset.colorblind).toBe('true');
    expect(document.documentElement.dataset.largeText).toBe('true');
    expect(readAccessibilityPrefs()).toEqual({ colorBlindSafe: true, largeText: true });
    expect(CAELUS_SAPPHIRE_GOLD_PALETTE.sapphireTop).toBe('#071729');
    expect(CAELUS_SAPPHIRE_GOLD_PALETTE.abyssBg).toBe('#040B14');
    expect(CAELUS_SAPPHIRE_GOLD_PALETTE.gold).toBe('#C4A66F');
  });

  it('verifies complete zero-deletion function parity map (every legacy item <= 2 clicks + Quick jump)', () => {
    expect(MENU_PARITY_MAP.length).toBeGreaterThanOrEqual(15);
    for (const item of MENU_PARITY_MAP) {
      expect(item.maxClicks).toBeLessThanOrEqual(2);
      expect(item.quickJumpAvailable).toBe(true);
      expect(item.newLocation.length).toBeGreaterThan(3);
    }
    const requiredDomains = [
      'primary-rail-globe',
      'primary-rail-fleet',
      'primary-rail-worldmonitor',
      'primary-rail-ports_authorities',
      'primary-rail-manifests_commercial',
      'primary-rail-executive_finance',
      'primary-rail-market_watch',
      'primary-rail-local_vault',
      'primary-rail-assistant',
    ];
    for (const tid of requiredDomains) {
      expect(
        MENU_PARITY_MAP.some((m) => m.legacyRouteOrTestId.includes(tid)),
        `Missing parity record for ${tid}`
      ).toBe(true);
    }
  });

  it('renders selected-ship context block (Belgeleri / Rotası / Gemi sayfası) and role-ordered groups in HorizonFrame', () => {
    const onCerts = vi.fn();
    const onRoute = vi.fn();
    const onOpen = vi.fn();
    const mode = () => ({ on: false, toggle: vi.fn() });
    render(
      <I18nProvider initialLocale="tr">
        <HorizonFrame
          activeDomain="globe"
          inPassage={false}
          page={null}
          badgeCounts={{ fleetCount: 2, activeVoyageCount: 3, openIngestCount: 0, warningCount: 1 }}
          companyBrand={null}
          current={null}
          persona="captain"
          ship={{ imo: '9357597', name: 'CORONA SEA' }}
          voyage="TRSEF → GRSMI"
          recents={[]}
          hidden={new Set<WorkScreenId>()}
          redaction={mode()}
          board={mode()}
          bridgeNight={mode()}
          exportHandlers={{ onPrintA4: vi.fn(), onPrintAuthority: vi.fn(), onCopySummary: vi.fn(), onOpenStudio3d: vi.fn() }}
          onOpen={onOpen}
          onRecent={vi.fn()}
          onShipPapers={onCerts}
          onShipRoute={onRoute}
          onSearch={vi.fn()}
          onAsk={vi.fn()}
          onHome={vi.fn()}
          onPlace={vi.fn()}
          onEmergency={vi.fn()}
        />
      </I18nProvider>
    );

    expect(screen.getByTestId('nav-badge-sefer').textContent).toBe('3');
    expect(screen.getByTestId('nav-badge-sirket').textContent).toBe('⚠1');
    expect(screen.getByTestId('rail-sacred-logo').getAttribute('src')).toBe('/brand/caelus-logo.svg');

    fireEvent.click(screen.getByTestId('frame-menu-btn'));
    const groups = Array.from(screen.getByTestId('frame-menu').querySelectorAll('[data-testid^="nav-group-"]')).map((el) =>
      el.getAttribute('data-testid')
    );
    expect(groups).toEqual(['nav-group-sefer', 'nav-group-filo', 'nav-group-sirket', 'nav-group-cekirdek']);

    expect(screen.getByTestId('rail-selected-ship-context').textContent).toContain('CORONA SEA');
    fireEvent.click(screen.getByTestId('rail-ship-shortcut-certs'));
    fireEvent.click(screen.getByTestId('frame-menu-btn'));
    fireEvent.click(screen.getByTestId('rail-ship-shortcut-route'));
    fireEvent.click(screen.getByTestId('frame-menu-btn'));
    fireEvent.click(screen.getByTestId('rail-ship-shortcut-twin'));
    expect(onCerts).toHaveBeenCalledTimes(1);
    expect(onRoute).toHaveBeenCalledTimes(1);
    expect(onOpen).toHaveBeenCalledWith('fleet');
  });

  it('boots App with new_menu=true, zero developer words, 4-continent world ports with licence credit, Export menu & Quick jump', async () => {
    const { container } = render(<App />);

    await waitFor(
      () => {
        expect(screen.getByTestId('nav-heading-filo')).toBeInTheDocument();
        expect(screen.getByTestId('global-world-ports-gallery')).toBeInTheDocument();
      },
      { timeout: 10_000 }
    );

    // Zero developer words anywhere in the rendered app
    const text = container.textContent || '';
    for (const re of DEVELOPER_WORD_BAN) {
      expect(text, `Developer wording leaked: ${re}`).not.toMatch(re);
    }

    // Export button & Quick jump button exist cleanly
    expect(screen.getByTestId('topbar-cmd-os-btn').textContent).toContain('Search');
    fireEvent.click(screen.getByTestId('frame-menu-btn'));
    expect(screen.getByTestId('screen-export-menu')).toBeInTheDocument();
    expect(screen.getByTestId('topbar-tools-drawer-btn').textContent).toContain('Settings');

    // Every world port card shows explicit open-licence credit and exists locally in public/
    const root = path.resolve(__dirname, '..');
    for (const entry of WORLD_PORT_GALLERY) {
      expect(screen.getByTestId(`world-port-credit-${entry.unlocode}`).textContent).toContain(entry.license);
      const localPath = path.join(root, 'public', entry.imageSrc.replace(/^\//, ''));
      expect(fs.existsSync(localPath), `Missing local port image ${localPath}`).toBe(true);
    }
  });
});
