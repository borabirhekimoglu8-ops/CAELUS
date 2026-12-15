export {
  AIS_EXPIRED_MS,
  AIS_STALE_MS,
  AISSTREAM_SHUTDOWN_MS,
  AISSTREAM_SHUTDOWN_UTC,
  TokenBucket,
  bboxesIntersect,
  classifyPositionFreshness,
  cleanCogDeg,
  cleanHeadingDeg,
  cleanImo,
  cleanMmsi,
  cleanSogKn,
  isPointInBBox,
  normalizeUtcTimestamp,
  parseAisStreamFrame,
  type AisFreshness,
  type AisPosition,
  type AisPositionWithFreshness,
  type AisProvider,
  type AisProviderId,
  type AisQuery,
  type AisRouterResult,
  type AisSourceSummary,
  type BBox,
} from './types';
export {
  OPENWATERS_BASE_URL,
  clampOpenWatersBBox,
  createOpenWatersProvider,
  type OpenWatersProviderOptions,
} from './openwaters';
export {
  DIGITRAFFIC_COVERAGE_BBOX,
  DIGITRAFFIC_LOCATIONS_URL,
  DIGITRAFFIC_VESSELS_URL,
  createDigitrafficProvider,
  type DigitrafficProviderOptions,
} from './digitraffic';
export {
  KYSTVERKET_COVERAGE_BBOX,
  KYSTVERKET_REALTIME_URL,
  createKystverketProvider,
  type KystverketProviderOptions,
} from './kystverket';
export {
  AISSTREAM_SOURCE_URL,
  AISSTREAM_WS_URL,
  createAisStreamProvider,
  isAisStreamRetired,
  type AisStreamProviderOptions,
  type AisStreamSocketLike,
} from './aisstream';
export { createCaelusNetworkProvider } from './caelusNetwork';
export {
  DEFAULT_PROVIDER_PRIORITY,
  createDefaultAisProviders,
  routeAisPositions,
  type AisRouterOptions,
} from './router';
