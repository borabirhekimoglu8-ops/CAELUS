/**
 * TRL kanıt dosyası üretici: `node scripts/build-evidence.mjs [vitest-json-yolu]`
 * Çıktı: public/generated/evidence.json  (depo taraması + varsa son vitest JSON sonucu)
 *
 * Son koşu kaydı için: npx vitest run --reporter=json --outputFile=verify-output/vitest.json
 */
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

const tests = walk(path.join(root, 'tests')).filter((f) => /\.(test|spec)\.tsx?$/.test(f));
let testCases = 0;
for (const f of tests) {
  const t = fs.readFileSync(f, 'utf8');
  testCases += (t.match(/^\s*(it|test)(\.each)?\s*\(/gm) ?? []).length;
}
const src = walk(path.join(root, 'src'));
const engineFiles = src.filter((f) => /[\\/](engines|core)[\\/].*\.ts$/.test(f)).length;
const componentFiles = src.filter((f) => f.endsWith('.tsx')).length;
let sourceLines = 0;
for (const filePath of src.filter((f) => /\.(ts|tsx)$/.test(f))) sourceLines += fs.readFileSync(filePath, 'utf8').split('\n').length;

let lastRun = null;
const jsonPath = process.argv[2] ?? path.join(root, 'verify-output', 'vitest.json');
if (fs.existsSync(jsonPath)) {
  try {
    const j = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
    lastRun = {
      passed: j.numPassedTests ?? 0,
      failed: j.numFailedTests ?? 0,
      total: j.numTotalTests ?? 0,
      atIso: new Date(j.startTime ?? Date.now()).toISOString(),
    };
  } catch {
    lastRun = null;
  }
}

const evidence = {
  generatedAtIso: new Date().toISOString(),
  testFiles: tests.length,
  testCases,
  lastRun,
  engineFiles,
  sourceLines,
  componentFiles,
};
const outDir = path.join(root, 'public', 'generated');
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, 'evidence.json'), JSON.stringify(evidence, null, 2));
console.log('evidence.json yazıldı:', JSON.stringify(evidence));
