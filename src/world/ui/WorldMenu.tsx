/**
 * One emblem, three headings and one search (Ctrl+K) across the top of the world screen. The
 * emblem is the app's own file, drawn as it is.
 */
import { useEffect, useRef, useState } from 'react';
import { K7_MENU_SURFACES, MENU_COPY_BY_LOCALE, type PrimaryDomainId } from '../../domain/navigation/menuModel';
import { useI18n } from '../../i18n';
import { pickLocaleText } from '../../i18n/activeLocale';
import { useFrameCopy } from '../../components/frame/frameCopy';
import type { Port } from '../data/ports';
import { searchWorld, type ScreenLink } from '../data/search';
import type { StageShip } from '../data/ships';
import type { LightChoice } from '../light';
import { SCREEN_PATHS, WORLD_MENU, WORLD_PARITY_SCREENS, WORLD_UTILITY_LINKS } from '../menu';
import { EXTRA_DRAWERS, moduleHref, OPERATIONAL_MODULES_15 } from '../../components/operationalModules';
import { PortholeEmblem } from '../../components/brand/PortholeEmblem';

interface Props {
  readonly ships: readonly StageShip[];
  readonly ports: readonly Port[];
  readonly onShip: (ship: StageShip) => void;
  readonly onPort: (port: Port) => void;
  /** Asks "which ship is yours?" again. */
  readonly onFind: () => void;
  /** Switches world lighting directly from Ctrl+K quick actions. */
  readonly onLightChange?: (next: LightChoice) => void;
}

