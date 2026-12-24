/**
 * The menu of the horizon frame: search, the open ship, this screen, pinned and last-visited
 * screens, then every screen in its group, the exports and the actions. One flat sheet.
 */
import { useMemo, useState } from 'react';
import { ALL_LOCALES, LOCALE_METADATA, useI18n, type UiLocale } from '../../i18n';
import { MENU_COPY_BY_LOCALE, type MenuPersonaId, type NavRecentEntry } from '../../domain/navigation/menuModel';
import { WORK_GROUPS, WORK_SCREENS, type FramePlace, type WorkScreenId } from '../../domain/navigation/workScreens';
import type { ScreenExportHandlers } from '../ui/ScreenExportMenu';
import { FrameSheet } from './FrameSheet';
import { FRAME_COPY } from './frameCopy';

export interface FrameMode {
  readonly on: boolean;
  readonly toggle: () => void;
}

export interface HorizonMenuProps {
  readonly current: WorkScreenId | null;
  readonly persona: MenuPersonaId;
  readonly ship: { readonly imo: string; readonly name: string } | null;
  readonly voyage: string | null;
  readonly pins: readonly WorkScreenId[];
  readonly visited: readonly WorkScreenId[];
  readonly recents: readonly NavRecentEntry[];
  /** Screens whose feature is switched off; they are left out of the lists. */
  readonly hidden: ReadonlySet<WorkScreenId>;
  readonly redaction: FrameMode;
  readonly board: FrameMode;
  readonly bridgeNight: FrameMode;
  readonly exportHandlers: ScreenExportHandlers;
  readonly onTogglePin: (id: WorkScreenId) => void;
  readonly onOpen: (id: WorkScreenId) => void;
  readonly onRecent: (entry: NavRecentEntry) => void;
  readonly onShipPapers: () => void;
  readonly onShipRoute: () => void;
  readonly onSettings: () => void;
  readonly onSearch: (query: string) => void;
  readonly onAsk: (query: string) => void;
  readonly onClose: () => void;
}

const GROUP_ORDER: Record<MenuPersonaId, readonly FramePlace[]> = {
  fleet_manager: ['filo', 'sefer', 'sirket', 'cekirdek'],
  captain: ['sefer', 'filo', 'sirket', 'cekirdek'],
  agent: ['sefer', 'filo', 'sirket', 'cekirdek'],
  finance: ['sirket', 'filo', 'sefer', 'cekirdek'],
};

/** Lower case without accents, so "seyir" is found by "SEYİR" and "équipage" by "equipage". */
export const plain = (text: string): string =>
  text
    .toLocaleLowerCase('tr')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ı/g, 'i');

function Row({ testId, title, summary, onClick, pressed }: {
  readonly testId: string;
  readonly title: string;
  readonly summary: string;
  readonly onClick: () => void;
  readonly pressed?: boolean;
}) {
  return (
    <li>
      <button type="button" data-testid={testId} aria-pressed={pressed} onClick={onClick}>
        {title}
        <span>{summary}</span>
      </button>
    </li>
  );
}

