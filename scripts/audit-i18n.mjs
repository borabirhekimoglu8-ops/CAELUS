#!/usr/bin/env node
/**
 * CAELUS OS — Compile-Time Zero-Leak i18n Parity & AST Hardcoded-String Auditor
 *
 * Verifies:
 *   1. 100% key parity across all `src/locales/*.json` files (0 missing, 0 extra keys).
 *   2. 0 empty translation values and 100% `{{var}}` placeholder parity across locales.
 *   3. TypeScript AST scan on zero-leak institutional views (`src/components/agency/*.tsx`)
 *      rejecting any raw hardcoded JSX text, tooltip (`title`), `placeholder`, or `aria-label`.
 */
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

const LOCALES_DIR = path.resolve(process.cwd(), 'src/locales');
const FTL_LOCALES_DIR = path.resolve(process.cwd(), 'src/i18n/locales');
const STRICT_AST_DIRS = [
  path.resolve(process.cwd(), 'src/screens'),
  path.resolve(process.cwd(), 'src/components'),
  path.resolve(process.cwd(), 'src/views'),
  path.resolve(process.cwd(), 'src/ui'),
];
const STRICT_AST_FILES = [];

function walkTsxFiles(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkTsxFiles(full, out);
    } else if (entry.isFile() && entry.name.endsWith('.tsx')) {
      out.push(full);
    }
  }
  return out;
}

function flattenEntries(obj, prefix = '') {
  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    const full = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      Object.assign(out, flattenEntries(v, full));
    } else {
      out[full] = String(v ?? '');
    }
  }
  return out;
}

function extractPlaceholders(str) {
  return Array.from(new Set(str.match(/\{\{[a-zA-Z0-9_]+\}\}/g) || [])).sort();
}

if (!fs.existsSync(LOCALES_DIR)) {
  console.error(`[audit-i18n] Locales directory not found: ${LOCALES_DIR}`);
  process.exit(1);
}

const files = fs.readdirSync(LOCALES_DIR).filter((f) => f.endsWith('.json')).sort();
if (files.length < 2) {
  console.error('[audit-i18n] At least 2 locale JSON files are required for parity verification.');
  process.exit(1);
}

const maps = new Map();
const valuesByFile = new Map();
for (const file of files) {
  const raw = JSON.parse(fs.readFileSync(path.join(LOCALES_DIR, file), 'utf-8'));
  const flat = flattenEntries(raw);
  maps.set(file, new Set(Object.keys(flat).sort()));
  valuesByFile.set(file, flat);
}

const [baseFile, baseSet] = [...maps.entries()][0];
const baseVals = valuesByFile.get(baseFile);
let failures = 0;

for (const [file, keySet] of maps.entries()) {
  const vals = valuesByFile.get(file);
  for (const k of keySet) {
    if (!vals[k] || vals[k].trim().length === 0) {
      console.error(`[EMPTY] ${file} has empty value for key: ${k}`);
      failures++;
    }
  }
  if (file === baseFile) continue;
  for (const k of baseSet) {
    if (!keySet.has(k)) {
      console.error(`[MISSING] ${file} is missing key: ${k}`);
      failures++;
    } else {
      const expPh = extractPlaceholders(baseVals[k]);
      const actPh = extractPlaceholders(vals[k]);
      if (expPh.join('|') !== actPh.join('|')) {
        console.error(`[PLACEHOLDER] ${file} key ${k} expected [${expPh.join(', ')}], got [${actPh.join(', ')}]`);
        failures++;
      }
    }
  }
  for (const k of keySet) {
    if (!baseSet.has(k)) {
      console.error(`[EXTRA] ${file} has extra key not in ${baseFile}: ${k}`);
      failures++;
    }
  }
}