export function WorldMenu({ ships, ports, onShip, onPort, onFind, onLightChange }: Props) {
  const { locale } = useI18n();
  const copy = MENU_COPY_BY_LOCALE[locale] ?? MENU_COPY_BY_LOCALE.en;
  const frameCopy = useFrameCopy();
  const [open, setOpen] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const bar = useRef<HTMLElement>(null);
  const searchBtnRef = useRef<HTMLButtonElement>(null);
  const headingBtnRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  const label = (domain: PrimaryDomainId) =>
    domain === 'globe' ? pickLocaleText({ tr: 'Rota planlayıcı', en: 'Route planner' }) : copy.domainLabels[domain];
  const searchLabel = pickLocaleText({ tr: 'Ara', en: 'Search' });

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setQuery('');
        setOpen((v) => (v === 'search' ? null : 'search'));
      } else if (e.key === 'Escape') {
        setOpen((current) => {
          if (current === 'search') {
            setTimeout(() => searchBtnRef.current?.focus(), 0);
          } else if (current) {
            setTimeout(() => headingBtnRefs.current[current]?.focus(), 0);
          }
          return null;
        });
      }
    };
    const away = (e: PointerEvent) => {
      if (e.target instanceof Node && !bar.current?.contains(e.target)) setOpen(null);
    };
    window.addEventListener('keydown', key);
    window.addEventListener('pointerdown', away);
    return () => {
      window.removeEventListener('keydown', key);
      window.removeEventListener('pointerdown', away);
    };
  }, []);

  const lightQuickActions: ScreenLink[] = onLightChange
    ? [
        {
          path: '#light-auto',
          label: pickLocaleText({ tr: 'Işık: Güneşe göre (otomatik)', en: 'Light: With the sun (auto)', el: 'Φως: Με τον ήλιο', fr: 'Lumière : Selon le soleil' }),
          keywords: 'lighting_auto isik gunes auto',
          action: () => onLightChange('auto'),
        },
        {
          path: '#light-day',
          label: pickLocaleText({ tr: 'Işık: Gündüz', en: 'Light: Day', el: 'Φως: Ημέρα', fr: 'Lumière : Jour' }),
          keywords: 'lighting_day isik gunduz day',
          action: () => onLightChange('day'),
        },
        {
          path: '#light-dusk',
          label: pickLocaleText({ tr: 'Işık: Alacakaranlık', en: 'Light: Dusk', el: 'Φως: Λυκόφως', fr: 'Lumière : Crépuscule' }),
          keywords: 'lighting_dusk isik alacakaranlik dusk',
          action: () => onLightChange('dusk'),
        },
        {
          path: '#light-night',
          label: pickLocaleText({ tr: 'Işık: Gece', en: 'Light: Night', el: 'Φως: Νύχτα', fr: 'Lumière : Nuit' }),
          keywords: 'lighting_night isik gece night',
          action: () => onLightChange('night'),
        },
        {
          path: '#light-bridge',
          label: pickLocaleText({ tr: 'Işık: Köprüüstü gecesi (kırmızı/siyah)', en: 'Light: Bridge night mode (red/black)', el: 'Φως: Νύχτα γέφυρας (κόκκινο/μαύρο)', fr: 'Lumière : Nuit passerelle (rouge/noir)' }),
          keywords: 'toggle_bridge_night_mode lighting_bridge kopru gece kirmizi bridge red',
          action: () => onLightChange('bridge'),
        },
      ]
    : [];

  const hits = open === 'search'
    ? searchWorld(query, { screens: [
        ...(Object.keys(SCREEN_PATHS) as PrimaryDomainId[]).map((d) => ({ path: SCREEN_PATHS[d], label: label(d) })),
        ...WORLD_PARITY_SCREENS.map((item) => ({
          path: item.path,
          label: pickLocaleText({ tr: item.tr, en: item.en, el: item.el, fr: item.fr }),
          keywords: item.keywords,
        })),
        ...K7_MENU_SURFACES.map((surface) => ({
          path: surface.hash,
          label: frameCopy.screens[surface.id][0],
          keywords: `${surface.id} ${surface.hash} ${surface.keywords} ${frameCopy.screens[surface.id][1]}`,
        })),
        ...[...OPERATIONAL_MODULES_15, ...EXTRA_DRAWERS].map((m) => ({
          path: moduleHref(m.id),
          label: `${'code' in m ? `${m.code} · ` : ''}${pickLocaleText({ tr: m.titleTr, en: m.titleEn })}`,
          keywords: `${m.id} ${m.titleTr} ${m.titleEn}`,
        })),
        ...lightQuickActions,
      ], ships, ports })
    : null;
  const pick = (go: () => void) => {
    setOpen(null);
    go();
  };
  const first = () => {
    if (!hits) return;
    const [ship] = hits.ships;
    const [port] = hits.ports;
    const [screen] = hits.screens;
    // A ship or port typed by name is what was meant; an empty box means a screen.
    if (ship) pick(() => onShip(ship));
    else if (port) pick(() => onPort(port));
    else if (screen?.action) pick(screen.action);
    else if (screen) window.location.hash = screen.path;
  };

  return (
    <nav ref={bar} className="ws-menu" data-testid="world-menu" aria-label={pickLocaleText({ tr: 'Ana menü', en: 'Main menu' })}>
      <a href="#/world" className="ws-emblem" aria-label="CAELUS">
        <PortholeEmblem size={32} alt="" testId="world-porthole-emblem" />
      </a>
      {WORLD_MENU.map((heading) => (
        <div key={heading.id} className="ws-menu-group">
          <button
            ref={(el) => {
              headingBtnRefs.current[heading.id] = el;
            }}
            type="button"
            data-testid={`world-menu-${heading.id}`}
            aria-haspopup="true"
            aria-expanded={open === heading.id}
            onClick={() => setOpen((v) => (v === heading.id ? null : heading.id))}
          >
            {copy.headings[heading.id]}
          </button>
          {open === heading.id && (
            <ul>
              {heading.id === 'filo' && (
                <li>
                  <button type="button" data-testid="world-menu-find" onClick={() => pick(onFind)}>
                    {pickLocaleText({ tr: 'Gemimi bul', en: 'Find my ship' })}
                  </button>
                </li>
              )}
              {heading.domains.map((domain) => (
                <li key={domain}>
                  <a href={SCREEN_PATHS[domain]} onClick={() => setOpen(null)}>{label(domain)}</a>
                </li>
              ))}
              {K7_MENU_SURFACES.filter((s) => s.heading === heading.id).map((surface) => (
                <li key={surface.id}>
                  <a data-testid={`world-menu-${surface.id}`} href={surface.hash} onClick={() => setOpen(null)}>
                    {frameCopy.screens[surface.id][0]}
                  </a>
                </li>
              ))}
              {heading.id === 'sirket' &&
                WORLD_UTILITY_LINKS.map((item) => (
                  <li key={item.id}>
                    <a data-testid={`world-menu-${item.id}`} href={item.path} onClick={() => setOpen(null)}>
                      {pickLocaleText({ tr: item.tr, en: item.en, el: item.el, fr: item.fr })}
                    </a>
                  </li>
                ))}
            </ul>
          )}
        </div>
      ))}
      <a href={SCREEN_PATHS.assistant} className="ws-menu-core" data-testid="world-menu-core">
        {copy.domainLabels.assistant}
      </a>
      <button
        ref={searchBtnRef}
        type="button"
        className="ws-menu-search"
        data-testid="world-menu-search"
        aria-haspopup="dialog"
        aria-expanded={open === 'search'}
        onClick={() => { setQuery(''); setOpen((v) => (v === 'search' ? null : 'search')); }}
      >
        {searchLabel} <kbd>Ctrl K</kbd>
      </button>
      {hits && (
        <div className="ws-search" role="dialog" aria-label={searchLabel} data-testid="world-search">
          <form onSubmit={(e) => { e.preventDefault(); first(); }}>
            <input type="search" autoFocus aria-label={searchLabel} placeholder={pickLocaleText({ tr: 'Gemi, MMSI, liman ya da ekran', en: 'Ship, MMSI, port or screen' })} value={query} onChange={(e) => setQuery(e.target.value)} />
          </form>
          <ul>
            {hits.ships.map((ship) => (
              <li key={ship.mmsi}>
                <button type="button" onClick={() => pick(() => onShip(ship))}>
                  {ship.name ?? pickLocaleText({ tr: 'adı bilinmiyor', en: 'name unknown' })} · MMSI {ship.mmsi}
                </button>
              </li>
            ))}
            {hits.ports.map((port) => (
              <li key={port.unlocode}>
                <button type="button" onClick={() => pick(() => onPort(port))}>{port.name} · {port.unlocode}</button>
              </li>
            ))}
            {hits.screens.map((screen) => (
              <li key={screen.path}>
                {screen.action ? (
                  <button type="button" onClick={() => pick(screen.action!)}>{screen.label}</button>
                ) : (
                  <a href={screen.path} onClick={() => setOpen(null)}>{screen.label}</a>
                )}
              </li>
            ))}
          </ul>
          {hits.ships.length + hits.ports.length + hits.screens.length === 0 && (
            <p>{pickLocaleText({ tr: 'Bulunamadı. Gemiler yalnız bakılan denizden aranır.', en: 'Nothing found. Ships are searched only in the sea in view.' })}</p>
          )}
        </div>
      )}
    </nav>
  );
}
