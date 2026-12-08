import { jsonResponse, type PagesContext } from '../../_shared';

export async function onRequestGet(_context: PagesContext): Promise<Response> {
  return jsonResponse({
    ok: true,
    core_name: 'CAELUS Core',
    agent_count: 7,
    max_steps_cap: 6,
    agents: [
      { id: 'caelus-vessel-harvester', model_tier: 'fast_local', status: 'READY', max_steps: 4 },
      { id: 'caelus-traffic-agent', model_tier: 'fast_local', status: 'READY', max_steps: 3 },
      { id: 'caelus-web-research-agent', model_tier: 'reasoning', status: 'READY', max_steps: 4 },
      { id: 'caelus-spark-verifier', model_tier: 'reasoning', status: 'VERIFIED', max_steps: 2 },
      { id: 'caelus-port-docs-agent', model_tier: 'fast_local', status: 'READY', max_steps: 4 },
      { id: 'caelus-finance-class-agent', model_tier: 'reasoning', status: 'READY', max_steps: 4 },
      { id: 'caelus-vault-voice-agent', model_tier: 'fast_local', status: 'READY', max_steps: 3 },
    ],
    timestamp_utc: new Date().toISOString(),
  });
}
