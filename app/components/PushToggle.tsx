'use client';

import { useEffect, useState } from 'react';
import { trackEvent } from '@/lib/utils/analytics-client';

// One switch per app page: "notify this device when <app> goes down or
// recovers". The device has a single push subscription; the topics it wants
// (provider ids) are kept in localStorage and sent whole to the server on every
// change, so turning the last one off removes the server record too.
const STORAGE_KEY = 'ai-status-push-topics-v1';
const PUBLIC_KEY = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || '';

function readTopics(): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
    return Array.isArray(raw) ? raw.filter((t) => typeof t === 'string') : [];
  } catch {
    return [];
  }
}
function writeTopics(topics: string[]) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(topics));
  } catch {
    /* private mode: the server copy is still right */
  }
}
function keyBytes(base64: string): Uint8Array {
  const padded = (base64 + '='.repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(padded);
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

export default function PushToggle({ topic, name }: { topic: string; name: string }) {
  const [supported, setSupported] = useState(false);
  const [on, setOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');

  useEffect(() => {
    const ok = Boolean(PUBLIC_KEY) && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
    setSupported(ok);
    if (!ok) return;
    navigator.serviceWorker.ready
      .then((registration) => registration.pushManager.getSubscription())
      .then((subscription) => setOn(Boolean(subscription) && Notification.permission === 'granted' && readTopics().includes(topic)))
      .catch(() => {});
  }, [topic]);

  if (!supported) return null;

  async function toggle() {
    setBusy(true);
    setNote('');
    try {
      const registration = await navigator.serviceWorker.ready;
      const want = !on;
      if (want) {
        const permission = await Notification.requestPermission();
        if (permission !== 'granted') {
          setNote('Notifications are blocked for this site in your browser settings.');
          return;
        }
      }
      let subscription = await registration.pushManager.getSubscription();
      if (!subscription && want) {
        subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(PUBLIC_KEY) as BufferSource });
      }
      const topics = new Set(readTopics());
      if (want) topics.add(topic);
      else topics.delete(topic);
      const list = [...topics];
      if (subscription) {
        const response = await fetch('/api/push/subscribe', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ subscription: subscription.toJSON(), topics: list }),
        });
        if (!response.ok) throw new Error('save failed');
        // Nothing left to be told about: drop the device's subscription too.
        if (!list.length) await subscription.unsubscribe().catch(() => {});
      }
      writeTopics(list);
      setOn(want);
      trackEvent(want ? 'push_enabled' : 'push_disabled', { metadata: { topic } });
    } catch {
      setNote('Could not change notifications just now. Try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col items-center gap-1">
      <button
        type="button"
        role="switch"
        aria-checked={on}
        disabled={busy}
        onClick={toggle}
        className="inline-flex items-center gap-3 text-sm text-slate-700 dark:text-slate-200 disabled:opacity-60"
      >
        <span
          aria-hidden="true"
          className={`relative inline-block h-6 w-11 rounded-full transition-colors ${on ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-600'}`}
        >
          <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${on ? 'left-[22px]' : 'left-0.5'}`} />
        </span>
        <span>
          {on ? `Notifying this device about ${name}` : `Notify this device when ${name} goes down or recovers`}
        </span>
      </button>
      {note && <p className="text-xs text-rose-600 dark:text-rose-400">{note}</p>}
    </div>
  );
}
