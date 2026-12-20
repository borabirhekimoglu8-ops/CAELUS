import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

// Prompt 20.3: no developer words in the UI. The voice panel names the on-device
// model in plain words, and never shows "SLM" or "Model Tier".
describe('plain on-device model label', () => {
  const src = fs.readFileSync(path.resolve(__dirname, '../../src/components/FloatingVoiceAssistant.tsx'), 'utf8');

  it('uses plain words in every app language', () => {
    for (const word of ['Cihazdaki model', 'On-device model', 'Μοντέλο στη συσκευή', "Modèle sur l'appareil"]) {
      expect(src).toContain(word);
    }
  });

  it('shows no developer wording', () => {
    expect(src).not.toMatch(/Model Tier|Model Katmanı|Modèle Local|\|\| 'SLM'/);
  });
});
