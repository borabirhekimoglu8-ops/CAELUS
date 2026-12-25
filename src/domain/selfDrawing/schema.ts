/**
 * CAELUS K7 Phase 8.1 — Closed Self-Drawing Layout Schema ("The screen that draws itself").
 *
 * Security & Zero-Hallucination Guarantees:
 *  1. Closed component registry referencing ONLY approved existing CAELUS domain components.
 *  2. Every object is `.strict()`: unknown keys, arbitrary HTML/CSS/JS/code, or event handlers are rejected.
 *  3. Zero raw numeric primitives anywhere in a layout specification (`RAW_NUMBER_FORBIDDEN`).
 *  4. Zero inline digits in prose/title/label strings (`INLINE_NUMBER_IN_TEXT_FORBIDDEN`) — every
 *     number or identifier rendered on screen MUST come from a verified tool result via `{ $ref }`.
 */
import { z } from 'zod';
import { findForbiddenJargon } from '../../utils/jargonGuard';

export const SELF_DRAWING_SCHEMA_VERSION = 'caelus.self_drawing.v_one' as const;

export const APPROVED_PANEL_COMPONENTS = [
  'port_entry_checklist',
  'marine_weather_window',
  'voyage_eta_speed',
  'port_cost_da_benchmark',
  'fuel_emissions_cii',
  'port_agents_directory',
  'strait_chokepoint_watch',
  'vessel_particulars_card',
] as const;

export const APPROVED_SELF_DRAWING_COMPONENTS = [
  'world_viewport',
  ...APPROVED_PANEL_COMPONENTS,
  'scenario_comparison_pair',
  'single_decision_action',
] as const;

export type ApprovedPanelComponentId = (typeof APPROVED_PANEL_COMPONENTS)[number];
export type ApprovedSelfDrawingComponentId = (typeof APPROVED_SELF_DRAWING_COMPONENTS)[number];

export const APPROVED_SCREEN_KINDS = [
  'port_entry_screen',
  'sea_weather_screen',
  'voyage_eta_screen',
  'port_cost_screen',
  'fuel_emissions_screen',
  'port_agents_screen',
  'strait_watch_screen',
  'vessel_brief_screen',
  'route_safety_screen',
  'corridor_compare_screen',
] as const;

export type SelfDrawingScreenKind = (typeof APPROVED_SCREEN_KINDS)[number];

export const APPROVED_METRIC_FORMATS = [
  'text',
  'integer',
  'decimal_one',
  'decimal_two',
  'currency',
  'knots',
  'meters',
  'nautical_miles',
  'hours',
  'days',
  'tonnes',
  'percent',
  'utc_time',
  'unlocode',
  'imo',
] as const;

export type SelfDrawingMetricFormat = (typeof APPROVED_METRIC_FORMATS)[number];

export const NUMERIC_METRIC_FORMATS: ReadonlySet<SelfDrawingMetricFormat> = new Set([
  'integer',
  'decimal_one',
  'decimal_two',
  'currency',
  'knots',
  'meters',
  'nautical_miles',
  'hours',
  'days',
  'tonnes',
  'percent',
]);

export const APPROVED_WORLD_FOCUS_KINDS = ['port', 'vessel', 'route', 'strait'] as const;
export type SelfDrawingWorldFocusKind = (typeof APPROVED_WORLD_FOCUS_KINDS)[number];

export const APPROVED_DECISION_ACTIONS = [
  'open_route',
  'open_port_entry',
  'open_marketplace_rfq',
  'open_fuel_emissions',
  'open_straits',
  'open_fleet_vessel',
] as const;
export type SelfDrawingDecisionActionId = (typeof APPROVED_DECISION_ACTIONS)[number];

const FORBIDDEN_PROSE_PHRASES = [
  /\bkomuta\s+alan[ıi]\b/i,
  /\begemen\s+komuta\b/i,
  /\begemen\s+platform\b/i,
  /\byeni\s+nesil\b/i,
  /\boperasyon\s+resmi\b/i,
  /\btaktik\b/i,
  /\basistan\b/i,
  /\bassistant\b/i,
  /\bdevrimsel\b/i,
  /\bsinerji\b/i,
];

const UNSAFE_MARKUP_OR_CODE_RE =
  /<[a-z!/][\s\S]*?>|&lt;|&#x?[0-9a-f]+;|javascript\s*:|vbscript\s*:|data\s*:\s*text\/|expression\s*\(|@import\b|url\s*\(|\beval\s*\(|\bFunction\s*\(|\bon[a-z]{2,}\s*=|\bstyle\s*=|```|`|\$\{|\{\{/i;

const ANY_DIGIT_RE = /[0-9\u0660-\u0669\u06F0-\u06F9]/;

