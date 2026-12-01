/**
 * CAELUS OS — Derleme Anı Sıfır-Sahtelik Kapısı (`scripts/zero-fake-gate.ts`)
 *
 * `CAELUS_SIFIR_SAHTELIK_SARTNAMESI.md` uyarınca `npm run build` öncesinde çalışır.
 * TypeScript AST (`ts.createSourceFile`) üzerinden tüm `src/` altındaki `.ts` ve `.tsx` dosyalarını tarar:
 *   1. ZERO_MOCK: Kullanıcıya sızan `Örnek kayıt`, `(Örnek)`, `(örnek)`, `Tedarikçi C`, `Lorem ipsum`, `ag-dyn-`
 *   2. ZERO_HARDCODED_FALLBACK: `AEGEAN_COMPETITORS_2026.slice(...)` veya sabit dolu acente/rakip dizileri
 *   3. ZERO_SILENT_DEFAULT: Sahipsiz `||` / `??` hayalet draft (`2.05`, `5.91`), yakıt (`850`), gemi (`IDO_EGE`, `8607933`)
 *   4. DETERMINISM: Çekirdek motorlarda `Date.now()` ve `Math.random()` yasağı
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

export interface ZeroFakeViolation {
  readonly file: string;
  readonly line: number;
  readonly column: number;
  readonly rule:
    | 'ZERO_MOCK_STRING'
    | 'ZERO_HARDCODED_FALLBACK'
    | 'ZERO_SILENT_DEFAULT'
    | 'DETERMINISM_VIOLATION';
  readonly snippet: string;
  readonly message: string;
}

export interface ZeroFakeGateReport {
  readonly scannedFiles: number;
  readonly violations: readonly ZeroFakeViolation[];
  readonly ok: boolean;
}

const FORBIDDEN_USER_TEXT_PATTERNS: ReadonlyArray<{
  regex: RegExp;
  label: string;
}> = [
  { regex: /Örnek kayıt/i, label: 'Örnek kayıt' },
  { regex: /\(Örnek\)/i, label: '(Örnek)' },
  { regex: /Tedarikçi\s+C\b/, label: 'Tedarikçi C' },
  { regex: /Lorem\s+ipsum/i, label: 'Lorem ipsum' },
  { regex: /\bag-dyn-/, label: 'ag-dyn- uydurma acente kimliği' },
  { regex: /\b5[.,]91\s*m\b/, label: '5,91 m hayalet draft metni' },
];

const DETERMINISTIC_CORE_PATHS = [
  'src/core/provenance.ts',
  'src/routing/routeSafetySnapshot.ts',
  'src/commercial/unifiedFeasibilityEngine.ts',
  'src/naval/',
];

function collectSourceFiles(dir: string, acc: string[] = []): string[] {
  if (!fs.existsSync(dir)) return acc;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectSourceFiles(full, acc);
    } else if (entry.isFile() && /\.(ts|tsx)$/.test(entry.name) && !entry.name.endsWith('.d.ts')) {
      acc.push(full);
    }
  }
  return acc;
}

/**
 * Scans a single TypeScript/TSX source string for Zero-Fake / Zero-Silent-Default violations.
 * Exported so unit tests can verify both clean files and synthetic violating snippets.
 */
