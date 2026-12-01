import '@testing-library/jest-dom/vitest';
import { seedLocalEntityRegistryForTests } from './fixtures/localEntityTestSeeds';

seedLocalEntityRegistryForTests();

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
