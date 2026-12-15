/**
 * Pure TypeScript parser for the shared versioned rule catalog
 * (`crates/caelus_core/rules/port_entry_rules.toml`).
 *
 * Safe for Cloudflare Workers, Vite browser bundles, and Node/Vitest (zero Z3 import).
 */
import { PORT_ENTRY_RULES_TOML } from './portEntryRulesToml';

export type RuleParamValue = boolean | number | string | string[];

export interface RuleTestCase {
  name: string;
  expected: 'SAT' | 'UNSAT';
  inputs: Record<string, RuleParamValue>;
}

export interface PortEntryRuleDefinition {
  id: string;
  category: 'berth' | 'ukc' | 'weather' | 'fuel' | 'window' | 'certificate' | string;
  certKind: string | null;
  textTr: string;
  textEn: string;
  legalConvention: string;
  legalArticle: string;
  legalUrl: string;
  parameters: Record<string, RuleParamValue>;
  tests: RuleTestCase[];
}

export interface PortEntryRuleCatalog {
  schemaVersion: string;
  updatedUtc: string;
  rules: PortEntryRuleDefinition[];
}

type Section = 'root' | 'rule' | 'params' | 'test';

function stripTomlComment(line: string): string {
  let inQuotes = false;
  let escaped = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (ch === '\\' && inQuotes) {
      escaped = true;
    } else if (ch === '"') {
      inQuotes = !inQuotes;
    } else if (ch === '#' && !inQuotes) {
      return line.slice(0, i);
    }
  }
  return line;
}

function parseQuotedString(raw: string): string {
  const t = raw.trim();
  if (!t.startsWith('"') || !t.endsWith('"') || t.length < 2) {
    throw new Error(`Expected quoted TOML string, got: ${t}`);
  }
  const inner = t.slice(1, -1);
  let out = '';
  for (let i = 0; i < inner.length; i += 1) {
    const ch = inner[i];
    if (ch === '\\' && i + 1 < inner.length) {
      i += 1;
      const next = inner[i];
      if (next === '"') out += '"';
      else if (next === '\\') out += '\\';
      else if (next === 'n') out += '\n';
      else if (next === 't') out += '\t';
      else out += `\\${next}`;
    } else {
      out += ch;
    }
  }
  return out;
}

function parseStrArray(raw: string): string[] {
  const t = raw.trim();
  if (!t.startsWith('[') || !t.endsWith(']')) {
    throw new Error(`Expected TOML string array, got: ${t}`);
  }
  const inner = t.slice(1, -1).trim();
  if (!inner) return [];
  const items: string[] = [];
  let cur = '';
  let inQuotes = false;
  let escaped = false;
  for (let i = 0; i < inner.length; i += 1) {
    const ch = inner[i];
    if (escaped) {
      cur += ch;
      escaped = false;
      continue;
    }
    if (ch === '\\' && inQuotes) {
      cur += ch;
      escaped = true;
    } else if (ch === '"') {
      cur += ch;
      inQuotes = !inQuotes;
    } else if (ch === ',' && !inQuotes) {
      if (cur.trim()) items.push(parseQuotedString(cur));
      cur = '';
    } else {
      cur += ch;
    }
  }
  if (cur.trim()) items.push(parseQuotedString(cur));
  return items;
}

function parseTomlValue(raw: string): RuleParamValue {
  const t = raw.trim();
  if (t.startsWith('"')) return parseQuotedString(t);
  if (t.startsWith('[')) return parseStrArray(t);
  if (t === 'true') return true;
  if (t === 'false') return false;
  const n = Number(t);
  if (t.length > 0 && Number.isFinite(n)) return n;
  throw new Error(`Unsupported TOML value: ${t}`);
}

