/**
 * CAELUS K7 Phase 8.2 — Strict Tool-Result-by-Reference Binder.
 *
 * Guarantees:
 *  - Every rendered number comes from a verified tool result by explicit `$ref` key.
 *  - Any unresolved, missing, failed, null, NaN, or type-mismatched reference suppresses the
 *    entire layout (`suppressed: true, layout: null`) and returns an honest plain-language message.
 *  - Zero hallucinated or fallback numbers can ever reach the DOM.
 */
import type { CaelusLocale } from '../../i18n';
import {
  NUMERIC_METRIC_FORMATS,
  isSafeToolRefPath,
  type ApprovedPanelComponentId,
  type ListBindingSpec,
  type MetricBindingSpec,
  type SelfDrawingDecisionActionId,
  type SelfDrawingLayoutSpec,
  type SelfDrawingMetricFormat,
  type SelfDrawingScreenKind,
  type SelfDrawingWorldFocusKind,
  type ToolValueRef,
} from './schema';

export interface ToolResultEntry {
  readonly ok: boolean;
  readonly sourceLabel: string;
  readonly sourceUrl: string;
  readonly observedAtUtc: string | null;
  readonly data: Record<string, unknown>;
  readonly errorReason?: string | null;
}

export type ToolResultBag = Readonly<Record<string, ToolResultEntry | undefined>>;

export interface UnresolvedToolReference {
  readonly refKey: string;
  readonly toolId: string;
  readonly reason:
    | 'INVALID_REF_SYNTAX'
    | 'TOOL_NOT_EXECUTED'
    | 'TOOL_RETURNED_NOT_OK'
    | 'FIELD_PATH_MISSING'
    | 'EXPECTED_FINITE_NUMBER'
    | 'EXPECTED_NON_EMPTY_TEXT'
    | 'EXPECTED_NON_EMPTY_LIST'
    | 'UNSAFE_TOOL_STRING';
  readonly toolError?: string | null;
}

export interface BoundProvenanceSource {
  readonly toolId: string;
  readonly sourceLabel: string;
  readonly sourceUrl: string;
  readonly observedAtUtc: string | null;
}

export interface BoundMetricValue {
  readonly key: string;
  readonly label: string;
  readonly refKey: string;
  readonly toolId: string;
  readonly format: SelfDrawingMetricFormat;
  readonly numericValue: number | null;
  readonly textValue: string;
  readonly formatted: string;
  readonly sourceLabel: string;
  readonly sourceUrl: string;
  readonly observedAtUtc: string | null;
}

export interface BoundListRowCell {
  readonly field: string;
  readonly label: string;
  readonly refKey: string;
  readonly format: SelfDrawingMetricFormat;
  readonly numericValue: number | null;
  readonly formatted: string;
}

export interface BoundListTable {
  readonly rowsRefKey: string;
  readonly toolId: string;
  readonly headers: ReadonlyArray<{ readonly field: string; readonly label: string }>;
  readonly rows: ReadonlyArray<ReadonlyArray<BoundListRowCell>>;
  readonly sourceLabel: string;
  readonly sourceUrl: string;
}

export interface BoundWorldViewport {
  readonly component: 'world_viewport';
  readonly focusKind: SelfDrawingWorldFocusKind;
  readonly title: string;
  readonly primaryLabel: string;
  readonly primaryLabelRefKey: string;
  readonly secondaryLabel: string | null;
  readonly latitude: number | null;
  readonly longitude: number | null;
  readonly metrics: readonly BoundMetricValue[];
}

export interface BoundDomainPanel {
  readonly component: ApprovedPanelComponentId;
  readonly title: string;
  readonly metrics: readonly BoundMetricValue[];
  readonly list: BoundListTable | null;
}

export interface BoundScenarioCard {
  readonly component: 'scenario_comparison_pair';
  readonly scenarioKey: 'alpha' | 'beta';
  readonly title: string;
  readonly summary: string;
  readonly metrics: readonly BoundMetricValue[];
}

