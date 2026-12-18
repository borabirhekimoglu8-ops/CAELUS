#!/usr/bin/env node
// Refreshes the SHA-256 file hashes in .claude/skills/vendored-skills.lock.json.
// Offline: reads only local files. Run after adding or updating a vendored skill:
//   node scripts/vendored-skills-lock.mjs
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const lockPath = path.join(root, '.claude/skills/vendored-skills.lock.json');
const lock = JSON.parse(fs.readFileSync(lockPath, 'utf8'));

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? walk(p) : [p];
  });
}

for (const skill of lock.skills) {
  const dir = path.join(root, '.claude/skills', skill.name);
  const files = {};
  for (const file of walk(dir).sort()) {
    const rel = path.relative(dir, file).split(path.sep).join('/');
    // CRLF is folded to LF so a Windows checkout hashes the same as Linux CI.
    const text = fs.readFileSync(file).toString('latin1').replace(/\r\n/g, '\n');
    files[rel] = createHash('sha256').update(Buffer.from(text, 'latin1')).digest('hex');
  }
  skill.files = files;
}

fs.writeFileSync(lockPath, `${JSON.stringify(lock, null, 2)}\n`);
console.log(`vendored-skills.lock.json: ${lock.skills.length} skills hashed`);
