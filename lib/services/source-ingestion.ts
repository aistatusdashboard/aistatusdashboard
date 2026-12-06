import { narrowToComponents } from '@/lib/utils/narrow-components';
import sourcesConfig from '@/lib/data/sources.json';
import appsConfig from '@/lib/casual/apps.json';
import { getDb } from '@/lib/db/firestore';
import { log } from '@/lib/utils/logger';
import { pingIndexNow } from '@/lib/utils/indexnow';
import { FieldValue, Timestamp } from 'firebase-admin/firestore';

const APP_ID_BY_PROVIDER = new Map<string, string>(
  (appsConfig.apps as Array<{ id: string; providerId: string }>).map((app) => [app.providerId, app.id])
);
import type {
  NormalizedSeverity,
  SourceDefinition,
  PlatformType,
  NormalizedProviderSummary,
  NormalizedComponent,
  NormalizedIncident,
  NormalizedMaintenance,
  SourceFetchResult,
} from '@/lib/types/ingestion';
import { detectPlatform } from '@/lib/utils/platform-detect';
import {
  normalizeSeverity,
  parseStatuspageComponents,
  parseStatuspageIncidents,
  parseStatuspageMaintenances,
  parseInstatusSummary,
  parseGoogleCloudIncidents,
  parseRssIncidents,
  parseCachetComponents,
  parseCachetIncidents,
  parseStatusIo,
  parseBetterstackIndex,
} from '@/lib/utils/platform-parsers';
import { parseHtmlResponse, parseMetaStatusResponse } from '@/lib/utils/status-parsers';
import { sourceRegistryService } from '@/lib/services/source-registry';
import { parseFlashcatActive, parseFlashcatChange } from '@/lib/utils/flashcat-parser';
import { parseRootlySnapshot } from '@/lib/utils/rootly-parser';
import { readFeedSnapshot, writeFeedSnapshot, type BrowserFeedSnapshot } from '@/lib/services/feed-snapshots';
import { snapshotFromRootlyHtml } from '@/lib/utils/rootly-html';
import { appStatusesFor, incidentScopeApps, scopedAppsForProvider } from '@/lib/services/app-scope';
import { parseIncidentIoIncident, parseIncidentIoSummary } from '@/lib/utils/incidentio-parser';
import { getGcpProductCatalog } from '@/lib/services/gcp-product-catalog';
import { filterGoogleCloudIncidentsForAi, GOOGLE_AI_KEYWORDS } from '@/lib/utils/google-cloud';

// Ingest re-reads every feed in full every 5 minutes, and feeds return their
// whole recent history. Upserting all of it unconditionally rewrote ~1,300
// unchanged documents per run (~390k Firestore writes/day). We remember what
// we last wrote for each document and skip writes whose content is identical.
// A process restart clears this, which simply costs one full write cycle.
const lastWrittenSignatures = new Map<string, string>();
const MAX_TRACKED_SIGNATURES = 20_000;

// How many sources to fetch at once inside one ingest cycle.
const INGEST_CONCURRENCY = 8;

function hasChangedSinceLastWrite(docId: string, source: unknown): boolean {
  let signature: string;
  try {
    signature = JSON.stringify(source);
  } catch {
    return true; // Unserializable payload: always write.
  }
  if (lastWrittenSignatures.get(docId) === signature) return false;
  if (lastWrittenSignatures.size >= MAX_TRACKED_SIGNATURES) {
    const oldest = lastWrittenSignatures.keys().next().value;
    if (oldest !== undefined) lastWrittenSignatures.delete(oldest);
  }
  lastWrittenSignatures.set(docId, signature);
  return true;
}

// AtlassianEdge (Atlassian Statuspage's CDN) bot-walls datacenter egress IPs
// whose requests don't look like a real browser. A bare UA got us blocked within
// hours; send the full set of headers a real Chrome sends so the request clears
// the wall from a server IP too. (Vercel-hosted status pages never cared.)
const DEFAULT_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0.0.0 Safari/537.36',
  Accept: 'application/json, text/plain, */*',
  'Accept-Language': 'en-US,en;q=0.9',
  'Accept-Encoding': 'gzip, deflate, br',
  'Cache-Control': 'no-cache',
  'Sec-Ch-Ua': '"Chromium";v="129", "Not=A?Brand";v="8", "Google Chrome";v="129"',
  'Sec-Ch-Ua-Mobile': '?0',
  'Sec-Ch-Ua-Platform': '"Windows"',
  'Sec-Fetch-Dest': 'empty',
  'Sec-Fetch-Mode': 'cors',
  'Sec-Fetch-Site': 'same-origin',
};

// One plain request to a provider's public endpoint, judged by status code.
// Exported so the status check reads the same endpoint the same way.
export async function probeEndpoint(
  url: string,
  expected: number[]
): Promise<{ status: NormalizedSeverity; description: string; httpStatus?: number }> {
  try {
    const response = await fetch(url, {
      headers: { 'User-Agent': BROWSER_USER_AGENT, Accept: '*/*' },
      cache: 'no-store',
      redirect: 'follow',
      signal: AbortSignal.timeout(20_000),
    });
    if (expected.includes(response.status)) {
      return { status: 'operational', description: `Public endpoint answered HTTP ${response.status}`, httpStatus: response.status };
    }
    return { status: 'major_outage', description: `Public endpoint returned HTTP ${response.status}`, httpStatus: response.status };
  } catch (error) {
    const reason = error instanceof Error ? error.name === 'TimeoutError' ? 'timed out' : error.message : String(error);
    return { status: 'major_outage', description: `Public endpoint did not answer (${reason})` };
  }
}

const BROWSER_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36';

