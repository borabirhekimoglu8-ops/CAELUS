import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../src/App';
import { CommandPaletteOS } from '../src/components/command/CommandPaletteOS';
import { HorizonFrame } from '../src/components/frame/HorizonFrame';
import { FRAME_COPY, loadFrameCopy } from '../src/components/frame/frameCopy';
import {
  K7_MENU_SURFACES,
  k7SurfaceHash,
  MENU_PARITY_MAP,
  type K7SurfaceId,
} from '../src/domain/navigation/menuModel';
import { placeOfScreen, WORK_GROUPS, WORK_SCREENS, type WorkScreenId } from '../src/domain/navigation/workScreens';
import { ALL_LOCALES, I18nProvider } from '../src/i18n';
import { WorldMenu } from '../src/world/ui/WorldMenu';

const EXPECTED_K7_ROUTES: Record<K7SurfaceId, { heading: 'sefer' | 'sirket'; hash: string }> = {
  notary: { heading: 'sefer', hash: '#/notary' },
  notary_verify: { heading: 'sirket', hash: '#/notary/verify' },
  wait_killer: { heading: 'sefer', hash: '#/wait-killer' },
  negotiation_room: { heading: 'sefer', hash: '#/agencies?tab=negotiation' },
};

const BANNED_UI_WORD_RE = /\b(asistan|assistant|assistent|asistente|assistente|asystent)\b/i;

const mode = () => ({ on: false, toggle: vi.fn() });

function renderHorizonFrame(locale: 'tr' | 'en' = 'tr') {
  const onOpen = vi.fn();
  render(
    <I18nProvider initialLocale={locale}>
      <HorizonFrame
        activeDomain="fleet"
        inPassage={false}
        page={null}
        badgeCounts={{ fleetCount: 0, activeVoyageCount: 0, openIngestCount: 0, warningCount: 0 }}
        companyBrand={null}
        current="fleet"
        persona="fleet_manager"
        ship={null}
        voyage={null}
        recents={[]}
        hidden={new Set<WorkScreenId>()}
        redaction={mode()}
        board={mode()}
        bridgeNight={mode()}
        exportHandlers={{
          onPrintA4: vi.fn(),
          onPrintAuthority: vi.fn(),
          onCopySummary: vi.fn(),
          onOpenStudio3d: vi.fn(),
        }}
        onOpen={onOpen}
        onRecent={vi.fn()}
        onShipPapers={vi.fn()}
        onShipRoute={vi.fn()}
        onSearch={vi.fn()}
        onAsk={vi.fn()}
        onHome={vi.fn()}
        onPlace={vi.fn()}
        onEmergency={vi.fn()}
      />
    </I18nProvider>,
  );
  return { onOpen };
}

beforeEach(() => {
  localStorage.clear();
  window.history.replaceState({}, '', '/?flags=-ocean_intro');
  if (!Element.prototype.scrollIntoView) {
    Element.prototype.scrollIntoView = vi.fn();
  }
});

afterEach(() => {
  cleanup();
  window.history.replaceState({}, '', '/');
});

