import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

// Third-party Claude skills are copied into .claude/skills unchanged and pinned in
// vendored-skills.lock.json. This keeps them from drifting or picking up
// install/network behaviour without a reviewed PR.

const ROOT = process.cwd();
const SKILLS = path.join(ROOT, '.claude/skills');
const lock = JSON.parse(fs.readFileSync(path.join(SKILLS, 'vendored-skills.lock.json'), 'utf8')) as {
  allowed_licenses: string[];
  skills: Array<{
    name: string;
    source: string;
    commit: string;
    license: string;
    files: Record<string, string>;
  }>;
};

function walk(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? walk(p) : [p];
  });
}

function hash(file: string): string {
  const text = fs.readFileSync(file).toString('latin1').replace(/\r\n/g, '\n');
  return createHash('sha256').update(Buffer.from(text, 'latin1')).digest('hex');
}

describe('vendored third-party Claude skills', () => {
  it('lists at least one skill, each with a pinned GitHub source and an allowed license', () => {
    expect(lock.skills.length).toBeGreaterThan(0);
    for (const s of lock.skills) {
      expect(s.source, s.name).toMatch(/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+$/);
      expect(s.commit, s.name).toMatch(/^[0-9a-f]{40}$/);
      expect(lock.allowed_licenses, s.name).toContain(s.license);
      expect(fs.existsSync(path.join(SKILLS, s.name, 'LICENSE')), `${s.name} LICENSE`).toBe(true);
    }
  });

  it('matches the locked file list and SHA-256 hashes exactly', () => {
    for (const s of lock.skills) {
      const dir = path.join(SKILLS, s.name);
      const onDisk = walk(dir)
        .map((f) => path.relative(dir, f).split(path.sep).join('/'))
        .sort();
      expect(onDisk, `${s.name} files`).toEqual(Object.keys(s.files).sort());
      for (const [rel, sha] of Object.entries(s.files)) {
        expect(hash(path.join(dir, rel)), `${s.name}/${rel}`).toBe(sha);
      }
    }
  });

  it('ships no hooks, MCP configs, settings or remote-install commands', () => {
    const banned = /(curl|wget)\s+[^\n|]*\|\s*(ba|z)?sh|npx\s+-y|pip install|npm install -g|iwr\s|Invoke-WebRequest/i;
    for (const s of lock.skills) {
      for (const file of walk(path.join(SKILLS, s.name))) {
        const base = path.basename(file);
        expect(['hooks.json', '.mcp.json', 'settings.json', 'settings.local.json'], file).not.toContain(base);
        expect(fs.readFileSync(file, 'utf8'), file).not.toMatch(banned);
      }
    }
  });
});