export function scanTypeScriptSourceForZeroFake(
  sourceText: string,
  relFilePath: string
): ZeroFakeViolation[] {
  const normalizedRel = relFilePath.replace(/\\/g, '/');
  // jargonGuard.ts intentionally lists forbidden words to block them from UI output
  if (normalizedRel.endsWith('src/utils/jargonGuard.ts')) {
    return [];
  }

  const isDeterministicCore = DETERMINISTIC_CORE_PATHS.some((prefix) =>
    normalizedRel.startsWith(prefix)
  );
  const isNeonUiOwned =
    normalizedRel === 'src/App.tsx' ||
    normalizedRel.startsWith('src/components/') ||
    normalizedRel.startsWith('src/styles/') ||
    normalizedRel.startsWith('src/map/') ||
    normalizedRel.startsWith('src/three/') ||
    normalizedRel.startsWith('src/studio3d/');

  const sf = ts.createSourceFile(
    normalizedRel,
    sourceText,
    ts.ScriptTarget.Latest,
    true,
    normalizedRel.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS
  );

  const violations: ZeroFakeViolation[] = [];

  const pushViolation = (
    node: ts.Node,
    rule: ZeroFakeViolation['rule'],
    message: string
  ) => {
    const pos = sf.getLineAndCharacterOfPosition(node.getStart(sf));
    const rawSnippet = node.getText(sf).replace(/\s+/g, ' ').slice(0, 110);
    violations.push({
      file: normalizedRel,
      line: pos.line + 1,
      column: pos.character + 1,
      rule,
      snippet: rawSnippet,
      message,
    });
  };

  const checkTextContent = (node: ts.Node, text: string) => {
    for (const pat of FORBIDDEN_USER_TEXT_PATTERNS) {
      if (pat.regex.test(text)) {
        pushViolation(
          node,
          'ZERO_MOCK_STRING',
          `Yasaklı mock/örnek kalıbı tespit edildi: '${pat.label}'`
        );
      }
    }
  };

  const visit = (node: ts.Node) => {
    // 1. String, Template & JSX text checks
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      checkTextContent(node, node.text);
    } else if (ts.isTemplateExpression(node)) {
      checkTextContent(node, node.head.text);
      for (const span of node.templateSpans) {
        checkTextContent(span.literal, span.literal.text);
      }
    } else if (ts.isJsxText(node)) {
      checkTextContent(node, node.text);
    }

    // 2. Hardcoded array / slice fallback checks
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
      const targetText = node.expression.expression.getText(sf);
      const propName = node.expression.name.text;
      if (targetText === 'AEGEAN_COMPETITORS_2026' && propName === 'slice') {
        pushViolation(
          node,
          'ZERO_HARDCODED_FALLBACK',
          'AEGEAN_COMPETITORS_2026.slice(...) sabit rakip fallback kullanımı yasaktır.'
        );
      }

      // 4. Determinism checks in core engines
      if (isDeterministicCore) {
        if (targetText === 'Date' && propName === 'now') {
          pushViolation(
            node,
            'DETERMINISM_VIOLATION',
            'Çekirdek deterministik motorda Date.now() yasaktır; SimClock kullanılmalıdır.'
          );
        }
        if (targetText === 'Math' && propName === 'random') {
          pushViolation(
            node,
            'DETERMINISM_VIOLATION',
            'Çekirdek deterministik motorda Math.random() yasaktır.'
          );
        }
      }
    }

    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      (node.name.text === 'VERIFIED_PORT_AGENTS' || node.name.text === 'AEGEAN_COMPETITORS_2026') &&
      node.initializer &&
      ts.isArrayLiteralExpression(node.initializer) &&
      node.initializer.elements.length > 0
    ) {
      pushViolation(
        node,
        'ZERO_HARDCODED_FALLBACK',
        `${node.name.text} kaynak koda sabit dizi olarak gömülemez; LocalEntityRegistry kullanılmalıdır.`
      );
    }

    // 3. Silent default (`||` / `??`) checks for draft, fuel, vessel ID
    if (
      ts.isBinaryExpression(node) &&
      (node.operatorToken.kind === ts.SyntaxKind.BarBarToken ||
        node.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken)
    ) {
      const lhs = node.left.getText(sf);
      const rhs = node.right;

      if (ts.isNumericLiteral(rhs)) {
        const num = Number(rhs.text);
        if ((num === 2.05 || num === 5.91) && /draft/i.test(lhs)) {
          pushViolation(
            node,
            'ZERO_SILENT_DEFAULT',
            `Sahipsiz varsayılan su çekimi (${num} m) yasaktır; UNCONFIGURED_NO_VESSEL / MissingInputError dönülmelidir.`
          );
        }
        if (num === 850 && /fuel|bunker|mgo/i.test(lhs)) {
          pushViolation(
            node,
            'ZERO_SILENT_DEFAULT',
            'Sahipsiz varsayılan yakıt fiyatı (850) yasaktır.'
          );
        }
      } else if (ts.isStringLiteral(rhs)) {
        if (
          rhs.text === 'IDO_EGE' ||
          (!isNeonUiOwned &&
            (rhs.text === 'TRSEF-GRSMI' ||
              (rhs.text === '8607933' && /imo|vessel/i.test(lhs))))
        ) {
          pushViolation(
            node,
            'ZERO_SILENT_DEFAULT',
            `Sahipsiz varsayılan gemi/koridor kimliği ('${rhs.text}') yasaktır.`
          );
        }
      }
    }

    ts.forEachChild(node, visit);
  };

  visit(sf);
  return violations;
}

export function runZeroFakeGate(repoRoot = process.cwd()): ZeroFakeGateReport {
  const srcDir = path.join(repoRoot, 'src');
  const files = collectSourceFiles(srcDir);
  const allViolations: ZeroFakeViolation[] = [];

  for (const absFile of files) {
    const rel = path.relative(repoRoot, absFile).replace(/\\/g, '/');
    const content = fs.readFileSync(absFile, 'utf8');
    const fileViolations = scanTypeScriptSourceForZeroFake(content, rel);
    allViolations.push(...fileViolations);
  }

  return {
    scannedFiles: files.length,
    violations: allViolations,
    ok: allViolations.length === 0,
  };
}

// Direct CLI entrypoint (`npx tsx scripts/zero-fake-gate.ts`)
const invokedPath = process.argv[1] ? path.resolve(process.argv[1]) : '';
const currentFilePath = path.resolve(fileURLToPath(import.meta.url));

if (invokedPath === currentFilePath) {
  const report = runZeroFakeGate(process.cwd());
  if (!report.ok) {
    console.error(
      `\n[ZERO-FAKE GATE FAILED] ${report.violations.length} ihlal tespit edildi (${report.scannedFiles} dosya tarandı):`
    );
    for (const v of report.violations) {
      console.error(`  ✗ ${v.file}:${v.line}:${v.column} [${v.rule}] ${v.message}`);
      console.error(`      Kod: ${v.snippet}`);
    }
    process.exit(1);
  } else {
    console.log(
      `[ZERO-FAKE GATE PASSED] ${report.scannedFiles} kaynak dosya AST ile denetlendi — 0 ihlal.`
    );
  }
}
