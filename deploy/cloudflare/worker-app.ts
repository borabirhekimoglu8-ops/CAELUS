import { jsonResponse, type PagesContext, type PagesEnv } from '../../functions/api/_shared';
import { guardAiRequest } from '../../functions/api/_ai_guard';
import { guardPaidEndpoint } from '../../functions/api/_paid_guard';
import * as geoByName from '../../functions/api/geo/[name]';
import * as glbPipeline from '../../functions/api/glb-pipeline';
import * as health from '../../functions/api/health';
import * as ports from '../../functions/api/ports';
import * as slmStatus from '../../functions/api/slm-status';
import * as slmTranslate from '../../functions/api/slm-translate';
import * as basemapPmtiles from '../../functions/api/tiles/basemap.pmtiles';
import { handleEarthTiles } from '../../functions/api/tiles/_earth';
import * as v1Agencies from '../../functions/api/v1/agencies';
import * as v1CoreAgents from '../../functions/api/v1/core/agents';
import * as v1CoreChat from '../../functions/api/v1/core/chat';
import * as v1CoreDispatch from '../../functions/api/v1/core/dispatch';
import * as v1CoreMorningBrief from '../../functions/api/v1/core/morning-brief';
import * as v1CoreRunStream from '../../functions/api/v1/core/runs/[id]/stream';
import { handleV7CoreEdgeRoute } from '../../functions/api/v1/core/v7_edge';
import * as v1FeedsStatus from '../../functions/api/v1/feeds/status';
import * as v1Invariants from '../../functions/api/v1/invariants';
import * as v1SecuritySbom from '../../functions/api/v1/security/sbom';
import * as v1Snapshot from '../../functions/api/v1/snapshot';
import * as v1TrafficLive from '../../functions/api/v1/traffic/live';
import * as v1HolidaysSource from '../../functions/api/v1/holidays/source';
import * as v1WorldGnssSafety from '../../functions/api/v1/world/gnss-safety';
import * as v1WorldShips from '../../functions/api/v1/world/ships';
import * as v1AisAegeanMarmara from '../../functions/api/v1/ais/aegean-marmara';
import * as v1AisHistoryCoverage from '../../functions/api/v1/ais/history/coverage';
import * as v1AisReplay from '../../functions/api/v1/ais/replay';
import * as v1AisTrack from '../../functions/api/v1/ais/track/[mmsi]';
import * as v1TrafficStraits from '../../functions/api/v1/traffic/straits';
import * as v1VaultCryptoStatus from '../../functions/api/v1/vault/crypto-status';
import * as v1VaultSelfTest from '../../functions/api/v1/vault/self-test';
import { handleCompanyApi } from '../../functions/api/v1/company/router';
import { handleEntitiesApi } from '../../functions/api/v1/entities/router';
import { handleMarketplaceApi } from '../../functions/api/v1/marketplace/router';
import { handleNegotiationApi } from '../../functions/api/v1/negotiation/router';
import { handleNotaryApi } from '../../functions/api/v1/notary/router';
import { handleWaitKillerApi } from '../../functions/api/v1/wait-killer/router';
import {
  handleInboxApi,
  handleInboundCompanyEmail,
  type ForwardableEmailMessageLike,
} from '../../functions/api/v1/inbox/router';
import { handleSavedFiltersApi } from '../../functions/api/v1/saved-filters/router';
import * as v1FleetImageTo3d from '../../functions/api/v1/fleet/image-to-3d';
import * as v1ImoHarvest from '../../functions/api/v1/fleet/imo/[imo]/harvest-and-forge';
import * as v1PhotoProxy from '../../functions/api/v1/fleet/photo-proxy';
import * as v1ImoIdentity from '../../functions/api/v1/fleet/imo/[imo]/identity';
import * as v1ImoOnboard from '../../functions/api/v1/fleet/imo/[imo]/onboard';
import * as v1PublicLivePreview from '../../functions/api/v1/fleet/public-live-preview';
import * as v1VesselPhotoAgent from '../../functions/api/v1/fleet/vessel-photo-agent';
import * as v1PhotoView from '../../functions/api/v1/fleet/photo-view';
import * as v1Ship3d from '../../functions/api/v1/fleet/ship3d';
import * as v1AiModels from '../../functions/api/v1/ai-models';
import * as v1Regulations from '../../functions/api/v1/regulations/country';
import * as v1PortEntryRequirements from '../../functions/api/v1/port-entry/requirements';
import * as v1PortEntryDecide from '../../functions/api/v1/port-entry/decide';
import * as v1Weather from '../../functions/api/v1/weather';
import * as v1SeaState from '../../functions/api/v1/sea-state';
import * as v1Flags from '../../functions/api/v1/flags';
import * as v1SeaTwinAccuracy from '../../functions/api/v1/sea-twin/accuracy';
import * as v1SeaTwinQueue from '../../functions/api/v1/sea-twin/queue';
import * as v1SeaTwinCongestion from '../../functions/api/v1/sea-twin/congestion';
import * as v1SeaTwinWindows from '../../functions/api/v1/sea-twin/windows';
import * as v1SeaTwinPortTwin from '../../functions/api/v1/sea-twin/port-twin';
import * as v1MarketGazette from '../../functions/api/v1/market/gazette';
import * as v1MarketImg from '../../functions/api/v1/market/img';
import * as v1StraitWatch from '../../functions/api/v1/traffic/strait-watch';
import * as v1StraitHistory from '../../functions/api/v1/traffic/strait-history';
import { recordStraitWatchCronTick } from '../../functions/api/v1/_strait_history_store';
import { recordAisHistoryCronTick } from '../../functions/api/v1/_ais_history';
import { runScheduledAgentsTick } from '../../functions/api/v1/agents/registry';
import * as v1Chokepoints from '../../functions/api/v1/traffic/chokepoints';
import * as v1PortActivity from '../../functions/api/v1/ports/activity';
import * as v1NavWarnings from '../../functions/api/v1/navwarnings';
import * as v1NetworkRegister from '../../functions/api/v1/network/register';
import * as v1NetworkIngest from '../../functions/api/v1/network/ingest';
import * as v1NetworkCoverage from '../../functions/api/v1/network/coverage';
import * as v1DesktopAlerts from '../../functions/api/v1/desktop/alerts';
import * as v1DesktopSync from '../../functions/api/v1/desktop/sync';
import * as v1DesktopStationRegister from '../../functions/api/v1/desktop/station/register';
import * as v1NetworkMyStations from '../../functions/api/v1/network/my-stations';
import * as v1VoyageEta from '../../functions/api/v1/voyage/eta';
import * as v1SeaLayers from '../../functions/api/v1/sea-layers/layer';
import * as v1Sentinel1GhostLights from '../../functions/api/v1/sea-layers/sentinel1-ghost-lights';
import { handleNightLightsTile } from '../../functions/api/v1/sea-layers/night-lights';
import { handleGroundTile } from '../../functions/api/v1/sea-layers/ground';
import * as vessels from '../../functions/api/vessels';
import { configureUpstreamGuard } from '../../functions/api/_upstream_guard';