export function HorizonMenu(props: HorizonMenuProps) {
  const { locale, uiLocale, setLocale } = useI18n();
  const copy = FRAME_COPY[locale] ?? FRAME_COPY.en;
  const old = MENU_COPY_BY_LOCALE[locale] ?? MENU_COPY_BY_LOCALE.en;
  const [query, setQuery] = useState('');
  const { current, pins, visited, recents, hidden, ship, voyage, exportHandlers, onClose } = props;

  /** Every row closes the menu first: what it opens must not appear behind the sheet. */
  const go = (run: () => void) => () => {
    onClose();
    run();
  };
  const name = (id: WorkScreenId) => copy.screens[id][0];
  const shown = (ids: readonly WorkScreenId[]) => ids.filter((id) => !hidden.has(id));

  const asked = query.trim();
  const hits = useMemo(() => {
    const q = plain(asked);
    if (!q) return [];
    return WORK_SCREENS.filter(
      (s) => !hidden.has(s.id) && plain(`${copy.screens[s.id].join(' ')} ${s.code ?? ''}`).includes(q)
    );
  }, [asked, copy, hidden]);

  const groups = GROUP_ORDER[props.persona].map((place) => WORK_GROUPS.find((g) => g.place === place)!);
  const lastSeen = shown(visited).filter((id) => id !== current).slice(0, 3);
  const mode = (m: FrameMode, [title, summary]: readonly [string, string]) => ({
    title: m.on ? `${title}, ${copy.on}` : title,
    summary,
    pressed: m.on,
    onClick: go(m.toggle),
  });

  return (
    <FrameSheet title={copy.menu} closeLabel={copy.close} testId="frame-menu" wide onClose={onClose}>
      <form
        className="hf-search"
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          if (!asked) return;
          const [first] = hits;
          go(() => (first ? props.onOpen(first.id) : props.onAsk(asked)))();
        }}
      >
        <input
          type="search"
          data-testid="frame-menu-search"
          aria-label={copy.searchHint}
          placeholder={copy.searchHint}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </form>

      {asked ? (
        <ul className="hf-list" data-testid="frame-menu-hits">
          {hits.map((s) => (
            <Row key={s.id} testId={`frame-hit-${s.id}`} title={copy.screens[s.id][0]} summary={copy.screens[s.id][1]} onClick={go(() => props.onOpen(s.id))} />
          ))}
          {hits.length === 0 && <li className="hf-none">{copy.noHit}</li>}
          <Row testId="frame-menu-search-all" title={copy.searchAll(asked)} summary={copy.searchAllSummary} onClick={go(() => props.onSearch(asked))} />
          <Row testId="frame-menu-ask" title={copy.askCaelus(asked)} summary={copy.askCaelusSummary} onClick={go(() => props.onAsk(asked))} />
        </ul>
      ) : (
        <>
          <div className="hf-near">
            {shown(pins).length > 0 && (
              <section data-testid="rail-favourites-group">
                <h3>{copy.pinned}</h3>
                {shown(pins).map((id) => (
                  <button key={id} type="button" data-testid={`rail-fav-${id}`} onClick={go(() => props.onOpen(id))}>{name(id)}</button>
                ))}
              </section>
            )}
            {(lastSeen.length > 0 || recents.length > 0) && (
              <section data-testid="rail-recents-group">
                <h3>{copy.lastSeen}</h3>
                {lastSeen.map((id) => (
                  <button key={id} type="button" data-testid={`frame-visited-${id}`} onClick={go(() => props.onOpen(id))}>{name(id)}</button>
                ))}
                {recents.slice(0, 3).map((rec) => (
                  <button key={`${rec.kind}-${rec.id}`} type="button" data-testid={`rail-recent-${rec.kind}-${rec.id}`} onClick={go(() => props.onRecent(rec))}>
                    {rec.label}
                  </button>
                ))}
              </section>
            )}
            {ship && (
              <section data-testid="rail-selected-ship-context">
                <h3>{ship.name}</h3>
                <button type="button" data-testid="rail-ship-shortcut-twin" onClick={go(() => props.onOpen('fleet'))}>{copy.shipPage}</button>
                <button type="button" data-testid="rail-ship-shortcut-certs" onClick={go(props.onShipPapers)}>{copy.shipPapers}</button>
                <button type="button" data-testid="rail-ship-shortcut-route" onClick={go(props.onShipRoute)}>{copy.shipRoute}</button>
              </section>
            )}
            {voyage && (
              <section>
                <h3>{copy.thisVoyage}</h3>
                <button type="button" data-testid="topbar-corridor-code" onClick={go(props.onShipRoute)}><bdi dir="ltr">{voyage}</bdi></button>
              </section>
            )}
            {current && (
              <section>
                <h3>{copy.thisScreen}</h3>
                <button type="button" data-testid={`rail-pin-${current}`} aria-pressed={pins.includes(current)} onClick={() => props.onTogglePin(current)}>
                  {(pins.includes(current) ? copy.unpin : copy.pin)(name(current))}
                </button>
              </section>
            )}
          </div>

          <div className="hf-groups">
            {groups.map((group) => (
              <section key={group.place} data-testid={`nav-group-${group.place}`}>
                <h3>{copy.groups[group.place]}</h3>
                <ul className="hf-list">
                  {group.screens.filter((s) => !hidden.has(s.id)).map((s) => (
                    <li key={s.id}>
                      <button type="button" data-testid={`primary-rail-${s.id}`} aria-current={current === s.id ? 'page' : undefined} onClick={go(() => props.onOpen(s.id))}>
                        {copy.screens[s.id][0]}
                        <span>{copy.screens[s.id][1]}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            ))}

            <section data-testid="screen-export-menu">
              <h3>{copy.export}</h3>
              <ul className="hf-list">
                <li><button type="button" data-testid="export-action-a4" onClick={go(exportHandlers.onPrintA4)}>{old.exportA4}</button></li>
                <li><button type="button" data-testid="export-action-authority" onClick={go(exportHandlers.onPrintAuthority)}>{old.exportAuthority}</button></li>
                <li><button type="button" data-testid="export-action-summary" onClick={go(exportHandlers.onCopySummary)}>{old.exportSummary}</button></li>
                <li><button type="button" data-testid="export-action-studio3d" onClick={go(exportHandlers.onOpenStudio3d)}>{old.exportStudio3d}</button></li>
                <li><a data-testid="export-action-sbom" href="/generated/sbom.cdx.json" download="caelus-sbom.cdx.json" onClick={onClose}>{old.exportSbom}</a></li>
              </ul>
            </section>

            <section data-testid="frame-actions">
              <h3>{copy.actions}</h3>
              <ul className="hf-list">
                <Row testId="topbar-redaction-btn" {...mode(props.redaction, copy.redaction)} />
                <Row testId="topbar-board-mode-btn" {...mode(props.board, copy.board)} />
                <Row testId="settings-bridge-night-btn" {...mode(props.bridgeNight, copy.bridgeNight)} />
                <li className="hf-lang">
                  <label>
                    {copy.language}
                    <select data-testid="frame-language-select" value={uiLocale} onChange={(e) => setLocale(e.target.value as UiLocale)}>
                      {ALL_LOCALES.map((code) => (
                        <option key={code} value={code}>{LOCALE_METADATA[code].nativeLabel}</option>
                      ))}
                    </select>
                  </label>
                </li>
                <Row testId="topbar-tools-drawer-btn" title={copy.screens.settings[0]} summary={copy.screens.settings[1]} onClick={go(props.onSettings)} />
              </ul>
            </section>
          </div>
        </>
      )}
    </FrameSheet>
  );
}
