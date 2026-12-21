/**
 * Storybook-only fixtures (Prompt 25.4). Not imported by the app. Each value is labelled as a
 * Storybook fixture so nobody mistakes it for real data.
 */
import type { TrustEvidenceChain } from '../domain/trust/trustModel';

export const STORY_FIXED_NOW_MS = Date.parse('2026-12-15T09:00:00Z');

export const STORY_SHIP = {
  imo: '9000001',
  name: 'STORYBOOK FIXTURE',
  flagIso2: null,
  shipType: null,
  loaMeters: 160,
  beamMeters: 24,
  draftMeters: 8,
} as const;

const base: Omit<TrustEvidenceChain, 'sourceCount' | 'officialSource'> = {
  sourceLabel: 'Storybook fixture',
  sourceUrl: null,
  method: 'Storybook fixture',
};

export const TRUST_FIXTURES: Record<'live' | 'stale' | 'estimate' | 'unknown', TrustEvidenceChain> = {
  live: { ...base, observedUtc: '2026-12-15T08:55:00Z', sourceCount: 2, officialSource: true, confidencePct: 92 },
  stale: { ...base, observedUtc: '2026-12-15T07:30:00Z', sourceCount: 1, officialSource: true },
  estimate: { ...base, observedUtc: '2026-12-15T08:55:00Z', sourceCount: 1, officialSource: false, isEstimate: true },
  unknown: { ...base, sourceCount: 0, officialSource: false, isUnknown: true },
};
