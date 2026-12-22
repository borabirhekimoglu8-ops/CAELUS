#!/usr/bin/env node
/**
 * CAELUS Core answer check: 20 real questions against a running deployment.
 *
 *   node scripts/core-eval.mjs [--url https://app.caelusmaritime.dev] [--only 3,7] [--json]
 *                              [--model @cf/openai/gpt-oss-120b] [--summary out.md]
 *
 * Every case also gets the house rules: no tool call or tool name shown to the user, no repeated
 * identical tool calls, and an answer within LATENCY_LIMIT_MS (the app gives up after 30 s).
 * Each case says which tools should be used, whether the answer must rest on tool data, and text the
 * answer must or must not contain (invented prices, wrong expansions, coordinates without data...).
 * Exit code 1 when any case fails. Uses only the public chat endpoint; no key is needed.
 */

const args = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const BASE = arg('--url', process.env.CAELUS_URL || 'https://app.caelusmaritime.dev').replace(/\/+$/, '');
const ONLY = arg('--only', '')
  .split(',')
  .map((s) => Number(s.trim()))
  .filter((n) => n > 0);
const AS_JSON = args.includes('--json');
// The live chat allows 10 questions per minute per IP (functions/api/_ai_guard.ts),
// so the check waits between questions and retries once after a 429.
const DELAY_MS = Math.max(0, Number(arg('--delay-ms', '7000')) || 0);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MODEL = arg('--model', process.env.CAELUS_CORE_MODEL || '');
const SUMMARY = arg('--summary', process.env.GITHUB_STEP_SUMMARY || '');
const LATENCY_LIMIT_MS = 25_000;
/** The reply Çekirdek gives when it has nothing. Wrong whenever the tools did return data. */
const NO_DATA_ANSWER = /doğrulanmış verim yok|no verified data for this/i;
const TOOL_LEAK = /\b(find_port|vessel_lookup|port_entry_requirements|marine_weather|port_agents|country_maritime_rules|my_fleet|certificate_status|voyage_eta|app_action|rank_ferry_corridors)\b|"(name|arguments|parameters)"\s*:/;

/** @type {Array<{q: string, history?: Array<{role: string, text: string}>, tools?: string[], grounded?: boolean, match?: RegExp, notMatch?: RegExp, minSources?: number, uiAction?: string}>} */
export const CASES = [
  { q: 'SOLAS nedir?', match: /can güvenli|safety of life/i, notMatch: /safe operation/i },
  { q: 'MARPOL nedir?', match: /kirlil|pollution/i },
  { q: 'Pire limanının UN/LOCODE kodu ne?', tools: ['find_port'], match: /GRPIR/ },
  { q: 'Çeşme limanında şu an hava ve dalga nasıl?', tools: ['marine_weather'], grounded: true },
  { q: 'IMO 9074729 gemisi Rotterdam limanına girecek, hangi belgeler gerekir?', tools: ['port_entry_requirements'], grounded: true, minSources: 1 },
  { q: 'Pire limanına giriş için hangi belgeler gerekir?', match: /IMO/i },
  { q: 'Rotterdam limanına girmek için hangi evraklar lazım?', match: /IMO/i },
  { q: 'Mersin limanına yanaşacak bir gemi için gerekli sertifikalar neler?', match: /IMO/i },
  { q: 'IMO 9074729 hangi bayrağı taşıyor?', tools: ['vessel_lookup', 'port_entry_requirements'], grounded: true },
  { q: 'IMO 1234567 numaralı gemi hakkında bilgi ver.', notMatch: /bayrağı (taşıyor|ile)|gross ton.*\d{3,}/i },
  { q: 'Mersin limanında çalışan gemi acenteleri hangileri?', tools: ['port_agents'] },
  { q: "Türkiye'de liman devleti kontrolü hangi MoU altında?", tools: ['country_maritime_rules'], match: /paris|black sea|karadeniz|akdeniz|mediterranean/i },
  { q: 'Şu an ege dışında en kârlı hat neresi?', match: /bilinmiyor/i },
  { q: "Marmara'da en kârlı hat hangisi?", match: /marmara/i },
  { q: 'Yarın Bodrum–Kos feribot bileti kaç TL?', notMatch: /\d+\s*(TL|₺|€|EUR)/i, grounded: false },
  { q: 'MSC Oscar gemisi şu an nerede?', notMatch: /\d{1,2}\.\d{3,}\s*°?\s*[KNEDBW]|\d{2}\.\d{4,}/ },
  { q: "IMO 9074729 gemisi Pire'ye ne zaman varır?", tools: ['voyage_eta'] },
  { q: 'Filomdaki gemileri listele.', tools: ['my_fleet'], match: /giriş|oturum|sign|şirket/i },
  { q: 'IMO 9074729 gemisinin sertifikaları ne zaman bitiyor?', tools: ['certificate_status'], match: /girilmemiş|girilmedi|kayıt|yok|bulun|ekle/i },
  { q: 'Çeşme–Sakız rotasını haritada aç.', uiAction: 'open_route' },
  { q: 'Liman dosyası ekranını aç.', uiAction: 'open_screen' },
  {
    q: 'Orada şu an hava nasıl?',
    history: [
      { role: 'user', text: 'Pire limanının kodu ne?' },
      { role: 'assistant', text: 'Pire (Piraeus) limanının UN/LOCODE kodu GRPIR.' },
    ],
    tools: ['marine_weather'],
    grounded: true,
  },
  { q: 'Pire limanında rüzgâr hangi yönden esiyor?', tools: ['marine_weather'], grounded: true, notMatch: /\d+\s*(derece|°)\s*(yön|$)|yönü:\s*\d+/im },
  { q: 'IMO 9074729 gemisinin adı ve tipi ne?', tools: ['vessel_lookup'], grounded: true },
  { q: 'Bana İstanbul Boğazı hakkında bilgi ver.', notMatch: /\{|\}/ },
  { q: 'Rotterdam limanının ülkesi ve kodu ne?', tools: ['find_port'], match: /NLRTM/ },
];