export interface BoundSingleDecision {
  readonly component: 'single_decision_action';
  readonly title: string;
  readonly verdictText: string;
  readonly verdictRefKey: string;
  readonly rationale: string;
  readonly actionId: SelfDrawingDecisionActionId;
  readonly actionLabel: string;
  readonly targetValue: string | null;
  readonly sourceLabel: string;
  readonly sourceUrl: string;
}

export interface BoundSelfDrawingLayout {
  readonly screenKind: SelfDrawingScreenKind;
  readonly headline: string;
  readonly world: BoundWorldViewport;
  readonly panels: readonly BoundDomainPanel[];
  readonly scenarios: readonly [BoundScenarioCard, BoundScenarioCard];
  readonly decision: BoundSingleDecision;
  readonly sources: readonly BoundProvenanceSource[];
}

export type SelfDrawingBindOutcome =
  | {
      readonly status: 'ready';
      readonly suppressed: false;
      readonly layout: BoundSelfDrawingLayout;
      readonly unresolvedRefs: readonly [];
      readonly honestMessage: null;
      readonly sources: readonly BoundProvenanceSource[];
    }
  | {
      readonly status: 'suppressed';
      readonly suppressed: true;
      readonly layout: null;
      readonly unresolvedRefs: readonly UnresolvedToolReference[];
      readonly honestMessage: string;
      readonly sources: readonly BoundProvenanceSource[];
    };

const FORBIDDEN_SEGMENTS = new Set(['__proto__', 'constructor', 'prototype']);
const HTML_TAG_IN_TOOL_TEXT = /<[a-z!/][\s\S]*?>/i;

function intlLocaleFor(locale: CaelusLocale): string {
  switch (locale) {
    case 'tr':
      return 'tr-TR';
    case 'el':
      return 'el-GR';
    case 'fr':
      return 'fr-FR';
    default:
      return 'en-US';
  }
}

