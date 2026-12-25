/**
 * CAELUS K7 Phase 8.4 — Pin, Rename, and Remove Saved Self-Drawing Views.
 *
 * Persists user-saved views (`world + 2 scenarios + 1 decision`) cleanly in browser storage.
 * Every stored spec is re-validated through `parseSelfDrawingLayoutSpec` on both write and read
 * so tampered or corrupted storage entries can never inject raw numbers or unapproved components.
 */
import { z } from 'zod';
import { sha256HexSync } from '../../core/provenance';
import type { ToolResultBag, ToolResultEntry } from './binder';
import {
  parseSelfDrawingLayoutSpec,
  validateSafeProseText,
  type SelfDrawingLayoutSpec,
} from './schema';

export const PINNED_VIEWS_STORAGE_KEY = 'caelus.self_drawing.pinned_views.v1' as const;
export const MAX_PINNED_SELF_DRAWING_VIEWS = 24;

export interface PinnedSelfDrawingView {
  readonly id: string;
  readonly title: string;
  readonly question: string;
  readonly shapeKey: string;
  readonly pinnedAtUtc: string;
  readonly updatedAtUtc: string;
  readonly spec: SelfDrawingLayoutSpec;
  /** Timestamped verified tool result snapshot (with sourceUrl & observedAtUtc) for offline re-binding. */
  readonly lastVerifiedToolBag: ToolResultBag | null;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

function defaultStorage(): StorageLike | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // storage disabled
  }
  return null;
}

const StoredToolEntrySchema = z
  .object({
    ok: z.boolean(),
    sourceLabel: z.string().min(1).max(200),
    sourceUrl: z.string().min(1).max(500),
    observedAtUtc: z.string().max(64).nullable(),
    data: z.record(z.string(), z.unknown()),
    errorReason: z.string().max(240).nullable().optional(),
  })
  .strict();

