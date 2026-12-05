import { NextRequest, NextResponse } from 'next/server';
import { cleanTopics, removeSubscription, saveSubscription, validSubscription } from '@/lib/services/push';
import { log } from '@/lib/utils/logger';

export const dynamic = 'force-dynamic';

const noStore = { 'Cache-Control': 'no-store' };

// POST { subscription, topics }: this device wants pushes for these topics
// (replaces what was stored; an empty list removes the record).
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null);
  if (!body || !validSubscription(body.subscription)) {
    return NextResponse.json({ ok: false, error: 'A valid push subscription is required.' }, { status: 400, headers: noStore });
  }
  const topics = cleanTopics(body.topics);
  try {
    await saveSubscription(body.subscription, topics);
    return NextResponse.json({ ok: true, topics }, { headers: noStore });
  } catch (error) {
    log('error', 'Push subscribe failed', { error });
    return NextResponse.json({ ok: false, error: 'Could not save the subscription.' }, { status: 500, headers: noStore });
  }
}

// DELETE { endpoint }: forget this device.
export async function DELETE(request: NextRequest) {
  const body = await request.json().catch(() => null);
  if (!body || typeof body.endpoint !== 'string' || body.endpoint.length > 2000) {
    return NextResponse.json({ ok: false, error: 'endpoint is required.' }, { status: 400, headers: noStore });
  }
  try {
    await removeSubscription(body.endpoint);
    return NextResponse.json({ ok: true }, { headers: noStore });
  } catch (error) {
    log('error', 'Push unsubscribe failed', { error });
    return NextResponse.json({ ok: false, error: 'Could not remove the subscription.' }, { status: 500, headers: noStore });
  }
}
