let cached: Promise<ReadonlySet<string>> | null = null;

/** Every UN/LOCODE in the app's own port list. Rejects when the list cannot be read; the next call tries again. */
export function loadKnownUnlocodes(): Promise<ReadonlySet<string>> {
  cached ??= fetch('/data/ports_index.json', { headers: { Accept: 'application/json' }, cache: 'force-cache' })
    .then(async (res) => {
      if (!res.ok) throw new Error(`PORTS_HTTP_${res.status}`);
      const js = (await res.json()) as { ports?: Array<{ unlocode: string }> };
      if (!Array.isArray(js.ports) || js.ports.length === 0) throw new Error('PORTS_UNREADABLE');
      return new Set(js.ports.map((p) => p.unlocode));
    })
    .catch((err: unknown) => {
      cached = null;
      throw err;
    });
  return cached;
}
