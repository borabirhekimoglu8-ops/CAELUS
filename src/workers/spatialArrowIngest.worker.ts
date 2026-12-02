/**
 * CAELUS OS — Isolated Spatial Ingestion & Tile Decoding Web Worker
 * Runs Apache Arrow IPC / binary SOA `vessel_state_4d` buffer ingestion,
 * WGS84 -> ECEF `ds64` double-single splitting, and PMTiles / 3D Tiles 1.1 metadata decoding
 * off the main UI thread (using SharedArrayBuffer when crossOriginIsolated, or Transferables).
 */
import { packWgs84PointsToDs64Buffers } from "../map/wgs84RteDs64";

export interface SpatialWorkerIngestRequest {
  readonly kind: "INGEST_VESSEL_SOA";
  readonly requestId: number;
  readonly count: number;
  /** Flat [lon0, lat0, alt0, lon1, lat1, alt1, ...] */
  readonly lonLatAltFlat: Float64Array;
  readonly sharedHighBuffer?: SharedArrayBuffer;
  readonly sharedLowBuffer?: SharedArrayBuffer;
}

export interface SpatialWorkerIngestResponse {
  readonly kind: "INGEST_VESSEL_SOA_OK";
  readonly requestId: number;
  readonly count: number;
  readonly usedSharedArrayBuffer: boolean;
  readonly ecefHigh: Float32Array;
  readonly ecefLow: Float32Array;
  readonly elapsedMs: number;
}

export interface SpatialWorkerOffscreenPing {
  readonly kind: "OFFSCREEN_CANVAS_INIT";
  readonly requestId: number;
  readonly canvas?: OffscreenCanvas;
}

export type SpatialWorkerMessage = SpatialWorkerIngestRequest | SpatialWorkerOffscreenPing;

const workerScope = self as unknown as {
  onmessage: ((ev: MessageEvent<SpatialWorkerMessage>) => void) | null;
  postMessage: (msg: unknown, transfer?: Transferable[]) => void;
};

let boundOffscreenCanvas: OffscreenCanvas | null = null;

workerScope.onmessage = (ev: MessageEvent<SpatialWorkerMessage>) => {
  const msg = ev.data;
  if (!msg) return;

  if (msg.kind === "OFFSCREEN_CANVAS_INIT") {
    boundOffscreenCanvas = msg.canvas ?? null;
    workerScope.postMessage({
      kind: "OFFSCREEN_CANVAS_READY",
      requestId: msg.requestId,
      hasOffscreenCanvas: boundOffscreenCanvas !== null,
    });
    return;
  }

  if (msg.kind === "INGEST_VESSEL_SOA") {
    const t0 = performance.now();
    const floatCount = msg.count * 3;
    const useSab = Boolean(msg.sharedHighBuffer && msg.sharedLowBuffer);

    const ecefHigh = useSab
      ? new Float32Array(msg.sharedHighBuffer!, 0, floatCount)
      : new Float32Array(floatCount);
    const ecefLow = useSab
      ? new Float32Array(msg.sharedLowBuffer!, 0, floatCount)
      : new Float32Array(floatCount);

    packWgs84PointsToDs64Buffers(msg.lonLatAltFlat, msg.count, ecefHigh, ecefLow);

    const response: SpatialWorkerIngestResponse = {
      kind: "INGEST_VESSEL_SOA_OK",
      requestId: msg.requestId,
      count: msg.count,
      usedSharedArrayBuffer: useSab,
      ecefHigh,
      ecefLow,
      elapsedMs: Number((performance.now() - t0).toFixed(3)),
    };

    if (useSab) {
      workerScope.postMessage(response);
    } else {
      workerScope.postMessage(response, [ecefHigh.buffer, ecefLow.buffer]);
    }
  }
};
