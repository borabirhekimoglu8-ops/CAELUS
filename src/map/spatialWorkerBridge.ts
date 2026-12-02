/**
 * CAELUS OS — Main-Thread Bridge for Spatial Arrow / ds64 Ingestion Worker
 * Uses `SharedArrayBuffer` automatically when `crossOriginIsolated === true`,
 * falling back seamlessly to zero-copy `Transferable` ArrayBuffers or deterministic inline fallback in jsdom.
 */
import { packWgs84PointsToDs64Buffers } from "./wgs84RteDs64";
import type { SpatialWorkerIngestResponse } from "../workers/spatialArrowIngest.worker";

export interface SpatialIngestResult {
  readonly count: number;
  readonly ecefHigh: Float32Array;
  readonly ecefLow: Float32Array;
  readonly usedSharedArrayBuffer: boolean;
  readonly usedWorker: boolean;
  readonly elapsedMs: number;
}

let workerSingleton: Worker | null = null;
let nextReqId = 1;
const pendingResolvers = new Map<number, (res: SpatialWorkerIngestResponse) => void>();

export function supportsSharedArrayBuffer(): boolean {
  return (
    typeof SharedArrayBuffer !== "undefined" &&
    typeof globalThis !== "undefined" &&
    Boolean((globalThis as unknown as { crossOriginIsolated?: boolean }).crossOriginIsolated)
  );
}

function getSpatialWorker(): Worker | null {
  if (typeof Worker === "undefined") return null;
  if (typeof navigator !== "undefined" && /jsdom/i.test(navigator.userAgent || "")) return null;
  if (!workerSingleton) {
    try {
      workerSingleton = new Worker(
        new URL("../workers/spatialArrowIngest.worker.ts", import.meta.url),
        { type: "module" }
      );
      workerSingleton.addEventListener("message", (ev: MessageEvent<SpatialWorkerIngestResponse>) => {
        const data = ev.data;
        if (data?.kind === "INGEST_VESSEL_SOA_OK") {
          const resolve = pendingResolvers.get(data.requestId);
          if (resolve) {
            pendingResolvers.delete(data.requestId);
            resolve(data);
          }
        }
      });
    } catch {
      workerSingleton = null;
    }
  }
  return workerSingleton;
}

export async function ingestVesselSoaToDs64(
  lonLatAltFlat: Float64Array,
  count: number
): Promise<SpatialIngestResult> {
  const worker = getSpatialWorker();
  if (!worker) {
    const t0 = typeof performance !== "undefined" ? performance.now() : 0;
    const ecefHigh = new Float32Array(count * 3);
    const ecefLow = new Float32Array(count * 3);
    packWgs84PointsToDs64Buffers(lonLatAltFlat, count, ecefHigh, ecefLow);
    return {
      count,
      ecefHigh,
      ecefLow,
      usedSharedArrayBuffer: false,
      usedWorker: false,
      elapsedMs: Number(((typeof performance !== "undefined" ? performance.now() : 0) - t0).toFixed(3)),
    };
  }

  const requestId = nextReqId++;
  const byteLength = count * 3 * Float32Array.BYTES_PER_ELEMENT;
  const canSab = supportsSharedArrayBuffer();
  const sharedHighBuffer = canSab ? new SharedArrayBuffer(byteLength) : undefined;
  const sharedLowBuffer = canSab ? new SharedArrayBuffer(byteLength) : undefined;

  return new Promise<SpatialIngestResult>((resolve) => {
    pendingResolvers.set(requestId, (res) => {
      resolve({
        count: res.count,
        ecefHigh: res.ecefHigh,
        ecefLow: res.ecefLow,
        usedSharedArrayBuffer: res.usedSharedArrayBuffer,
        usedWorker: true,
        elapsedMs: res.elapsedMs,
      });
    });
    const payloadCopy = lonLatAltFlat.slice();
    worker.postMessage(
      {
        kind: "INGEST_VESSEL_SOA",
        requestId,
        count,
        lonLatAltFlat: payloadCopy,
        sharedHighBuffer,
        sharedLowBuffer,
      },
      [payloadCopy.buffer]
    );
  });
}

export function terminateSpatialWorker(): void {
  if (workerSingleton) {
    workerSingleton.terminate();
    workerSingleton = null;
  }
  pendingResolvers.clear();
}
