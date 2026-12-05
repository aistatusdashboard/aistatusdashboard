/* AI Status service worker.
 *
 * This site answers "is it down right now", so the rule is: the network always
 * wins. A saved copy is shown only when the network cannot be reached, and it
 * is stamped with a banner saying it is a saved copy and how old it is - never
 * passed off as the live answer. (An earlier worker that served cached pages
 * first was retired in 0e6396c for exactly that reason.)
 *
 *  - page loads: network first; each good HTML page is saved (last 40); offline
 *    falls back to the saved copy with the banner, then to /offline.html
 *  - hashed static assets (/_next/static/): cache first
 *  - API, feeds, auth, MCP: never touched
 *  - the app posts {type:"keep-page", url} on in-app navigations (which never
 *    reach the worker) so those pages are saved too, at most every 30 minutes
 *  - web push: show the notification, open the page it names on tap
 */
const VERSION = 'v1';
const PAGES = 'pages-' + VERSION;
const STATIC = 'static-' + VERSION;
const SHELL = 'shell-' + VERSION;
const OFFLINE_URL = '/offline.html';
const MAX_PAGES = 40;
const KEEP_EVERY_MS = 30 * 60 * 1000;
const SAVED_AT = 'x-saved-at';

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(SHELL).then((cache) => cache.add(new Request(OFFLINE_URL, { cache: 'reload' }))));
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keep = new Set([PAGES, STATIC, SHELL]);
      const names = await caches.keys();
      await Promise.all(names.filter((name) => !keep.has(name)).map((name) => caches.delete(name)));
      await self.clients.claim();
    })()
  );
});

const NEVER = [/^\/api\//, /^\/mcp$/, /^\/__\//, /^\/auth\//, /^\/status\.json$/, /^\/rss\.xml$/, /^\/badge\//, /^\/og\//, /^\/sitemap\.xml$/, /^\/webmcp\.js$/, /^\/sw\.js$/];

function pageKey(url) {
  // One saved copy per page, whatever tracking parameters it was opened with.
  const u = new URL(url, self.location.origin);
  u.hash = '';
  ['source', 'utm_source', 'utm_medium', 'utm_campaign'].forEach((p) => u.searchParams.delete(p));
  return u.pathname + (u.search || '');
}

async function savePage(url, response) {
  // Only real pages: a 200, not a redirect, not an error page, and HTML.
  if (!response || response.status !== 200 || response.redirected || response.type !== 'basic') return;
  if (!(response.headers.get('content-type') || '').includes('text/html')) return;
  const body = await response.clone().blob();
  const headers = new Headers(response.headers);
  headers.set(SAVED_AT, String(Date.now()));
  const cache = await caches.open(PAGES);
  await cache.put(pageKey(url), new Response(body, { status: 200, statusText: 'OK', headers }));
  const keys = await cache.keys();
  if (keys.length > MAX_PAGES) {
    // Oldest saved first.
    const aged = await Promise.all(
      keys.map(async (key) => ({ key, at: Number(((await cache.match(key)) || new Response()).headers.get(SAVED_AT) || 0) }))
    );
    aged.sort((a, b) => a.at - b.at);
    await Promise.all(aged.slice(0, keys.length - MAX_PAGES).map((entry) => cache.delete(entry.key)));
  }
}

function ago(ms) {
  const minutes = Math.max(1, Math.round(ms / 60000));
  if (minutes < 60) return minutes + ' minute' + (minutes === 1 ? '' : 's');
  const hours = Math.round(minutes / 60);
  if (hours < 48) return hours + ' hour' + (hours === 1 ? '' : 's');
  return Math.round(hours / 24) + ' days';
}

async function savedCopy(url) {
  const cache = await caches.open(PAGES);
  const hit = await cache.match(pageKey(url));
  if (!hit) return null;
  const savedAt = Number(hit.headers.get(SAVED_AT) || 0);
  const html = await hit.text();
  // The banner is added by a small script after the page has started up, and
  // put back if anything removes it: inserted as plain HTML it was thrown away
  // when the app hydrated, leaving an old "up" with no warning at all.
  const text = 'You are offline. This is a saved copy from ' + (savedAt ? ago(Date.now() - savedAt) + ' ago' : 'earlier') + ' and may no longer be true.';
  const script =
    '<script>(function(){var t=' + JSON.stringify(text) + ';function add(){if(document.getElementById("saved-copy-banner")||!document.body)return;' +
    'var d=document.createElement("div");d.id="saved-copy-banner";d.setAttribute("role","status");d.textContent=t;' +
    'd.style.cssText="position:fixed;left:0;right:0;bottom:0;z-index:2147483647;background:#7c2d12;color:#fff;font:600 14px/1.4 system-ui,sans-serif;padding:12px 16px;text-align:center";' +
    'document.body.appendChild(d)}add();document.addEventListener("DOMContentLoaded",add);setInterval(add,1000)})();</' + 'script>';
  const stamped = /<\/head>/i.test(html) ? html.replace(/<\/head>/i, script + '</head>') : script + html;
  return new Response(stamped, { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
}

async function pageLoad(request) {
  try {
    const response = await fetch(request);
    savePage(request.url, response).catch(() => {});
    return response;
  } catch (error) {
    return (await savedCopy(request.url)) || (await caches.match(OFFLINE_URL)) || Response.error();
  }
}

async function staticAsset(request) {
  const cache = await caches.open(STATIC);
  const hit = await cache.match(request);
  if (hit) return hit;
  const response = await fetch(request);
  if (response.status === 200) cache.put(request, response.clone()).catch(() => {});
  return response;
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (NEVER.some((pattern) => pattern.test(url.pathname))) return;
  if (request.mode === 'navigate') {
    event.respondWith(pageLoad(request));
    return;
  }
  if (url.pathname.startsWith('/_next/static/')) event.respondWith(staticAsset(request));
});

self.addEventListener('message', (event) => {
  const data = event.data || {};
  if (data.type !== 'keep-page' || typeof data.url !== 'string') return;
  event.waitUntil(
    (async () => {
      const url = new URL(data.url, self.location.origin);
      if (url.origin !== self.location.origin) return;
      if (NEVER.some((pattern) => pattern.test(url.pathname))) return;
      const cache = await caches.open(PAGES);
      const hit = await cache.match(pageKey(url.href));
      if (hit && Date.now() - Number(hit.headers.get(SAVED_AT) || 0) < KEEP_EVERY_MS) return;
      try {
        await savePage(url.href, await fetch(url.href, { credentials: 'same-origin' }));
      } catch (error) {
        /* offline: keep what we have */
      }
    })()
  );
});

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch (error) {
    data = { title: 'AI Status', body: event.data ? event.data.text() : '' };
  }
  event.waitUntil(
    self.registration.showNotification(data.title || 'AI Status', {
      body: data.body || '',
      icon: '/icon-192x192.png',
      badge: '/icons/monochrome-192.png',
      tag: data.tag || 'ai-status',
      renotify: true,
      data: { url: data.url || '/' },
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = new URL((event.notification.data && event.notification.data.url) || '/', self.location.origin);
  if (target.origin !== self.location.origin) return;
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const client of windows) {
        if ('focus' in client) {
          await client.focus();
          if ('navigate' in client) await client.navigate(target.href).catch(() => {});
          return;
        }
      }
      await self.clients.openWindow(target.href);
    })()
  );
});
