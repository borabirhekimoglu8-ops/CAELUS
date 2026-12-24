const H = { 'User-Agent': 'CAELUS-source-contracts/1.0 (https://caelusmaritime.dev)' };
for (const url of ['https://opendata.portdebarcelona.cat/en/dataset/21315800-f5c7-40b1-9154-716272108775/resource/d7a6cc76-0795-48a3-90ea-b5fa8e6ee599/download/arribadessetdies.csv', 'https://opendata.portdebarcelona.cat/en/dataset/arribades-previstes-pels-propers-7-dies', 'https://opendata.portdebarcelona.cat/en/about']) {
  const r = await fetch(url, { headers: H, redirect: 'manual' }); const t = await r.text();
  console.log('PROBE', url.slice(-40), r.status, JSON.stringify(Object.fromEntries(r.headers)).slice(0, 400));
  console.log('PROBE text', t.replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').slice(0, 700));
}
