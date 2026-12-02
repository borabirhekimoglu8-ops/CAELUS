/**
 * CAELUS OS — Compile-Time / CI Zero-Missing-Translation Gate (Project Fluent)
 * Fails the build if ANY Fluent (.ftl) key is missing, empty, raw-key-equal,
 * has mismatched placeholders, parse errors, or contains forbidden jargon
 * across tr-TR, en-US, el-GR, and fr-FR.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { FluentBundle, FluentResource } from "@fluent/bundle";
import { findForbiddenJargon } from "../utils/jargonGuard";

export const FLUENT_LOCALES = ["tr-TR", "en-US", "el-GR", "fr-FR"] as const;
export type GateLocale = (typeof FLUENT_LOCALES)[number];

export interface FluentGateReport {
  readonly ok: boolean;
  readonly locales: readonly GateLocale[];
  readonly totalKeys: number;
  readonly failures: readonly string[];
}

export function extractFtlKeys(content: string): Map<string, string> {
  const map = new Map<string, string>();
  const lines = content.split(/\r?\n/);
  let currentKey: string | null = null;
  let currentBuf: string[] = [];

  const flush = () => {
    if (currentKey !== null) {
      map.set(currentKey, currentBuf.join("\n").trim());
      currentKey = null;
      currentBuf = [];
    }
  };

  for (const line of lines) {
    const match = line.match(/^([a-zA-Z0-9_-]+)\s*=\s*(.*)$/);
    if (match) {
      flush();
      currentKey = match[1].trim();
      currentBuf = [match[2].trim()];
    } else if (currentKey !== null && (/^\s+/.test(line) || line.trim() === "}")) {
      currentBuf.push(line);
    } else if (line.trim() === "" || line.trim().startsWith("#")) {
      flush();
    }
  }
  flush();
  return map;
}

function extractFluentVars(rawVal: string): string[] {
  const vars = rawVal.match(/\$[a-zA-Z0-9_]+/g) ?? [];
  return Array.from(new Set(vars)).sort();
}

export function runFluentCompletenessGate(
  i18nDir = path.resolve(process.cwd(), "src/i18n/locales")
): FluentGateReport {
  const bundles = new Map<string, Map<string, string>>();
  const allKeys = new Set<string>();
  const failures: string[] = [];

  for (const locale of FLUENT_LOCALES) {
    const filePath = path.join(i18nDir, `${locale}.ftl`);
    if (!fs.existsSync(filePath)) {
      failures.push(`[i18n-GATE FAIL] Missing locale file: ${filePath}`);
      continue;
    }
    const content = fs.readFileSync(filePath, "utf8");
    const resource = new FluentResource(content);
    const fluentBundle = new FluentBundle(locale, { useIsolating: false });
    const parseErrors = fluentBundle.addResource(resource, { allowOverrides: false });
    for (const err of parseErrors) {
      failures.push(`[i18n-GATE FAIL] ${locale} Fluent parse error: ${err.message}`);
    }

    const keys = extractFtlKeys(content);
    bundles.set(locale, keys);
    for (const k of keys.keys()) allKeys.add(k);
  }

  const refMap = bundles.get("en-US") ?? bundles.get("tr-TR");

  for (const locale of FLUENT_LOCALES) {
    const keys = bundles.get(locale);
    if (!keys) continue;
    for (const key of allKeys) {
      const val = keys.get(key);
      if (val === undefined) {
        failures.push(`[i18n-GATE FAIL] ${locale} is MISSING key: "${key}"`);
      } else if (val.length === 0 || val === key) {
        failures.push(`[i18n-GATE FAIL] ${locale} has EMPTY or RAW key: "${key}"`);
      } else {
        const jargon = findForbiddenJargon(val);
        if (jargon.length > 0) {
          failures.push(`[i18n-GATE FAIL] ${locale} key "${key}" contains forbidden jargon: ${jargon.join(", ")}`);
        }
        if (refMap && refMap.has(key)) {
          const expVars = extractFluentVars(refMap.get(key)!);
          const actVars = extractFluentVars(val);
          if (expVars.join("|") !== actVars.join("|")) {
            failures.push(
              `[i18n-GATE FAIL] ${locale} key "${key}" variable mismatch: expected [${expVars.join(", ")}], got [${actVars.join(", ")}]`
            );
          }
        }
      }
    }
  }

  return {
    ok: failures.length === 0,
    locales: FLUENT_LOCALES,
    totalKeys: allKeys.size,
    failures,
  };
}

const invokedPath = process.argv[1] ? path.resolve(process.argv[1]) : "";
const currentFilePath = path.resolve(fileURLToPath(import.meta.url));

if (invokedPath === currentFilePath) {
  const report = runFluentCompletenessGate();
  if (!report.ok) {
    for (const msg of report.failures) {
      console.error(msg);
    }
    console.error(`\n[i18n-GATE] FAILED with ${report.failures.length} translation violation(s).`);
    process.exit(1);
  }
  console.log(
    `[i18n-GATE] PASS — 100.0% parity verified across ${report.locales.join(", ")} (${report.totalKeys} keys).`
  );
}
