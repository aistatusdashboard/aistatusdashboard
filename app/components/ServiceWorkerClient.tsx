'use client';

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';

// Registers /sw.js and tells it about in-app navigations. Moving between pages
// inside the app never reaches the worker's fetch handler, so each route change
// posts {type:"keep-page"} and the worker saves that page for offline reading
// (at most once every 30 minutes per page).
export default function ServiceWorkerClient() {
  const pathname = usePathname();

  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' }).catch(() => {});
  }, []);

  useEffect(() => {
    if (!('serviceWorker' in navigator) || !pathname) return;
    navigator.serviceWorker.ready
      .then((registration) => {
        registration.active?.postMessage({ type: 'keep-page', url: pathname + window.location.search });
      })
      .catch(() => {});
  }, [pathname]);

  return null;
}
