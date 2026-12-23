import { describe, expect, it } from 'vitest';
import { EXTRA_DRAWERS, moduleHref, OPERATIONAL_MODULES_15, readModuleParam } from '../../src/components/operationalModules';

describe('modules by address', () => {
  it('reads back every module and drawer it links to', () => {
    const all = [...OPERATIONAL_MODULES_15, ...EXTRA_DRAWERS];
    expect(all).toHaveLength(18);
    for (const m of all) expect(readModuleParam(moduleHref(m.id as never))).toBe(m.id);
  });
  it('ignores an unknown or absent name', () => {
    expect(readModuleParam('#/passage?module=nothing')).toBeNull();
    expect(readModuleParam('#/passage')).toBeNull();
  });
});
