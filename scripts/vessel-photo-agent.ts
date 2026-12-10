/**
 * CAELUS Vessel Photo Agent — command line.
 *
 *   npm run photos:agent -- 9753193 9208679            # run the agent locally (Wikidata + Commons)
 *   npm run photos:agent -- --mmsi 248513000 --name "Mein Schiff 6"
 *   npm run photos:agent -- 9753193 --base https://app.caelusmaritime.dev           # use the deployed agent (adds Workers AI vision check)
 *   npm run photos:agent -- 9753193 --base https://app.caelusmaritime.dev --forge   # ... and build the photo-matched GLB with TRELLIS
 *
 * Writes a JSON report per ship (and the GLB with --forge) to verify-output/vessel-photo-agent/.
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  normalizeImo,
  runVesselPhotoAgent,
  type VesselPhotoAgentReport,
} from '../functions/api/v1/fleet/_vessel_photo_agent';

interface Args {
  imos: string[];
  mmsi: string | null;
  name: string | null;
  type: string | null;
  base: string | null;
  forge: boolean;
  outDir: string;
}

function parseArgs(argv: string[]): Args {
  const a: Args = { imos: [], mmsi: null, name: null, type: null, base: null, forge: false, outDir: 'verify-output/vessel-photo-agent' };
  for (let i = 0; i < argv.length; i++) {
    const v = argv[i];
    if (v === '--mmsi') a.mmsi = argv[++i] ?? null;
    else if (v === '--name') a.name = argv[++i] ?? null;
    else if (v === '--type') a.type = argv[++i] ?? null;
    else if (v === '--base') a.base = (argv[++i] ?? '').replace(/\/+$/, '') || null;
    else if (v === '--out') a.outDir = argv[++i] ?? a.outDir;
    else if (v === '--forge') a.forge = true;
    else if (/^(IMO)?\s*\d{7}$/i.test(v)) a.imos.push(v.replace(/\D/g, ''));
  }
  return a;
}

async function runOne(args: Args, imo: string | null): Promise<VesselPhotoAgentReport & { verified: Array<{ proxiedUrl?: string }> }> {
  if (args.base) {
    const res = await fetch(`${args.base}/api/v1/fleet/vessel-photo-agent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ imo, mmsi: args.mmsi, name: args.name, type: args.type }),
    });
    if (!res.ok) throw new Error(`agent endpoint HTTP ${res.status}`);
    return (await res.json()) as VesselPhotoAgentReport & { verified: Array<{ proxiedUrl?: string }> };
  }
  return runVesselPhotoAgent({ imo, mmsi: args.mmsi, name: args.name, shipType: args.type });
}

async function forgeGlb(args: Args, imo: string, report: { verified: Array<{ proxiedUrl?: string; evidence: string[] }> }, outDir: string) {
  const urls = report.verified.map((v) => v.proxiedUrl).filter((u): u is string => Boolean(u));
  if (!args.base || urls.length === 0) return null;
  const extras = report.verified
    .slice(1)
    .filter((v) => v.evidence.includes('vision_ship') && v.proxiedUrl)
    .map((v) => v.proxiedUrl as string)
    .slice(0, 2);
  const res = await fetch(`${args.base}/api/v1/fleet/image-to-3d`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ imageUrl: urls[0], imageUrls: [urls[0], ...extras], imo }),
  });
  const ct = res.headers.get('content-type') || '';
  if (!res.ok || !ct.includes('model/gltf-binary')) {
    const detail = await res.text().catch(() => '');
    return `GLB failed: HTTP ${res.status} ${detail.slice(0, 160)}`;
  }
  const glb = new Uint8Array(await res.arrayBuffer());
  const file = path.join(outDir, `IMO_${imo}.glb`);
  fs.writeFileSync(file, glb);
  return `GLB ${Math.round(glb.byteLength / 1024)} KB -> ${file} (${res.headers.get('x-caelus-3d-engine') ?? 'engine?'})`;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const targets: Array<string | null> = args.imos.length > 0 ? args.imos : args.mmsi ? [null] : [];
  if (targets.length === 0) {
    console.error('usage: npm run photos:agent -- <IMO> [IMO...] [--mmsi N] [--name "..."] [--type "..."] [--base URL] [--forge]');
    process.exit(2);
  }
  fs.mkdirSync(args.outDir, { recursive: true });
  let failures = 0;
  for (const raw of targets) {
    const imo = raw ? normalizeImo(raw) : null;
    if (raw && !imo) {
      console.error(`IMO ${raw}: invalid check digit, skipped`);
      failures++;
      continue;
    }
    const label = imo ? `IMO ${imo}` : `MMSI ${args.mmsi}`;
    try {
      const report = await runOne(args, imo);
      const file = path.join(args.outDir, `${imo ? `IMO_${imo}` : `MMSI_${args.mmsi}`}.json`);
      fs.writeFileSync(file, `${JSON.stringify(report, null, 2)}\n`);
      console.log(`\n${label}  ${report.wikidata?.label ?? args.name ?? ''}`);
      for (const s of report.steps) console.log(`  [${s.status}] ${s.step}: ${s.detail}`);
      console.log(`  verified ${report.verified.length}, rejected ${report.rejected.length}  -> ${file}`);
      for (const v of report.verified) console.log(`   + ${v.matchScore.toFixed(1)}  ${v.title}  [${v.evidence.join(', ')}]`);
      const reasons = new Map<string, number>();
      for (const r of report.rejected) reasons.set(r.reason, (reasons.get(r.reason) ?? 0) + 1);
      for (const [r, n] of reasons) console.log(`   - ${n} x ${r}`);
      if (args.forge && imo) {
        const forged = await forgeGlb(args, imo, report, args.outDir);
        console.log(`  ${forged ?? 'GLB skipped (no verified photo or no --base)'}`);
      }
    } catch (err) {
      failures++;
      console.error(`${label}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  process.exit(failures > 0 ? 1 : 0);
}

void main();
