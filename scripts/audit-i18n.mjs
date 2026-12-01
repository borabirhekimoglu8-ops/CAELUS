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
const STRICT_AST_DIRS = [path.resolve(process.cwd(), 'src/components/agency')];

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

// TypeScript AST scan on zero-leak strict components for untranslated JSX / attribute strings
const STRICT_ATTRS = new Set(['title', 'placeholder', 'aria-label']);
const ALLOWED_RAW_SYMBOLS = /^[\s—–\-•·:/|,().%0-9#+]+$/;

function scanStrictTsxFile(absPath) {
  const src = fs.readFileSync(absPath, 'utf-8');
  const sf = ts.createSourceFile(absPath, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const rel = path.relative(process.cwd(), absPath);

  const visit = (node) => {
    if (ts.isJsxText(node)) {
      const trimmed = node.text.replace(/\s+/g, ' ').trim();
      if (trimmed.length > 0 && !ALLOWED_RAW_SYMBOLS.test(trimmed)) {
        const pos = sf.getLineAndCharacterOfPosition(node.getStart(sf));
        console.error(`[HARDCODED_JSX] ${rel}:${pos.line + 1} untranslated text: "${trimmed}"`);
        failures++;
      }
    } else if (ts.isJsxAttribute(node)) {
      const attrName = node.name.getText(sf);
      if (STRICT_ATTRS.has(attrName) && node.initializer && ts.isStringLiteral(node.initializer)) {
        const val = node.initializer.text.trim();
        if (val.length > 0 && !ALLOWED_RAW_SYMBOLS.test(val)) {
          const pos = sf.getLineAndCharacterOfPosition(node.getStart(sf));
          console.error(`[HARDCODED_ATTR] ${rel}:${pos.line + 1} untranslated ${attrName}="${val}"`);
          failures++;
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
}

let astFilesChecked = 0;
for (const dir of STRICT_AST_DIRS) {
  if (!fs.existsSync(dir)) continue;
  for (const entry of fs.readdirSync(dir)) {
    if (entry.endsWith('.tsx')) {
      scanStrictTsxFile(path.join(dir, entry));
      astFilesChecked++;
    }
  }
}

if (failures > 0) {
  console.error(`[audit-i18n] FAILED with ${failures} zero-leak i18n violations.`);
  process.exit(1);
}

console.log(
  `[audit-i18n] PASSED: ${files.length} locale files verified with 100% key parity (${baseSet.size} keys) & ${astFilesChecked} strict TSX AST files clean.`
);
