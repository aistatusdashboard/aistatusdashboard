import { getCasualStatus, listCasualApps } from '@/lib/services/casual';
import { shortName, verdictKey } from '@/lib/ui/verdict';
import { TtlCache } from '@/lib/utils/ttl-cache';

// One snapshot of every app's current verdict. Shared by /status.json and the
// MCP server so both give the same answer, and held for a minute so a client
// that polls cannot turn each call into a fan-out over every app.
export type BoardApp = {
  app: string;
  id: string;
  provider: string;
  status: 'up' | 'degraded' | 'down' | 'unknown';
  summary: string | null;
  page: string;
  official_status_page: string | null;
  official_reads: string | null;
  checked_at: string | null;
};
export type StatusBoard = {
  generated_at: string;
  overall: 'some_down' | 'some_degraded' | 'all_operational';
  count: number;
  apps: BoardApp[];
};

const LABEL: Record<string, BoardApp['status']> = { up: 'up', wobbly: 'degraded', down: 'down', unknown: 'unknown' };
const cache = new TtlCache<StatusBoard>(60_000, 1);
let inflight: Promise<StatusBoard> | null = null;

async function build(): Promise<StatusBoard> {
  const apps = await Promise.all(
    listCasualApps().map(async (app): Promise<BoardApp> => {
      const status = await getCasualStatus({ appId: app.id }).catch(() => null);
      const verdict = status ? verdictKey(status.overall_status) : 'unknown';
      return {
        app: shortName(app.id, app.label),
        id: app.id,
        provider: app.providerDisplay,
        status: LABEL[verdict] || 'unknown',
        summary: status?.headline || null,
        page: `https://aistatusdashboard.com/${app.id}`,
        official_status_page: status?.official_page?.url || null,
        official_reads: status?.official_page?.says || null,
        checked_at: status?.updated_at || null,
      };
    })
  );
  const anyDown = apps.some((s) => s.status === 'down');
  const anyDegraded = apps.some((s) => s.status === 'degraded');
  return {
    generated_at: new Date().toISOString(),
    overall: anyDown ? 'some_down' : anyDegraded ? 'some_degraded' : 'all_operational',
    count: apps.length,
    apps,
  };
}

export async function getStatusBoard(): Promise<StatusBoard> {
  const cached = cache.get('board');
  if (cached) return cached;
  if (inflight) return inflight;
  inflight = build()
    .then((board) => {
      cache.set('board', board);
      return board;
    })
    .finally(() => {
      inflight = null;
    });
  return inflight;
}
