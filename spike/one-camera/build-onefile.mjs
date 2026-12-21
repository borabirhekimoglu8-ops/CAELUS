// Builds the spike as one self-contained HTML file for the owner's speed test (no server, no wasm).
// Needs spike/one-camera/ship.json: the decoded ship model, exported from the running dev page.
import fs from 'node:fs';
import { build } from 'esbuild';

const out = process.argv[2];
const dir = new URL('.', import.meta.url).pathname;
const result = await build({ entryPoints: [`${dir}main.ts`], bundle: true, format: 'iife', minify: true, write: false, outdir: 'x', loader: { '.css': 'css' } });
const js = result.outputFiles.find((f) => f.path.endsWith('.js')).text;
const css = result.outputFiles.find((f) => f.path.endsWith('.css')).text;
const data = JSON.stringify({ basemap: fs.readFileSync('public/tiles/basemap.pmtiles').toString('base64'), ship: JSON.parse(fs.readFileSync(`${dir}ship.json`, 'utf8')) });
const safe = (code) => code.replaceAll('</script', '<\\/script');
const page = fs
  .readFileSync(`${dir}index.html`, 'utf8')
  .replace(/<meta http-equiv="Content-Security-Policy"[^>]*>\n/, '')
  .replace('</style>', () => `</style>\n<style>${css}</style>`)
  .replace('<script type="module" src="./main.ts"></script>', () => `<script>window.CAELUS_SPIKE=${safe(data)}</script>\n<script>${safe(js)}</script>`);
fs.writeFileSync(out, page);
