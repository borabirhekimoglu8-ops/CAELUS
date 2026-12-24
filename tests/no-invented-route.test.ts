import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

describe('a ship opened on the globe without a voyage', () => {
  it('asks for the ports instead of making up a route', () => {
    const app = fs.readFileSync(path.resolve(__dirname, '..', 'src', 'App.tsx'), 'utf8');
    const start = app.indexOf('const openShipOnGlobe =');
    expect(start).toBeGreaterThan(0);
    const handler = app.slice(start, app.indexOf('\n  };', start));
    // Both fleet screens open the globe through this one handler.
    expect(app.match(/onOpenOnGlobe=\{openShipOnGlobe\}/g)).toHaveLength(2);
    expect(handler).toContain('ensureRouteAndEnterPassage()');
    expect(handler).not.toMatch(/setOriginPort|setDestinationPort|'[A-Z]{5}'/);
  });
});
