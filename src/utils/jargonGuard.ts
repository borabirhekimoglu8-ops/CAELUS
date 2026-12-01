/**
 * %100 Sade Yönetici Türkçesi Denetleyicisi
 * Kullanıcıya görünen hiçbir arayüz metninde geliştirici / motor jargonu yer alamaz.
 */
export const FORBIDDEN_UI_JARGON: readonly string[] = [
  'WASM',
  'WebAssembly',
  'QF_LRA',
  'SMT-LIB',
  'SMT2',
  'z3-solver',
  'highs-js',
  'kuzu-wasm',
  'duckdb-wasm',
  'PGlite',
  'WebGL2',
  'PMREM',
  'ACESFilmic',
  'TripsLayer',
  'IndexedDB',
  'OPFS',
  'gltfpack',
  'BoxGeometry',
  'CylinderGeometry',
  'SharedArrayBuffer',
  'JSON-RPC',
  'Overpass API',
  'LLM',
];

export function findForbiddenJargon(text: string): string[] {
  if (!text) return [];
  const hits: string[] = [];
  for (const term of FORBIDDEN_UI_JARGON) {
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(`\\b${escaped}\\b`, 'i');
    if (regex.test(text)) {
      hits.push(term);
    }
  }
  return hits;
}
