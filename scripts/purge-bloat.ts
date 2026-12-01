#!/usr/bin/env npx tsx
/**
 * CAELUS OS — Zero-Bloat & Zero-Fake Static Auditor / Cleaner
 * Usage:
 *   npx tsx scripts/purge-bloat.ts --dry-run
 *   npx tsx scripts/purge-bloat.ts --apply
 */

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const BANNED_PACKAGES = [
  "@electric-sql/pglite",
  "kuzu-wasm",
  "@orama/orama",
  "@orama/plugin-data-persistence",
  "faker",
  "@faker-js/faker",
  "chance",
];

const ZERO_FAKE_RULES: Array<{ id: string; regex: RegExp; reason: string }> = [
  {
    id: "DIRECT_EXTERNAL_FETCH",
    regex: /fetch\(\s*["'`]https?:\/\/(?!127\.0\.0\.1|localhost)/g,
    reason: "Browser UI must NEVER call external HTTP APIs directly; route via 127.0.0.1:8787.",
  },
  {
    id: "SYNTHETIC_RANDOM_DATA",
    regex: /Math\.random\(\)\s*\*\s*\d+/g,
    reason: "Math.random() detected in application source; synthetic data generation is forbidden.",
  },
  {
    id: "MOCK_IDENTIFIER",
    regex: /\b(mockData|dummyPorts|fakeVessels|sampleManifest|lorem\s+ipsum)\b/gi,
    reason: "Mock/placeholder identifier detected in production tree.",
  },
  {
    id: "BANNED_BLOCK_VESSEL_GEOMETRY",
    regex: /new\s+THREE\.BoxGeometry\s*\(/g,
    reason: "Primitive BoxGeometry detected; vessels must use verified .GLB digital twins.",
  },
];

const IGNORE_DIRS = new Set([
  "node_modules",
  "target",
  "dist",
  ".git",
  ".caelus_quarantine",
]);

interface Finding {
  severity: "BLOAT" | "ZERO_FAKE";
  ruleId: string;
  file: string;
  detail: string;
}

const applyMode = process.argv.includes("--apply");
const rootDir = process.cwd();
const findings: Finding[] = [];

function walk(dir: string, out: string[] = []): string[] {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (IGNORE_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(full, out);
    } else if (/\.(ts|tsx|js|jsx|mjs)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

function auditPackageJson(): void {
  const pkgPath = path.join(rootDir, "package.json");
  if (!fs.existsSync(pkgPath)) return;

  const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
  let mutated = false;

  for (const section of ["dependencies", "devDependencies", "optionalDependencies"] as const) {
    const block = pkg[section];
    if (!block) continue;
    for (const banned of BANNED_PACKAGES) {
      if (banned in block) {
        findings.push({
          severity: "BLOAT",
          ruleId: "BANNED_DUPLICATE_DB_OR_FAKE_PKG",
          file: "package.json",
          detail: `Found banned package '${banned}' in ${section}`,
        });
        if (applyMode) {
          delete block[banned];
          mutated = true;
        }
      }
    }
  }

  if (applyMode && mutated) {
    const quarantineDir = path.join(
      rootDir,
      ".caelus_quarantine",
      new Date().toISOString().replace(/[:.]/g, "-")
    );
    fs.mkdirSync(quarantineDir, { recursive: true });
    fs.copyFileSync(pkgPath, path.join(quarantineDir, "package.json.bak"));
    fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + "\n", "utf8");
  }
}

function auditSourceTree(): void {
  const srcFiles = walk(path.join(rootDir, "src"));
  let webglRendererCount = 0;

  for (const file of srcFiles) {
    const content = fs.readFileSync(file, "utf8");
    const rel = path.relative(rootDir, file);

    const rendererMatches = content.match(/new\s+THREE\.WebGLRenderer/g);
    if (rendererMatches) webglRendererCount += rendererMatches.length;

    for (const rule of ZERO_FAKE_RULES) {
      rule.regex.lastIndex = 0;
      const matches = content.match(rule.regex);
      if (matches && matches.length > 0) {
        findings.push({
          severity: "ZERO_FAKE",
          ruleId: rule.id,
          file: rel,
          detail: `${rule.reason} (${matches.length} occurrence(s))`,
        });
      }
    }
  }

  if (webglRendererCount > 1) {
    findings.push({
      severity: "BLOAT",
      ruleId: "MULTIPLE_WEBGL_RENDERERS",
      file: "src/",
      detail: `Detected ${webglRendererCount} THREE.WebGLRenderer instantiations; max allowed is 1.`,
    });
  }
}

auditPackageJson();
auditSourceTree();

const reportPayload = {
  generatedAtIso: new Date().toISOString(),
  mode: applyMode ? "APPLY" : "DRY_RUN",
  totalFindings: findings.length,
  bloatCount: findings.filter((f) => f.severity === "BLOAT").length,
  zeroFakeCount: findings.filter((f) => f.severity === "ZERO_FAKE").length,
  findings,
};

const canonical = JSON.stringify(reportPayload, null, 2);
const sha256 = crypto.createHash("sha256").update(canonical).digest("hex");
const signedReport = { ...reportPayload, reportSha256: sha256 };

const reportPath = path.join(rootDir, "purge_audit_report.json");
fs.writeFileSync(reportPath, JSON.stringify(signedReport, null, 2) + "\n", "utf8");

console.log(`[CAELUS PURGE] Mode: ${reportPayload.mode}`);
console.log(`[CAELUS PURGE] Bloat findings: ${reportPayload.bloatCount}`);
console.log(`[CAELUS PURGE] Zero-Fake violations: ${reportPayload.zeroFakeCount}`);
console.log(`[CAELUS PURGE] Report: ${reportPath} (SHA-256: ${sha256.slice(0, 16)}...)`);

if (reportPayload.zeroFakeCount > 0) {
  process.exitCode = 2;
}