// Verify 100% key parity across Project Fluent (.ftl) locale files
let ftlCount = 0;
let ftlBaseSize = 0;
if (fs.existsSync(FTL_LOCALES_DIR)) {
  const ftlFiles = fs.readdirSync(FTL_LOCALES_DIR).filter((f) => f.endsWith('.ftl')).sort();
  ftlCount = ftlFiles.length;
  const ftlMaps = new Map();
  for (const f of ftlFiles) {
    const raw = fs.readFileSync(path.join(FTL_LOCALES_DIR, f), 'utf-8');
    const keys = new Set();
    for (const line of raw.split(/\r?\n/)) {
      const m = line.match(/^([a-zA-Z0-9_-]+)\s*=(.*)$/);
      if (m) {
        keys.add(m[1]);
      }
    }
    ftlMaps.set(f, keys);
  }
  if (ftlFiles.length >= 2) {
    const [baseFtl, baseFtlSet] = [...ftlMaps.entries()][0];
    ftlBaseSize = baseFtlSet.size;
    for (const [f, set] of ftlMaps.entries()) {
      if (f === baseFtl) continue;
      for (const k of baseFtlSet) {
        if (!set.has(k)) {
          console.error(`[FTL_MISSING] ${f} is missing message id: ${k}`);
          failures++;
        }
      }
      for (const k of set) {
        if (!baseFtlSet.has(k)) {
          console.error(`[FTL_EXTRA] ${f} has extra message id not in ${baseFtl}: ${k}`);
          failures++;
        }
      }
    }
  }
}

// TypeScript AST scan on zero-leak strict components for untranslated JSX / attribute strings
const STRICT_ATTRS = new Set(['title', 'placeholder', 'aria-label']);
const ALLOWED_RAW_SYMBOLS = /^[\s—–\-•·:/|,().%0-9#+€₺×→≈★●○■−↔…‹›[\]]+$/;

function collectTsxViolations(absPath) {
  const src = fs.readFileSync(absPath, 'utf-8');
  const sf = ts.createSourceFile(absPath, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const rel = path.relative(process.cwd(), absPath);
  const hits = [];

  const visit = (node) => {
    if (ts.isJsxText(node)) {
      const trimmed = node.text.replace(/\s+/g, ' ').trim();
      if (trimmed.length > 0 && !ALLOWED_RAW_SYMBOLS.test(trimmed)) {
        const pos = sf.getLineAndCharacterOfPosition(node.getStart(sf));
        hits.push(`[HARDCODED_JSX] ${rel}:${pos.line + 1} untranslated text: "${trimmed}"`);
      }
    } else if (ts.isJsxAttribute(node)) {
      const attrName = node.name.getText(sf);
      if (STRICT_ATTRS.has(attrName) && node.initializer && ts.isStringLiteral(node.initializer)) {
        const val = node.initializer.text.trim();
        if (val.length > 0 && !ALLOWED_RAW_SYMBOLS.test(val)) {
          const pos = sf.getLineAndCharacterOfPosition(node.getStart(sf));
          hits.push(`[HARDCODED_ATTR] ${rel}:${pos.line + 1} untranslated ${attrName}="${val}"`);
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return hits;
}

const strictCheckedSet = new Set();
for (const dir of STRICT_AST_DIRS) {
  for (const filePath of walkTsxFiles(dir)) {
    strictCheckedSet.add(path.resolve(filePath));
  }
}
for (const filePath of STRICT_AST_FILES) {
  if (fs.existsSync(filePath)) {
    strictCheckedSet.add(path.resolve(filePath));
  }
}

for (const filePath of [...strictCheckedSet].sort()) {
  const hits = collectTsxViolations(filePath);
  for (const h of hits) {
    console.error(h);
    failures++;
  }
}

const allSrcTsx = walkTsxFiles(path.resolve(process.cwd(), 'src'));
let legacyFilesWithHits = 0;
let legacyHitsTotal = 0;
for (const filePath of allSrcTsx) {
  const abs = path.resolve(filePath);
  if (strictCheckedSet.has(abs)) continue;
  const hits = collectTsxViolations(abs);
  if (hits.length > 0) {
    legacyFilesWithHits++;
    legacyHitsTotal += hits.length;
  }
}
const astFilesChecked = strictCheckedSet.size;

if (failures > 0) {
  console.error(`[audit-i18n] FAILED with ${failures} zero-leak i18n violations.`);
  process.exit(1);
}

console.log(
  `[audit-i18n] PASSED: ${files.length} JSON locale files (${baseSet.size} keys) & ${ftlCount} FTL locale files (${ftlBaseSize} messages) verified with 100% parity; ${astFilesChecked} strict TSX AST files across src/{screens,components,views,ui} clean. (Other TSX: ${legacyHitsTotal} hits across ${legacyFilesWithHits} files)`
);
