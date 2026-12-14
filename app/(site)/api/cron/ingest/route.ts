import { loadProviderStatusDocs } from '@/lib/services/provider-status-docs';
import { runAlertCycle } from '@/lib/services/alert-cycle';
import { drainEmailQueue } from '@/lib/services/email-queue';
import { subscriptionService } from '@/lib/services/subscriptions';
import { recordStripCycle } from '@/lib/services/status-strip';
import { NextRequest, NextResponse } from 'next/server';
import { sourceIngestionService } from '@/lib/services/source-ingestion';
import { log } from '@/lib/utils/logger';

export const dynamic = 'force-dynamic';

function requireCronAuth(request: NextRequest): NextResponse | null {
  const secret = process.env.CRON_SECRET || process.env.APP_CRON_SECRET;
  const allowOpen = process.env.APP_ALLOW_OPEN_CRON === 'true';
  const isProd = process.env.NODE_ENV === 'production';
  const requireInDev = process.env.APP_REQUIRE_CRON_SECRET === 'true';

  if (!isProd && !requireInDev) return null;
  if (allowOpen) return null;
  if (!secret) {
    return NextResponse.json(
      { error: 'CRON_SECRET is required in production (set APP_ALLOW_OPEN_CRON=true to override).' },
      { status: 503 }
    );
  }

  const headerSecret = request.headers.get('x-cron-secret');
  const authHeader = request.headers.get('authorization');
  const bearer = authHeader?.startsWith('Bearer ') ? authHeader.slice('Bearer '.length) : null;
  const provided = bearer || headerSecret;

  if (provided !== secret) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  return null;
}

export async function GET(request: NextRequest) {
  const authResponse = requireCronAuth(request);
  if (authResponse) return authResponse;

  try {
    const force = request.nextUrl.searchParams.get('force') === '1';
    const stats = await sourceIngestionService.ingestAll({ force });
    // Everything below judges the reading the pages show, taken once.
    const docs = await loadProviderStatusDocs().catch((error) => {
      log('error', 'Could not load provider statuses after ingest', { error });
      return [];
    });
    // Tally this cycle's official statuses into the 30-day bar document.
    await recordStripCycle(docs);
    // Decide alerts from the same reading, then send whatever was queued.
    const alerts = await runAlertCycle(docs);
    await subscriptionService.purgeLapsedReconfirmations();
    const emails = await drainEmailQueue().catch((error) => {
      log('error', 'Email queue drain failed', { error });
      return null;
    });
    return NextResponse.json({ success: true, ...stats, alerts, emails, timestamp: new Date().toISOString() });
  } catch (error) {
    log('error', 'Source ingestion cron failed', { error });
    return NextResponse.json({ error: 'Internal Error' }, { status: 500 });
  }
}