const FORBIDDEN_REF_SEGMENTS = new Set(['__proto__', 'constructor', 'prototype']);
const REF_KEY_RE = /^[a-z][a-z0-9_]{1,40}\.[a-zA-Z0-9_]+(?:\.[a-zA-Z0-9_]+)*$/;

export function isSafeToolRefPath(refKey: string): boolean {
  if (!REF_KEY_RE.test(refKey) || refKey.length > 140) return false;
  const parts = refKey.split('.');
  if (parts.length < 2 || parts.length > 8) return false;
  return !parts.some((seg) => FORBIDDEN_REF_SEGMENTS.has(seg));
}

export function validateSafeProseText(
  value: string,
  options: { allowDigits?: boolean } = {}
): string | null {
  const trimmed = value.trim();
  if (!trimmed) return 'EMPTY_PROSE_LABEL';
  if (UNSAFE_MARKUP_OR_CODE_RE.test(value)) return 'ARBITRARY_HTML_CSS_OR_CODE_FORBIDDEN';
  if (!options.allowDigits && ANY_DIGIT_RE.test(value)) return 'INLINE_NUMBER_IN_TEXT_FORBIDDEN';
  const jargon = findForbiddenJargon(value);
  if (jargon.length > 0) return `FORBIDDEN_JARGON:${jargon[0]}`;
  for (const pat of FORBIDDEN_PROSE_PHRASES) {
    if (pat.test(value)) return 'FORBIDDEN_PHRASE';
  }
  return null;
}

export const SafeProseLabelSchema = z
  .string()
  .min(1)
  .max(120)
  .superRefine((val, ctx) => {
    const err = validateSafeProseText(val, { allowDigits: false });
    if (err) {
      ctx.addIssue({
        code: 'custom',
        message: err,
      });
    }
  });

export const ToolValueRefSchema = z
  .object({
    $ref: z
      .string()
      .min(3)
      .max(140)
      .refine(isSafeToolRefPath, { message: 'INVALID_TOOL_REFERENCE_KEY' }),
  })
  .strict();

export type ToolValueRef = z.infer<typeof ToolValueRefSchema>;

export const MetricBindingSchema = z
  .object({
    key: z
      .string()
      .regex(/^[a-z][a-z_]{1,48}$/, { message: 'METRIC_KEY_MUST_BE_LOWER_ALPHA' }),
    label: SafeProseLabelSchema,
    valueRef: ToolValueRefSchema,
    format: z.enum(APPROVED_METRIC_FORMATS),
    currencyRef: ToolValueRefSchema.optional(),
  })
  .strict();

export type MetricBindingSpec = z.infer<typeof MetricBindingSchema>;

export const ListRowColumnBindingSchema = z
  .object({
    field: z
      .string()
      .regex(/^[a-zA-Z][a-zA-Z_]{0,39}$/, { message: 'COLUMN_FIELD_MUST_BE_IDENTIFIER' })
      .refine((s) => !FORBIDDEN_REF_SEGMENTS.has(s), { message: 'UNSAFE_COLUMN_FIELD' }),
    label: SafeProseLabelSchema,
    format: z.enum(APPROVED_METRIC_FORMATS),
  })
  .strict();

export const ListBindingSchema = z
  .object({
    rowsRef: ToolValueRefSchema,
    columns: z.array(ListRowColumnBindingSchema).min(1).max(5),
  })
  .strict();

export type ListBindingSpec = z.infer<typeof ListBindingSchema>;

export const WorldViewportSpecSchema = z
  .object({
    component: z.literal('world_viewport'),
    focusKind: z.enum(APPROVED_WORLD_FOCUS_KINDS),
    title: SafeProseLabelSchema,
    primaryLabelRef: ToolValueRefSchema,
    secondaryLabelRef: ToolValueRefSchema.optional(),
    latitudeRef: ToolValueRefSchema.optional(),
    longitudeRef: ToolValueRefSchema.optional(),
    metrics: z.array(MetricBindingSchema).min(1).max(6),
  })
  .strict();

export type WorldViewportSpec = z.infer<typeof WorldViewportSpecSchema>;

export const DomainPanelSpecSchema = z
  .object({
    component: z.enum(APPROVED_PANEL_COMPONENTS),
    title: SafeProseLabelSchema,
    metrics: z.array(MetricBindingSchema).min(1).max(8),
    list: ListBindingSchema.optional(),
  })
  .strict();

export type DomainPanelSpec = z.infer<typeof DomainPanelSpecSchema>;

export const ScenarioCardSpecSchema = z
  .object({
    component: z.literal('scenario_comparison_pair'),
    scenarioKey: z.enum(['alpha', 'beta']),
    title: SafeProseLabelSchema,
    summary: SafeProseLabelSchema,
    metrics: z.array(MetricBindingSchema).min(1).max(5),
  })
  .strict();

export type ScenarioCardSpec = z.infer<typeof ScenarioCardSpecSchema>;

