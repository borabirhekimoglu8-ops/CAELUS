import '@testing-library/jest-dom/vitest';
import { readFileSync } from 'node:fs';
import { provideCoastPack } from '../src/domain/coast/coastline';
import type { CoastPack } from '../src/domain/coast/landIndex';
import { seedLocalEntityRegistryForTests } from './fixtures/localEntityTestSeeds';

seedLocalEntityRegistryForTests();

// The app fetches this file from its own site; the tests have no site.
provideCoastPack(() => JSON.parse(readFileSync('public/geo/coast-pack.json', 'utf8')) as CoastPack);

if (typeof window !== 'undefined' && !window.URL.createObjectURL) {
  window.URL.createObjectURL = () => 'blob:caelus-test';
  window.URL.revokeObjectURL = () => {};
}

if (typeof window !== 'undefined' && !window.ResizeObserver) {
  window.ResizeObserver = class ResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as any;
}
