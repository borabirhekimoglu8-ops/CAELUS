import { afterEach, describe, expect, it, vi } from 'vitest';

const kept = {
  nextDecisionId: 1,
  nextDocumentId: 2,
  decisions: [],
  documents: [{ id: 1, doc_title: 'Klas', doc_type: 'CLASS_CERT', vessel_imo: '9444247', valid_until: '2027-01-01' }],
  deckLogs: [],
  meetingActions: [],
};
const written: unknown[] = [];
vi.mock('idb-keyval', () => ({
  createStore: () => ({}),
  get: () => new Promise((done) => setTimeout(() => done(structuredClone(kept)), 20)),
  set: async (_key: string, value: unknown) => { written.push(structuredClone(value)); },
}));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('the records of an earlier visit', () => {
  it('reach a caller that asks while they are being read, and are not written over', async () => {
    vi.stubEnv('VITEST', '');
    vi.stubGlobal('indexedDB', {});
    vi.resetModules(); // the test setup has already filled the shared copy
    const store = await import('../src/corporate/gbrainPgliteStore');
    void store.getCorporatePqcCrdtDiagnostics();
    expect((await store.listCorporateMemorySnapshot()).documents).toHaveLength(1);
    await store.addCompanyDocumentRecord({ docTitle: 'Yeni', docType: 'OTHER', vesselImo: '', validUntil: '' });
    expect((written.at(-1) as typeof kept).documents.map((d) => d.doc_title)).toEqual(['Klas', 'Yeni']);
  });
});
