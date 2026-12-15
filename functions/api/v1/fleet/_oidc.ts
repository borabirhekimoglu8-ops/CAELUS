/**
 * Keyless GitHub Actions OIDC JWT verifier (WebCrypto RS256, zero pasted secrets).
 *
 * Verifies bearer tokens issued by GitHub Actions (`permissions: id-token: write`) with
 * audience `caelus-ship3d` against GitHub's JWKS (`https://token.actions.githubusercontent.com/.well-known/jwks`).
 * Enforces issuer, audience, repository (`borabirhekimoglu8-ops/CAELUS`), allowed workflow ref
 * (`ship3d-blender.yml` or `ship3d-kaggle.yml`), expiry, and RS256 cryptographic signature.
 */

export const GITHUB_OIDC_ISSUER = 'https://token.actions.githubusercontent.com';
export const GITHUB_OIDC_JWKS_URL = 'https://token.actions.githubusercontent.com/.well-known/jwks';
export const SHIP3D_OIDC_AUDIENCE = 'caelus-ship3d';
export const SHIP3D_OIDC_REPOSITORY = 'borabirhekimoglu8-ops/CAELUS';

const JWKS_CACHE_TTL_MS = 15 * 60 * 1000;
const JWKS_REFRESH_COOLDOWN_MS = 60 * 1000;
const NBF_CLOCK_SKEW_SEC = 30;

export interface GitHubOidcClaims {
  iss: string;
  aud: string | string[];
  sub?: string;
  repository: string;
  job_workflow_ref?: string;
  workflow_ref?: string;
  ref?: string;
  sha?: string;
  exp: number;
  nbf?: number;
  iat?: number;
  [key: string]: unknown;
}

export interface OidcVerifyOptions {
  jwksUrl?: string;
  expectedIssuer?: string;
  expectedAudience?: string;
  expectedRepository?: string;
  allowedWorkflowPaths?: readonly string[];
  fetchImpl?: typeof fetch;
  nowMs?: () => number;
}

export type OidcErrorCode =
  | 'OIDC_MISSING_TOKEN'
  | 'OIDC_MALFORMED_TOKEN'
  | 'OIDC_UNSUPPORTED_ALG'
  | 'OIDC_WRONG_ISSUER'
  | 'OIDC_WRONG_AUDIENCE'
  | 'OIDC_WRONG_REPOSITORY'
  | 'OIDC_WRONG_WORKFLOW'
  | 'OIDC_TOKEN_EXPIRED'
  | 'OIDC_TOKEN_NOT_YET_VALID'
  | 'OIDC_JWKS_UNAVAILABLE'
  | 'OIDC_KEY_NOT_FOUND'
  | 'OIDC_BAD_SIGNATURE';

export type OidcVerifyResult =
  | { ok: true; claims: GitHubOidcClaims }
  | { ok: false; status: 401 | 403; code: OidcErrorCode };

interface CachedJwksEntry {
  keys: JsonWebKey[];
  fetchedAtMs: number;
}

const jwksCache = new Map<string, CachedJwksEntry>();
const lastForcedRefresh = new Map<string, number>();

export function clearOidcJwksCache(): void {
  jwksCache.clear();
  lastForcedRefresh.clear();
}