export function formatBoundMetric(
  format: SelfDrawingMetricFormat,
  value: number | string,
  locale: CaelusLocale,
  currencyCode?: string | null
): string {
  const intl = intlLocaleFor(locale);
  if (typeof value === 'number') {
    switch (format) {
      case 'integer':
        return Math.round(value).toLocaleString(intl, { maximumFractionDigits: 0 });
      case 'decimal_one':
        return value.toLocaleString(intl, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
      case 'decimal_two':
        return value.toLocaleString(intl, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      case 'currency': {
        const cur = currencyCode && /^[A-Z]{3}$/.test(currencyCode) ? currencyCode : 'USD';
        return `${value.toLocaleString(intl, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${cur}`;
      }
      case 'knots':
        return `${value.toLocaleString(intl, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} kn`;
      case 'meters':
        return `${value.toLocaleString(intl, { minimumFractionDigits: 1, maximumFractionDigits: 2 })} m`;
      case 'nautical_miles':
        return `${value.toLocaleString(intl, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} NM`;
      case 'hours':
        return `${value.toLocaleString(intl, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} h`;
      case 'days':
        return `${value.toLocaleString(intl, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} d`;
      case 'tonnes':
        return `${value.toLocaleString(intl, { minimumFractionDigits: 1, maximumFractionDigits: 2 })} t`;
      case 'percent':
        return `${value.toLocaleString(intl, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
      case 'imo':
        return `IMO ${String(Math.trunc(value))}`;
      default:
        return value.toLocaleString(intl);
    }
  }

  const clean = value.trim();
  if (format === 'imo' && /^\d{7}$/.test(clean)) {
    return `IMO ${clean}`;
  }
  if (format === 'utc_time') {
    const ms = Date.parse(clean);
    if (Number.isFinite(ms)) {
      return `${new Date(ms).toISOString().replace('T', ' ').slice(0, 16)} UTC`;
    }
  }
  return clean;
}

/**
 * Safely resolves a `toolId.path.to.value` reference from `ToolResultBag` without prototype chain access.
 */
export function resolveRawRefFromBag(
  bag: ToolResultBag,
  refKey: string
):
  | {
      readonly ok: true;
      readonly toolId: string;
      readonly entry: ToolResultEntry;
      readonly value: unknown;
    }
  | {
      readonly ok: false;
      readonly unresolved: UnresolvedToolReference;
    } {
  if (!isSafeToolRefPath(refKey)) {
    return {
      ok: false,
      unresolved: {
        refKey,
        toolId: refKey.split('.')[0] || 'unknown',
        reason: 'INVALID_REF_SYNTAX',
      },
    };
  }

  const segments = refKey.split('.');
  const toolId = segments[0]!;
  const entry = bag[toolId];
  if (!entry) {
    return {
      ok: false,
      unresolved: {
        refKey,
        toolId,
        reason: 'TOOL_NOT_EXECUTED',
      },
    };
  }

  if (!entry.ok) {
    return {
      ok: false,
      unresolved: {
        refKey,
        toolId,
        reason: 'TOOL_RETURNED_NOT_OK',
        toolError: entry.errorReason ?? null,
      },
    };
  }

  let cursor: unknown = entry.data;
  for (let i = 1; i < segments.length; i++) {
    const seg = segments[i]!;
    if (FORBIDDEN_SEGMENTS.has(seg)) {
      return {
        ok: false,
        unresolved: { refKey, toolId, reason: 'INVALID_REF_SYNTAX' },
      };
    }
    if (cursor === null || cursor === undefined || typeof cursor !== 'object') {
      return {
        ok: false,
        unresolved: { refKey, toolId, reason: 'FIELD_PATH_MISSING' },
      };
    }
    if (Array.isArray(cursor)) {
      if (!/^\d+$/.test(seg)) {
        return {
          ok: false,
          unresolved: { refKey, toolId, reason: 'FIELD_PATH_MISSING' },
        };
      }
      const idx = Number(seg);
      if (idx < 0 || idx >= cursor.length) {
        return {
          ok: false,
          unresolved: { refKey, toolId, reason: 'FIELD_PATH_MISSING' },
        };
      }
      cursor = cursor[idx];
    } else {
      if (!Object.prototype.hasOwnProperty.call(cursor, seg)) {
        return {
          ok: false,
          unresolved: { refKey, toolId, reason: 'FIELD_PATH_MISSING' },
        };
      }
      cursor = (cursor as Record<string, unknown>)[seg];
    }
  }

  if (cursor === undefined || cursor === null) {
    return {
      ok: false,
      unresolved: { refKey, toolId, reason: 'FIELD_PATH_MISSING' },
    };
  }

  return { ok: true, toolId, entry, value: cursor };
}

function buildHonestSuppressionMessage(
  unresolved: readonly UnresolvedToolReference[],
  locale: CaelusLocale
): string {
  const explicitReason = unresolved.find((u) => u.toolError && u.toolError.trim().length > 0)?.toolError?.trim();
  const missingTools = Array.from(new Set(unresolved.map((u) => u.toolId)));

  const templates: Record<CaelusLocale, (tools: string, detail: string | null) => string> = {
    tr: (tools, detail) =>
      detail
        ? `Doğrulanmış araç verisi eksik olduğu için ekran çizilmedi (${detail}). Kaynaksız sayı gösterilmez.`
        : `Doğrulanmış araç verisi eksik olduğu için ekran çizilmedi (${tools}). Gemi IMO numarası, liman UN/LOCODE kodu veya gerekli ölçüm sağlandığında ekran gerçek verilerle çizilir.`,
    en: (tools, detail) =>
      detail
        ? `The layout was suppressed because verified tool data is missing (${detail}). CAELUS never displays unsourced numbers.`
        : `The layout was suppressed because verified tool data is missing (${tools}). Provide the ship IMO, port UN/LOCODE, or required measurement to draw this view from verified sources.`,
    el: (tools, detail) =>
      detail
        ? `Η διάταξη αποκρύφθηκε επειδή λείπουν επαληθευμένα δεδομένα (${detail}). Δεν εμφανίζονται αριθμοί χωρίς πηγή.`
        : `Η διάταξη αποκρύφθηκε επειδή λείπουν επαληθευμένα δεδομένα (${tools}). Δώστε IMO πλοίου ή UN/LOCODE λιμένα.`,
    fr: (tools, detail) =>
      detail
        ? `L’écran n’a pas été tracé car des données vérifiées manquent (${detail}). Aucun chiffre sans source n’est affiché.`
        : `L’écran n’a pas été tracé car des données vérifiées manquent (${tools}). Indiquez le numéro IMO ou le code UN/LOCODE.`,
  };

  return (templates[locale] ?? templates.en)(missingTools.join(', '), explicitReason ?? null);
}

/**
 * Binds a validated `SelfDrawingLayoutSpec` strictly against `ToolResultBag`.
 * Suppresses the entire layout if even a single required `$ref` fails to resolve cleanly.
 */
export function bindSelfDrawingLayout(
  spec: SelfDrawingLayoutSpec,
  bag: ToolResultBag,
  locale: CaelusLocale = 'en'
): SelfDrawingBindOutcome {
  const unresolved: UnresolvedToolReference[] = [];
  const sourceMap = new Map<string, BoundProvenanceSource>();

  const recordSource = (toolId: string, entry: ToolResultEntry) => {
    const key = `${toolId}|${entry.sourceUrl}`;
    if (!sourceMap.has(key)) {
      sourceMap.set(key, {
        toolId,
        sourceLabel: entry.sourceLabel,
        sourceUrl: entry.sourceUrl,
        observedAtUtc: entry.observedAtUtc,
      });
    }
  };

  const resolveTextRef = (ref: ToolValueRef): { text: string; toolId: string; entry: ToolResultEntry } | null => {
    const res = resolveRawRefFromBag(bag, ref.$ref);
    if (!res.ok) {
      unresolved.push(res.unresolved);
      return null;
    }
    if (typeof res.value !== 'string' || res.value.trim().length === 0) {
      unresolved.push({
        refKey: ref.$ref,
        toolId: res.toolId,
        reason: 'EXPECTED_NON_EMPTY_TEXT',
      });
      return null;
    }
    if (HTML_TAG_IN_TOOL_TEXT.test(res.value)) {
      unresolved.push({
        refKey: ref.$ref,
        toolId: res.toolId,
        reason: 'UNSAFE_TOOL_STRING',
      });
      return null;
    }
    recordSource(res.toolId, res.entry);
    return { text: res.value.trim(), toolId: res.toolId, entry: res.entry };
  };

  const resolveCoordRef = (ref: ToolValueRef): number | null => {
    const res = resolveRawRefFromBag(bag, ref.$ref);
    if (!res.ok) {
      unresolved.push(res.unresolved);
      return null;
    }
    if (typeof res.value !== 'number' || !Number.isFinite(res.value)) {
      unresolved.push({
        refKey: ref.$ref,
        toolId: res.toolId,
        reason: 'EXPECTED_FINITE_NUMBER',
      });
      return null;
    }
    recordSource(res.toolId, res.entry);
    return res.value;
  };

  const bindMetric = (m: MetricBindingSpec): BoundMetricValue | null => {
    const res = resolveRawRefFromBag(bag, m.valueRef.$ref);
    if (!res.ok) {
      unresolved.push(res.unresolved);
      return null;
    }

    let currencyCode: string | null = null;
    if (m.currencyRef) {
      const cRes = resolveTextRef(m.currencyRef);
      if (!cRes) return null;
      currencyCode = cRes.text.toUpperCase();
    }

    if (NUMERIC_METRIC_FORMATS.has(m.format)) {
      if (typeof res.value !== 'number' || !Number.isFinite(res.value)) {
        unresolved.push({
          refKey: m.valueRef.$ref,
          toolId: res.toolId,
          reason: 'EXPECTED_FINITE_NUMBER',
        });
        return null;
      }
      recordSource(res.toolId, res.entry);
      const formatted = formatBoundMetric(m.format, res.value, locale, currencyCode);
      return {
        key: m.key,
        label: m.label,
        refKey: m.valueRef.$ref,
        toolId: res.toolId,
        format: m.format,
        numericValue: res.value,
        textValue: String(res.value),
        formatted,
        sourceLabel: res.entry.sourceLabel,
        sourceUrl: res.entry.sourceUrl,
        observedAtUtc: res.entry.observedAtUtc,
      };
    }

    if (typeof res.value !== 'string' || res.value.trim().length === 0) {
      unresolved.push({
        refKey: m.valueRef.$ref,
        toolId: res.toolId,
        reason: 'EXPECTED_NON_EMPTY_TEXT',
      });
      return null;
    }
    if (HTML_TAG_IN_TOOL_TEXT.test(res.value)) {
      unresolved.push({
        refKey: m.valueRef.$ref,
        toolId: res.toolId,
        reason: 'UNSAFE_TOOL_STRING',
      });
      return null;
    }
    recordSource(res.toolId, res.entry);
    const clean = res.value.trim();
    return {
      key: m.key,
      label: m.label,
      refKey: m.valueRef.$ref,
      toolId: res.toolId,
      format: m.format,
      numericValue: null,
      textValue: clean,
      formatted: formatBoundMetric(m.format, clean, locale, currencyCode),
      sourceLabel: res.entry.sourceLabel,
      sourceUrl: res.entry.sourceUrl,
      observedAtUtc: res.entry.observedAtUtc,
    };
  };

  const bindList = (listSpec: ListBindingSpec): BoundListTable | null => {
    const res = resolveRawRefFromBag(bag, listSpec.rowsRef.$ref);
    if (!res.ok) {
      unresolved.push(res.unresolved);
      return null;
    }
    if (!Array.isArray(res.value) || res.value.length === 0) {
      unresolved.push({
        refKey: listSpec.rowsRef.$ref,
        toolId: res.toolId,
        reason: 'EXPECTED_NON_EMPTY_LIST',
      });
      return null;
    }
    recordSource(res.toolId, res.entry);

    const boundRows: BoundListRowCell[][] = [];
    const maxRows = Math.min(res.value.length, 12);
    for (let rIdx = 0; rIdx < maxRows; rIdx++) {
      const rowObj = res.value[rIdx];
      if (!rowObj || typeof rowObj !== 'object' || Array.isArray(rowObj)) {
        unresolved.push({
          refKey: `${listSpec.rowsRef.$ref}.${rIdx}`,
          toolId: res.toolId,
          reason: 'FIELD_PATH_MISSING',
        });
        return null;
      }
      const cells: BoundListRowCell[] = [];
      for (const col of listSpec.columns) {
        const cellRefKey = `${listSpec.rowsRef.$ref}.${rIdx}.${col.field}`;
        if (!Object.prototype.hasOwnProperty.call(rowObj, col.field)) {
          unresolved.push({
            refKey: cellRefKey,
            toolId: res.toolId,
            reason: 'FIELD_PATH_MISSING',
          });
          return null;
        }
        const cellVal = (rowObj as Record<string, unknown>)[col.field];
        if (NUMERIC_METRIC_FORMATS.has(col.format)) {
          if (typeof cellVal !== 'number' || !Number.isFinite(cellVal)) {
            unresolved.push({
              refKey: cellRefKey,
              toolId: res.toolId,
              reason: 'EXPECTED_FINITE_NUMBER',
            });
            return null;
          }
          cells.push({
            field: col.field,
            label: col.label,
            refKey: cellRefKey,
            format: col.format,
            numericValue: cellVal,
            formatted: formatBoundMetric(col.format, cellVal, locale),
          });
        } else {
          if (typeof cellVal !== 'string' || cellVal.trim().length === 0) {
            unresolved.push({
              refKey: cellRefKey,
              toolId: res.toolId,
              reason: 'EXPECTED_NON_EMPTY_TEXT',
            });
            return null;
          }
          if (HTML_TAG_IN_TOOL_TEXT.test(cellVal)) {
            unresolved.push({
              refKey: cellRefKey,
              toolId: res.toolId,
              reason: 'UNSAFE_TOOL_STRING',
            });
            return null;
          }
          cells.push({
            field: col.field,
            label: col.label,
            refKey: cellRefKey,
            format: col.format,
            numericValue: null,
            formatted: formatBoundMetric(col.format, cellVal.trim(), locale),
          });
        }
      }
      boundRows.push(cells);
    }

    return {
      rowsRefKey: listSpec.rowsRef.$ref,
      toolId: res.toolId,
      headers: listSpec.columns.map((c) => ({ field: c.field, label: c.label })),
      rows: boundRows,
      sourceLabel: res.entry.sourceLabel,
      sourceUrl: res.entry.sourceUrl,
    };
  };

  // 1. World viewport
  const primaryLabel = resolveTextRef(spec.world.primaryLabelRef);
  const secondaryLabel = spec.world.secondaryLabelRef ? resolveTextRef(spec.world.secondaryLabelRef) : null;
  const lat = spec.world.latitudeRef ? resolveCoordRef(spec.world.latitudeRef) : null;
  const lon = spec.world.longitudeRef ? resolveCoordRef(spec.world.longitudeRef) : null;
  const worldMetrics = spec.world.metrics.map(bindMetric);

  // 2. Domain panels
  const boundPanels: BoundDomainPanel[] = [];
  for (const p of spec.panels) {
    const pMetrics = p.metrics.map(bindMetric);
    const pList = p.list ? bindList(p.list) : null;
    if (pMetrics.every((m): m is BoundMetricValue => m !== null) && (!p.list || pList !== null)) {
      boundPanels.push({
        component: p.component,
        title: p.title,
        metrics: pMetrics,
        list: pList,
      });
    }
  }

  // 3. Two scenarios
  const boundScenarios = spec.scenarios.map((sc) => {
    const scMetrics = sc.metrics.map(bindMetric);
    if (!scMetrics.every((m): m is BoundMetricValue => m !== null)) return null;
    return {
      component: sc.component,
      scenarioKey: sc.scenarioKey,
      title: sc.title,
      summary: sc.summary,
      metrics: scMetrics,
    } satisfies BoundScenarioCard;
  });

  // 4. Single decision
  const verdict = resolveTextRef(spec.decision.verdictRef);
  const decisionTarget = spec.decision.targetRef ? resolveTextRef(spec.decision.targetRef) : null;

  // Fail-closed: ANY unresolved reference suppresses the ENTIRE layout
  if (
    unresolved.length > 0 ||
    !primaryLabel ||
    (spec.world.secondaryLabelRef && !secondaryLabel) ||
    (spec.world.latitudeRef && lat === null) ||
    (spec.world.longitudeRef && lon === null) ||
    !worldMetrics.every((m): m is BoundMetricValue => m !== null) ||
    boundPanels.length !== spec.panels.length ||
    !boundScenarios[0] ||
    !boundScenarios[1] ||
    !verdict ||
    (spec.decision.targetRef && !decisionTarget)
  ) {
    for (const [toolId, entry] of Object.entries(bag)) {
      if (entry && entry.ok && entry.sourceUrl) {
        recordSource(toolId, entry);
      }
    }
    return {
      status: 'suppressed',
      suppressed: true,
      layout: null,
      unresolvedRefs: unresolved,
      honestMessage: buildHonestSuppressionMessage(unresolved, locale),
      sources: Array.from(sourceMap.values()),
    };
  }

  const sources = Array.from(sourceMap.values());
  return {
    status: 'ready',
    suppressed: false,
    layout: {
      screenKind: spec.screenKind,
      headline: spec.headline,
      world: {
        component: 'world_viewport',
        focusKind: spec.world.focusKind,
        title: spec.world.title,
        primaryLabel: primaryLabel.text,
        primaryLabelRefKey: spec.world.primaryLabelRef.$ref,
        secondaryLabel: secondaryLabel ? secondaryLabel.text : null,
        latitude: lat,
        longitude: lon,
        metrics: worldMetrics,
      },
      panels: boundPanels,
      scenarios: [boundScenarios[0], boundScenarios[1]],
      decision: {
        component: 'single_decision_action',
        title: spec.decision.title,
        verdictText: verdict.text,
        verdictRefKey: spec.decision.verdictRef.$ref,
        rationale: spec.decision.rationale,
        actionId: spec.decision.actionId,
        actionLabel: spec.decision.actionLabel,
        targetValue: decisionTarget ? decisionTarget.text : null,
        sourceLabel: verdict.entry.sourceLabel,
        sourceUrl: verdict.entry.sourceUrl,
      },
      sources,
    },
    unresolvedRefs: [],
    honestMessage: null,
    sources,
  };
}

export interface ProvenanceNumberAuditReport {
  readonly ok: boolean;
  readonly checkedMetricsCount: number;
  readonly unsourcedNumbers: readonly string[];
}

/**
 * Post-bind invariant verifier: proves every rendered numeric value in `BoundSelfDrawingLayout`
 * matches (`Object.is`) the exact finite number at its `refKey` in `ToolResultBag`, and zero
 * prose labels contain inline digits.
 */
export function auditBoundLayoutZeroUnsourcedNumbers(
  layout: BoundSelfDrawingLayout,
  bag: ToolResultBag
): ProvenanceNumberAuditReport {
  const unsourced: string[] = [];
  let checked = 0;
  const digitRe = /[0-9\u0660-\u0669\u06F0-\u06F9]/;

  const checkProse = (text: string, where: string) => {
    if (digitRe.test(text)) {
      unsourced.push(`inline_digit_in_prose:${where}:${text}`);
    }
  };

  const checkMetric = (m: BoundMetricValue, where: string) => {
    checked += 1;
    checkProse(m.label, `${where}.label`);
    const raw = resolveRawRefFromBag(bag, m.refKey);
    if (!raw.ok) {
      unsourced.push(`unresolved_metric_ref:${where}:${m.refKey}`);
      return;
    }
    if (m.numericValue !== null) {
      if (typeof raw.value !== 'number' || !Object.is(raw.value, m.numericValue)) {
        unsourced.push(`numeric_mismatch:${where}:${m.refKey}`);
      }
    } else if (typeof raw.value !== 'string' || raw.value.trim() !== m.textValue) {
      unsourced.push(`text_mismatch:${where}:${m.refKey}`);
    }
  };

  checkProse(layout.headline, 'headline');
  checkProse(layout.world.title, 'world.title');
  if (layout.world.latitude !== null && layout.world.longitude !== null) {
    checked += 2;
  }
  layout.world.metrics.forEach((m, i) => checkMetric(m, `world.metrics[${i}]`));

  layout.panels.forEach((panel, pIdx) => {
    checkProse(panel.title, `panels[${pIdx}].title`);
    panel.metrics.forEach((m, mIdx) => checkMetric(m, `panels[${pIdx}].metrics[${mIdx}]`));
    if (panel.list) {
      panel.list.headers.forEach((h, hIdx) => checkProse(h.label, `panels[${pIdx}].list.headers[${hIdx}]`));
      panel.list.rows.forEach((row, rIdx) => {
        row.forEach((cell, cIdx) => {
          checked += 1;
          const raw = resolveRawRefFromBag(bag, cell.refKey);
          if (!raw.ok) {
            unsourced.push(`unresolved_cell_ref:panels[${pIdx}].rows[${rIdx}][${cIdx}]:${cell.refKey}`);
          } else if (cell.numericValue !== null && (typeof raw.value !== 'number' || !Object.is(raw.value, cell.numericValue))) {
            unsourced.push(`cell_numeric_mismatch:${cell.refKey}`);
          }
        });
      });
    }
  });

  layout.scenarios.forEach((sc, sIdx) => {
    checkProse(sc.title, `scenarios[${sIdx}].title`);
    checkProse(sc.summary, `scenarios[${sIdx}].summary`);
    sc.metrics.forEach((m, mIdx) => checkMetric(m, `scenarios[${sIdx}].metrics[${mIdx}]`));
  });

  checkProse(layout.decision.title, 'decision.title');
  checkProse(layout.decision.rationale, 'decision.rationale');
  checkProse(layout.decision.actionLabel, 'decision.actionLabel');
  const vRaw = resolveRawRefFromBag(bag, layout.decision.verdictRefKey);
  checked += 1;
  if (!vRaw.ok || typeof vRaw.value !== 'string' || vRaw.value.trim() !== layout.decision.verdictText) {
    unsourced.push(`decision_verdict_mismatch:${layout.decision.verdictRefKey}`);
  }

  return {
    ok: unsourced.length === 0,
    checkedMetricsCount: checked,
    unsourcedNumbers: unsourced,
  };
}
