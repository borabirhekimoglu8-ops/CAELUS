// Builds the spike for the owner's speed test (no server, no wasm): one self-contained HTML file, or
// with `--hosted` the page plus MapLibre's CSP worker as a second file, for hosts that refuse blob workers.
// Needs spike/one-camera/ship.json: the decoded ship model, exported from the running dev page.
import fs from 'node:fs';
import { build } from 'esbuild';

const out = process.argv[2];
const hosted = process.argv.includes('--hosted');
const dir = new URL('.', import.meta.url).pathname;
// The inlined model is plain JSON, so the wasm decoders are left out; hosted pages also use the CSP build.
const swap = {
  name: 'swap',
  setup(b) {
    b.onResolve({ filter: /(meshopt_decoder\.module|KTX2Loader)\.js$/ }, (a) => ({ path: a.path, namespace: 'none' }));
    b.onLoad({ filter: /.*/, namespace: 'none' }, () => ({ contents: 'export const MeshoptDecoder = null; export class KTX2Loader {}', loader: 'js' }));
    if (hosted) b.onResolve({ filter: /^maplibre-gl$/ }, () => ({ path: `${process.cwd()}/node_modules/maplibre-gl/dist/maplibre-gl-csp.js` }));
  },
};
const result = await build({ entryPoints: [`${dir}main.ts`], bundle: true, format: 'iife', minify: true, write: false, outdir: 'x', loader: { '.css': 'css' }, plugins: [swap] });
const js = result.outputFiles.find((f) => f.path.endsWith('.js')).text;
const css = result.outputFiles.find((f) => f.path.endsWith('.css')).text;
const data = JSON.stringify({ workerUrl: hosted ? './maplibre-worker.js' : undefined, basemap: fs.readFileSync('public/tiles/basemap.pmtiles').toString('base64'), ship: JSON.parse(fs.readFileSync(`${dir}ship.json`, 'utf8')) });
const safe = (code) => code.replaceAll('</script', '<\\/script');
const page = fs
  .readFileSync(`${dir}index.html`, 'utf8')
  .replace(/<meta http-equiv="Content-Security-Policy"[^>]*>\n/, '')
  .replace('</style>', () => `</style>\n<style>${css}</style>`)
  .replace('<script type="module" src="./main.ts"></script>', () => `<script>window.CAELUS_SPIKE=${safe(data)}</script>\n<script>${safe(js)}</script>`);
fs.writeFileSync(out, page);
if (hosted) fs.copyFileSync('node_modules/maplibre-gl/dist/maplibre-gl-csp-worker.js', out.replace(/[^/]*$/, 'maplibre-worker.js'));
