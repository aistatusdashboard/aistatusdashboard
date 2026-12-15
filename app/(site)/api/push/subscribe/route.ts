import { NextRequest, NextResponse } from 'next/server';
import { cleanTopics, removeApnsDevice, removeSubscription, saveApnsDevice, saveSubscription, validApnsDevice, validSubscription } from '@/lib/services/push';
import { apnsConfigured, isApnsToken } from '@/lib/services/apns';
import { log } from '@/lib/utils/logger';

export const dynamic = 'force-dynamic';

const noStore = { 'Cache-Control': 'no-store' };

// POST { subscription, topics }: this device wants pushes for these topics
// (replaces what was stored; an empty list removes the record).
// POST { apns: { token, bundleId, environment }, topics }: the same, for a
// device of the iOS app.
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null);
  if (body && body.apns !== undefined) {
    if (!validApnsDevice(body.apns)) {
      return NextResponse.json({ ok: false, error: 'A valid APNs device is required.' }, { status: 400, headers: noStore });
    }
    const topics = cleanTopics(body.topics);
    // A device that could never be notified is not stored. Removing one (no
    // topics left) needs no APNs key.
    if (topics.length && !apnsConfigured()) {
      return NextResponse.json({ ok: false, error: 'Notifications for the iOS app are not set up on the server yet.' }, { status: 503, headers: noStore });
    }
    try {
      await saveApnsDevice(body.apns, topics);
      return NextResponse.json({ ok: true, topics }, { headers: noStore });
    } catch (error) {
      log('error', 'Push subscribe failed', { error });
      return NextResponse.json({ ok: false, error: 'Could not save the subscription.' }, { status: 500, headers: noStore });
    }
  }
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

// DELETE { endpoint }: forget this device. DELETE { apns: { token } } for a
// device of the iOS app.
export async function DELETE(request: NextRequest) {
  const body = await request.json().catch(() => null);
  if (body && body.apns !== undefined) {
    if (!body.apns || !isApnsToken(body.apns.token)) {
      return NextResponse.json({ ok: false, error: 'apns.token is required.' }, { status: 400, headers: noStore });
    }
    try {
      await removeApnsDevice(body.apns.token);
      return NextResponse.json({ ok: true }, { headers: noStore });
    } catch (error) {
      log('error', 'Push unsubscribe failed', { error });
      return NextResponse.json({ ok: false, error: 'Could not remove the subscription.' }, { status: 500, headers: noStore });
    }
  }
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