describe('Paket J — K7 4-surface menu, Ctrl+K & 14-locale reachability', () => {
  it('registers all 4 K7 surfaces in menuModel.ts, workScreens.ts and MENU_PARITY_MAP with exact hash routes', () => {
    expect(K7_MENU_SURFACES).toHaveLength(4);

    for (const [id, expected] of Object.entries(EXPECTED_K7_ROUTES) as Array<
      [K7SurfaceId, { heading: 'sefer' | 'sirket'; hash: string }]
    >) {
      const surface = K7_MENU_SURFACES.find((s) => s.id === id);
      expect(surface, `K7_MENU_SURFACES has ${id}`).toBeDefined();
      expect(surface?.heading).toBe(expected.heading);
      expect(surface?.hash).toBe(expected.hash);
      expect(k7SurfaceHash(id)).toBe(expected.hash);

      expect(WORK_SCREENS.some((s) => s.id === id), `WORK_SCREENS has ${id}`).toBe(true);
      expect(placeOfScreen(id)).toBe(expected.heading);
      expect(
        WORK_GROUPS.find((g) => g.place === expected.heading)?.screens.some((s) => s.id === id),
        `WORK_GROUPS.${expected.heading} contains ${id}`,
      ).toBe(true);

      const parityRow = MENU_PARITY_MAP.find((r) => r.legacyRouteOrTestId.includes(`primary-rail-${id}`));
      expect(parityRow, `MENU_PARITY_MAP covers ${id}`).toBeDefined();
      expect(parityRow?.maxClicks).toBeLessThanOrEqual(2);
      expect(parityRow?.quickJumpAvailable).toBe(true);
    }

    expect(k7SurfaceHash('unknown_id')).toBeNull();
  });

  it('provides accurate native translations for all 4 K7 surfaces across all 14 locales (zero English leaks, zero banned words)', async () => {
    const enScreens = FRAME_COPY.en.screens;
    const allCopies = await Promise.all(
      ALL_LOCALES.map(async (code) => ({ code, copy: await loadFrameCopy(code) })),
    );

    expect(allCopies).toHaveLength(14);
    for (const { code, copy } of allCopies) {
      for (const id of Object.keys(EXPECTED_K7_ROUTES) as K7SurfaceId[]) {
        const [title, summary] = copy.screens[id];
        const [enTitle, enSummary] = enScreens[id];
        expect(title.trim().length, `${code}:${id} title`).toBeGreaterThan(1);
        expect(summary.trim().length, `${code}:${id} summary`).toBeGreaterThan(4);
        expect(`${title} ${summary}`, `${code}:${id} banned words`).not.toMatch(BANNED_UI_WORD_RE);
        expect(`${title} ${summary}`, `${code}:${id} module code`).not.toMatch(/\bM\d\d\b/);
        if (code !== 'en') {
          expect(title.trim(), `${code}:${id} title translated`).not.toBe(enTitle.trim());
          expect(summary.trim(), `${code}:${id} summary translated`).not.toBe(enSummary.trim());
        }
      }
    }
  });

  it('exposes all 4 K7 surfaces in HorizonFrame menu & menu search with ZERO new top-bar buttons', () => {
    const { onOpen } = renderHorizonFrame('tr');

    // Top bar stays strictly 8 buttons: emblem + 4 places + emergency + search + menu.
    const barButtons = screen.getByTestId('horizon-frame').querySelectorAll('button');
    expect(barButtons).toHaveLength(8);

    fireEvent.click(screen.getByTestId('frame-menu-btn'));
    const seferGroup = screen.getByTestId('nav-group-sefer');
    const sirketGroup = screen.getByTestId('nav-group-sirket');

    expect(within(seferGroup).getByTestId('primary-rail-notary')).toBeInTheDocument();
    expect(within(seferGroup).getByTestId('primary-rail-wait_killer')).toBeInTheDocument();
    expect(within(seferGroup).getByTestId('primary-rail-negotiation_room')).toBeInTheDocument();
    expect(within(sirketGroup).getByTestId('primary-rail-notary_verify')).toBeInTheDocument();

    // Clicking each item dispatches onOpen(id) and closes the menu.
    for (const id of Object.keys(EXPECTED_K7_ROUTES) as K7SurfaceId[]) {
      if (!screen.queryByTestId('frame-menu')) {
        fireEvent.click(screen.getByTestId('frame-menu-btn'));
      }
      fireEvent.click(screen.getByTestId(`primary-rail-${id}`));
      expect(onOpen).toHaveBeenLastCalledWith(id);
      expect(screen.queryByTestId('frame-menu')).toBeNull();
    }

    // Menu search finds all 4 surfaces by both Turkish and English/route terms.
    const searchCases: Array<[string, K7SurfaceId]> = [
      ['Deniz Noteri', 'notary'],
      ['notary verify', 'notary_verify'],
      ['wait-killer', 'wait_killer'],
      ['İki Taraf', 'negotiation_room'],
    ];
    for (const [query, expectedId] of searchCases) {
      fireEvent.click(screen.getByTestId('frame-menu-btn'));
      const box = screen.getByTestId('frame-menu-search');
      fireEvent.change(box, { target: { value: query } });
      expect(
        within(screen.getByTestId('frame-menu-hits')).getByTestId(`frame-hit-${expectedId}`),
      ).toBeInTheDocument();
      fireEvent.click(screen.getByTestId(`frame-hit-${expectedId}`));
      expect(onOpen).toHaveBeenLastCalledWith(expectedId);
    }
  });

  it('finds and dispatches all 4 K7 surfaces from HorizonFrame Ctrl+K CommandPaletteOS', async () => {
    const onOpenScreen = vi.fn();
    render(
      <I18nProvider initialLocale="en">
        <CommandPaletteOS
          airgapStrict={false}
          onAirgapChanged={vi.fn()}
          onToggleRedaction={vi.fn()}
          onSelectEntity={vi.fn()}
          onOpenScreen={onOpenScreen}
          externalOpenTrigger={1}
        />
      </I18nProvider>,
    );

    const queries: Array<[string, K7SurfaceId]> = [
      ['Port-call Notary', 'notary'],
      ['Verify Seal', 'notary_verify'],
      ['Wait Killer', 'wait_killer'],
      ['Two Sides, One Room', 'negotiation_room'],
    ];

    for (const [q, id] of queries) {
      const input = await screen.findByTestId('command-palette-input');
      fireEvent.change(input, { target: { value: q } });
      const hit = await screen.findByTestId(`cmd-hit-screen:${id}`);
      fireEvent.click(hit);
      expect(onOpenScreen).toHaveBeenLastCalledWith(id);
      // Re-open with Ctrl+K for the next query
      fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    }
  });

  it('exposes all 4 K7 surfaces in WorldMenu dropdowns and WorldMenu Ctrl+K search with exact hash hrefs', () => {
    render(
      <I18nProvider initialLocale="tr">
        <WorldMenu
          ships={[]}
          ports={[]}
          onShip={vi.fn()}
          onPort={vi.fn()}
          onFind={vi.fn()}
        />
      </I18nProvider>,
    );

    // Zero new top-level controls in WorldMenu (emblem + 3 headings + core + search).
    const nav = screen.getByTestId('world-menu');
    expect(nav.querySelectorAll(':scope > .ws-menu-group')).toHaveLength(3);

    // Voyage dropdown exposes notary, wait_killer, negotiation_room.
    fireEvent.click(screen.getByTestId('world-menu-sefer'));
    expect(screen.getByTestId('world-menu-notary')).toHaveAttribute('href', '#/notary');
    expect(screen.getByTestId('world-menu-wait_killer')).toHaveAttribute('href', '#/wait-killer');
    expect(screen.getByTestId('world-menu-negotiation_room')).toHaveAttribute(
      'href',
      '#/agencies?tab=negotiation',
    );

    // Company dropdown exposes notary_verify alongside existing exports & settings.
    fireEvent.click(screen.getByTestId('world-menu-sirket'));
    expect(screen.getByTestId('world-menu-notary_verify')).toHaveAttribute('href', '#/notary/verify');
    expect(screen.getByTestId('world-menu-exports')).toHaveAttribute('href', '#/work/exports');
    expect(screen.getByTestId('world-menu-settings')).toHaveAttribute('href', '#/work/settings');

    // Ctrl+K search resolves each K7 surface to its exact hash href.
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    const searchInput = screen.getByTestId('world-search').querySelector('input')!;

    const queries: Array<[string, string]> = [
      ['deniz noteri', '#/notary'],
      ['notary/verify', '#/notary/verify'],
      ['wait-killer', '#/wait-killer'],
      ['iki taraf', '#/agencies?tab=negotiation'],
    ];

    for (const [q, expectedHref] of queries) {
      fireEvent.change(searchInput, { target: { value: q } });
      const links = Array.from(screen.getByTestId('world-search').querySelectorAll('a'));
      expect(
        links.some((a) => a.getAttribute('href') === expectedHref),
        `WorldMenu Ctrl+K query "${q}" resolves to ${expectedHref}`,
      ).toBe(true);
    }
  });

  it('navigates from App HorizonFrame menu to exact K7 hash routes and preserves #/agencies?tab=negotiation', async () => {
    render(
      <I18nProvider initialLocale="tr">
        <App />
      </I18nProvider>,
    );
    await screen.findByTestId('horizon-frame', undefined, { timeout: 8000 });

    const clickMenu = (id: K7SurfaceId) => {
      fireEvent.click(screen.getByTestId('frame-menu-btn'));
      fireEvent.click(screen.getByTestId(`primary-rail-${id}`));
    };

    // 1) Two Sides, One Room opens Agencies on negotiation tab and keeps ?tab=negotiation intact.
    clickMenu('negotiation_room');
    await waitFor(() => expect(window.location.hash).toBe('#/agencies?tab=negotiation'));
    await screen.findByTestId('operational-view-ports-authorities', undefined, { timeout: 8000 });
    expect(window.location.hash).toBe('#/agencies?tab=negotiation');

    // 2) Standalone K7 routes update window.location.hash cleanly without App overwriting them.
    for (const [id, expectedHash] of [
      ['notary', '#/notary'],
      ['notary_verify', '#/notary/verify'],
      ['wait_killer', '#/wait-killer'],
    ] as const) {
      clickMenu(id);
      await waitFor(() => expect(window.location.hash).toBe(expectedHash));
    }
  }, 30_000);
});
