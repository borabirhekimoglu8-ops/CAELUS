/**
 * Ship 3D job queue on Workers KV (binding SHIP_PHOTOS, keys under `ship3d/`).
 *
 * The browser drops a ship cutout here; a GPU runner that this app does not host (a Kaggle notebook it starts
 * itself, or any machine holding SHIP3D_WORKER_TOKEN) claims the job over HTTPS, runs TRELLIS.2 / Pixal3D and
 * posts the GLB back. Nothing has to be reachable from the internet except this app, so free GPUs that only
 * allow outbound connections work.
 *
 * KV is eventually consistent: two runners can, rarely, claim the same job. Both results are valid models of the
 * same photo, so the last one written wins and nothing is lost.
 */
import type { KvNamespaceLike } from '../../_shared';

export type Ship3dJobStatus = 'queued' | 'running' | 'done' | 'failed';

export interface Ship3dJob {
  id: string;
  status: Ship3dJobStatus;
  resolution: '512' | '1024' | '1536';
  createdAt: number;
  attempts: number;
  claimedAt?: number;
  leaseUntil?: number;
  finishedAt?: number;
  worker?: string;
  engine?: string;
  license?: string;
  seconds?: number;
  error?: string;
}

export interface Ship3dRunner {
  provider: string;
  launchedAt: number;
  lastSeen: number | null;
  ref?: string | null;
}

/** Workers KV with the two calls the queue needs beyond KvNamespaceLike. */
export interface Ship3dKv extends KvNamespaceLike {
  list(options: { prefix: string; limit?: number; cursor?: string }): Promise<{ keys: { name: string }[]; list_complete?: boolean; cursor?: string }>;
  put(key: string, value: ArrayBuffer | Uint8Array, options?: { metadata?: Record<string, unknown>; expirationTtl?: number }): Promise<void>;
}

export const QUEUE_JOB_ID = /^q-[a-f0-9]{32}$/;
const P = 'ship3d/';
const DAY = 86_400;
/** How long a runner may hold a job before it goes back to the queue. */
export const LEASE_MS = 25 * 60 * 1000;
/** A runner that has not been seen for this long is presumed gone, so a new one may be launched. */
export const RUNNER_STALE_MS = 20 * 60 * 1000;
export const MAX_ATTEMPTS = 2;

const enc = new TextEncoder();
const dec = new TextDecoder();

export function isShip3dKv(kv: KvNamespaceLike | undefined): kv is Ship3dKv {
  return !!kv && typeof (kv as Partial<Ship3dKv>).list === 'function';
}

async function getJson<T>(kv: Ship3dKv, key: string): Promise<T | null> {
  const buf = await kv.get(key, 'arrayBuffer');
  if (!buf) return null;
  try {
    return JSON.parse(dec.decode(buf)) as T;
  } catch {
    return null;
  }
}

function putJson(kv: Ship3dKv, key: string, value: unknown, ttl = 7 * DAY): Promise<void> {
  return kv.put(key, enc.encode(JSON.stringify(value)), { expirationTtl: ttl });
}