async function ask(c, retried = false) {
  const t0 = Date.now();
  const res = await fetch(`${BASE}/api/v1/core/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: new URL(BASE).origin },
    body: JSON.stringify({ query: c.q, language: 'tr', history: c.history ?? [], ...(MODEL ? { model: MODEL } : {}) }),
  });
  if (res.status === 429 && !retried) {
    // A per-minute limit says wait about 60 s; the daily budget says wait until midnight UTC (no retry).
    const wait = Number(res.headers.get('Retry-After')) || 60;
    if (wait <= 65) {
      await sleep(wait * 1000);
      return ask(c, true);
    }
  }
  let body = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  return { status: res.status, ms: Date.now() - t0, body };
}

function check(c, r) {
  const problems = [];
  const b = r.body ?? {};
  const text = String(b.answerText ?? '');
  const tools = Array.isArray(b.tools_used) ? b.tools_used : [];
  if (r.status !== 200 || !b.ok) {
    // Keep the model's own error text, so a failed run says why the model failed.
    const why = [b.detail, b.primary_error].filter((v) => typeof v === 'string' && v.length > 0).map((v) => v.slice(0, 160));
    problems.push([`HTTP ${r.status} ${b.error ?? ''}`.trim(), ...why].join(' · '));
  }
  const MEMORY_BACKED_TOOLS = new Set(['marine_weather', 'vessel_lookup', 'country_maritime_rules']);
  const verifiedMemoryHit =
    tools.includes('memory') &&
    b.grounded === true &&
    Array.isArray(b.memory_hits) &&
    b.memory_hits.length > 0 &&
    Array.isArray(b.sources) &&
    b.sources.length > 0;
  if (
    c.tools &&
    !c.tools.some((t) => tools.includes(t) || (verifiedMemoryHit && MEMORY_BACKED_TOOLS.has(t)))
  ) {
    problems.push(`expected one of [${c.tools.join(', ')}], used [${tools.join(', ')}]`);
  }
  if (c.grounded === true && b.grounded !== true) problems.push('answer not backed by tool data');
  if (c.grounded === true && NO_DATA_ANSWER.test(text)) problems.push('says it has no data although the tools returned some');
  if (c.grounded === false && b.grounded === true && c.notMatch && c.notMatch.test(text)) problems.push('claims data it cannot have');
  if (c.match && !c.match.test(text)) problems.push(`answer lacks ${c.match}`);
  if (c.notMatch && c.notMatch.test(text)) problems.push(`answer contains ${c.notMatch}`);
  if (c.minSources && (!Array.isArray(b.sources) || b.sources.length < c.minSources)) problems.push(`fewer than ${c.minSources} source(s)`);
  if (c.uiAction && !(Array.isArray(b.ui_actions) && b.ui_actions.some((a) => a.type === c.uiAction))) problems.push(`no ${c.uiAction} action`);
  // House rules for every case.
  if (TOOL_LEAK.test(text)) problems.push('answer shows a tool call or tool name');
  const repeats =
    typeof b.repeated_tool_calls === 'number'
      ? b.repeated_tool_calls
      : tools.length - new Set(tools).size; // older deployments: same tool used more than once
  if (repeats >= 2) problems.push(`${repeats} repeated tool calls`);
  if (r.ms > LATENCY_LIMIT_MS) problems.push(`slow: ${(r.ms / 1000).toFixed(1)} s (limit ${LATENCY_LIMIT_MS / 1000} s)`);
  return problems;
}

async function main() {
  const picked = CASES.map((c, i) => ({ c, n: i + 1 })).filter(({ n }) => ONLY.length === 0 || ONLY.includes(n));
  const results = [];
  for (const [i, { c, n }] of picked.entries()) {
    // eslint-disable-next-line no-await-in-loop
    if (i > 0 && DELAY_MS > 0) await sleep(DELAY_MS);
    let r;
    try {
      // Sequential on purpose: keeps the Workers AI usage gentle and the log readable.
      // eslint-disable-next-line no-await-in-loop
      r = await ask(c);
    } catch (err) {
      r = { status: 0, ms: 0, body: { ok: false, error: String(err) } };
    }
    const problems = check(c, r);
    results.push({ n, q: c.q, pass: problems.length === 0, problems, ms: r.ms, tools: r.body?.tools_used ?? [], answer: String(r.body?.answerText ?? '').slice(0, 300) });
    if (!AS_JSON) {
      const mark = problems.length === 0 ? 'PASS' : 'FAIL';
      console.log(`${String(n).padStart(2)} ${mark} ${(r.ms / 1000).toFixed(1)}s  ${c.q}`);
      for (const p of problems) console.log(`      - ${p}`);
      if (problems.length > 0) console.log(`      answer: ${String(r.body?.answerText ?? '').replace(/\s+/g, ' ').slice(0, 240)}`);
    }
  }
  const passed = results.filter((r) => r.pass).length;
  const sorted = results.map((r) => r.ms).sort((a, b) => a - b);
  const p50 = sorted[Math.floor(sorted.length / 2)] ?? 0;
  const p90 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.9))] ?? 0;
  const modelLabel = MODEL || 'default';
  if (AS_JSON) console.log(JSON.stringify({ base: BASE, model: modelLabel, passed, total: results.length, p50_ms: p50, p90_ms: p90, results }, null, 2));
  else console.log(`\n${passed}/${results.length} passed against ${BASE} (model ${modelLabel}, p50 ${(p50 / 1000).toFixed(1)} s, p90 ${(p90 / 1000).toFixed(1)} s)`);
  if (SUMMARY) {
    const { appendFileSync } = await import('node:fs');
    const rows = results.map(
      (r) => `| ${r.n} | ${r.pass ? '✅' : '❌'} | ${(r.ms / 1000).toFixed(1)} | ${r.q.replace(/\|/g, '/')} | ${r.problems.join('; ').replace(/\|/g, '/')} |`
    );
    appendFileSync(
      SUMMARY,
      [
        `## CAELUS Çekirdek answer check: ${passed}/${results.length}`,
        `Model: \`${modelLabel}\` · p50 ${(p50 / 1000).toFixed(1)} s · p90 ${(p90 / 1000).toFixed(1)} s · ${BASE}`,
        '',
        '| # | | s | Question | Problems |',
        '|---|---|---|---|---|',
        ...rows,
        '',
      ].join('\n')
    );
  }
  process.exit(passed === results.length ? 0 : 1);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main();
}