// Jina's reader renders a URL in a real browser and returns the result to a
// plain GET (20 requests/min without a key; we make two every five minutes).
const RENDER_ENDPOINT = process.env.RENDER_ENDPOINT || 'https://r.jina.ai/';

// Our Cloudflare Worker proxy (runs on Cloudflare's network, which Atlassian
// Statuspage does NOT block — unlike our App Hosting datacenter IP). Free up to
// 100k req/day, no token metering, no bot challenge. Used for the Statuspage
// feeds flagged with metadata.proxy. Override with STATUSPAGE_PROXY_URL if the
// worker is ever moved. buildProxyUrl wraps a target statuspage URL for it.
const STATUSPAGE_PROXY_URL =
  process.env.STATUSPAGE_PROXY_URL || 'https://aistatus-proxy.aistatus-khs.workers.dev';
const buildProxyUrl = (target: string) => `${STATUSPAGE_PROXY_URL}/?url=${encodeURIComponent(target)}`;

// Any Statuspage feed can get its datacenter IP blocked by AtlassianEdge, not
// just the ones we've seen break — so instead of a hand-maintained allow-list we
// auto-detect: a feed whose direct fetch comes back blocked is routed through the
// Cloudflare Worker and remembered here, so we don't re-probe (and re-trigger) the
// block every cycle. We re-try direct after this window in case the block lifted.
const WORKER_PREFERRED_TTL_MS = 60 * 60 * 1000;
const workerPreferred = new Map<string, number>();
function shouldPreferWorker(source: SourceDefinition): boolean {
  if (source.metadata?.proxy) return true; // explicit hint: skip the first failed probe
  const until = workerPreferred.get(source.id) || 0;
  return until > Date.now();
}
// Fetch a statuspage JSON resource with automatic worker failover. Direct first
// (free) unless we already know this feed is blocked; on a block, fail over to
// the worker and remember it. Worker-preferred feeds try the worker first and
// fall back to direct in case the block has lifted or the worker is down.
async function fetchStatuspageResource(
  source: SourceDefinition,
  directUrl: string,
  key: string
): Promise<SourceFetchResult> {
  const blocked = (r: SourceFetchResult) => !r.ok || !r.json;
  if (shouldPreferWorker(source)) {
    const viaWorker = await fetchWithCache(key, buildProxyUrl(directUrl), source.providerId, 'statuspage');
    if (!blocked(viaWorker)) return viaWorker;
    const direct = await fetchWithCache(`${key}:direct`, directUrl, source.providerId, 'statuspage');
    if (!blocked(direct)) {
      workerPreferred.delete(source.id); // direct works again — stop preferring the worker
      return direct;
    }
    return viaWorker;
  }
  const direct = await fetchWithCache(key, directUrl, source.providerId, 'statuspage');
  if (!blocked(direct)) return direct;
  const viaWorker = await fetchWithCache(`${key}:proxy`, buildProxyUrl(directUrl), source.providerId, 'statuspage');
  if (!blocked(viaWorker)) {
    workerPreferred.set(source.id, Date.now() + WORKER_PREFERRED_TTL_MS);
    return viaWorker;
  }
  return direct;
}

async function fetchRendered(url: string): Promise<string> {
  const attempt = (useKey: boolean) => {
    const headers: Record<string, string> = { ...DEFAULT_HEADERS, 'X-Return-Format': 'html' };
    // A key lifts the 20 req/min keyless limit. But keys run out of balance, so
    // if the keyed call is rejected for auth/quota reasons, retry keyless rather
    // than let the feed go dark.
    if (useKey && process.env.JINA_API_KEY) headers['Authorization'] = `Bearer ${process.env.JINA_API_KEY}`;
    return fetch(`${RENDER_ENDPOINT}${url}`, { headers, cache: 'no-store', signal: AbortSignal.timeout(60_000) });
  };
  let response = await attempt(true);
  if (!response.ok && [401, 402, 429].includes(response.status) && process.env.JINA_API_KEY) {
    response = await attempt(false);
  }
  if (!response.ok) throw new Error(`renderer returned HTTP ${response.status} for ${url}`);
  return response.text();
}

function computeProviderStatus(
  components: NormalizedComponent[],
  incidents: NormalizedIncident[],
  maintenances: NormalizedMaintenance[]
) {
  const activeIncidents = incidents.filter((incident) => {
    if (incident.resolvedAt) return false;
    return !['resolved', 'completed', 'cancelled'].includes(incident.status);
  });
  const activeMaintenances = maintenances.filter((maintenance) => {
    if (maintenance.completedAt) return false;
    return !['resolved', 'completed', 'cancelled'].includes(maintenance.status);
  });

  const severities = [
    ...components.map((c) => c.status),
    ...activeIncidents.map((i) => i.severity),
    ...activeMaintenances.map((m) => m.severity),
  ];

  if (severities.includes('major_outage')) return 'major_outage';
  if (severities.includes('partial_outage')) return 'partial_outage';
  if (severities.includes('degraded')) return 'degraded';
  if (severities.includes('maintenance')) return 'maintenance';
  if (severities.includes('operational')) return 'operational';
  if (
    activeIncidents.length === 0 &&
    activeMaintenances.length === 0 &&
    components.length === 0 &&
    (incidents.length > 0 || maintenances.length > 0)
  ) {
    return 'operational';
  }
  return 'unknown';
}

