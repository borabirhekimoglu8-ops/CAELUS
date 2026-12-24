import brssz from '../../../data/lineups/BRSSZ.json';
import fihel from '../../../data/lineups/FIHEL.json';
import fiktk from '../../../data/lineups/FIKTK.json';
import fitku from '../../../data/lineups/FITKU.json';
import fioul from '../../../data/lineups/FIOUL.json';
import firau from '../../../data/lineups/FIRAU.json';
import fipor from '../../../data/lineups/FIPOR.json';
import fikok from '../../../data/lineups/FIKOK.json';
import finli from '../../../data/lineups/FINLI.json';
import fikem from '../../../data/lineups/FIKEM.json';
import esbcn from '../../../data/lineups/ESBCN.json';
import type { LineupExtractorConfig } from './evidenceChain';

export const APPROVED_LINEUP_CONFIGS: readonly LineupExtractorConfig[] = [
  brssz as LineupExtractorConfig,
  fihel as LineupExtractorConfig,
  fiktk as LineupExtractorConfig,
  fitku as LineupExtractorConfig,
  fioul as LineupExtractorConfig,
  firau as LineupExtractorConfig,
  fipor as LineupExtractorConfig,
  fikok as LineupExtractorConfig,
  finli as LineupExtractorConfig,
  fikem as LineupExtractorConfig,
  esbcn as LineupExtractorConfig,
];

const BY_UNLOCODE = new Map<string, LineupExtractorConfig>(
  APPROVED_LINEUP_CONFIGS.map((c) => [c.unlocode.toUpperCase(), c])
);

export function getApprovedLineupConfig(unlocode: string): LineupExtractorConfig | null {
  const code = (unlocode || '').trim().toUpperCase();
  const own = BY_UNLOCODE.get(code);
  if (own) return own;
  // Fintraffic publishes every Finnish port through the same address, so none needs its own file.
  const finland = /^FI[A-Z2-9]{3}$/.test(code) ? BY_UNLOCODE.get('FIHEL') : undefined;
  return finland ? { ...finland, unlocode: code, portName: code, sourceUrl: finland.sourceUrl.replace('FIHEL', code) } : null;
}
