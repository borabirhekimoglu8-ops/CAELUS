const U = 'https://opendata.portdebarcelona.cat/en/dataset/21315800-f5c7-40b1-9154-716272108775/resource/d7a6cc76-0795-48a3-90ea-b5fa8e6ee599/download/arribadessetdies.csv';
const A = 'CAELUS-source-contracts/1.0 (https://caelusmaritime.dev)';
const B = 'CAELUS-Maritime-OS/6.5 (+https://caelusmaritime.dev; compliant-maritime-telemetry)';
const tries = { contract: { 'User-Agent': A, Accept: 'text/csv' }, noUrl: { 'User-Agent': 'CAELUS-source-contracts/1.0', Accept: 'text/csv' }, edge: { 'User-Agent': B, Accept: 'text/csv' }, plain: {}, anyAccept: { 'User-Agent': A, Accept: '*/*' }, noLang: { 'User-Agent': A, Accept: 'text/csv', 'Accept-Language': 'en' } };
for (const url of [U, U.replace('/en/dataset', '/dataset')]) for (const [n, headers] of Object.entries(tries)) {
  try { const r = await fetch(url, { headers, redirect: 'manual' }); const t = await r.text(); console.log('PROBE', url.includes('/en/') ? 'en' : 'bare', n, r.status, r.headers.get('server'), r.headers.get('location'), t.length, JSON.stringify(t.slice(0, 80))); } catch (e) { console.log('PROBE', n, String(e), String(e.cause)); }
}