export function parsePortEntryRuleCatalogToml(src: string): PortEntryRuleCatalog {
  let schemaVersion = '';
  let updatedUtc = '';
  const rules: PortEntryRuleDefinition[] = [];
  let section: Section = 'root';

  const lines = src.replace(/\r\n/g, '\n').split('\n');
  for (let idx = 0; idx < lines.length; idx += 1) {
    const line = stripTomlComment(lines[idx]).trim();
    if (!line) continue;

    if (line === '[[rules]]') {
      rules.push({
        id: '',
        category: '',
        certKind: null,
        textTr: '',
        textEn: '',
        legalConvention: '',
        legalArticle: '',
        legalUrl: '',
        parameters: {},
        tests: [],
      });
      section = 'rule';
      continue;
    }
    if (line === '[rules.parameters]') {
      if (rules.length === 0) throw new Error(`Line ${idx + 1}: [rules.parameters] before [[rules]]`);
      section = 'params';
      continue;
    }
    if (line === '[[rules.tests]]') {
      const last = rules[rules.length - 1];
      if (!last) throw new Error(`Line ${idx + 1}: [[rules.tests]] before [[rules]]`);
      last.tests.push({ name: '', expected: 'SAT', inputs: {} });
      section = 'test';
      continue;
    }

    const eq = line.indexOf('=');
    if (eq === -1) throw new Error(`Line ${idx + 1}: expected key = value, got: ${line}`);
    const key = line.slice(0, eq).trim();
    const val = parseTomlValue(line.slice(eq + 1));

    if (section === 'root') {
      if (key === 'schema_version' && typeof val === 'string') schemaVersion = val;
      if (key === 'updated_utc' && typeof val === 'string') updatedUtc = val;
    } else if (section === 'rule') {
      const rule = rules[rules.length - 1];
      if (typeof val !== 'string') throw new Error(`Line ${idx + 1}: rule.${key} must be string`);
      if (key === 'id') rule.id = val;
      else if (key === 'category') rule.category = val;
      else if (key === 'cert_kind') rule.certKind = val;
      else if (key === 'text_tr') rule.textTr = val;
      else if (key === 'text_en') rule.textEn = val;
      else if (key === 'legal_convention') rule.legalConvention = val;
      else if (key === 'legal_article') rule.legalArticle = val;
      else if (key === 'legal_url') rule.legalUrl = val;
      else throw new Error(`Line ${idx + 1}: unknown rule field ${key}`);
    } else if (section === 'params') {
      const rule = rules[rules.length - 1];
      rule.parameters[key] = val;
    } else if (section === 'test') {
      const rule = rules[rules.length - 1];
      const test = rule.tests[rule.tests.length - 1];
      if (key === 'name' && typeof val === 'string') test.name = val;
      else if (key === 'expected' && (val === 'SAT' || val === 'UNSAT')) test.expected = val;
      else test.inputs[key] = val;
    }
  }

  if (!schemaVersion || rules.length === 0) {
    throw new Error('Invalid port-entry rule catalog TOML');
  }
  return { schemaVersion, updatedUtc, rules };
}

let cachedCatalog: PortEntryRuleCatalog | null = null;

export function getPortEntryRuleCatalog(): PortEntryRuleCatalog {
  if (!cachedCatalog) {
    cachedCatalog = parsePortEntryRuleCatalogToml(PORT_ENTRY_RULES_TOML);
  }
  return cachedCatalog;
}

export function findPortEntryRule(id: string): PortEntryRuleDefinition | null {
  return getPortEntryRuleCatalog().rules.find((r) => r.id === id) ?? null;
}

export function paramNumber(rule: PortEntryRuleDefinition | null, key: string, fallback: number): number {
  const v = rule?.parameters[key];
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

export function paramBool(rule: PortEntryRuleDefinition | null, key: string): boolean {
  return rule?.parameters[key] === true;
}

export function paramStrings(rule: PortEntryRuleDefinition | null, key: string): string[] {
  const v = rule?.parameters[key];
  return Array.isArray(v) ? v : [];
}

export function ruleLegalSource(rule: PortEntryRuleDefinition): string {
  return rule.legalArticle ? `${rule.legalConvention} (${rule.legalArticle})` : rule.legalConvention;
}
