/**
 * Shared TypeScript contracts for K7 Phases 6–10 14-language lazy locale bundles.
 *
 * The 4 core languages (`tr`, `en`, `el`, `fr`) remain synchronous in their owning modules;
 * the 10 extra languages (`es`, `de`, `it`, `pl`, `nb`, `hr`, `ru`, `uk`, `zh`, `ar`) load
 * on demand via dynamic import chunks (`src/i18n/extra/k7/<lang>.ts`).
 */
import type { DaLineCode } from '../../../domain/marketplace/daBenchmarkAndVariance';
import type { NotaryCopy } from '../../../components/notary/notaryCopy';
import type { WaitKillerCopy } from '../../../components/waitKiller/waitKillerCopy';
import type { SelfDrawingUiCopy } from '../../../components/selfDrawing/selfDrawingCopy';
import type { NegotiationRoomUiCopy } from '../../../components/marketplace/NegotiationRoomCopy';

export interface K7ShellNavCopy {
  readonly brandName: string;
  readonly homeAriaLabel: string;
  readonly navAriaLabel: string;
  readonly world: string;
  readonly notary: string;
  readonly verify: string;
  readonly waitKiller: string;
  readonly seaNote: (where: string, wave: string, roughest: boolean, source: string | null) => string;
}

export interface NotaryPortPanelCopy {
  readonly summary: string;
  readonly openNotaryBtn: string;
  readonly openVerifyBtn: string;
}

export interface WaitKillerWorldPanelCopy {
  readonly areaLabel: string;
  readonly checkingGate: string;
  readonly gateOpenLine: (waitingShips: number) => string;
  readonly gateClosedLine: (shipsCount: number | null, minAreas: number) => string;
  readonly openWorkspaceBtn: string;
}

export type Sentinel1BaselineAreaId = 'dover_strait' | 'marmara_istanbul' | 'singapore_strait';

export interface GhostLightUiCopy {
  /** Strictly non-accusatory label ("bright object at sea" / "denizde parlak cisim"). */
  readonly objectLabel: string;
  readonly heading: string;
  readonly notLiveNote: string;
  readonly coastalMaskNote: string;
  readonly notMeasured: string;
  readonly checkingPass: string;
  readonly noImage: string;
  readonly unavailable: string;
  readonly aisUnmatched: string;
  readonly aisNotRun: string;
  readonly acquisitionTimeLabel: string;
  readonly clearSelection: string;
  readonly showListLabel: (count: number, objectLabel: string) => string;
  readonly reviewSummary: string;
  readonly researchRunNote: (runId: string, utcStamp: string) => string;
  readonly tableCols: readonly [string, string, string, string, string];
  readonly samplePreviewTitle: (count: number) => string;
  readonly baselineAreas: Readonly<Record<Sentinel1BaselineAreaId, string>>;
}

export interface K7ExtraLocaleBundle {
  readonly notary: NotaryCopy;
  readonly notaryShell: K7ShellNavCopy;
  readonly notaryPortPanel: NotaryPortPanelCopy;
  readonly waitKiller: WaitKillerCopy;
  readonly waitKillerWorldPanel: WaitKillerWorldPanelCopy;
  readonly selfDrawing: SelfDrawingUiCopy;
  readonly negotiationRoom: NegotiationRoomUiCopy;
  readonly negotiationLineLabels: Readonly<Record<DaLineCode, string>>;
  readonly ghostLights: GhostLightUiCopy;
}
