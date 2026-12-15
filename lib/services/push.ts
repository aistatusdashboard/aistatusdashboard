import { createHash } from 'node:crypto';
import { getDb } from '@/lib/db/firestore';
import { log } from '@/lib/utils/logger';
import appsConfig from '@/lib/casual/apps.json';
import { isApnsToken, sendApns, type ApnsDevice } from '@/lib/services/apns';

// Web push: "tell this device when an app goes down or recovers".
//
// One record per browser push endpoint, keyed by a hash of the endpoint, with
// the topics that device asked for. A topic is a provider id (the unit the
// alert rules work in, lib/services/alert-cycle.ts) - the same thing an email
// subscription names. There are no accounts on this site, so no user id.
// A push service that answers 404 or 410 means the subscription is gone; the
// record is deleted then.
//
// The iOS app has no web push. Its devices are stored in the same collection,
// keyed by a hash of 'apns:' + the device token, with `apns: { token, bundleId,
// environment }` in place of `endpoint` and `keys`, and are sent to through
// APNs (lib/services/apns.ts). A token Apple reports as gone is deleted too.
const COLLECTION = 'pushSubscriptions';
export const TEST_TOPIC = 'test';
const MAX_TOPICS = 80;
export const IOS_BUNDLE_ID = 'com.aistatusdashboard.app';

const PROVIDER_IDS = new Set((appsConfig.apps as Array<{ providerId: string }>).map((app) => app.providerId));

export const pushPublicKey = () => process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || '';

// web-push is loaded on first send (it is an ES module, and nothing but a
// send needs it).
type WebPush = typeof import('web-push');
let client: WebPush | null | undefined;
async function pushClient(): Promise<WebPush | null> {
  if (client !== undefined) return client;
  const publicKey = pushPublicKey();
  const privateKey = process.env.VAPID_PRIVATE_KEY || '';
  if (!publicKey || !privateKey) {
    client = null;
    return null;
  }
  const loaded = await import('web-push');
  const webpush = ((loaded as any).default || loaded) as WebPush;
  webpush.setVapidDetails(process.env.VAPID_SUBJECT || 'mailto:hello@aistatusdashboard.com', publicKey, privateKey);
  client = webpush;
  return webpush;
}

export const endpointId = (endpoint: string) => createHash('sha256').update(endpoint).digest('hex');

export type PushSubscriptionInput = { endpoint: string; keys: { p256dh: string; auth: string } };

export function validSubscription(value: any): value is PushSubscriptionInput {
  if (!value || typeof value.endpoint !== 'string' || value.endpoint.length > 2000) return false;
  try {
    if (new URL(value.endpoint).protocol !== 'https:') return false;
  } catch {
    return false;
  }
  return Boolean(value.keys && typeof value.keys.p256dh === 'string' && typeof value.keys.auth === 'string' && value.keys.p256dh.length < 300 && value.keys.auth.length < 100);
}

export const apnsId = (token: string) => createHash('sha256').update('apns:' + token).digest('hex');

export function validApnsDevice(value: any): value is ApnsDevice {
  return Boolean(
    value &&
      isApnsToken(value.token) &&
      value.bundleId === IOS_BUNDLE_ID &&
      (value.environment === 'production' || value.environment === 'development')
  );
}

export function cleanTopics(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const out = new Set<string>();
  for (const topic of value) {
    if (typeof topic === 'string' && (PROVIDER_IDS.has(topic) || topic === TEST_TOPIC)) out.add(topic);
  }
  return [...out].slice(0, MAX_TOPICS);
}

/** Store what this device wants. No topics left means the record is removed. */
export async function saveSubscription(subscription: PushSubscriptionInput, topics: string[]): Promise<void> {
  const ref = getDb().collection(COLLECTION).doc(endpointId(subscription.endpoint));
  if (!topics.length) {
    await ref.delete();
    return;
  }
  const existing = await ref.get();
  await ref.set({
    endpoint: subscription.endpoint,
    keys: { p256dh: subscription.keys.p256dh, auth: subscription.keys.auth },
    topics,
    createdAt: existing.exists ? existing.data()?.createdAt || new Date() : new Date(),
    updatedAt: new Date(),
  });
}

export async function removeSubscription(endpoint: string): Promise<void> {
  await getDb().collection(COLLECTION).doc(endpointId(endpoint)).delete();
}

/** The same as saveSubscription, for a device of the iOS app. */
export async function saveApnsDevice(device: ApnsDevice, topics: string[]): Promise<void> {
  const token = device.token.toLowerCase();
  const ref = getDb().collection(COLLECTION).doc(apnsId(token));
  if (!topics.length) {
    await ref.delete();
    return;
  }
  const existing = await ref.get();
  await ref.set({
    apns: { token, bundleId: device.bundleId, environment: device.environment },
    topics,
    createdAt: existing.exists ? existing.data()?.createdAt || new Date() : new Date(),
    updatedAt: new Date(),
  });
}

export async function removeApnsDevice(token: string): Promise<void> {
  await getDb().collection(COLLECTION).doc(apnsId(token.toLowerCase())).delete();
}

export type PushMessage = { title: string; body: string; url: string; tag?: string };

/** Send one message to every device subscribed to a topic. */
export async function sendPushToTopic(topic: string, message: PushMessage): Promise<{ sent: number; removed: number; failed: number }> {
  const result = { sent: 0, removed: 0, failed: 0 };
  const webpush = await pushClient();
  const snapshot = await getDb().collection(COLLECTION).where('topics', 'array-contains', topic).get();
  await Promise.all(
    snapshot.docs.map(async (doc) => {
      const data = doc.data();
      if (data.apns) {
        const outcome = await sendApns(data.apns, message);
        if (outcome.ok) {
          result.sent++;
        } else if (outcome.gone) {
          await doc.ref.delete().catch(() => {});
          result.removed++;
        } else {
          result.failed++;
          log('warn', 'APNs send failed', { statusCode: outcome.status, reason: outcome.reason, topic });
        }
        return;
      }
      if (!webpush) return;
      try {
        await webpush.sendNotification(
          { endpoint: data.endpoint, keys: data.keys },
          JSON.stringify(message),
          { TTL: 60 * 60, urgency: 'high' }
        );
        result.sent++;
      } catch (error: any) {
        if (error?.statusCode === 404 || error?.statusCode === 410) {
          await doc.ref.delete().catch(() => {});
          result.removed++;
        } else {
          result.failed++;
          log('warn', 'Push send failed', { statusCode: error?.statusCode, topic });
        }
      }
    })
  );
  if (snapshot.size) log('info', 'Push sent', { topic, ...result });
  return result;
}
