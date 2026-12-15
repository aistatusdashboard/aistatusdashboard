// The iOS app is a native shell around this site. On every page, before first
// paint, it adds the class `app-shell-ios` to <html> and defines
// window.AppShell (native share sheet, haptics, and push through Apple's
// service: there is no service worker push, Notification or PushManager in it).
export type ApnsDevice = { token: string; bundleId: string; environment: 'production' | 'development' };

export type AppShellApi = {
  platform: string;
  bundleId: string;
  share?: (data: { title?: string; text?: string; url?: string }) => Promise<unknown>;
  push?: {
    supported: boolean;
    permission: () => Promise<'granted' | 'denied' | 'prompt'>;
    enable: () => Promise<ApnsDevice>;
    current: () => Promise<ApnsDevice | null>;
    disable: () => Promise<unknown>;
  };
};

const DEVICE_KEY = 'ai-status-apns-device-v1';

export function inIosApp(): boolean {
  return typeof document !== 'undefined' && document.documentElement.classList.contains('app-shell-ios');
}

export function appShell(): AppShellApi | null {
  return (typeof window !== 'undefined' && (window as any).AppShell) || null;
}

/** window.AppShell, waiting for the shell's script if it has not run yet. Null on the web. */
export function whenAppShell(): Promise<AppShellApi | null> {
  const now = appShell();
  if (now || !inIosApp()) return Promise.resolve(now);
  return new Promise((resolve) => {
    const done = () => {
      window.removeEventListener('appshell:ready', done);
      clearTimeout(timer);
      resolve(appShell());
    };
    const timer = setTimeout(done, 3000);
    window.addEventListener('appshell:ready', done);
  });
}

/** The device last registered with the server, so it can be removed even after
 *  notifications were turned off in iOS Settings or iOS issued a new token. */
export function storedApnsDevice(): ApnsDevice | null {
  try {
    const raw = JSON.parse(localStorage.getItem(DEVICE_KEY) || 'null');
    return raw && typeof raw.token === 'string' ? raw : null;
  } catch {
    return null;
  }
}

/** Tell the server which topics this device wants (none removes its record). Throws if that fails. */
export async function registerApnsDevice(device: ApnsDevice, topics: string[]): Promise<void> {
  const response = await fetch('/api/push/subscribe', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ apns: device, topics }),
  });
  if (!response.ok) throw new Error('save failed');
  const previous = storedApnsDevice();
  try {
    if (topics.length) localStorage.setItem(DEVICE_KEY, JSON.stringify(device));
    else localStorage.removeItem(DEVICE_KEY);
  } catch {
    /* private mode: the server copy is still right */
  }
  // iOS replaced the token: the old one must not keep a record.
  if (previous && previous.token !== device.token) {
    await fetch('/api/push/subscribe', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ apns: { token: previous.token } }),
    }).catch(() => {});
  }
}
