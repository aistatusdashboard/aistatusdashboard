import { NextResponse } from 'next/server';
import { getStatusBoard } from '@/lib/services/status-board';

// ISR (not force-dynamic) so the CDN can cache it — a machine endpoint
// crawlers hit often shouldn't hit the origin every time. Data updates every
// 5 min; 60s staleness is invisible.
export const revalidate = 60;

// A single machine-readable snapshot of every app's current verdict, for
// search engines, AI assistants, and agents that want the whole board in one
// request (referenced from llms.txt). Verdicts mirror each provider's own
// official status page, read every five minutes.
export async function GET() {
  const board = await getStatusBoard();
  const statuses = board.apps;

  return NextResponse.json(
    {
      source: 'https://aistatusdashboard.com',
      description: `Live status of ${statuses.length} consumer AI apps, mirroring each provider's own official status page (read every 5 minutes).`,
      generated_at: board.generated_at,
      overall: board.overall,
      count: statuses.length,
      apps: statuses,
      docs: 'https://aistatusdashboard.com/how-it-works',
      feed: 'https://aistatusdashboard.com/rss.xml',
    },
    {
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        // App Hosting rewrites `public` -> `private` here but keeps max-age, so
        // this yields `max-age=60, private` — the best client-facing header this
        // endpoint can get. WITHOUT this explicit header App Hosting defaults
        // the route handler to `no-store` (worse). ISR (`revalidate = 60`) still
        // caches the heavy Firestore fan-out server-side either way. #147.
        'Cache-Control': 'public, max-age=60, s-maxage=120',
        'Access-Control-Allow-Origin': '*',
      },
    }
  );
}