function base64UrlToBytes(input: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]+$/.test(input)) return null;
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (input.length % 4)) % 4);
  try {
    const bin = atob(padded);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

function decodeJsonSegment<T>(seg: string): T | null {
  const bytes = base64UrlToBytes(seg);
  if (!bytes) return null;
  try {
    return JSON.parse(new TextDecoder().decode(bytes)) as T;
  } catch {
    return null;
  }
}

async function loadJwksKeys(
  jwksUrl: string,
  fetchImpl: typeof fetch,
  nowMs: number,
  forceRefresh = false
): Promise<JsonWebKey[] | null> {
  const cached = jwksCache.get(jwksUrl);
  if (!forceRefresh && cached && nowMs - cached.fetchedAtMs < JWKS_CACHE_TTL_MS) {
    return cached.keys;
  }
  if (forceRefresh) {
    const last = lastForcedRefresh.get(jwksUrl) ?? 0;
    if (cached && nowMs - last < JWKS_REFRESH_COOLDOWN_MS) {
      return cached.keys;
    }
    lastForcedRefresh.set(jwksUrl, nowMs);
  }
  const resp = await fetchImpl(jwksUrl, {
    headers: { Accept: 'application/json' },
  }).catch(() => null);
  if (!resp || !resp.ok) {
    return cached?.keys ?? null;
  }
  const data = (await resp.json().catch(() => null)) as { keys?: JsonWebKey[] } | null;
  if (!data || !Array.isArray(data.keys)) {
    return cached?.keys ?? null;
  }
  jwksCache.set(jwksUrl, { keys: data.keys, fetchedAtMs: nowMs });
  return data.keys;
}

function matchesAudience(aud: unknown, expected: string): boolean {
  if (typeof aud === 'string') return aud === expected;
  if (Array.isArray(aud)) return aud.some((a) => a === expected);
  return false;
}

function matchesAllowedWorkflow(
  claims: GitHubOidcClaims,
  expectedRepo: string,
  allowedWorkflowPaths: readonly string[]
): boolean {
  const raw =
    typeof claims.job_workflow_ref === 'string' && claims.job_workflow_ref.trim()
      ? claims.job_workflow_ref.trim()
      : typeof claims.workflow_ref === 'string' && claims.workflow_ref.trim()
        ? claims.workflow_ref.trim()
        : '';
  if (!raw) return false;
  return allowedWorkflowPaths.some((wfPath) => {
    const prefix = `${expectedRepo}/${wfPath}@`;
    if (!raw.startsWith(prefix)) return false;
    const refPart = raw.slice(prefix.length);
    return refPart.startsWith('refs/heads/') || refPart.startsWith('refs/pull/') || refPart.startsWith('refs/tags/');
  });
}

export async function verifyGitHubOidcJwt(
  token: string,
  opts: OidcVerifyOptions = {}
): Promise<OidcVerifyResult> {
  const trimmed = token.trim();
  if (!trimmed) return { ok: false, status: 401, code: 'OIDC_MISSING_TOKEN' };

  const parts = trimmed.split('.');
  if (parts.length !== 3 || parts.some((p) => p.length === 0)) {
    return { ok: false, status: 401, code: 'OIDC_MALFORMED_TOKEN' };
  }

  const [headerSeg, payloadSeg, sigSeg] = parts;
  const header = decodeJsonSegment<{ alg?: string; kid?: string; typ?: string }>(headerSeg);
  const claims = decodeJsonSegment<GitHubOidcClaims>(payloadSeg);
  const sigBytes = base64UrlToBytes(sigSeg);
  if (!header || !claims || !sigBytes) {
    return { ok: false, status: 401, code: 'OIDC_MALFORMED_TOKEN' };
  }

  if (header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid.trim()) {
    return { ok: false, status: 401, code: 'OIDC_UNSUPPORTED_ALG' };
  }

  const expectedIssuer = opts.expectedIssuer ?? GITHUB_OIDC_ISSUER;
  const expectedAudience = opts.expectedAudience ?? SHIP3D_OIDC_AUDIENCE;
  const expectedRepository = opts.expectedRepository ?? SHIP3D_OIDC_REPOSITORY;
  const allowedWorkflowPaths = opts.allowedWorkflowPaths ?? [
    '.github/workflows/ship3d-blender.yml',
    '.github/workflows/ship3d-kaggle.yml',
  ];
  const nowMs = (opts.nowMs ?? (() => Date.now()))();
  const nowSec = Math.floor(nowMs / 1000);

  if (claims.iss !== expectedIssuer) {
    return { ok: false, status: 401, code: 'OIDC_WRONG_ISSUER' };
  }
  if (!matchesAudience(claims.aud, expectedAudience)) {
    return { ok: false, status: 403, code: 'OIDC_WRONG_AUDIENCE' };
  }
  if (claims.repository !== expectedRepository) {
    return { ok: false, status: 403, code: 'OIDC_WRONG_REPOSITORY' };
  }
  if (!matchesAllowedWorkflow(claims, expectedRepository, allowedWorkflowPaths)) {
    return { ok: false, status: 403, code: 'OIDC_WRONG_WORKFLOW' };
  }
  if (typeof claims.exp !== 'number' || !Number.isFinite(claims.exp) || nowSec >= claims.exp) {
    return { ok: false, status: 401, code: 'OIDC_TOKEN_EXPIRED' };
  }
  if (typeof claims.nbf === 'number' && Number.isFinite(claims.nbf) && claims.nbf > nowSec + NBF_CLOCK_SKEW_SEC) {
    return { ok: false, status: 401, code: 'OIDC_TOKEN_NOT_YET_VALID' };
  }

  const jwksUrl = opts.jwksUrl ?? GITHUB_OIDC_JWKS_URL;
  const fetchImpl = opts.fetchImpl ?? fetch;

  let keys = await loadJwksKeys(jwksUrl, fetchImpl, nowMs, false);
  if (!keys) {
    return { ok: false, status: 401, code: 'OIDC_JWKS_UNAVAILABLE' };
  }
  let jwk = keys.find((k) => (k as { kid?: string }).kid === header.kid && k.kty === 'RSA');
  if (!jwk) {
    keys = await loadJwksKeys(jwksUrl, fetchImpl, nowMs, true);
    jwk = keys?.find((k) => (k as { kid?: string }).kid === header.kid && k.kty === 'RSA');
  }
  if (!jwk) {
    return { ok: false, status: 401, code: 'OIDC_KEY_NOT_FOUND' };
  }

  try {
    const publicKey = await crypto.subtle.importKey(
      'jwk',
      jwk,
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['verify']
    );
    const signingInput = new TextEncoder().encode(`${headerSeg}.${payloadSeg}`);
    const valid = await crypto.subtle.verify(
      'RSASSA-PKCS1-v1_5',
      publicKey,
      sigBytes as BufferSource,
      signingInput
    );
    if (!valid) {
      return { ok: false, status: 401, code: 'OIDC_BAD_SIGNATURE' };
    }
    return { ok: true, claims };
  } catch {
    return { ok: false, status: 401, code: 'OIDC_BAD_SIGNATURE' };
  }
}

export async function verifyGitHubOidcRequest(
  request: Request,
  opts: OidcVerifyOptions = {}
): Promise<OidcVerifyResult> {
  const auth = request.headers.get('Authorization') || '';
  const match = /^Bearer\s+(.+)$/i.exec(auth.trim());
  if (!match) {
    return { ok: false, status: 401, code: 'OIDC_MISSING_TOKEN' };
  }
  return verifyGitHubOidcJwt(match[1], opts);
}
