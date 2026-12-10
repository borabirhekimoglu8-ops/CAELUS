/* eslint-disable no-console -- surfacing load failures in the console is the purpose of this module */
/**
 * 3D ship model load diagnostics.
 *
 * The GLB pipeline (vault caches -> backend vault -> class GLB -> synthesis -> decode)
 * deliberately falls through to the next source when a step fails, so a ship is still
 * drawn whenever possible. Those fall-throughs used to be empty `catch {}` blocks, which
 * left no trace when a ship ended up as a fallback silhouette or was not drawn at all.
 *
 * Every step now reports here instead: each issue is logged to the console with a
 * `[CAELUS 3D]` prefix, kept in a small ring buffer, and pushed to subscribers (the map
 * shows the latest outcome in a status badge). The buffer is also reachable from DevTools
 * as `window.__CAELUS_MODEL_ISSUES__()`.
 */

export type ModelLoadStage =
  | 'opfs-read'
  | 'opfs-write'
  | 'idb-read'
  | 'idb-write'
  | 'memory-vault'
  | 'backend-vault'
  | 'registry-lookup'
  | 'class-glb'
  | 'synthesis'
  | 'decode'
  | 'map-scene'
  | 'render';

export type ModelLoadSeverity = 'info' | 'warn' | 'error';

export interface ModelLoadIssue {
  id: number;
  atIso: string;
  stage: ModelLoadStage;
  severity: ModelLoadSeverity;
  /** Short, human readable reason (one line). */
  message: string;
  imo?: string;
  /** Map model subject key, when the issue comes from the map. */
  subjectKey?: string;
  /** Original error detail (name: message), when there was one. */
  detail?: string;
}

export interface ReportModelIssueInput {
  stage: ModelLoadStage;
  severity?: ModelLoadSeverity;
  message: string;
  imo?: string;
  subjectKey?: string;
  error?: unknown;
}

type Listener = (issue: ModelLoadIssue) => void;

const MAX_ISSUES = 60;
const issues: ModelLoadIssue[] = [];
const listeners = new Set<Listener>();
let nextId = 1;

/** One-line description of any thrown value. */
export function describeError(err: unknown): string {
  if (err == null) return '';
  if (err instanceof Error) {
    const name = err.name && err.name !== 'Error' ? `${err.name}: ` : '';
    return `${name}${err.message || String(err)}`.slice(0, 300);
  }
  if (typeof err === 'object') {
    const anyErr = err as { name?: unknown; message?: unknown };
    if (typeof anyErr.message === 'string') {
      const name = typeof anyErr.name === 'string' && anyErr.name ? `${anyErr.name}: ` : '';
      return `${name}${anyErr.message}`.slice(0, 300);
    }
  }
  return String(err).slice(0, 300);
}

/** True for "the entry simply is not there" errors (OPFS/IDB cache misses), which are not failures. */
export function isNotFoundError(err: unknown): boolean {
  const name = (err as { name?: unknown } | null)?.name;
  return name === 'NotFoundError' || name === 'TypeMismatchError';
}

function shouldLog(): boolean {
  // Keep unit test output readable; issues are still recorded and observable.
  const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env;
  return !(env && (env.VITEST || env.NODE_ENV === 'test'));
}

export function reportModelIssue(input: ReportModelIssueInput): ModelLoadIssue {
  const issue: ModelLoadIssue = {
    id: nextId++,
    atIso: new Date().toISOString(),
    stage: input.stage,
    severity: input.severity ?? 'warn',
    message: input.message,
    ...(input.imo ? { imo: input.imo } : {}),
    ...(input.subjectKey ? { subjectKey: input.subjectKey } : {}),
    ...(input.error !== undefined ? { detail: describeError(input.error) } : {}),
  };
  issues.push(issue);
  if (issues.length > MAX_ISSUES) issues.splice(0, issues.length - MAX_ISSUES);

  if (shouldLog()) {
    const who = issue.imo ? ` IMO ${issue.imo}` : issue.subjectKey ? ` ${issue.subjectKey}` : '';
    const line = `[CAELUS 3D] ${issue.stage}${who}: ${issue.message}`;
    const args: unknown[] = input.error !== undefined ? [line, input.error] : [line];
    if (issue.severity === 'error') console.error(...args);
    else if (issue.severity === 'warn') console.warn(...args);
    else console.info(...args);
  }

  for (const fn of Array.from(listeners)) {
    try {
      fn(issue);
    } catch (listenerErr) {
      if (shouldLog()) console.error('[CAELUS 3D] diagnostics listener failed', listenerErr);
    }
  }
  return issue;
}

export function getModelIssues(filter?: { imo?: string; subjectKey?: string; sinceId?: number }): ModelLoadIssue[] {
  return issues.filter(
    (i) =>
      (!filter?.imo || i.imo === filter.imo) &&
      (!filter?.subjectKey || i.subjectKey === filter.subjectKey) &&
      (!filter?.sinceId || i.id > filter.sinceId)
  );
}

/** Id of the most recent issue (0 when none); use as `sinceId` to scope a later query to one load. */
export function latestModelIssueId(): number {
  return nextId - 1;
}

export function subscribeModelIssues(fn: Listener): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function clearModelIssues(): void {
  issues.length = 0;
}

if (typeof window !== 'undefined') {
  (window as unknown as { __CAELUS_MODEL_ISSUES__?: () => ModelLoadIssue[] }).__CAELUS_MODEL_ISSUES__ = () =>
    getModelIssues();
}
