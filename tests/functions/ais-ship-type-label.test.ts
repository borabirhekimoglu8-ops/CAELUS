import { describe, expect, it } from 'vitest';
import { aisShipTypeToLabel } from '../../functions/api/v1/_live_maritime_edge';
import { vesselClassIdFromHullCategory, vesselClassKeyFromId } from '../../src/contracts/ipcArrowContract';

const classOf = (code: number | null) => vesselClassKeyFromId(vesselClassIdFromHullCategory(aisShipTypeToLabel(code)));

describe('AIS ship type labels', () => {
  it('reads every 70-79 code as cargo, never as a container ship', () => {
    for (let code = 70; code <= 79; code += 1) expect(aisShipTypeToLabel(code)).toBe('CARGO');
  });

  it('leaves a missing or unlisted code unknown', () => {
    for (const code of [null, undefined, 0, 30, 90, 99]) expect(aisShipTypeToLabel(code)).toBe('UNKNOWN');
    expect(classOf(null)).toBe('unknown');
  });

  it('keeps the class of the kinds AIS does name', () => {
    expect([classOf(40), classOf(52), classOf(65), classOf(74), classOf(80)]).toEqual(['hsc_catamaran', 'offshore_tug', 'ropax', 'cargo_general', 'tanker']);
  });
});
