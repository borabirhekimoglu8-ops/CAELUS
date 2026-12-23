import { describe, expect, it } from 'vitest';
import { MENU_HEADING_GROUPS } from '../../src/domain/navigation/menuModel';
import { searchWorld } from '../../src/world/data/search';
import type { StageShip } from '../../src/world/data/ships';
import { SCREEN_PATHS, WORLD_MENU } from '../../src/world/menu';

describe('world menu', () => {
  it('lists every screen of the app under a heading, except the Core which has its own link', () => {
    const listed = WORLD_MENU.flatMap((h) => h.domains).sort();
    const app = Object.values(MENU_HEADING_GROUPS).flatMap((g) => g.domains).sort();
    expect(listed).toEqual(app);
    expect(Object.keys(SCREEN_PATHS).sort()).toEqual([...app, 'assistant'].sort());
  });

  it('puts the route planner under Sefer', () => {
    expect(WORLD_MENU.find((h) => h.id === 'sefer')?.domains).toContain('globe');
  });
});

describe('searchWorld', () => {
  const from = {
    screens: [{ path: '#/fleet', label: 'Gemiler & 3B İkiz' }],
    ships: [{ mmsi: '271000001', name: 'İZMİR STAR' }, { mmsi: '563000002', name: null }] as unknown as StageShip[],
    ports: [{ unlocode: 'TRIZM', name: 'İzmir', country: 'TR', lat: 38.4, lon: 27.1 }],
  };

  it('lists the screens, and no ship or port, before anything is typed', () => {
    const hits = searchWorld('', from);
    expect(hits.screens).toHaveLength(1);
    expect(hits.ships).toEqual([]);
    expect(hits.ports).toEqual([]);
  });

  it('finds ships and ports without accents, and a ship by the start of its MMSI', () => {
    expect(searchWorld('izmir', from).ships.map((s) => s.mmsi)).toEqual(['271000001']);
    expect(searchWorld('izmir', from).ports.map((p) => p.unlocode)).toEqual(['TRIZM']);
    expect(searchWorld('5630', from).ships.map((s) => s.mmsi)).toEqual(['563000002']);
  });
});
