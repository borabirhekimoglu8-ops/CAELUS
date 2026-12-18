import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CORE_CHAT_MODEL, CORE_CHAT_MODEL_CANDIDATES } from '../../functions/api/v1/core/chat';

// AGENTS.md: CAELUS uses Western-origin AI models only (NVIDIA Nemotron, OpenAI gpt-oss,
// Google Gemma, Meta Llama, Mistral, Microsoft). No Qwen, DeepSeek, GLM, Kimi or other
// Chinese-origin models, neither in the cloud model lists nor as local (Ollama) defaults.

const ROOT = resolve(__dirname, '../..');

/** Model ids of Chinese-origin families (Workers AI catalog paths and Ollama/HF tags). */
const NON_WESTERN_MODEL_ID =
  /@cf\/(qwen|deepseek-ai|zai-org|thudm|moonshotai|baai|01-ai|internlm|baichuan-inc|minimax)\/|\b(qwen\d|deepseek-(v|r|coder)\d?|glm-\d|chatglm|kimi-k\d|yi-\d+b|internlm\d|baichuan\d|minimax-(m|text)\d?|bge-(small|base|large|m3|reranker))/i;

const ALLOWED_VENDORS = ['@cf/meta/', '@cf/openai/', '@cf/google/', '@cf/mistral/', '@cf/mistralai/', '@cf/nvidia/', '@cf/microsoft/'];

const SCAN_DIRS = ['functions', 'src', 'scripts', 'crates', 'apps/desktop/src', 'mcp', 'services', 'daemon'];
const SCAN_FILES = ['vite.config.ts', 'wrangler.jsonc'];
const CODE_EXT = /\.(ts|tsx|js|mjs|cjs|rs|py|json|jsonc|toml)$/;
const SKIP_DIR = new Set(['node_modules', 'target', 'dist', 'build', '.git', 'data', 'fixtures']);

function walk(dir: string, out: string[]) {
  let entries: string[];
  try {
    entries = readdirSync(dir);
  } catch {
    return;
  }
  for (const name of entries) {
    if (SKIP_DIR.has(name)) continue;
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) walk(full, out);
    else if (CODE_EXT.test(name) && st.size < 2_000_000) out.push(full);
  }
}

describe('Western-origin models only', () => {
  it('every Core chat model candidate comes from an allowed Western vendor', () => {
    for (const id of CORE_CHAT_MODEL_CANDIDATES) {
      expect(ALLOWED_VENDORS.some((v) => id.startsWith(v)), id).toBe(true);
    }
    expect(ALLOWED_VENDORS.some((v) => CORE_CHAT_MODEL.startsWith(v))).toBe(true);
  });

  it('no Chinese-origin model id appears in the code', () => {
    const files: string[] = [];
    for (const d of SCAN_DIRS) walk(join(ROOT, d), files);
    for (const f of SCAN_FILES) files.push(join(ROOT, f));
    const self = resolve(__filename);
    const hits: string[] = [];
    for (const file of files) {
      if (resolve(file) === self) continue;
      let text: string;
      try {
        text = readFileSync(file, 'utf8');
      } catch {
        continue;
      }
      text.split('\n').forEach((line, i) => {
        if (NON_WESTERN_MODEL_ID.test(line)) hits.push(`${relative(ROOT, file)}:${i + 1}: ${line.trim().slice(0, 120)}`);
      });
    }
    expect(hits).toEqual([]);
  });

  it('the pattern catches the ids that were removed', () => {
    for (const id of ['@cf/qwen/qwen3.8-27b', '@cf/deepseek-ai/deepseek-v4.1-flash-1214', 'qwen2.5:1.5b', 'glm-5.3', 'kimi-k3']) {
      expect(NON_WESTERN_MODEL_ID.test(id), id).toBe(true);
    }
    for (const id of ['@cf/openai/gpt-oss-120b', '@cf/meta/llama-3.3-70b-instruct-fp8-fast', 'llama3.2:3b', 'su çekimi']) {
      expect(NON_WESTERN_MODEL_ID.test(id), id).toBe(false);
    }
  });
});