function sanitizeViewTitle(rawTitle: string): string {
  const cleaned = rawTitle.replace(/[<>&`]/g, '').replace(/\s+/g, ' ').trim().slice(0, 80);
  if (!cleaned) {
    throw new Error('PINNED_VIEW_TITLE_EMPTY');
  }
  // Allow user titles like "Rotterdam Giriş Kontrolü" or "Port View A" while blocking HTML/code/banned phrases
  const check = validateSafeProseText(cleaned, { allowDigits: true });
  if (check) {
    throw new Error(`PINNED_VIEW_TITLE_INVALID:${check}`);
  }
  return cleaned;
}

function sanitizeToolBagSnapshot(bag: ToolResultBag | null | undefined): ToolResultBag | null {
  if (!bag || typeof bag !== 'object') return null;
  const out: Record<string, ToolResultEntry> = {};
  for (const [toolId, entry] of Object.entries(bag)) {
    if (!entry || !/^[a-z][a-z0-9_]{1,40}$/.test(toolId)) continue;
    const parsed = StoredToolEntrySchema.safeParse(entry);
    if (parsed.success) {
      out[toolId] = parsed.data;
    }
  }
  return Object.keys(out).length > 0 ? out : null;
}

export function listPinnedSelfDrawingViews(
  storage: StorageLike | null = defaultStorage()
): PinnedSelfDrawingView[] {
  if (!storage) return [];
  let rawText: string | null = null;
  try {
    rawText = storage.getItem(PINNED_VIEWS_STORAGE_KEY);
  } catch {
    return [];
  }
  if (!rawText) return [];

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawText);
  } catch {
    return [];
  }
  if (!Array.isArray(parsedJson)) return [];

  const valid: PinnedSelfDrawingView[] = [];
  for (const item of parsedJson.slice(0, MAX_PINNED_SELF_DRAWING_VIEWS)) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const id = typeof rec.id === 'string' ? rec.id.trim() : '';
    const rawTitle = typeof rec.title === 'string' ? rec.title : '';
    const question = typeof rec.question === 'string' ? rec.question.trim().slice(0, 500) : '';
    const shapeKey = typeof rec.shapeKey === 'string' ? rec.shapeKey.trim().slice(0, 128) : '';
    const pinnedAtUtc = typeof rec.pinnedAtUtc === 'string' ? rec.pinnedAtUtc : '';
    const updatedAtUtc = typeof rec.updatedAtUtc === 'string' ? rec.updatedAtUtc : pinnedAtUtc;
    if (!id || !question || !shapeKey || !pinnedAtUtc) continue;

    let title: string;
    try {
      title = sanitizeViewTitle(rawTitle);
    } catch {
      continue;
    }

    const specCheck = parseSelfDrawingLayoutSpec(rec.spec);
    if (!specCheck.ok) continue;

    // Structural invariant (8.4): world + 2 scenarios + 1 decision
    if (
      specCheck.spec.world.component !== 'world_viewport' ||
      specCheck.spec.scenarios.length !== 2 ||
      specCheck.spec.decision.component !== 'single_decision_action'
    ) {
      continue;
    }

    valid.push({
      id,
      title,
      question,
      shapeKey,
      pinnedAtUtc,
      updatedAtUtc,
      spec: specCheck.spec,
      lastVerifiedToolBag: sanitizeToolBagSnapshot(rec.lastVerifiedToolBag as ToolResultBag | null),
    });
  }
  return valid;
}

function writePinnedViews(views: readonly PinnedSelfDrawingView[], storage: StorageLike | null): void {
  if (!storage) return;
  storage.setItem(PINNED_VIEWS_STORAGE_KEY, JSON.stringify(views));
}

export function pinSelfDrawingView(
  input: {
    readonly title: string;
    readonly question: string;
    readonly shapeKey: string;
    readonly spec: SelfDrawingLayoutSpec;
    readonly lastVerifiedToolBag?: ToolResultBag | null;
    readonly nowIso?: string;
  },
  storage: StorageLike | null = defaultStorage()
): PinnedSelfDrawingView {
  const title = sanitizeViewTitle(input.title);
  const question = input.question.trim().slice(0, 500);
  if (!question) throw new Error('PINNED_VIEW_QUESTION_EMPTY');

  const specCheck = parseSelfDrawingLayoutSpec(input.spec);
  if (!specCheck.ok) {
    throw new Error(`PINNED_VIEW_SPEC_INVALID:${specCheck.errorCode}`);
  }

  const nowIso = input.nowIso ?? new Date().toISOString();
  const id = `sdv_${sha256HexSync(`${input.shapeKey}|${question.toLowerCase()}`).slice(0, 16)}`;
  const existing = listPinnedSelfDrawingViews(storage);
  const prev = existing.find((v) => v.id === id);

  const nextEntry: PinnedSelfDrawingView = {
    id,
    title,
    question,
    shapeKey: input.shapeKey,
    pinnedAtUtc: prev?.pinnedAtUtc ?? nowIso,
    updatedAtUtc: nowIso,
    spec: specCheck.spec,
    lastVerifiedToolBag: sanitizeToolBagSnapshot(input.lastVerifiedToolBag ?? prev?.lastVerifiedToolBag ?? null),
  };

  const merged = [nextEntry, ...existing.filter((v) => v.id !== id)].slice(0, MAX_PINNED_SELF_DRAWING_VIEWS);
  writePinnedViews(merged, storage);
  return nextEntry;
}

export function renamePinnedSelfDrawingView(
  id: string,
  newTitle: string,
  options: { readonly storage?: StorageLike | null; readonly nowIso?: string } = {}
): PinnedSelfDrawingView | null {
  const storage = options.storage === undefined ? defaultStorage() : options.storage;
  const cleanTitle = sanitizeViewTitle(newTitle);
  const existing = listPinnedSelfDrawingViews(storage);
  const idx = existing.findIndex((v) => v.id === id);
  if (idx === -1) return null;

  const updated: PinnedSelfDrawingView = {
    ...existing[idx]!,
    title: cleanTitle,
    updatedAtUtc: options.nowIso ?? new Date().toISOString(),
  };
  const next = [...existing];
  next[idx] = updated;
  writePinnedViews(next, storage);
  return updated;
}

export function removePinnedSelfDrawingView(
  id: string,
  storage: StorageLike | null = defaultStorage()
): boolean {
  const existing = listPinnedSelfDrawingViews(storage);
  const next = existing.filter((v) => v.id !== id);
  if (next.length === existing.length) return false;
  writePinnedViews(next, storage);
  return true;
}
