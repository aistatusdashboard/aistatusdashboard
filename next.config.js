const buildId =
  process.env.APP_BUILD_ID ||
  process.env.GITHUB_SHA ||
  process.env.COMMIT_SHA ||
  `build-${Date.now()}`;

// /webmcp.js is loaded on every page as /webmcp.js?v=<hash of its content>, so
// a change to the script reaches visitors at once instead of waiting out a
// cached copy. Computed here, at build time, and inlined into the layout.
const webmcpVersion = require('crypto')
  .createHash('sha256')
  .update(require('fs').readFileSync(require('path').join(__dirname, 'public', 'webmcp.js')))
  .digest('hex')
  .slice(0, 12);

// Chrome origin trial token for WebMCP, sent on every response so Chrome turns
// document.modelContext on for this site without a flag. Not a secret: it is
// tied to https://aistatusdashboard.com (and subdomains) and is public by design.
// EXPIRES 2027-03-29 (the trial runs to Chrome 162). Renew or remove before then:
// https://developer.chrome.com/origintrials/ -> My Registrations -> WebMCP.
// Registered 2026-12-03.
const WEBMCP_ORIGIN_TRIAL_TOKEN =
  'Ar1anvaRiCa3z+4iZSwYyWbgPdnnYYJwUB1i6L0d7Tns0xxQr1A8vy7Z1y+jUzopNJHgpuBIshmALMUA6BMTYw4AAABoeyJvcmlnaW4iOiJodHRwczovL2Fpc3RhdHVzZGFzaGJvYXJkLmNvbTo0NDMiLCJmZWF0dXJlIjoiV2ViTUNQIiwiZXhwaXJ5IjoxODA2MzY0ODAwLCJpc1N1YmRvbWFpbiI6dHJ1ZX0=';

