import fs from 'node:fs';
import path from 'node:path';
import type { FontLoader } from './pdfKit';

/** Yalnızca Node (test / betik) için: yazı tiplerini node_modules'tan okur. */
export const nodeFontLoader: FontLoader = async () => {
  const dir = path.resolve(process.cwd(), 'node_modules/dejavu-fonts-ttf/ttf');
  return {
    regular: new Uint8Array(fs.readFileSync(path.join(dir, 'DejaVuSans.ttf'))),
    bold: new Uint8Array(fs.readFileSync(path.join(dir, 'DejaVuSans-Bold.ttf'))),
  };
};