interface WorkerEnv extends Required<PagesEnv> {}

interface WorkerExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
}

async function finishMethodResponse(method: string, response: Response): Promise<Response> {
  if (method === 'HEAD') {
    return new Response(null, {
      status: response.status,
      headers: response.headers,
    });
  }
  return response;
}

async function routeApiRequest(
  request: Request,
  env: WorkerEnv,
  pathname: string,
  executionCtx?: WorkerExecutionContext
): Promise<Response> {
  const method = request.method.toUpperCase();
  if (method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        Allow: 'GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS',
        'Cache-Control': 'no-store',
        'Cross-Origin-Resource-Policy': 'same-origin',
      },
    });
  }

  const ctx: PagesContext = {
    request,
    env,
    params: {},
    waitUntil: executionCtx ? (promise) => executionCtx.waitUntil(promise) : undefined,
  };

  // Company ecosystem: accounts, company profile, roles, manually entered fleet and photos.
  const companyResponse = await handleCompanyApi(request, env, pathname, ctx.waitUntil);
  if (companyResponse) return finishMethodResponse(method, companyResponse);

  // Port entity evidence chain: verified agents, authorities, derived views, DNS/meta claims, port-call-gated ratings.
  const entitiesResponse = await handleEntitiesApi(request, env, pathname);
  if (entitiesResponse) return finishMethodResponse(method, entitiesResponse);

  // Port-call RFQ marketplace, anonymised DA benchmarks, Final DA variance & one-port beachhead scoreboard.
  const marketplaceResponse = await handleMarketplaceApi(request, env, pathname);
  if (marketplaceResponse) return finishMethodResponse(method, marketplaceResponse);

  // Bilateral Port-Call Negotiation Room (K7 Phase 9: isolated private limits, single-use invite, dual SHA-256 lock).
  const negotiationResponse = await handleNegotiationApi(request, env, pathname);
  if (negotiationResponse) return finishMethodResponse(method, negotiationResponse);

  // Port-call Notary: published keys, company-scoped sealed records.
  const notaryResponse = await handleNotaryApi(request, env, pathname);
  if (notaryResponse) return finishMethodResponse(method, notaryResponse);

  // Wait Killer: company-scoped append-only immutable savings ledger.
  const waitKillerResponse = await handleWaitKillerApi(request, env, pathname);
  if (waitKillerResponse) return finishMethodResponse(method, waitKillerResponse);

  // Inbox-to-company-twin settings, .eml ingest & human review queue.
  const inboxResponse = await handleInboxApi(request, env, pathname);
  if (inboxResponse) return finishMethodResponse(method, inboxResponse);

  // Per-user saved filters in D1 (Prompt 27 Part A.3, max 20 per user).
  const savedFiltersResponse = await handleSavedFiltersApi(request, env, pathname);
  if (savedFiltersResponse) return finishMethodResponse(method, savedFiltersResponse);

  if (pathname === '/api/v1/flags') {
    if (method === 'GET' || method === 'HEAD') {
      return finishMethodResponse(method, await v1Flags.onRequestGet(ctx));
    }
    return jsonResponse({ error: 'METHOD_NOT_ALLOWED', method, path: pathname }, 405);
  }

  if (pathname === '/api/v1/sea-layers/sentinel1-ghost-lights') {
    if (method === 'GET' || method === 'HEAD') {
      return finishMethodResponse(method, await v1Sentinel1GhostLights.onRequestGet(ctx));
    }
    return jsonResponse({ error: 'METHOD_NOT_ALLOWED', method, path: pathname }, 405);
  }

  if (pathname === '/api/v1/sea-layers/sentinel2/preview') {
    if (method === 'GET' || method === 'HEAD') {
      return finishMethodResponse(method, await v1SeaLayers.onPreviewGet(ctx));
    }
    return jsonResponse({ error: 'METHOD_NOT_ALLOWED', method, path: pathname }, 405);
  }

  const nightLightsMatch = /^\/api\/v1\/sea-layers\/night-lights\/(\d+)\/(\d+)\/(\d+)$/.exec(pathname);
  if (nightLightsMatch) {
    if (method === 'GET' || method === 'HEAD') {
      return finishMethodResponse(
        method,
        await handleNightLightsTile(
          request,
          nightLightsMatch[1],
          nightLightsMatch[2],
          nightLightsMatch[3],
          fetch,
          ctx.waitUntil
        )
      );
    }
    return jsonResponse({ error: 'METHOD_NOT_ALLOWED', method, path: pathname }, 405);
  }

  const groundMatch = /^\/api\/v1\/sea-layers\/ground\/(\d+)\/(\d+)\/(\d+)$/.exec(pathname);
  if (groundMatch) {
    if (method === 'GET' || method === 'HEAD') {
      return finishMethodResponse(
        method,
        await handleGroundTile(request, groundMatch[1], groundMatch[2], groundMatch[3], fetch, ctx.waitUntil)
      );
    }
    return jsonResponse({ error: 'METHOD_NOT_ALLOWED', method, path: pathname }, 405);
  }

  const seaLayerMatch = /^\/api\/v1\/sea-layers\/([a-z0-9]+)$/.exec(pathname);
  if (seaLayerMatch) {
    if (method === 'GET' || method === 'HEAD') {
      return finishMethodResponse(method, await v1SeaLayers.onRequestGet(ctx, seaLayerMatch[1]!));
    }
    return jsonResponse({ error: 'METHOD_NOT_ALLOWED', method, path: pathname }, 405);
  }

  if (pathname === '/api/v1/sea-twin/accuracy') {
    if (method === 'GET' || method === 'HEAD') {
      return finishMethodResponse(method, await v1SeaTwinAccuracy.onRequestGet(ctx));
    }
    return jsonResponse({ error: 'METHOD_NOT_ALLOWED', method, path: pathname }, 405);
  }

  if (pathname === '/api/v1/sea-twin/queue') {
    if (method === 'GET' || method === 'HEAD') {
      return finishMethodResponse(method, await v1SeaTwinQueue.onRequestGet(ctx));
    }
    return jsonResponse({ error: 'METHOD_NOT_ALLOWED', method, path: pathname }, 405);
  }

  if (pathname === '/api/v1/sea-twin/congestion' || pathname === '/api/v1/sea-twin/windows') {
    if (method === 'GET' || method === 'HEAD') {
      const handler = pathname.endsWith('/congestion') ? v1SeaTwinCongestion : v1SeaTwinWindows;
      return finishMethodResponse(method, await handler.onRequestGet(ctx));
    }
    return jsonResponse({ error: 'METHOD_NOT_ALLOWED', method, path: pathname }, 405);
  }

  if (pathname === '/api/v1/sea-twin/port-twin') {
    if (method === 'GET' || method === 'HEAD') {
      return finishMethodResponse(method, await v1SeaTwinPortTwin.onRequestGet(ctx));
    }
    return jsonResponse({ error: 'METHOD_NOT_ALLOWED', method, path: pathname }, 405);
  }

  if (pathname === '/api/health') {
    if (method === 'GET' || method === 'HEAD') {
      return finishMethodResponse(method, await health.onRequestGet(ctx));
    }
    return jsonResponse({ error: 'METHOD_NOT_ALLOWED', method, path: pathname }, 405);
  }

  if (pathname === '/api/tiles/earth' || pathname.startsWith('/api/tiles/earth/')) {
    if (method === 'GET') return handleEarthTiles(request, fetch, ctx.waitUntil);
    return jsonResponse({ error: 'METHOD_NOT_ALLOWED', method, path: pathname }, 405);
  }

  if (pathname === '/api/tiles/basemap.pmtiles') {
    if (method === 'GET') return basemapPmtiles.onRequestGet(ctx);
    if (method === 'HEAD') return basemapPmtiles.onRequestHead(ctx);
    return jsonResponse({ error: 'METHOD_NOT_ALLOWED', method, path: pathname }, 405);
  }

  if (pathname === '/api/vessels') {
    if (method === 'GET' || method === 'HEAD') {
      return finishMethodResponse(method, await vessels.onRequestGet(ctx));
    }
    return jsonResponse({ error: 'METHOD_NOT_ALLOWED', method, path: pathname }, 405);
  }

  if (pathname === '/api/ports') {
    if (method === 'GET' || method === 'HEAD') {
      return finishMethodResponse(method, await ports.onRequestGet(ctx));
    }
    return jsonResponse({ error: 'METHOD_NOT_ALLOWED', method, path: pathname }, 405);
  }

  const geoMatch = /^\/api\/geo\/([^/]+)$/.exec(pathname);
  if (geoMatch) {
    if (method === 'GET' || method === 'HEAD') {
      const geoCtx: PagesContext<{ name: string }> = {
        request,
        env,
        params: { name: decodeURIComponent(geoMatch[1]) },
      };
      return finishMethodResponse(method, await geoByName.onRequestGet(geoCtx));
    }
    return jsonResponse({ error: 'METHOD_NOT_ALLOWED', method, path: pathname }, 405);
  }

  if (pathname === '/api/slm-status') {
    if (method === 'GET' || method === 'HEAD') {
      return finishMethodResponse(method, await slmStatus.onRequestGet(ctx));
    }
    return jsonResponse({ error: 'METHOD_NOT_ALLOWED', method, path: pathname }, 405);
  }

  if (pathname === '/api/slm-translate') {
    if (method === 'POST') {
      const refusal = await guardAiRequest(request, env.AI_RATE_LIMITER, 'translate');
      if (refusal) return refusal;
      return slmTranslate.onRequestPost(ctx);
    }
    return jsonResponse({ error: 'METHOD_NOT_ALLOWED', method, path: pathname }, 405);
  }

  if (pathname === '/api/glb-pipeline') {
    if (method === 'GET' || method === 'HEAD') {
      return finishMethodResponse(method, await glbPipeline.onRequestGet());
    }
    if (method === 'POST') return glbPipeline.onRequestPost(ctx);
    return jsonResponse({ error: 'METHOD_NOT_ALLOWED', method, path: pathname }, 405);
  }

  if (pathname === '/api/v1/agencies' || pathname === '/api/v1/agencies/discover') {
    if (method === 'GET' || method === 'HEAD' || method === 'POST') {
      return finishMethodResponse(method, await v1Agencies.onRequestGet(ctx));
    }
    return jsonResponse({ error: 'METHOD_NOT_ALLOWED', method, path: pathname }, 405);
  }

  if (pathname === '/api/v1/invariants') {
    if (method === 'GET' || method === 'HEAD') {
      return finishMethodResponse(method, await v1Invariants.onRequestGet(ctx));
    }
    return jsonResponse({ error: 'METHOD_NOT_ALLOWED', method, path: pathname }, 405);
  }

  if (pathname === '/api/v1/snapshot') {
    if (method === 'GET' || method === 'HEAD') {
      return finishMethodResponse(method, await v1Snapshot.onRequestGet(ctx));
    }
    return jsonResponse({ error: 'METHOD_NOT_ALLOWED', method, path: pathname }, 405);
  }

  if (pathname === '/api/v1/core/chat') {
    if (method === 'POST') {
      const refusal = await guardAiRequest(request, env.AI_RATE_LIMITER, 'chat');
      if (refusal) return refusal;
      return v1CoreChat.onRequestPost(ctx);
    }
    return jsonResponse({ error: 'METHOD_NOT_ALLOWED', method, path: pathname }, 405);
  }

  if (pathname.startsWith('/api/v1/core/v7/')) {
    const v7Resp = await handleV7CoreEdgeRoute(request, pathname);
    if (v7Resp) {
      return finishMethodResponse(method, v7Resp);
    }
  }

  if (pathname === '/api/v1/core/agents') {
    if (method === 'GET' || method === 'HEAD') {
      return finishMethodResponse(method, await v1CoreAgents.onRequestGet(ctx));
    }
    return jsonResponse({ error: 'METHOD_NOT_ALLOWED', method, path: pathname }, 405);
  }

  if (pathname === '/api/v1/core/dispatch') {
    if (method === 'POST') {
      return v1CoreDispatch.onRequestPost(ctx);
    }
    return jsonResponse({ error: 'METHOD_NOT_ALLOWED', method, path: pathname }, 405);
  }

  // Home screen: the day's briefing. GET reads the stored one; POST writes it with Workers AI once a day.
  if (pathname === '/api/v1/core/morning-brief') {
    if (method === 'GET' || method === 'HEAD') {
      return finishMethodResponse(method, await v1CoreMorningBrief.onRequestGet(ctx));
    }
    if (method === 'POST') {
      const refusal = await guardAiRequest(request, env.AI_RATE_LIMITER, 'morning-brief');
      if (refusal) return refusal;
      return v1CoreMorningBrief.onRequestPost(ctx);
    }
    return jsonResponse({ error: 'METHOD_NOT_ALLOWED', method, path: pathname }, 405);
  }

  const coreRunStreamMatch = /^\/api\/v1\/core\/runs\/([^/]+)\/stream$/.exec(pathname);
  if (coreRunStreamMatch) {
    if (method === 'GET' || method === 'HEAD') {
      const streamCtx: PagesContext<{ id: string }> = {
        request,
        env,
        params: { id: decodeURIComponent(coreRunStreamMatch[1]) },
        waitUntil: ctx.waitUntil,
      };
      return finishMethodResponse(method, await v1CoreRunStream.onRequestGet(streamCtx));
    }
    return jsonResponse({ error: 'METHOD_NOT_ALLOWED', method, path: pathname }, 405);
  }

  if (pathname === '/api/v1/core/brain/status') {
    if (method === 'GET' || method === 'HEAD') {
      return finishMethodResponse(
        method,
        jsonResponse({
          ok: true,
          core_name: 'CAELUS Çekirdek',
          core_name_en: 'CAELUS Core',
          core_name_el: 'Πυρήνας CAELUS',
          core_name_fr: 'Noyau CAELUS',
          mode: 'cloudflare_edge',
          airgap_strict: true,
          ollama_detected: false,
          llamacpp_detected: false,
          online_api_configured: Boolean(env.AI),
          ai_binding_active: Boolean(env.AI),
          max_steps_cap: 8,
          max_tokens_cap: 4096,
          tiers: {
            fast_local: {
              provider: env.AI ? 'cloudflare_workers_ai' : 'cloudflare_edge',
              model: env.AI ? '@cf/meta/llama-3.1-8b-instruct-fast' : 'caelus-edge-fast-slm',
              latency_ms: 2,
              role: 'fast_local',
            },
            reasoning: {
              provider: env.AI ? 'cloudflare_workers_ai+v7' : 'cloudflare_edge',
              model: 'caelus-neuro-symbolic-v7',
              latency_ms: 4,
              role: 'reasoning',
            },
          },
          timestamp_utc: new Date().toISOString(),
        })
      );
    }
    return jsonResponse({ error: 'METHOD_NOT_ALLOWED', method, path: pathname }, 405);
  }

  if (pathname === '/api/v1/core/metrics') {
    if (method === 'GET' || method === 'HEAD') {
      return finishMethodResponse(
        method,
        jsonResponse({
          ok: true,
          mode: 'cloudflare_edge',
          total_runs: 0,
          total_tokens_in: 0,
          total_tokens_out: 0,
          sha256_cache_hits: 0,
          sha256_cache_misses: 0,
          sha256_cache_hit_rate_pct: 0,
          max_steps_cap: 8,
          model_tiers: { fast_local_calls: 0, reasoning_calls: 0 },
          timestamp_utc: new Date().toISOString(),
        })
      );
    }
    return jsonResponse({ error: 'METHOD_NOT_ALLOWED', method, path: pathname }, 405);
  }

  if (pathname === '/api/v1/feeds/status') {
    if (method === 'GET' || method === 'HEAD') {
      return finishMethodResponse(method, await v1FeedsStatus.onRequestGet(ctx));
    }
    return jsonResponse({ error: 'METHOD_NOT_ALLOWED', method, path: pathname }, 405);
  }

  if (pathname === '/api/v1/security/sbom') {
    if (method === 'GET' || method === 'HEAD') {
      return finishMethodResponse(method, await v1SecuritySbom.onRequestGet(ctx));
    }
    return jsonResponse({ error: 'METHOD_NOT_ALLOWED', method, path: pathname }, 405);
  }

  if (pathname === '/api/v1/traffic/live') {
    if (method === 'GET' || method === 'HEAD') {
      return finishMethodResponse(method, await v1TrafficLive.onRequestGet(ctx));
    }
    return jsonResponse({ error: 'METHOD_NOT_ALLOWED', method, path: pathname }, 405);
  }

  if (pathname === '/api/v1/holidays/source') {
    if (method === 'GET' || method === 'HEAD') {
      return finishMethodResponse(method, await v1HolidaysSource.onRequestGet(ctx));
    }
    return jsonResponse({ error: 'METHOD_NOT_ALLOWED', method, path: pathname }, 405);
  }

  if (pathname === '/api/v1/world/ships') {
    if (method === 'GET' || method === 'HEAD') {
      return finishMethodResponse(method, await v1WorldShips.onRequestGet(ctx));
    }
    return jsonResponse({ error: 'METHOD_NOT_ALLOWED', method, path: pathname }, 405);
  }

  if (pathname === '/api/v1/world/gnss-safety') {
    if (method === 'GET' || method === 'HEAD') {
      return finishMethodResponse(method, await v1WorldGnssSafety.onRequestGet(ctx));
    }
    return jsonResponse({ error: 'METHOD_NOT_ALLOWED', method, path: pathname }, 405);
  }

  if (pathname === '/api/v1/ais/aegean-marmara') {
    if (method === 'GET' || method === 'HEAD') {
      return finishMethodResponse(method, await v1AisAegeanMarmara.onRequestGet(ctx));
    }
    return jsonResponse({ error: 'METHOD_NOT_ALLOWED', method, path: pathname }, 405);
  }

  if (pathname === '/api/v1/ais/history/coverage') {
    if (method === 'GET' || method === 'HEAD') {
      return finishMethodResponse(method, await v1AisHistoryCoverage.onRequestGet(ctx));
    }
    return jsonResponse({ error: 'METHOD_NOT_ALLOWED', method, path: pathname }, 405);
  }

  if (pathname === '/api/v1/ais/replay') {
    if (method === 'GET' || method === 'HEAD') {
      return finishMethodResponse(method, await v1AisReplay.onRequestGet(ctx));
    }
    return jsonResponse({ error: 'METHOD_NOT_ALLOWED', method, path: pathname }, 405);
  }

  const aisTrackMatch = /^\/api\/v1\/ais\/track\/([^/]+)$/.exec(pathname);
  if (aisTrackMatch) {
    if (method === 'GET' || method === 'HEAD') {
      const trackCtx: PagesContext<{ mmsi: string }> = {
        request,
        env,
        params: { mmsi: decodeURIComponent(aisTrackMatch[1]) },
        waitUntil: ctx.waitUntil,
      };
      return finishMethodResponse(method, await v1AisTrack.onRequestGet(trackCtx));
    }
    return jsonResponse({ error: 'METHOD_NOT_ALLOWED', method, path: pathname }, 405);
  }

  if (pathname === '/api/v1/network/stations/register') {
    if (method === 'POST') {
      return v1NetworkRegister.onRequestPost(ctx);
    }
    return jsonResponse({ error: 'METHOD_NOT_ALLOWED', method, path: pathname }, 405);
  }

  if (pathname === '/api/v1/network/ingest') {
    if (method === 'POST') {
      return v1NetworkIngest.onRequestPost(ctx);
    }
    return jsonResponse({ error: 'METHOD_NOT_ALLOWED', method, path: pathname }, 405);
  }

  if (pathname === '/api/v1/network/coverage') {
    if (method === 'GET' || method === 'HEAD') {
      return finishMethodResponse(method, await v1NetworkCoverage.onRequestGet(ctx));
    }
    return jsonResponse({ error: 'METHOD_NOT_ALLOWED', method, path: pathname }, 405);
  }

  if (pathname === '/api/v1/network/my-stations') {
    if (method === 'GET' || method === 'HEAD') {
      return finishMethodResponse(method, await v1NetworkMyStations.onRequestGet(ctx));
    }
    return jsonResponse({ error: 'METHOD_NOT_ALLOWED', method, path: pathname }, 405);
  }

  if (pathname === '/api/v1/desktop/alerts') {
    if (method === 'GET' || method === 'HEAD') {
      return finishMethodResponse(method, await v1DesktopAlerts.onRequestGet(ctx));
    }
    return jsonResponse({ error: 'METHOD_NOT_ALLOWED', method, path: pathname }, 405);
  }

  if (pathname === '/api/v1/desktop/sync') {
    if (method === 'POST') {
      return v1DesktopSync.onRequestPost(ctx);
    }
    return jsonResponse({ error: 'METHOD_NOT_ALLOWED', method, path: pathname }, 405);
  }

  if (pathname === '/api/v1/desktop/station/register') {
    if (method === 'POST') {
      return v1DesktopStationRegister.onRequestPost(ctx);
    }
    return jsonResponse(
      { error: 'METHOD_NOT_ALLOWED', method, path: pathname },
      405,
      { Vary: 'Cookie', 'Cache-Control': 'no-store' }
    );
  }

  if (pathname === '/api/v1/traffic/straits') {
    if (method === 'GET' || method === 'HEAD') {
      return finishMethodResponse(method, await v1TrafficStraits.onRequestGet(ctx));
    }
    return jsonResponse({ error: 'METHOD_NOT_ALLOWED', method, path: pathname }, 405);
  }

  if (pathname === '/api/v1/vault/crypto-status') {
    if (method === 'GET' || method === 'HEAD') {
      return finishMethodResponse(method, await v1VaultCryptoStatus.onRequestGet(ctx));
    }
    return jsonResponse({ error: 'METHOD_NOT_ALLOWED', method, path: pathname }, 405);
  }

  if (pathname === '/api/v1/vault/self-test') {
    if (method === 'POST' || method === 'GET') {
      return v1VaultSelfTest.onRequest(ctx);
    }
    return jsonResponse({ error: 'METHOD_NOT_ALLOWED', method, path: pathname }, 405);
  }

  if (pathname === '/api/v1/research/query') {
    if (method === 'GET' || method === 'POST') {
      const reqUrl = new URL(request.url);
      const q = (reqUrl.searchParams.get('q') || '').trim();
      return jsonResponse({
        ok: true,
        query: q,
        mode: 'local_verified_sources',
        citations: [],
        fetched_at: new Date().toISOString(),
        source_mode: 'cloudflare_edge',
      });
    }
    return jsonResponse({ error: 'METHOD_NOT_ALLOWED', method, path: pathname }, 405);
  }

  if (pathname === '/api/v1/weather') {
    if (method === 'GET' || method === 'HEAD') {
      return finishMethodResponse(method, await v1Weather.onRequestGet(ctx));
    }
    return jsonResponse({ error: 'METHOD_NOT_ALLOWED', method, path: pathname }, 405);
  }

  if (pathname === '/api/v1/market/gazette') {
    if (method === 'GET' || method === 'HEAD') {
      return finishMethodResponse(method, await v1MarketGazette.onRequestGet(ctx));
    }
    return jsonResponse({ error: 'METHOD_NOT_ALLOWED', method, path: pathname }, 405);
  }

  if (pathname === '/api/v1/market/img') {
    if (method === 'GET' || method === 'HEAD') {
      return finishMethodResponse(method, await v1MarketImg.onRequestGet(ctx));
    }
    return jsonResponse({ error: 'METHOD_NOT_ALLOWED', method, path: pathname }, 405);
  }

  if (pathname === '/api/v1/traffic/strait-watch') {
    if (method === 'GET' || method === 'HEAD') {
      return finishMethodResponse(method, await v1StraitWatch.onRequestGet(ctx));
    }
    return jsonResponse({ error: 'METHOD_NOT_ALLOWED', method, path: pathname }, 405);
  }

  if (pathname === '/api/v1/traffic/strait-history') {
    if (method === 'GET' || method === 'HEAD') {
      return finishMethodResponse(method, await v1StraitHistory.onRequestGet(ctx));
    }
    return jsonResponse({ error: 'METHOD_NOT_ALLOWED', method, path: pathname }, 405);
  }

  if (pathname === '/api/v1/traffic/chokepoints') {
    if (method === 'GET' || method === 'HEAD') {
      return finishMethodResponse(method, await v1Chokepoints.onRequestGet(ctx));
    }
    return jsonResponse({ error: 'METHOD_NOT_ALLOWED', method, path: pathname }, 405);
  }

  if (pathname === '/api/v1/ports/activity') {
    if (method === 'GET' || method === 'HEAD') {
      return finishMethodResponse(method, await v1PortActivity.onRequestGet(ctx));
    }
    return jsonResponse({ error: 'METHOD_NOT_ALLOWED', method, path: pathname }, 405);
  }

  if (pathname === '/api/v1/navwarnings') {
    if (method === 'GET' || method === 'HEAD') {
      return finishMethodResponse(method, await v1NavWarnings.onRequestGet(ctx));
    }
    return jsonResponse({ error: 'METHOD_NOT_ALLOWED', method, path: pathname }, 405);
  }

  if (pathname === '/api/v1/sea-state') {
    if (method === 'GET' || method === 'HEAD') {
      return finishMethodResponse(method, await v1SeaState.onRequestGet(ctx));
    }
    return jsonResponse({ error: 'METHOD_NOT_ALLOWED', method, path: pathname }, 405);
  }

  if (pathname === '/api/v1/voyage/eta') {
    if (method === 'GET' || method === 'HEAD') {
      return finishMethodResponse(method, await v1VoyageEta.onRequestGet(ctx));
    }
    return jsonResponse({ error: 'METHOD_NOT_ALLOWED', method, path: pathname }, 405);
  }

  if (pathname === '/api/v1/port-entry/requirements') {
    if (method === 'GET' || method === 'HEAD') {
      return finishMethodResponse(method, await v1PortEntryRequirements.onRequestGet(ctx));
    }
    return jsonResponse({ error: 'METHOD_NOT_ALLOWED', method, path: pathname }, 405);
  }

  if (pathname === '/api/v1/port-entry/decide') {
    if (method === 'GET' || method === 'HEAD') {
      return finishMethodResponse(method, await v1PortEntryDecide.onRequestGet());
    }
    if (method === 'POST') {
      return v1PortEntryDecide.onRequestPost(ctx);
    }
    return jsonResponse({ error: 'METHOD_NOT_ALLOWED', method, path: pathname }, 405);
  }

  if (pathname === '/api/v1/regulations/country') {
    if (method === 'GET' || method === 'HEAD') {
      return finishMethodResponse(method, await v1Regulations.onRequestGet(ctx));
    }
    return jsonResponse({ error: 'METHOD_NOT_ALLOWED', method, path: pathname }, 405);
  }

  if (pathname === '/api/v1/fleet/image-to-3d') {
    if (method === 'POST') {
      const blocked = await guardPaidEndpoint(ctx, 'image3d');
      if (blocked) return blocked;
      return v1FleetImageTo3d.onRequestPost(ctx);
    }
    return jsonResponse({ error: 'METHOD_NOT_ALLOWED', method, path: pathname }, 405);
  }

  if (pathname === '/api/v1/fleet/photo-proxy') {
    if (method === 'GET' || method === 'HEAD') {
      return finishMethodResponse(method, await v1PhotoProxy.onRequestGet(ctx));
    }
    return jsonResponse({ error: 'METHOD_NOT_ALLOWED', method, path: pathname }, 405);
  }

  if (pathname.startsWith('/api/v1/ai-models/')) {
    if (method === 'GET' || method === 'HEAD') return finishMethodResponse(method, await v1AiModels.onRequestGet(ctx));
    return jsonResponse({ error: 'METHOD_NOT_ALLOWED', method, path: pathname }, 405);
  }

  if (pathname === '/api/v1/fleet/ship3d' || pathname.startsWith('/api/v1/fleet/ship3d/')) {
    // POST /api/v1/fleet/ship3d enforces guardPaidEndpoint(ctx, 'ship3d') inside onRequestPost;
    // GET polling and /jobs/* OIDC/company-member routes are handled by handleShip3dApi.
    const ship3dResp = await v1Ship3d.handleShip3dApi(request, env, pathname);
    if (ship3dResp) return finishMethodResponse(method, ship3dResp);
    return jsonResponse({ error: 'METHOD_NOT_ALLOWED', method, path: pathname }, 405);
  }

  if (pathname === '/api/v1/fleet/photo-view') {
    if (method === 'POST') {
      const blocked = await guardPaidEndpoint(ctx, 'vision');
      if (blocked) return blocked;
      return v1PhotoView.onRequestPost(ctx);
    }
    return jsonResponse({ error: 'METHOD_NOT_ALLOWED', method, path: pathname }, 405);
  }

  if (pathname === '/api/v1/fleet/vessel-photo-agent') {
    if (method === 'GET' || method === 'HEAD' || method === 'POST') {
      const blocked = await guardPaidEndpoint(ctx, 'fleet');
      if (blocked) return finishMethodResponse(method, blocked);
      return finishMethodResponse(method, await v1VesselPhotoAgent.onRequest(ctx));
    }
    return jsonResponse({ error: 'METHOD_NOT_ALLOWED', method, path: pathname }, 405);
  }

  // First-run card: live AIS ships with a photo, shown while the user has no fleet yet.
  if (pathname === '/api/v1/fleet/public-live-preview') {
    if (method === 'GET' || method === 'HEAD') {
      const blocked = await guardPaidEndpoint(ctx, 'fleet');
      if (blocked) return finishMethodResponse(method, blocked);
      return finishMethodResponse(method, await v1PublicLivePreview.onRequestGet(ctx));
    }
    return jsonResponse({ error: 'METHOD_NOT_ALLOWED', method, path: pathname }, 405);
  }

  // "Add your first ship in 30 seconds": fills the ship form from public registries by IMO number.
  const imoOnboardMatch = /^\/api\/v1\/fleet\/imo\/(\d{7})\/onboard$/.exec(pathname);
  if (imoOnboardMatch) {
    if (method === 'GET' || method === 'HEAD') {
      const blocked = await guardPaidEndpoint(ctx, 'fleet');
      if (blocked) return finishMethodResponse(method, blocked);
      const onboardCtx: PagesContext<{ imo: string }> = {
        request,
        env,
        params: { imo: imoOnboardMatch[1] },
        waitUntil: ctx.waitUntil,
      };
      return finishMethodResponse(method, await v1ImoOnboard.onRequestGet(onboardCtx as unknown as PagesContext));
    }
    return jsonResponse({ error: 'METHOD_NOT_ALLOWED', method, path: pathname }, 405);
  }

  const imoIdentityMatch = /^\/api\/v1\/fleet\/imo\/(\d{7})\/identity$/.exec(pathname);
  if (imoIdentityMatch) {
    if (method === 'GET' || method === 'HEAD') {
      const identityCtx: PagesContext<{ imo: string }> = { request, env, params: { imo: imoIdentityMatch[1] } };
      return finishMethodResponse(method, await v1ImoIdentity.onRequestGet(identityCtx as unknown as PagesContext));
    }
    return jsonResponse({ error: 'METHOD_NOT_ALLOWED', method, path: pathname }, 405);
  }

  const imoHarvestMatch = /^\/api\/v1\/fleet\/imo\/(\d{7})\/harvest-and-forge$/.exec(pathname);
  if (imoHarvestMatch) {
    if (method === 'POST') {
      const blocked = await guardPaidEndpoint(ctx, 'fleet');
      if (blocked) return blocked;
      const harvestCtx: PagesContext<{ imo: string }> = {
        request,
        env,
        params: { imo: imoHarvestMatch[1] },
      };
      return v1ImoHarvest.onRequestPost(harvestCtx as unknown as PagesContext);
    }
    return jsonResponse({ error: 'METHOD_NOT_ALLOWED', method, path: pathname }, 405);
  }
  return jsonResponse({ error: 'API_ROUTE_NOT_FOUND', path: pathname }, 404);
}

