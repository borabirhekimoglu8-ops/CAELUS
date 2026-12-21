/**
 * Fetches JSON but gives up after `timeoutMs`, or when `parent` aborts, and answers null instead of
 * throwing. A page that waits on several live sources at once uses this so one slow source shows as
 * unknown rather than keeping everything else loading.
 */
export async function fetchJsonWithin(
  url: string,
  timeoutMs: number,
  parent?: AbortSignal,
  fetchImpl: typeof fetch = fetch
): Promise<Record<string, unknown> | null> {
  if (parent?.aborted) return null;
  const own = new AbortController();
  const timer = setTimeout(() => own.abort(), timeoutMs);
  const stop = () => own.abort();
  parent?.addEventListener('abort', stop);
  try {
    const res = await fetchImpl(url, { signal: own.signal, headers: { Accept: 'application/json' } });
    if (!res.ok) return null;
    return (await res.json()) as Record<string, unknown>;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    parent?.removeEventListener('abort', stop);
  }
}
