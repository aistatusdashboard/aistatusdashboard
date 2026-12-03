import { getCasualApp, getCasualStatus, listCasualApps } from '@/lib/services/casual';
import { getStatusBoard, type BoardApp } from '@/lib/services/status-board';
import { getIncidentById, searchIncidents } from '@/lib/services/public-data';
import { appForIncident } from '@/lib/casual/app-lookup';
import { incidentAppliesToApp } from '@/lib/services/app-scope';

// The site's three agent tools. The same three are registered in the browser
// through WebMCP (public/webmcp.js) under the same names and with the same
// meaning; keep the two in step. All of them only read.
//
// Names use underscores, not the dots of the pre-rebuild server
// (status.get_summary): several MCP clients only accept [A-Za-z0-9_-].

const SITE = 'https://aistatusdashboard.com';
const MAX_TEXT = 4000;
const WORD: Record<BoardApp['status'], string> = {
  up: 'up',
  degraded: 'having issues',
  down: 'down',
  unknown: 'unknown (status page unreadable)',
};
const RESOLVED = new Set(['resolved', 'completed', 'cancelled']);

const clip = (text: string) => (text.length <= MAX_TEXT ? text : `${text.slice(0, MAX_TEXT - 15)} ...[truncated]`);
const norm = (value: unknown) => String(value ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '');
const str = (value: unknown) => (typeof value === 'string' ? value.trim() : '');

type Args = Record<string, unknown>;
export type McpTool = {
  name: string;
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations: Record<string, unknown>;
  run: (args: Args) => Promise<string>;
};

/** Thrown for a bad argument; reported to the caller as a tool error. */
export class ToolInputError extends Error {}

async function statusSummary(args: Args): Promise<string> {
  const asked = str(args.provider);
  const want = norm(asked);
  const board = await getStatusBoard();
  const apps = board.apps;
  if (!want) {
    const bad = apps.filter((a) => a.status === 'down' || a.status === 'degraded');
    const unknown = apps.filter((a) => a.status === 'unknown');
    const lines = [`AI Status: ${apps.length} AI apps, official status pages read every 5 minutes. Checked ${board.generated_at}.`];
    lines.push(
      bad.length
        ? `Not fully working (${bad.length}): ${bad.map((a) => `${a.app} = ${WORD[a.status]}`).join('; ')}.`
        : 'No app is reported down or having issues.'
    );
    if (unknown.length) lines.push(`Unknown (${unknown.length}): ${unknown.map((a) => a.app).join(', ')}.`);
    lines.push(`${bad.length || unknown.length ? 'All other apps are up. ' : ''}Pass "provider" (e.g. chatgpt, claude, openai) for one app.`);
    return clip(lines.join('\n'));
  }
  let hits = apps.filter((a) => norm(a.id) === want || norm(a.app) === want);
  if (!hits.length) hits = apps.filter((a) => norm(a.provider) === want);
  if (!hits.length) hits = apps.filter((a) => norm(a.id).includes(want) || norm(a.app).includes(want));
  if (!hits.length) return clip(`No app or provider matches "${asked}". Known ids: ${apps.map((a) => a.id).join(', ')}`);
  if (hits.length > 1) {
    return clip(hits.map((a) => `${a.app} (${a.provider}): ${WORD[a.status]}. ${a.summary || ''} ${a.page}`).join('\n'));
  }
  const app = hits[0];
  const detail = await getCasualStatus({ appId: app.id }).catch(() => null);
  const out = [`${app.app} (${app.provider}): ${WORD[app.status]}. ${detail?.headline || app.summary || ''}`];
  const official = detail?.official_page as { url?: string; status?: string; read_at?: string } | undefined;
  if (official?.url) {
    out.push(`Official status page ${official.url} reads "${official.status || 'unknown'}" as of ${official.read_at || 'unknown'}.`);
  }
  for (const notice of ((detail as any)?.official_notices || []).slice(0, 3)) {
    out.push(`Official notice: ${notice.title || notice.name || ''}${notice.status ? ` [${notice.status}]` : ''}`);
  }
  if (detail?.symptoms?.length) out.push(`Symptoms: ${detail.symptoms.join('; ')}`);
  out.push(`Page: ${app.page}`);
  return clip(out.join('\n'));
}

function latestUpdate(incident: Record<string, any>): string {
  const updates = Array.isArray(incident.updates) ? incident.updates : [];
  const latest = [...updates]
    .filter((u) => String(u?.body || '').trim())
    .sort((a, b) => Date.parse(String(b.createdAt || '')) - Date.parse(String(a.createdAt || '')))[0];
  // Providers' updates sometimes carry markup (<br />, <p>); an agent wants text.
  return latest ? String(latest.body).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim() : '';
}

const isResolved = (incident: Record<string, any>) =>
  RESOLVED.has(String(incident.status || '').toLowerCase()) || Boolean(incident.resolvedAt);