/** @type {import('next').NextConfig} */
const nextConfig = {
  env: {
    WEBMCP_VERSION: webmcpVersion,
  },
  experimental: {
    optimizeServerReact: true,
  },
  outputFileTracingRoot: __dirname,
  typescript: {
    ignoreBuildErrors: false,
  },
  async redirects() {
    return [
      // www -> apex in one 308. Done here rather than in middleware because on
      // Firebase App Hosting any route matched by middleware is never
      // CDN-cached, and a host check has to match every path. Behind App
      // Hosting the visitor's host arrives in `x-forwarded-host` (the `host`
      // header is the internal Cloud Run host); the `host` rule covers anything
      // that reaches the server directly.
      {
        source: '/:path*',
        has: [{ type: 'header', key: 'x-forwarded-host', value: 'www\\.aistatusdashboard\\.com.*' }],
        destination: 'https://aistatusdashboard.com/:path*',
        permanent: true,
      },
      {
        source: '/:path*',
        has: [{ type: 'host', value: 'www.aistatusdashboard.com' }],
        destination: 'https://aistatusdashboard.com/:path*',
        permanent: true,
      },
      // The old "casual mode" URLs are now the primary app pages.
      { source: '/casual', destination: '/', permanent: true },
      { source: '/casual/:appId', destination: '/:appId', permanent: true },
      { source: '/dashboard', destination: '/', permanent: true },
      { source: '/providers', destination: '/', permanent: true },
      // The developer-era /provider/<id> pages were the site's biggest traffic
      // source (June 2026: /provider/aws alone did 510 clicks / 6.5k impressions
      // on "aws bedrock status"). The rebuild blanket-redirected them all to the
      // home page, throwing that equity away. Map each to its real app page so
      // the ranking transfers to a page that actually answers the query. These
      // must precede the /provider/:id catch-all.
      { source: "/provider/openai", destination: "/chatgpt", permanent: true },
      { source: "/provider/anthropic", destination: "/claude", permanent: true },
      { source: "/provider/gemini", destination: "/gemini", permanent: true },
      { source: "/provider/google", destination: "/gemini", permanent: true },
      { source: "/provider/xai", destination: "/grok", permanent: true },
      { source: "/provider/perplexity", destination: "/perplexity", permanent: true },
      { source: "/provider/deepseek", destination: "/deepseek", permanent: true },
      { source: "/provider/meta", destination: "/meta-ai", permanent: true },
      { source: "/provider/github", destination: "/copilot", permanent: true },
      { source: "/provider/cursor", destination: "/cursor", permanent: true },
      { source: "/provider/character-ai", destination: "/character-ai", permanent: true },
      { source: "/provider/mistral", destination: "/le-chat", permanent: true },
      { source: "/provider/elevenlabs", destination: "/elevenlabs", permanent: true },
      { source: "/provider/lovable", destination: "/lovable", permanent: true },
      { source: "/provider/midjourney", destination: "/midjourney", permanent: true },
      { source: "/provider/poe", destination: "/poe", permanent: true },
      { source: "/provider/windsurf", destination: "/windsurf", permanent: true },
      { source: "/provider/vercel", destination: "/v0", permanent: true },
      { source: "/provider/notion", destination: "/notion-ai", permanent: true },
      { source: "/provider/runway", destination: "/runway", permanent: true },
      { source: "/provider/ideogram", destination: "/ideogram", permanent: true },
      { source: "/provider/grammarly", destination: "/grammarly", permanent: true },
      { source: "/provider/moonshot", destination: "/kimi", permanent: true },
      { source: "/provider/manus", destination: "/manus", permanent: true },
      { source: "/provider/minimax", destination: "/minimax", permanent: true },
      { source: "/provider/canva", destination: "/canva-ai", permanent: true },
      { source: "/provider/muse", destination: "/muse", permanent: true },
      { source: "/provider/heygen", destination: "/heygen", permanent: true },
      { source: "/provider/synthesia", destination: "/synthesia", permanent: true },
      { source: "/provider/aws", destination: "/bedrock", permanent: true },
      { source: "/provider/cerebras", destination: "/cerebras", permanent: true },
      { source: "/provider/groq", destination: "/groq", permanent: true },
      { source: "/provider/huggingface", destination: "/huggingface", permanent: true },
      { source: "/provider/replicate", destination: "/replicate", permanent: true },
      { source: "/provider/cohere", destination: "/cohere", permanent: true },
      { source: "/provider/azure", destination: "/azure-openai", permanent: true },
      { source: "/provider/stability", destination: "/stability-ai", permanent: true },
      { source: "/provider/ai21", destination: "/ai21", permanent: true },
      { source: "/provider/google-ai", destination: "/gemini-api", permanent: true },
      { source: '/provider/:id', destination: '/', permanent: true },
      { source: '/developer', destination: '/', permanent: true },
      { source: '/status', destination: '/', permanent: true },
      // Recover link equity from the torn-down developer-era URL families
      // (Search Console shows ~150 of these as 404s).
      { source: '/docs', destination: '/how-it-works', permanent: true },
      { source: '/docs/:path*', destination: '/how-it-works', permanent: true },
      { source: '/datasets', destination: '/reliability', permanent: true },
      { source: '/datasets/:path*', destination: '/reliability', permanent: true },
      { source: '/metrics', destination: '/reliability', permanent: true },
      { source: '/metrics/:path*', destination: '/reliability', permanent: true },
      { source: '/reports/:path*', destination: '/reliability', permanent: true },
      { source: '/stats', destination: '/reliability', permanent: true },
      { source: '/discovery/:path*', destination: '/', permanent: true },
      { source: '/related', destination: '/about', permanent: true },
      { source: '/changelog', destination: '/incidents', permanent: true },
      { source: '/system-health', destination: '/', permanent: true },
      { source: '/ai', destination: '/about', permanent: true },
    ];
  },
  async rewrites() {
    return [
      // Keep Firebase's canonical callback path while using the app's email-action UI.
      { source: '/__/auth/action', destination: '/auth/action' },
    ];
  },
  async headers() {
    // Security + trust headers (were entirely absent). CSP is intentionally
    // permissive for the allowed CDNs/analytics rather than strict, to harden
    // without breaking inline Next.js/gtag scripts.
    const security = [
      { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains; preload' },
      { key: 'X-Content-Type-Options', value: 'nosniff' },
      { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
      { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), browsing-topics=()' },
      { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
      { key: 'Origin-Trial', value: WEBMCP_ORIGIN_TRIAL_TOKEN },
      {
        key: 'Content-Security-Policy',
        value: [
          "default-src 'self'",
          "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://www.googletagmanager.com https://www.google-analytics.com",
          "style-src 'self' 'unsafe-inline'",
          "img-src 'self' data: https:",
          "font-src 'self' data:",
          "connect-src 'self' https://www.google-analytics.com https://region1.google-analytics.com https://www.googletagmanager.com",
          "frame-ancestors 'self'",
          "base-uri 'self'",
        ].join('; '),
      },
    ];
    // #147: an explicit public Cache-Control for /status.json was tried here
    // and made things worse — App Hosting overrode it to `no-store`, killing
    // even the server-side revalidate cache. Removed. The endpoint keeps its
    // route-level `revalidate = 60` (App Hosting stamps it `private`, but the
    // 60s server-side ISR cache still spares the container). This cap is at the
    // App Hosting / CDN layer, not something the app can override.
    return [
      { source: '/:path*', headers: security },
      // The service worker must be revalidated on every load, or a fix to it
      // could sit behind a cached copy on people's phones.
      { source: '/sw.js', headers: [{ key: 'Cache-Control', value: 'no-cache' }, { key: 'Service-Worker-Allowed', value: '/' }] },
      // Android checks this file to let the Play app open the site full screen.
      { source: '/.well-known/assetlinks.json', headers: [{ key: 'Content-Type', value: 'application/json' }, { key: 'Cache-Control', value: 'public, max-age=300' }] },
      // iOS checks this file (it has no extension) to let the iOS app open the site's links.
      { source: '/.well-known/apple-app-site-association', headers: [{ key: 'Content-Type', value: 'application/json' }, { key: 'Cache-Control', value: 'public, max-age=300' }] },
    ];
  },
  generateBuildId: async () => {
    return buildId;
  },
};

module.exports = nextConfig;