function summarizeEvidence(
  components: NormalizedComponent[],
  incidents: NormalizedIncident[],
  maintenances: NormalizedMaintenance[]
) {
  const activeIncidents = incidents.filter((incident) => {
    if (incident.resolvedAt) return false;
    return !['resolved', 'completed', 'cancelled'].includes(incident.status);
  });
  const activeMaintenances = maintenances.filter((maintenance) => {
    if (maintenance.completedAt) return false;
    return !['resolved', 'completed', 'cancelled'].includes(maintenance.status);
  });
  const degradedComponents = components.filter((component) =>
    ['degraded', 'partial_outage', 'major_outage', 'down', 'maintenance'].includes(component.status)
  );
  return {
    activeIncidentCount: activeIncidents.length,
    activeMaintenanceCount: activeMaintenances.length,
    degradedComponentCount: degradedComponents.length,
  };
}

async function fetchWithCache(
  sourceId: string,
  url: string,
  providerId?: string,
  platform?: PlatformType
): Promise<SourceFetchResult> {
  const meta = await sourceRegistryService.getEntry(sourceId);
  const headers: Record<string, string> = { ...DEFAULT_HEADERS };
  // When fetching through the r.jina.ai reader proxy, ask for the raw upstream
  // body (not the reader's markdown wrapper) so JSON APIs parse unchanged.
  if (url.startsWith('https://r.jina.ai/')) {
    headers['X-Return-Format'] = 'text';
    if (process.env.JINA_API_KEY) headers['Authorization'] = `Bearer ${process.env.JINA_API_KEY}`;
  }
  // Authenticate to our Cloudflare statuspage proxy so it isn't an open endpoint.
  if (url.startsWith(STATUSPAGE_PROXY_URL) && process.env.STATUSPAGE_PROXY_KEY) {
    headers['X-Proxy-Key'] = process.env.STATUSPAGE_PROXY_KEY;
  }
  if (meta?.etag) headers['If-None-Match'] = meta.etag;
  if (meta?.lastModified) headers['If-Modified-Since'] = meta.lastModified;

  try {
    const response = await fetch(url, {
      headers,
      cache: 'no-store',
    });
    const etag = response.headers.get('etag');
    const lastModified = response.headers.get('last-modified');

    if (response.status === 304) {
      const cachedPayload = await sourceRegistryService.getLatestPayload(sourceId);
      const body = cachedPayload?.body || undefined;
      const cachedContentType = cachedPayload?.headers?.['content-type'] || '';
      let json: any = null;
      if (body && (cachedContentType.includes('application/json') || body.trim().startsWith('{') || body.trim().startsWith('['))) {
        try {
          json = JSON.parse(body);
        } catch {
          json = null;
        }
      }

      if (!body) {
        try {
          const fallback = await fetch(url, { headers: DEFAULT_HEADERS, cache: 'no-store' });
          const fallbackBody = await fallback.text();
          let fallbackJson: any = null;
          if (
            fallbackBody.trim() &&
            (
              (fallback.headers.get('content-type') || '').includes('application/json') ||
              fallbackBody.trim().startsWith('{') ||
              fallbackBody.trim().startsWith('[')
            )
          ) {
            try {
              fallbackJson = JSON.parse(fallbackBody);
            } catch {
              fallbackJson = null;
            }
          }
          return {
            ok: fallback.ok,
            statusCode: fallback.status,
            body: fallbackBody,
            json: fallbackJson,
          };
        } catch {
          return { ok: true, statusCode: 304 };
        }
      }

      await sourceRegistryService.upsertEntry({
        sourceId,
        providerId: providerId || meta?.providerId || '',
        platform: platform || meta?.platform || 'unknown',
        etag: etag || meta?.etag || null,
        lastModified: lastModified || meta?.lastModified || null,
        lastStatusCode: response.status,
        lastFetchedAt: new Date().toISOString(),
      });
      return { ok: true, statusCode: 304, body, json };
    }

    const contentType = response.headers.get('content-type') || '';
    const body = await response.text();
    let json: any = null;
    if (body.trim()) {
      if (contentType.includes('application/json') || body.trim().startsWith('{') || body.trim().startsWith('[')) {
        try {
          json = JSON.parse(body);
        } catch {
          json = null;
        }
      }
    }

    await sourceRegistryService.recordPayload(sourceId, response.status, body, {
      'content-type': contentType,
    });

    await sourceRegistryService.upsertEntry({
      sourceId,
      providerId: providerId || meta?.providerId || '',
      platform: platform || meta?.platform || 'unknown',
      etag: etag || null,
      lastModified: lastModified || null,
      lastStatusCode: response.status,
      lastFetchedAt: new Date().toISOString(),
    });

    return {
      ok: response.ok,
      statusCode: response.status,
      etag,
      lastModified,
      body,
      json,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return { ok: false, statusCode: 0, error: message };
  }
}

// A feed we cannot read must not keep reporting its last successful reading
// forever (Mistral's page went behind a bot wall and the site carried a
// four-day-old "degraded" as if it were current). After the feed has failed
// for a while, the provider's official status becomes "unknown" with a fresh
// timestamp, so verdicts fall back to our own probes instead.
const FEED_UNREACHABLE_AFTER_MS = 60 * 60 * 1000;

async function markFeedUnreachable(source: SourceDefinition): Promise<void> {
  const db = getDb();
  const ref = db.collection('provider_status').doc(source.providerId);
  try {
    const snapshot = await ref.get();
    const current = snapshot.exists ? snapshot.data() || {} : {};
    if (current.status === 'unknown') return;
    const lastUpdated = current.lastUpdated?.toDate?.()?.getTime?.() ?? 0;
    if (Date.now() - lastUpdated < FEED_UNREACHABLE_AFTER_MS) return;
    await ref.set(
      {
        providerId: source.providerId,
        sourceId: source.id,
        status: 'unknown',
        description: 'Official status page unreachable',
        lastUpdated: Timestamp.fromDate(new Date()),
        activeIncidentCount: 0,
        activeMaintenanceCount: 0,
        degradedComponentCount: 0,
      },
      { merge: true }
    );
    log('warn', 'Official feed unreachable; provider status set to unknown', { providerId: source.providerId, sourceId: source.id });
  } catch (error) {
    log('warn', 'Failed to mark feed unreachable', { providerId: source.providerId, error });
  }
}

async function storeNormalized(summary: NormalizedProviderSummary) {
  const db = getDb();
  const providerStatusRef = db.collection('provider_status').doc(summary.providerId);
  // What the provider's overall status was last cycle, so a flip to/from
  // trouble can push the app page for immediate re-crawl ("what's down now"
  // is the whole product, and it's worthless if search/AIs see a stale page).
  const previousStatus = String((await providerStatusRef.get().catch(() => null))?.data()?.status || '');
  const batch = db.batch();
  const evidence = summarizeEvidence(summary.components, summary.incidents, summary.maintenances);

  batch.set(
    providerStatusRef,
    {
      providerId: summary.providerId,
      sourceId: summary.sourceId,
      status: summary.status,
      description: summary.description || null,
      lastUpdated: Timestamp.fromDate(new Date(summary.lastUpdated)),
      componentCount: summary.components.length,
      incidentCount: summary.incidents.length,
      maintenanceCount: summary.maintenances.length,
      activeIncidentCount: evidence.activeIncidentCount,
      activeMaintenanceCount: evidence.activeMaintenanceCount,
      degradedComponentCount: evidence.degradedComponentCount,
      // Per-app status for apps that are only part of this provider's page
      // (ChatGPT on OpenAI's). Every scoped app id is written each cycle, null
      // when the feed exposes none of its components, so nothing stale lingers.
      ...(scopedAppsForProvider(summary.providerId).length
        ? { appStatus: appStatusesFor(summary.providerId, summary.components) }
        : {}),
      updatedAt: FieldValue.serverTimestamp(),
    },
    { merge: true }
  );

  summary.components.forEach((component) => {
    const docId = `${summary.providerId}:${component.id}`;
    if (!hasChangedSinceLastWrite(`components/${docId}`, component)) return;
    const ref = db.collection('components').doc(docId);
    batch.set(
      ref,
      {
        ...component,
        updatedAt: component.updatedAt ? Timestamp.fromDate(new Date(component.updatedAt)) : FieldValue.serverTimestamp(),
      },
      { merge: true }
    );
  });

  if (summary.providerId === 'google-ai') {
    const componentMap = new Map<string, string>();
    summary.incidents.forEach((incident) => {
      if (!incident.impactedComponents) return;
      incident.impactedComponents.forEach((id, index) => {
        if (!id) return;
        const name = incident.impactedComponentNames?.[index] || id;
        if (!componentMap.has(id)) {
          componentMap.set(id, name);
        }
      });
    });

    componentMap.forEach((name, id) => {
      const docId = `${summary.providerId}:${id}`;
      const ref = db.collection('components').doc(docId);
      batch.set(
        ref,
        {
          id,
          providerId: summary.providerId,
          name,
          status: 'unknown',
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );
    });
  }

  summary.incidents.forEach((rawIncident) => {
    const scopeApps = incidentScopeApps(summary.providerId, rawIncident.impactedComponents, summary.components);
    const incident = scopeApps ? { ...rawIncident, scopeApps } : rawIncident;
    const docId = `${summary.providerId}:${incident.id}`;
    if (!hasChangedSinceLastWrite(`incidents/${docId}`, incident)) return;
    const ref = db.collection('incidents').doc(docId);
    batch.set(
      ref,
      {
        ...incident,
        startedAt: Timestamp.fromDate(new Date(incident.startedAt)),
        updatedAt: Timestamp.fromDate(new Date(incident.updatedAt)),
        resolvedAt: incident.resolvedAt ? Timestamp.fromDate(new Date(incident.resolvedAt)) : null,
        ingestedAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );
  });

  summary.maintenances.forEach((maintenance) => {
    const docId = `${summary.providerId}:${maintenance.id}`;
    if (!hasChangedSinceLastWrite(`maintenances/${docId}`, maintenance)) return;
    const ref = db.collection('maintenances').doc(docId);
    batch.set(
      ref,
      {
        ...maintenance,
        scheduledFor: Timestamp.fromDate(new Date(maintenance.scheduledFor)),
        updatedAt: Timestamp.fromDate(new Date(maintenance.updatedAt)),
        completedAt: maintenance.completedAt ? Timestamp.fromDate(new Date(maintenance.completedAt)) : null,
        ingestedAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );
  });

  // Detect incidents we have not stored before (only recent ones, to keep the
  // existence check to at most a couple of reads per ingest) so fresh outage
  // pages can be pushed to search engines the moment they exist.
  const freshCutoff = Date.now() - 48 * 60 * 60 * 1000;
  const candidates = summary.incidents.filter((incident) => {
    const started = Date.parse(incident.startedAt);
    return Number.isFinite(started) && started >= freshCutoff;
  });
  // Ping both brand-new incidents and recent ones whose status or update count
  // changed. An open incident gets its most useful updates while it's trending;
  // re-indexing then is exactly when we can rank for the fresh error text.
  let pingIncidentIds: string[] = [];
  if (candidates.length) {
    try {
      const refs = candidates.map((incident) =>
        db.collection('incidents').doc(`${summary.providerId}:${incident.id}`)
      );
      const existing = await db.getAll(...refs);
      pingIncidentIds = candidates
        .filter((incident, index) => {
          const prev = existing[index];
          if (!prev?.exists) return true; // brand new
          const before = prev.data() || {};
          const statusChanged = String(before.status || '') !== String(incident.status || '');
          const updatesGrew = (before.updates?.length || 0) !== (incident.updates?.length || 0);
          return statusChanged || updatesGrew;
        })
        .map((incident) => `${summary.providerId}:${incident.id}`);
    } catch {
      pingIncidentIds = [];
    }
  }

  await batch.commit();

  const paths = new Set<string>();
  for (const id of pingIncidentIds) paths.add(`/incidents/${id}`);
  if (pingIncidentIds.length) paths.add('/incidents');

  // The provider's overall verdict crossed the operational line (down->up or
  // up->down): re-crawl the app page and the live board now, not next cycle.
  const wasTrouble = previousStatus !== '' && previousStatus !== 'operational';
  const isTrouble = summary.status !== 'operational' && summary.status !== 'unknown';
  if (previousStatus !== String(summary.status) && (wasTrouble || isTrouble)) {
    paths.add('/');
    paths.add('/status.json');
    const appId = APP_ID_BY_PROVIDER.get(summary.providerId);
    if (appId) paths.add(`/${appId}`);
  } else if (pingIncidentIds.length) {
    const appId = APP_ID_BY_PROVIDER.get(summary.providerId);
    if (appId) paths.add(`/${appId}`);
  }

  if (paths.size) {
    // Fire-and-forget: indexing pings must never slow ingestion down.
    void pingIndexNow([...paths]);
  }
}

export class SourceIngestionService {
  private sources: SourceDefinition[];

  constructor() {
    this.sources = (sourcesConfig as { sources: SourceDefinition[] }).sources || [];
  }

  async ingestAll(options: { force?: boolean } = {}): Promise<{ processed: number; skipped: number }> {
    let processed = 0;
    let skipped = 0;
    const force = options.force === true;

    // Fetching every source one after another made each run take 35-250s of
    // billed Cloud Run time for what is almost entirely network wait. The work
    // per source is independent, so run a bounded number at once: bounded
    // rather than unbounded so we don't hammer a provider's status page or
    // open 35 sockets at once.
    const queue = [...this.sources];
    const workers = Array.from({ length: Math.min(INGEST_CONCURRENCY, queue.length) }, async () => {
      for (let source = queue.shift(); source; source = queue.shift()) {
        try {
          const didRun = await this.ingestSource(source, force);
          if (didRun) processed += 1;
          else skipped += 1;
        } catch (error) {
          // One unreachable status page must not abort the whole cycle.
          skipped += 1;
          log('warn', 'Source ingestion failed', { sourceId: source.id, error });
        }
      }
    });
    await Promise.all(workers);

    return { processed, skipped };
  }

  async ingestSource(source: SourceDefinition, force = false): Promise<boolean> {
    const now = new Date();
    const meta = await sourceRegistryService.getEntry(source.id);
    if (!force && meta?.nextFetchAt) {
      const next = new Date(meta.nextFetchAt);
      if (next > now) return false;
    }

    let platformInfo =
      source.platform && source.platform !== 'auto'
        ? { platform: source.platform as PlatformType }
        : await detectPlatform(source.baseUrl);

    if (platformInfo.platform === 'statusio' && !platformInfo.statusIoPageId) {
      const detected = await detectPlatform(source.baseUrl);
      if (detected.statusIoPageId) {
        platformInfo = { ...platformInfo, statusIoPageId: detected.statusIoPageId };
      }
    }

    const platform = platformInfo.platform;
    const base = source.baseUrl.replace(/\/$/, '');

    await sourceRegistryService.upsertEntry({
      sourceId: source.id,
      providerId: source.providerId,
      platform,
      lastFetchedAt: now.toISOString(),
      nextFetchAt: new Date(now.getTime() + source.pollIntervalSeconds * 1000).toISOString(),
    });

    const summary = await this.fetchPlatform(source, platform, base, platformInfo.statusIoPageId || source.metadata?.statusIoPageId);
    if (!summary) {
      await markFeedUnreachable(source);
      return true;
    }

    const only = String(source.metadata?.components || '').split(',').map((name) => name.trim()).filter(Boolean);
    await storeNormalized(only.length ? { ...narrowToComponents(summary, only), description: source.metadata?.description || summary.description } : summary);
    return true;
  }

  private async fetchPlatform(
    source: SourceDefinition,
    platform: PlatformType,
    base: string,
    statusIoPageId?: string
  ): Promise<NormalizedProviderSummary | null> {
    switch (platform) {
      case 'statuspage':
        return this.fetchStatuspage(source, base);
      case 'instatus':
        return this.fetchInstatus(source, base);
      case 'flashcat':
        return this.fetchFlashcat(source, base);
      case 'browser':
        return this.fetchBrowserSnapshot(source);
      case 'incidentio':
        return this.fetchIncidentIo(source, base);
      case 'endpoint':
        return this.fetchEndpoint(source);
      case 'meta':
        return this.fetchMeta(source, base);
      case 'google-cloud':
        return this.fetchGoogleCloud(source);
      case 'rss':
        return this.fetchRss(source);
      case 'cachet':
        return this.fetchCachet(source, base);
      case 'statusio':
        return this.fetchStatusIo(source, base, statusIoPageId);
      case 'betterstack':
        return this.fetchBetterstack(source, base);
      default:
        return this.fetchHtmlStatus(source, base);
    }
  }

  private async fetchStatuspage(source: SourceDefinition, base: string): Promise<NormalizedProviderSummary | null> {
    const incidentsUrl = `${base}/api/v2/incidents.json`;
    const maintUpcomingUrl = `${base}/api/v2/scheduled-maintenances/upcoming.json`;
    const maintActiveUrl = `${base}/api/v2/scheduled-maintenances/active.json`;

    // Every statuspage resource goes through fetchStatuspageResource, which does
    // direct-first with automatic Cloudflare-Worker failover when AtlassianEdge
    // blocks our IP — no hand-maintained list of which feeds are affected.
    const directSummary = `${base}/api/v2/summary.json`;
    const summaryResponse = await fetchStatuspageResource(source, directSummary, `${source.id}:summary`);
    if (!summaryResponse.ok) return null;

    if (!summaryResponse.json) {
      let htmlStatus = parseHtmlResponse(summaryResponse.body || '');
      const bodyText = summaryResponse.body || '';
      const lowerBody = bodyText.toLowerCase();
      if (
        htmlStatus === 'unknown' &&
        (lowerBody.includes('page not found') || lowerBody.includes('not found'))
      ) {
        const fallbackHtml = await fetchWithCache(`${source.id}:html-fallback`, base, source.providerId, 'html');
        if (fallbackHtml.ok && fallbackHtml.body) {
          htmlStatus = parseHtmlResponse(fallbackHtml.body);
        }
      }
      const status =
        htmlStatus === 'down'
          ? 'major_outage'
          : htmlStatus === 'degraded'
            ? 'degraded'
            : htmlStatus === 'operational'
              ? 'operational'
              : 'unknown';
      return {
        providerId: source.providerId,
        sourceId: source.id,
        status,
        description: 'HTML status page',
        lastUpdated: new Date().toISOString(),
        components: [],
        incidents: [],
        maintenances: [],
      };
    }

    const components = parseStatuspageComponents(source.providerId, summaryResponse.json);
    const incidents = parseStatuspageIncidents(source.providerId, source.id, summaryResponse.json);
    let fullIncidents = incidents;

    const incidentsResponse = await fetchStatuspageResource(source, incidentsUrl, `${source.id}:incidents`);
    if (incidentsResponse.ok && incidentsResponse.json) {
      fullIncidents = parseStatuspageIncidents(source.providerId, source.id, incidentsResponse.json);
    }

    const maintenances: NormalizedMaintenance[] = [];
    const upcomingResponse = await fetchWithCache(`${source.id}:maint-upcoming`, maintUpcomingUrl, source.providerId, 'statuspage');
    if (upcomingResponse.ok && upcomingResponse.json) {
      maintenances.push(...parseStatuspageMaintenances(source.providerId, source.id, upcomingResponse.json));
    }
    const activeResponse = await fetchWithCache(`${source.id}:maint-active`, maintActiveUrl, source.providerId, 'statuspage');
    if (activeResponse.ok && activeResponse.json) {
      maintenances.push(...parseStatuspageMaintenances(source.providerId, source.id, activeResponse.json));
    }

    const status = normalizeSeverity(summaryResponse.json?.status?.indicator || summaryResponse.json?.status?.description);

    return {
      providerId: source.providerId,
      sourceId: source.id,
      status: status === 'unknown' ? computeProviderStatus(components, fullIncidents, maintenances) : status,
      description: summaryResponse.json?.status?.description || undefined,
      lastUpdated: new Date().toISOString(),
      components,
      incidents: fullIncidents,
      maintenances,
    };
  }

  private async fetchInstatus(source: SourceDefinition, base: string): Promise<NormalizedProviderSummary | null> {
    const summaryUrl = `${base}/summary.json`;
    const summaryResponse = await fetchWithCache(`${source.id}:summary`, summaryUrl, source.providerId, 'instatus');
    if (!summaryResponse.ok || !summaryResponse.json) return null;

    const parsed = parseInstatusSummary(source.providerId, source.id, summaryResponse.json);
    const status = parsed.status === 'unknown'
      ? computeProviderStatus(parsed.components, parsed.incidents, parsed.maintenances)
      : parsed.status;

    return {
      providerId: source.providerId,
      sourceId: source.id,
      status,
      description: parsed.statusDescription,
      lastUpdated: new Date().toISOString(),
      components: parsed.components,
      incidents: parsed.incidents,
      maintenances: parsed.maintenances,
    };
  }

  private async fetchFlashcat(source: SourceDefinition, base: string): Promise<NormalizedProviderSummary | null> {
    const pageId = source.metadata?.flashcatPageId;
    if (!pageId) return null;
    const now = Math.floor(Date.now() / 1000);
    const activeUrl = `${base}/api/status-page/${pageId}/summary/active`;
    const changesUrl = `${base}/api/status-page/${pageId}/change/list?start_at_seconds=${now - 30 * 86400}&end_at_seconds=${now + 86400}`;

    const [active, changes] = await Promise.all([
      fetchWithCache(`${source.id}:active`, activeUrl, source.providerId, 'flashcat'),
      fetchWithCache(`${source.id}:changes`, changesUrl, source.providerId, 'flashcat'),
    ]);
    if (!active.ok || !active.json) return null;

    const parsed = parseFlashcatActive(source.providerId, active.json);
    const items: any[] = Array.isArray(changes.json?.data?.items) ? changes.json.data.items : [];
    const incidents = items
      .map((item) => parseFlashcatChange(source.providerId, source.id, item))
      .filter((incident): incident is NormalizedIncident => incident !== null);

    return {
      providerId: source.providerId,
      sourceId: source.id,
      status: parsed.status,
      description: typeof active.json?.data?.page?.name === 'string' ? `${active.json.data.page.name} status page` : undefined,
      lastUpdated: new Date().toISOString(),
      components: parsed.components,
      incidents,
      maintenances: [],
    };
  }

  // Pages behind a JavaScript challenge (Mistral on Rootly) can't be fetched
  // directly. A hosted renderer returns the page as plain HTML to a normal
  // GET, so this runs every cycle like any other feed; if the renderer is
  // down, the snapshot posted by the scheduled browser job stands in (stale
  // after an hour, which then counts as an unreachable feed).
  private async fetchBrowserSnapshot(source: SourceDefinition): Promise<NormalizedProviderSummary | null> {
    const snapshot =
      (await this.renderRootly(source).catch((error) => {
        log('warn', 'Hosted render failed; using stored snapshot', { sourceId: source.id, error: String(error) });
        return null;
      })) || (await readFeedSnapshot(source.id).catch(() => null));
    if (!snapshot) return null;
    if (snapshot.platform !== 'rootly') return null;
    const parsed = parseRootlySnapshot(snapshot);
    if (parsed.status === 'unknown') return null;
    return {
      providerId: source.providerId,
      sourceId: source.id,
      status: parsed.status,
      description: snapshot.overall || undefined,
      lastUpdated: new Date().toISOString(),
      components: parsed.components,
      incidents: parsed.incidents,
      maintenances: [],
    };
  }

  // Providers that publish no status page but do expose a public endpoint
  // (Character.AI's health check, Meta AI's API front door). The endpoint's
  // answer is their status: the expected code means up, anything else down.
  private async fetchEndpoint(source: SourceDefinition): Promise<NormalizedProviderSummary | null> {
    const url = source.statusUrl || source.baseUrl;
    const expected = (source.metadata?.expect || '200').split(',').map((v) => Number(v.trim()));
    const summary = await probeEndpoint(url, expected);
    return {
      providerId: source.providerId,
      sourceId: source.id,
      status: summary.status,
      description: summary.description,
      lastUpdated: new Date().toISOString(),
      components: [],
      incidents: [],
      maintenances: [],
    };
  }

  private async fetchIncidentIo(source: SourceDefinition, base: string): Promise<NormalizedProviderSummary | null> {
    const host = new URL(base).host;
    const [summary, incidents] = await Promise.all([
      fetchWithCache(`${source.id}:summary`, `${base}/proxy/${host}`, source.providerId, 'incidentio'),
      fetchWithCache(`${source.id}:incidents`, `${base}/proxy/${host}/incidents`, source.providerId, 'incidentio'),
    ]);
    if (!summary.ok || !summary.json) return null;
    const parsed = parseIncidentIoSummary(source.providerId, summary.json);
    const names = new Map(parsed.components.map((c) => [c.id, c.name]));
    const items: any[] = Array.isArray(incidents.json?.incidents) ? incidents.json.incidents : [];
    const normalized = items
      .map((item) => parseIncidentIoIncident(source.providerId, source.id, names, item, base))
      .filter((incident): incident is NormalizedIncident => incident !== null);
    return {
      providerId: source.providerId,
      sourceId: source.id,
      status: parsed.status,
      description: parsed.ongoing ? `${parsed.ongoing} ongoing incident${parsed.ongoing === 1 ? '' : 's'}` : 'All systems operational',
      lastUpdated: new Date().toISOString(),
      components: parsed.components,
      incidents: normalized.filter((i) => i.severity !== 'maintenance'),
      maintenances: [],
    };
  }

  private async renderRootly(source: SourceDefinition): Promise<BrowserFeedSnapshot | null> {
    if (source.metadata?.browser !== 'rootly') return null;
    const base = source.baseUrl.replace(/\/$/, '');
    const historyUrl = source.metadata?.historyUrl || `${base}/history`;
    const [main, history] = await Promise.all([fetchRendered(`${base}/`), fetchRendered(historyUrl)]);
    const snapshot = snapshotFromRootlyHtml(source.id, source.providerId, main, history);
    if (!snapshot.overall && !snapshot.components.length) {
      throw new Error('rendered page had no status banner or services');
    }
    // Keep the stored copy fresh for the status check and for the next cycle
    // should the renderer be down then.
    await writeFeedSnapshot(snapshot).catch(() => undefined);
    return snapshot;
  }

  private async fetchGoogleCloud(source: SourceDefinition): Promise<NormalizedProviderSummary | null> {
    const url = source.statusUrl || `${source.baseUrl.replace(/\/$/, '')}/incidents.json`;
    const response = await fetchWithCache(`${source.id}:incidents`, url, source.providerId, 'google-cloud');
    if (!response.ok || !response.json) return null;

    const catalog = await getGcpProductCatalog();
    let incidents = parseGoogleCloudIncidents(source.providerId, source.id, response.json, catalog);
    // Google publishes one dashboard per surface (Cloud, Workspace); each
    // source narrows it to the product it stands for.
    const keywords = source.metadata?.keywords
      ? source.metadata.keywords.split(',').map((k) => k.trim()).filter(Boolean)
      : source.providerId === 'google-ai'
        ? GOOGLE_AI_KEYWORDS
        : undefined;
    const feedIncidentCount = incidents.length;
    if (keywords) {
      incidents = filterGoogleCloudIncidentsForAi(incidents, keywords);
    }
    let status: NormalizedSeverity = computeProviderStatus([], incidents, []);
    // A product with no incident in the feed at all (Veo, Antigravity) came out
    // as "unknown", the answer for a feed we could not read. Here the feed was
    // read, it lists other products' incidents, and Google's product catalog
    // names this product - so Google is reporting nothing wrong with it.
    if (status === 'unknown' && keywords && feedIncidentCount > 0) {
      const titles = [...catalog.values()].map((title) => String(title).toLowerCase());
      const listed = keywords.some((keyword) => titles.some((title) => title.includes(keyword.toLowerCase())));
      if (listed) status = 'operational';
    }

    return {
      providerId: source.providerId,
      sourceId: source.id,
      status,
      description: source.metadata?.description || (source.providerId === 'google-ai'
          ? 'Google Cloud Service Health (Vertex AI / Gemini only)'
          : 'Google Cloud Service Health'),
      lastUpdated: new Date().toISOString(),
      components: [],
      incidents,
      maintenances: [],
    };
  }

  private async fetchRss(source: SourceDefinition): Promise<NormalizedProviderSummary | null> {
    const url = source.statusUrl || source.baseUrl;
    const response = await fetchWithCache(`${source.id}:rss`, url, source.providerId, 'rss');
    if (!response.ok || !response.body) return null;

    const filter = source.metadata?.filter;
    const incidents = parseRssIncidents(source.providerId, source.id, response.body, filter);
    const status = incidents.length === 0 && filter
      ? 'operational'
      : computeProviderStatus([], incidents, []);

    return {
      providerId: source.providerId,
      sourceId: source.id,
      status,
      description: 'RSS feed',
      lastUpdated: new Date().toISOString(),
      components: [],
      incidents,
      maintenances: [],
    };
  }

  private async fetchMeta(source: SourceDefinition, base: string): Promise<NormalizedProviderSummary | null> {
    const url = source.statusUrl || `${base.replace(/\/$/, '')}/data/orgs.json`;
    const response = await fetchWithCache(`${source.id}:meta`, url, source.providerId, 'meta');
    if (!response.ok || !response.json) return null;

    const orgs = Array.isArray(response.json) ? response.json : [];
    const metaOrg = orgs.find((org) =>
      String(org?.name || '')
        .toLowerCase()
        .includes('meta')
    );
    const metaStatus = parseMetaStatusResponse(metaOrg ? [metaOrg] : orgs);
    const status =
      metaStatus === 'down'
        ? 'major_outage'
        : metaStatus === 'degraded'
          ? 'degraded'
          : metaStatus === 'operational'
            ? 'operational'
            : 'unknown';

    return {
      providerId: source.providerId,
      sourceId: source.id,
      status,
      description: 'Meta status',
      lastUpdated: new Date().toISOString(),
      components: [],
      incidents: [],
      maintenances: [],
    };
  }

  private async fetchCachet(source: SourceDefinition, base: string): Promise<NormalizedProviderSummary | null> {
    const componentsUrl = `${base}/api/v1/components`;
    const incidentsUrl = `${base}/api/v1/incidents`;

    const componentsResponse = await fetchWithCache(`${source.id}:components`, componentsUrl, source.providerId, 'cachet');
    if (!componentsResponse.ok || !componentsResponse.json) return null;

    const incidentsResponse = await fetchWithCache(`${source.id}:incidents`, incidentsUrl, source.providerId, 'cachet');
    const components = parseCachetComponents(source.providerId, componentsResponse.json);
    const incidents = incidentsResponse.ok && incidentsResponse.json
      ? parseCachetIncidents(source.providerId, source.id, incidentsResponse.json)
      : [];

    const status = computeProviderStatus(components, incidents, []);

    return {
      providerId: source.providerId,
      sourceId: source.id,
      status,
      description: 'Cachet status',
      lastUpdated: new Date().toISOString(),
      components,
      incidents,
      maintenances: [],
    };
  }

  private async fetchStatusIo(
    source: SourceDefinition,
    base: string,
    statusIoPageId?: string
  ): Promise<NormalizedProviderSummary | null> {
    const pageId = statusIoPageId || source.metadata?.statusIoPageId;
    if (!pageId) {
      return null;
    }
    const apiUrl = `https://api.status.io/1.0/status/${pageId}`;
    const response = await fetchWithCache(`${source.id}:statusio`, apiUrl, source.providerId, 'statusio');
    if (!response.ok || !response.json) return null;

    const parsed = parseStatusIo(source.providerId, source.id, response.json);
    const status = parsed.status === 'unknown'
      ? computeProviderStatus(parsed.components, parsed.incidents, parsed.maintenances)
      : parsed.status;

    return {
      providerId: source.providerId,
      sourceId: source.id,
      status,
      description: 'Status.io',
      lastUpdated: new Date().toISOString(),
      components: parsed.components,
      incidents: parsed.incidents,
      maintenances: parsed.maintenances,
    };
  }

  private async fetchBetterstack(source: SourceDefinition, base: string): Promise<NormalizedProviderSummary | null> {
    const indexUrl = source.statusUrl || `${base}/index.json`;
    const indexResponse = await fetchWithCache(`${source.id}:index`, indexUrl, source.providerId, 'betterstack');
    if (!indexResponse.ok || !indexResponse.json) return null;

    const parsed = parseBetterstackIndex(source.providerId, source.id, indexResponse.json);
    const status = parsed.status === 'unknown'
      ? computeProviderStatus(parsed.components, parsed.incidents, parsed.maintenances)
      : parsed.status;

    return {
      providerId: source.providerId,
      sourceId: source.id,
      status,
      description: parsed.statusDescription || 'Better Stack status',
      lastUpdated: new Date().toISOString(),
      components: parsed.components,
      incidents: parsed.incidents,
      maintenances: parsed.maintenances,
    };
  }

  private async fetchHtmlStatus(source: SourceDefinition, base: string): Promise<NormalizedProviderSummary | null> {
    const response = await fetchWithCache(`${source.id}:html`, base, source.providerId, 'html');
    if (!response.ok || !response.body) return null;
    const status = normalizeSeverity(response.body);
    return {
      providerId: source.providerId,
      sourceId: source.id,
      status,
      description: 'HTML status page',
      lastUpdated: new Date().toISOString(),
      components: [],
      incidents: [],
      maintenances: [],
    };
  }
}

export const sourceIngestionService = new SourceIngestionService();