function hex(bytes: Uint8Array): string {
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function newJobId(): string {
  return `q-${hex(crypto.getRandomValues(new Uint8Array(16)))}`;
}

function queueKey(job: Pick<Ship3dJob, 'id' | 'createdAt'>): string {
  return `${P}queue/${String(job.createdAt).padStart(15, '0')}/${job.id}`;
}

export function utcDay(nowMs: number): string {
  return new Date(nowMs).toISOString().slice(0, 10);
}

export async function readJob(kv: Ship3dKv, id: string): Promise<Ship3dJob | null> {
  if (!QUEUE_JOB_ID.test(id)) return null;
  return getJson<Ship3dJob>(kv, `${P}job/${id}`);
}

export async function readCutout(kv: Ship3dKv, id: string): Promise<Uint8Array | null> {
  const buf = await kv.get(`${P}cutout/${id}`, 'arrayBuffer');
  return buf ? new Uint8Array(buf) : null;
}

export async function readGlb(kv: Ship3dKv, id: string): Promise<Uint8Array | null> {
  const buf = await kv.get(`${P}glb/${id}`, 'arrayBuffer');
  return buf ? new Uint8Array(buf) : null;
}

/** Counts today's jobs; returns false once `limit` is reached. */
export async function takeDailySlot(kv: Ship3dKv, nowMs: number, limit: number): Promise<{ ok: boolean; used: number }> {
  const key = `${P}day/${utcDay(nowMs)}`;
  const used = (await getJson<{ n: number }>(kv, key))?.n ?? 0;
  if (used >= limit) return { ok: false, used };
  await putJson(kv, key, { n: used + 1 }, 2 * DAY);
  return { ok: true, used: used + 1 };
}

export async function enqueueJob(kv: Ship3dKv, cutout: Uint8Array, resolution: Ship3dJob['resolution'], nowMs: number): Promise<Ship3dJob> {
  const job: Ship3dJob = { id: newJobId(), status: 'queued', resolution, createdAt: nowMs, attempts: 0 };
  await kv.put(`${P}cutout/${job.id}`, cutout, { expirationTtl: 2 * DAY });
  await putJson(kv, `${P}job/${job.id}`, job);
  await putJson(kv, queueKey(job), { id: job.id }, 2 * DAY);
  return job;
}

async function listAll(kv: Ship3dKv, prefix: string, max = 500): Promise<string[]> {
  const names: string[] = [];
  let cursor: string | undefined;
  do {
    const page = await kv.list({ prefix, limit: 1000, cursor });
    names.push(...page.keys.map((k) => k.name));
    cursor = page.list_complete === false ? page.cursor : undefined;
  } while (cursor && names.length < max);
  return names.sort();
}

/** 1-based place in the queue, or null when the job is not waiting. */
export async function queuePosition(kv: Ship3dKv, id: string): Promise<number | null> {
  const names = await listAll(kv, `${P}queue/`);
  const i = names.findIndex((n) => n.endsWith(`/${id}`));
  return i < 0 ? null : i + 1;
}

export async function queuedCount(kv: Ship3dKv): Promise<number> {
  return (await listAll(kv, `${P}queue/`)).length;
}

/** Jobs whose runner vanished go back to the queue once; after MAX_ATTEMPTS they fail. */
async function recoverExpiredLeases(kv: Ship3dKv, nowMs: number): Promise<void> {
  for (const name of await listAll(kv, `${P}running/`)) {
    const id = name.slice(`${P}running/`.length);
    const job = await readJob(kv, id);
    if (!job || job.status !== 'running') {
      await kv.delete(name);
      continue;
    }
    if ((job.leaseUntil ?? 0) > nowMs) continue;
    await kv.delete(name);
    if (job.attempts >= MAX_ATTEMPTS) {
      await putJson(kv, `${P}job/${id}`, { ...job, status: 'failed', finishedAt: nowMs, error: 'RUNNER_LOST' });
    } else {
      const back: Ship3dJob = { ...job, status: 'queued', leaseUntil: undefined, worker: undefined };
      await putJson(kv, `${P}job/${id}`, back);
      await putJson(kv, queueKey(back), { id }, 2 * DAY);
    }
  }
}

/** Gives the oldest waiting job to a runner. */
export async function claimNextJob(
  kv: Ship3dKv,
  worker: string,
  nowMs: number
): Promise<{ job: Ship3dJob; cutout: Uint8Array } | null> {
  await recoverExpiredLeases(kv, nowMs);
  for (const name of await listAll(kv, `${P}queue/`)) {
    await kv.delete(name);
    const id = name.slice(name.lastIndexOf('/') + 1);
    const job = await readJob(kv, id);
    if (!job || job.status !== 'queued') continue;
    const cutout = await readCutout(kv, id);
    if (!cutout) {
      await putJson(kv, `${P}job/${id}`, { ...job, status: 'failed', finishedAt: nowMs, error: 'CUTOUT_EXPIRED' });
      continue;
    }
    const running: Ship3dJob = { ...job, status: 'running', worker, claimedAt: nowMs, leaseUntil: nowMs + LEASE_MS, attempts: job.attempts + 1 };
    await putJson(kv, `${P}job/${id}`, running);
    await putJson(kv, `${P}running/${id}`, { id }, 2 * DAY);
    return { job: running, cutout };
  }
  return null;
}

export async function completeJob(
  kv: Ship3dKv,
  id: string,
  glb: Uint8Array,
  meta: { engine: string; license: string; seconds: number | null },
  nowMs: number
): Promise<Ship3dJob | null> {
  const job = await readJob(kv, id);
  if (!job) return null;
  await kv.put(`${P}glb/${id}`, glb, { expirationTtl: 7 * DAY });
  const done: Ship3dJob = {
    ...job,
    status: 'done',
    finishedAt: nowMs,
    engine: meta.engine,
    license: meta.license,
    seconds: meta.seconds ?? undefined,
    leaseUntil: undefined,
    error: undefined,
  };
  await putJson(kv, `${P}job/${id}`, done);
  await kv.delete(`${P}running/${id}`);
  await kv.delete(`${P}cutout/${id}`);
  return done;
}

export async function failJob(kv: Ship3dKv, id: string, error: string, nowMs: number): Promise<Ship3dJob | null> {
  const job = await readJob(kv, id);
  if (!job) return null;
  const failed: Ship3dJob = { ...job, status: 'failed', finishedAt: nowMs, error: error.slice(0, 300), leaseUntil: undefined };
  await putJson(kv, `${P}job/${id}`, failed);
  await kv.delete(`${P}running/${id}`);
  return failed;
}

export async function readRunner(kv: Ship3dKv): Promise<Ship3dRunner | null> {
  return getJson<Ship3dRunner>(kv, `${P}runner`);
}

/** A runner is alive while it was launched or seen within RUNNER_STALE_MS. */
export function runnerAlive(runner: Ship3dRunner | null, nowMs: number): boolean {
  if (!runner) return false;
  const last = Math.max(runner.launchedAt, runner.lastSeen ?? 0);
  return nowMs - last < RUNNER_STALE_MS;
}

export async function markRunnerLaunched(kv: Ship3dKv, provider: string, ref: string | null, nowMs: number): Promise<void> {
  await putJson(kv, `${P}runner`, { provider, launchedAt: nowMs, lastSeen: null, ref } satisfies Ship3dRunner, DAY);
}

export async function touchRunner(kv: Ship3dKv, provider: string, nowMs: number): Promise<void> {
  const r = await readRunner(kv);
  await putJson(kv, `${P}runner`, { provider: r?.provider ?? provider, launchedAt: r?.launchedAt ?? nowMs, lastSeen: nowMs, ref: r?.ref ?? null }, DAY);
}

export async function clearRunner(kv: Ship3dKv): Promise<void> {
  await kv.delete(`${P}runner`);
}

async function sha256Hex(text: string): Promise<string> {
  return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(text))));
}

/** A one-off token for one runner session; only its hash is stored. */
export async function mintRunToken(kv: Ship3dKv, ttlSeconds: number): Promise<string> {
  const token = `cr_${hex(crypto.getRandomValues(new Uint8Array(24)))}`;
  await putJson(kv, `${P}token/${await sha256Hex(token)}`, { ok: 1 }, Math.max(60, ttlSeconds));
  return token;
}

/** Accepts SHIP3D_WORKER_TOKEN (a machine the owner runs) or a live run token. */
export async function verifyWorkerToken(kv: Ship3dKv, staticToken: string | undefined, presented: string): Promise<boolean> {
  if (!presented || presented.length < 24 || presented.length > 200) return false;
  if (staticToken && staticToken.length >= 24 && timingSafeEqual(staticToken, presented)) return true;
  if (!presented.startsWith('cr_')) return false;
  return (await getJson<{ ok: number }>(kv, `${P}token/${await sha256Hex(presented)}`)) !== null;
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
