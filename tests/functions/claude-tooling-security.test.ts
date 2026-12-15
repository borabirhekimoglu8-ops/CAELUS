import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = process.cwd();

describe('PR #77 — AI tooling & @claude workflow security audit', () => {
  it('gates .github/workflows/claude.yml strictly to OWNER + @claude with zero inline shell injection or leaked tokens', () => {
    const wfPath = path.join(ROOT, '.github/workflows/claude.yml');
    const raw = fs.readFileSync(wfPath, 'utf8');

    // Top-level least-privilege read permission
    expect(raw).toMatch(/^permissions:\s*\r?\n\s+contents:\s*read/m);

    // Every trigger event branch must check author_association == 'OWNER' and '@claude'
    expect(raw).toContain("github.event_name == 'issue_comment' && github.event.comment.author_association == 'OWNER' && contains(github.event.comment.body, '@claude')");
    expect(raw).toContain("github.event_name == 'pull_request_review_comment' && github.event.comment.author_association == 'OWNER' && contains(github.event.comment.body, '@claude')");
    expect(raw).toContain("github.event_name == 'pull_request_review' && github.event.review.author_association == 'OWNER' && contains(github.event.review.body, '@claude')");
    expect(raw).toContain("github.event_name == 'issues' && github.event.issue.author_association == 'OWNER'");

    // Must never interpolate untrusted GitHub context directly inside shell `run:` commands
    expect(raw).not.toMatch(/^\s*run:.*\$\{\{/m);

    // OAuth token must come strictly from GitHub Secrets, never hardcoded
    expect(raw).toContain('claude_code_oauth_token: ${{ secrets.CLAUDE_CODE_OAUTH_TOKEN }}');
    expect(raw).not.toMatch(/sk-ant-[a-zA-Z0-9_-]{12,}/);
    expect(raw).not.toMatch(/ghp_[a-zA-Z0-9]{20,}/);
  });

  it('keeps .mcp.json valid JSON with loopback-only caelus MCP and zero hardcoded bearer tokens', () => {
    const mcpPath = path.join(ROOT, '.mcp.json');
    const raw = fs.readFileSync(mcpPath, 'utf8');
    const parsed = JSON.parse(raw) as {
      mcpServers?: {
        caelus?: { type?: string; url?: string; headers?: Record<string, string> };
        playwright?: { type?: string; command?: string; args?: string[] };
      };
    };

    expect(parsed.mcpServers?.caelus?.type).toBe('http');
    expect(parsed.mcpServers?.caelus?.url).toMatch(/^http:\/\/127\.0\.0\.1:/);
    expect(parsed.mcpServers?.caelus?.headers?.Authorization).toBe('Bearer ${CAELUS_SESSION_TOKEN}');
    expect(parsed.mcpServers?.playwright?.command).toBe('npx');
    expect(parsed.mcpServers?.playwright?.args).toContain('@playwright/mcp@latest');
  });

  it('validates frontmatter across all 10 committed .claude/skills/*/SKILL.md files', () => {
    const skillsDir = path.join(ROOT, '.claude/skills');
    const skillFolders = fs
      .readdirSync(skillsDir, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name)
      .sort();

    expect(skillFolders.length).toBeGreaterThanOrEqual(10);
    for (const folder of skillFolders) {
      const skillFile = path.join(skillsDir, folder, 'SKILL.md');
      expect(fs.existsSync(skillFile), `missing ${skillFile}`).toBe(true);
      const text = fs.readFileSync(skillFile, 'utf8');
      expect(text, `${folder} frontmatter`).toMatch(/^---\r?\n[\s\S]*?name:\s*\S+[\s\S]*?description:\s*\S+[\s\S]*?\r?\n---/);
      expect(text, `${folder} no leaked Anthropic key`).not.toMatch(/sk-ant-[a-zA-Z0-9_-]{12,}/);
    }
  });
});