async function incidentsSearch(args: Args): Promise<string> {
  const asked = str(args.provider);
  const want = norm(asked);
  const q = str(args.q);
  const limit = Math.min(Math.max(Math.trunc(Number(args.limit)) || 8, 1), 25);
  const since = str(args.since);
  if (since && Number.isNaN(Date.parse(since))) throw new ToolInputError('"since" must be an ISO date, e.g. 2026-12-01.');

  // "provider" may name an app (chatgpt) or a provider (openai). An app that is
  // only part of its provider's status page gets only its own incidents.
  const apps = listCasualApps();
  const app = want ? apps.find((a) => norm(a.id) === want || norm(a.label.replace(/\s+status$/i, '')) === want) : undefined;
  const providerId = app
    ? app.providerId
    : want
      ? apps.find((a) => norm(a.providerId) === want || norm(a.providerDisplay) === want)?.providerId
      : undefined;
  if (want && !providerId) {
    return clip(`No app or provider matches "${asked}". Known ids: ${apps.map((a) => a.id).join(', ')}`);
  }

  const found = await searchIncidents({
    providerId,
    query: q || undefined,
    activeOnly: args.active_only === true,
    since: since ? new Date(since).toISOString() : undefined,
    limit: 50,
  });
  let incidents = ((found.data.incidents || []) as Array<Record<string, any>>);
  if (app) incidents = incidents.filter((incident) => incidentAppliesToApp(incident, app));
  if (!incidents.length) return `No matching incident. Full history: ${SITE}/incidents`;

  const lines = [`${Math.min(incidents.length, limit)} incident(s), newest first:`];
  for (const incident of incidents.slice(0, limit)) {
    const name = appForIncident({ providerId: String(incident.providerId), scopeApps: incident.scopeApps }).appName;
    const when = String(incident.updatedAt || incident.startedAt || '').slice(0, 16);
    lines.push(`- [${isResolved(incident) ? 'resolved' : 'ongoing'}] ${name}: ${incident.title} | ${when}Z | id ${incident.incident_id || `${incident.providerId}:${incident.id}`}`);
  }
  lines.push('Use incidents_get with an id for details.');
  return clip(lines.join('\n'));
}

async function incidentsGet(args: Args): Promise<string> {
  let id = str(args.incident_id);
  const fromUrl = /\/incidents\/([^/?#]+)/.exec(id);
  if (fromUrl) {
    try {
      id = decodeURIComponent(fromUrl[1]);
    } catch {
      id = fromUrl[1];
    }
  }
  if (!/^[a-z0-9-]+:[A-Za-z0-9_-]+$/.test(id)) {
    throw new ToolInputError('incident_id must look like "provider:id" (for example openai:01M5GPE9C4E19HE461P8JAMYXD). Find ids with incidents_search.');
  }
  const incident = (await getIncidentById(id)) as Record<string, any> | null;
  if (!incident) return `No incident with id ${id}.`;
  const name = appForIncident({ providerId: String(incident.providerId), scopeApps: incident.scopeApps }).appName;
  const out = [`${name}: ${incident.title}`];
  out.push(`Status: ${isResolved(incident) ? 'resolved' : 'ongoing'}`);
  if (incident.startedAt) out.push(`Started: ${incident.startedAt}`);
  if (incident.resolvedAt) out.push(`Ended: ${incident.resolvedAt}`);
  const update = latestUpdate(incident);
  if (update) out.push(`Latest update from the provider: ${update}`);
  if (incident.rawUrl) out.push(`Provider's own report: ${incident.rawUrl}`);
  out.push(`Page: ${SITE}/incidents/${encodeURIComponent(id)}`);
  return clip(out.join('\n'));
}

// Read-only, repeatable, and the text comes from third parties' status pages.
const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true };

export const MCP_TOOLS: McpTool[] = [
  {
    name: 'status_get_summary',
    title: 'AI app status',
    description:
      'Is an AI app down right now? Returns the current official status of ChatGPT, Claude, Gemini and about 40 other AI apps, read from each provider\'s own status page every 5 minutes. With no argument it lists every app that is down or having issues; with "provider" it returns that one app.',
    inputSchema: {
      type: 'object',
      properties: {
        provider: { type: 'string', description: 'Optional app or provider id or name, e.g. chatgpt, claude, claude-code, openai, gemini.' },
      },
      additionalProperties: false,
    },
    annotations: { title: 'AI app status', ...READ_ONLY },
    run: statusSummary,
  },
  {
    name: 'incidents_search',
    title: 'Search AI incidents',
    description:
      "Search recent incidents reported on AI providers' official status pages (ChatGPT, Claude, Gemini, Copilot and others). Filter by app or provider, text, ongoing only, or start date. Returns titles, times and incident ids, newest first.",
    inputSchema: {
      type: 'object',
      properties: {
        provider: { type: 'string', description: 'Optional app or provider, e.g. chatgpt, openai, claude, github.' },
        q: { type: 'string', description: 'Optional text to find in the incident title or updates.' },
        active_only: { type: 'boolean', description: 'Only incidents that are still ongoing.' },
        since: { type: 'string', description: 'Optional ISO date; only incidents updated on or after it.' },
        limit: { type: 'number', description: 'How many to return, 1 to 25. Default 8.' },
      },
      additionalProperties: false,
    },
    annotations: { title: 'Search AI incidents', ...READ_ONLY },
    run: incidentsSearch,
  },
  {
    name: 'incidents_get',
    title: 'Get one AI incident',
    description:
      "Fetch one incident by its stable id (from incidents_search): title, whether it is resolved, start and end time, the provider's latest update and a link to the provider's own report.",
    inputSchema: {
      type: 'object',
      properties: {
        incident_id: { type: 'string', description: 'Incident id in the form provider:id, e.g. openai:01M5GPE9C4E19HE461P8JAMYXD.' },
      },
      required: ['incident_id'],
      additionalProperties: false,
    },
    annotations: { title: 'Get one AI incident', ...READ_ONLY },
    run: incidentsGet,
  },
];