/**
 * Prompt 18.4: every API response carries `X-Request-Id` (Cloudflare's ray id when present, so the
 * id matches the Workers Logs entry), and one structured log line per request records it.
 */
export function requestIdFor(request: Request): string {
  const ray = request.headers.get('cf-ray');
  if (ray && /^[A-Za-z0-9-]{8,64}$/.test(ray)) return ray;
  return crypto.randomUUID();
}

export function withRequestId(response: Response, requestId: string): Response {
  try {
    response.headers.set('X-Request-Id', requestId);
    return response;
  } catch {
    // Headers of a fetched response are immutable: copy it.
    const copy = new Response(response.body, response);
    copy.headers.set('X-Request-Id', requestId);
    return copy;
  }
}

export default {
  async fetch(
    request: Request,
    env: WorkerEnv,
    executionCtx?: WorkerExecutionContext
  ): Promise<Response> {
    const url = new URL(request.url);
    const pathname = url.pathname.length > 1 ? url.pathname.replace(/\/+$/, '') : url.pathname;

    if (pathname === '/api' || pathname.startsWith('/api/')) {
      const requestId = requestIdFor(request);
      const startedAt = Date.now();
      configureUpstreamGuard({
        db: env.DB,
        waitUntil: executionCtx ? (promise) => executionCtx.waitUntil(promise) : undefined,
      });
      let response: Response;
      try {
        response = await routeApiRequest(request, env, pathname, executionCtx);
      } catch (err) {
        console.error(
          JSON.stringify({
            level: 'error',
            event: 'caelus_edge_api_error',
            request_id: requestId,
            path: pathname,
            method: request.method,
            message: err instanceof Error ? err.message : String(err),
          })
        );
        response = jsonResponse({ error: 'EDGE_INTERNAL_ERROR', path: pathname, request_id: requestId }, 500);
      }
      const tagged = withRequestId(response, requestId);
      console.log(
        JSON.stringify({
          level: tagged.status >= 500 ? 'error' : 'info',
          event: 'caelus_api_request',
          request_id: requestId,
          method: request.method,
          path: pathname,
          status: tagged.status,
          duration_ms: Date.now() - startedAt,
        })
      );
      return tagged;
    }

    return env.ASSETS.fetch(request);
  },

  async scheduled(
    controller: { cron?: string; scheduledTime?: number },
    env: WorkerEnv,
    executionCtx?: { waitUntil(promise: Promise<unknown>): void }
  ): Promise<void> {
    const nowMs =
      typeof controller?.scheduledTime === 'number' && Number.isFinite(controller.scheduledTime)
        ? controller.scheduledTime
        : Date.now();
    const task = Promise.allSettled([
      recordStraitWatchCronTick(env, { nowMs }).catch((err) => {
        console.error(
          JSON.stringify({
            level: 'error',
            event: 'caelus_strait_history_cron_error',
            message: err instanceof Error ? err.message : String(err),
          })
        );
      }),
      recordAisHistoryCronTick(env, { nowMs }).catch((err) => {
        console.error(
          JSON.stringify({
            level: 'error',
            event: 'caelus_ais_history_cron_error',
            message: err instanceof Error ? err.message : String(err),
          })
        );
      }),
      runScheduledAgentsTick(env, { nowMs }).catch((err) => {
        console.error(
          JSON.stringify({
            level: 'error',
            event: 'caelus_sea_memory_agents_cron_error',
            message: err instanceof Error ? err.message : String(err),
          })
        );
      }),
    ]);
    if (executionCtx?.waitUntil) {
      executionCtx.waitUntil(task);
    } else {
      await task;
    }
  },

  async email(
    message: ForwardableEmailMessageLike,
    env: WorkerEnv,
    executionCtx?: { waitUntil(promise: Promise<unknown>): void }
  ): Promise<void> {
    const task = handleInboundCompanyEmail(message, env).catch((err) => {
      console.error(
        JSON.stringify({
          level: 'error',
          event: 'caelus_inbox_email_worker_error',
          to: message.to,
          message: err instanceof Error ? err.message : String(err),
        })
      );
      message.setReject('CAELUS inbox internal error');
    });
    if (executionCtx?.waitUntil) {
      executionCtx.waitUntil(task);
    } else {
      await task;
    }
  },
};
