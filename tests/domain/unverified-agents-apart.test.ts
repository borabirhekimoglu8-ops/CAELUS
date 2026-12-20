import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { splitAgentsByVerification } from "../../src/domain/entities/evidenceChain";

// Prompt 22.1: unverified agents are a separate list, not the tail of the verified one.
const row = (id: string, verified: boolean) => ({
  id,
  entity: { verdict: { verified } },
});

describe("agents split by verification", () => {
  it("keeps the ranked order inside each list", () => {
    const { verified, unverified } = splitAgentsByVerification([
      row("a", false),
      row("b", true),
      row("c", false),
      row("d", true),
    ]);
    expect(verified.map((r) => r.id)).toEqual(["b", "d"]);
    expect(unverified.map((r) => r.id)).toEqual(["a", "c"]);
  });

  it("the port evidence panel renders the two lists apart, with a heading for the unverified one", () => {
    const src = fs.readFileSync(
      path.resolve(
        __dirname,
        "../../src/views/PortEntry/PortEvidencePanel.tsx",
      ),
      "utf8",
    );
    expect(src).toContain(
      "splitAgentsByVerification(data.derived.rankedAgents)",
    );
    expect(src).toContain('data-testid="evidence-verified-agents"');
    expect(src).toContain('data-testid="evidence-unverified-agents"');
    expect(src).toContain("Doğrulanmamış adaylar");
    expect(src).toContain("Unverified candidates");
  });
});
