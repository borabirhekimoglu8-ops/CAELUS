import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

// AGENTS.md: no fake data. No live source assigns a berth yet, so the map and the
// ship studio must not show a made-up berth number such as "B-04".
describe('no invented berth number', () => {
  const root = path.resolve(__dirname, '../..');
  for (const file of ['src/map/MaritimeMapScene.tsx', 'src/three/ShipStudio360.tsx']) {
    it(`${file} names no berth that no source gave`, () => {
      const src = fs.readFileSync(path.join(root, file), 'utf8');
      expect(src).not.toMatch(/\bB-?0\d\b/);
    });
  }

  it('the map says the berth is pending in every app language', () => {
    const src = fs.readFileSync(path.join(root, 'src/map/MaritimeMapScene.tsx'), 'utf8');
    for (const word of ['Rıhtım Bekleniyor', 'Berth Pending', 'Αναμονή Προβλήτας', 'Quai en Attente']) {
      expect(src).toContain(word);
    }
  });
});