export const SingleDecisionSpecSchema = z
  .object({
    component: z.literal('single_decision_action'),
    title: SafeProseLabelSchema,
    verdictRef: ToolValueRefSchema,
    rationale: SafeProseLabelSchema,
    actionId: z.enum(APPROVED_DECISION_ACTIONS),
    actionLabel: SafeProseLabelSchema,
    targetRef: ToolValueRefSchema.optional(),
  })
  .strict();

export type SingleDecisionSpec = z.infer<typeof SingleDecisionSpecSchema>;

export const SelfDrawingLayoutSpecSchema = z
  .object({
    schemaVersion: z.literal(SELF_DRAWING_SCHEMA_VERSION),
    screenKind: z.enum(APPROVED_SCREEN_KINDS),
    headline: SafeProseLabelSchema,
    world: WorldViewportSpecSchema,
    panels: z.array(DomainPanelSpecSchema).min(1).max(3),
    scenarios: z.tuple([ScenarioCardSpecSchema, ScenarioCardSpecSchema]),
    decision: SingleDecisionSpecSchema,
  })
  .strict()
  .superRefine((spec, ctx) => {
    if (spec.scenarios[0].scenarioKey !== 'alpha' || spec.scenarios[1].scenarioKey !== 'beta') {
      ctx.addIssue({
        code: 'custom',
        path: ['scenarios'],
        message: 'SCENARIOS_MUST_BE_ALPHA_AND_BETA',
      });
    }
  });

export type SelfDrawingLayoutSpec = z.infer<typeof SelfDrawingLayoutSpecSchema>;

export interface SelfDrawingValidationIssue {
  readonly path: string;
  readonly code: string;
  readonly message: string;
}

export type SelfDrawingParseOutcome =
  | {
      readonly ok: true;
      readonly spec: SelfDrawingLayoutSpec;
    }
  | {
      readonly ok: false;
      readonly errorCode:
        | 'RAW_NUMBER_FORBIDDEN'
        | 'ARBITRARY_HTML_CSS_OR_CODE_FORBIDDEN'
        | 'INLINE_NUMBER_IN_TEXT_FORBIDDEN'
        | 'UNKNOWN_COMPONENT_OR_SCHEMA_VIOLATION';
      readonly issues: readonly SelfDrawingValidationIssue[];
    };

/**
 * Recursively inspects any raw JSON input BEFORE Zod validation and flags every raw numeric
 * primitive (`number` or `bigint`) so no layout payload can ever carry a literal numeric field.
 */
export function findRawNumericPaths(value: unknown, currentPath = '$', visited = new WeakSet<object>()): string[] {
  if (typeof value === 'number' || typeof value === 'bigint') {
    return [currentPath];
  }
  if (!value || typeof value !== 'object') {
    return [];
  }
  if (visited.has(value)) return [];
  visited.add(value);

  const hits: string[] = [];
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      hits.push(...findRawNumericPaths(value[i], `${currentPath}[${i}]`, visited));
    }
    return hits;
  }

  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    hits.push(...findRawNumericPaths(v, `${currentPath}.${k}`, visited));
  }
  return hits;
}

/**
 * Parses and validates an untrusted layout candidate against the closed Phase 8.1 schema.
 */
export function parseSelfDrawingLayoutSpec(raw: unknown): SelfDrawingParseOutcome {
  const numericPaths = findRawNumericPaths(raw);
  if (numericPaths.length > 0) {
    return {
      ok: false,
      errorCode: 'RAW_NUMBER_FORBIDDEN',
      issues: numericPaths.map((p) => ({
        path: p,
        code: 'RAW_NUMBER_FORBIDDEN',
        message: `Raw numeric value is forbidden in self-drawing layout spec at ${p}; use { "$ref": "tool.field" }.`,
      })),
    };
  }

  const parsed = SelfDrawingLayoutSpecSchema.safeParse(raw);
  if (!parsed.success) {
    const issues: SelfDrawingValidationIssue[] = parsed.error.issues.map((iss) => ({
      path: iss.path.length > 0 ? iss.path.join('.') : '$',
      code: iss.code,
      message: iss.message,
    }));
    const hasMarkup = issues.some((i) => i.message.includes('ARBITRARY_HTML_CSS_OR_CODE_FORBIDDEN'));
    const hasInlineNumber = issues.some((i) => i.message.includes('INLINE_NUMBER_IN_TEXT_FORBIDDEN'));
    return {
      ok: false,
      errorCode: hasMarkup
        ? 'ARBITRARY_HTML_CSS_OR_CODE_FORBIDDEN'
        : hasInlineNumber
          ? 'INLINE_NUMBER_IN_TEXT_FORBIDDEN'
          : 'UNKNOWN_COMPONENT_OR_SCHEMA_VIOLATION',
      issues,
    };
  }

  return { ok: true, spec: parsed.data };
}
