export function isKaggleConfigured(env?: Record<string, string | undefined>): boolean;

export function runKaggleOrchestrator(opts?: {
  env?: Record<string, string | undefined>;
  apiBase?: string;
  fetchImpl?: typeof fetch;
  oidcToken?: string;
  step0Benchmark?: boolean;
  log?: (message: string) => void;
}): Promise<{ configured: boolean; processed: number; summary?: unknown }>;
