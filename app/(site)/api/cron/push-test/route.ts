import { NextRequest, NextResponse } from 'next/server';
import { sendPushToTopic, TEST_TOPIC } from '@/lib/services/push';

export const dynamic = 'force-dynamic';

// Sends one push to devices subscribed to the "test" topic only, so the whole
// path (keys, push service, service worker, tap) can be checked on a real
// device without waiting for a provider to go down. Needs the cron secret.
export async function POST(request: NextRequest) {
  const secret = process.env.CRON_SECRET || process.env.APP_CRON_SECRET;
  const auth = request.headers.get('authorization');
  const provided = auth?.startsWith('Bearer ') ? auth.slice(7) : request.headers.get('x-cron-secret');
  if (!secret || provided !== secret) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const body = await request.json().catch(() => ({}));
  const url = typeof body?.url === 'string' && body.url.startsWith('/') ? body.url : '/incidents';
  const result = await sendPushToTopic(TEST_TOPIC, {
    title: 'AI Status test',
    body: 'This is a test notification. Tap to open the outage history.',
    url,
    tag: 'ai-status-test',
  });
  return NextResponse.json({ ok: true, ...result });
}
