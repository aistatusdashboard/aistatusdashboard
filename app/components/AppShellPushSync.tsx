'use client';

import { useEffect } from 'react';
import { readTopics } from '@/app/components/PushToggle';
import { registerApnsDevice, storedApnsDevice, whenAppShell, type ApnsDevice } from '@/lib/utils/app-shell-client';

// iOS app only. iOS can replace a device's push token at any time; when it
// does, and notifications are on, the new token is registered in place of the
// old one without asking anything.
export default function AppShellPushSync() {
  useEffect(() => {
    const sync = (device: ApnsDevice | null | undefined) => {
      if (!device || typeof device.token !== 'string') return;
      const topics = readTopics();
      if (!topics.length) return;
      const stored = storedApnsDevice();
      if (stored && stored.token === device.token) return;
      registerApnsDevice(device, topics).catch(() => {});
    };
    const onToken = (event: Event) => sync((event as CustomEvent<ApnsDevice>).detail);
    window.addEventListener('appshell:pushtoken', onToken);
    whenAppShell()
      .then((shell) => (shell?.push?.supported ? shell.push.current() : null))
      .then(sync)
      .catch(() => {});
    return () => window.removeEventListener('appshell:pushtoken', onToken);
  }, []);

  return null;
}
