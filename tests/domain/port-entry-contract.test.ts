import { describe, expect, it } from 'vitest';
import { PortEntryDecideReplySchema } from '../../src/contracts/portEntry';

// Prompt 18.2: a /port-entry/decide reply outside the contract is not used by the card.
describe('port-entry decide reply contract', () => {
  it('refuses a reply that claims the Worker solved or allowed entry', () => {
    const forged = {
      ok: true,
      status: 'ALLOWED',
      needs_solver: false,
      solver_ran: true,
      normalized_input: {},
      input_sha256: 'x',
      sources: [],
    };
    expect(PortEntryDecideReplySchema.safeParse(forged).success).toBe(false);
  });

  it('refuses NEEDS_SOLVER without the normalised input for the solver', () => {
    const r = PortEntryDecideReplySchema.safeParse({
      ok: true,
      status: 'NEEDS_SOLVER',
      needs_solver: true,
      solver_ran: false,
      precheck: { candidate_verdict: 'DENY', violated_rule_ids: [], reasons: [], summary_en: '', summary_tr: '' },
      input_sha256: 'x',
      sources: [],
    });
    expect(r.success).toBe(false);
  });
});
