import type { Metadata } from 'next';
import Link from 'next/link';
import { MCP_TOOLS } from '@/lib/mcp/tools';
import { listCasualApps } from '@/lib/services/casual';
import { OG_BASE } from '@/lib/ui/metadata';
import { breadcrumbLd } from '@/lib/ui/breadcrumbs';
import { MCP_PAGE_UPDATED } from '@/lib/mcp/page-meta';

const SITE = 'https://aistatusdashboard.com';
const ENDPOINT = `${SITE}/mcp`;
const REGISTRY_NAME = 'io.github.aistatusdashboard/aistatusdashboard';
const REGISTRY_URL = `https://registry.modelcontextprotocol.io/v0/servers?search=${REGISTRY_NAME}`;
const WEBMCP_SOURCE = 'https://github.com/aistatusdashboard/aistatusdashboard/blob/main/public/webmcp.js';
const APP_COUNT = listCasualApps().length;

// Title words come from Google Trends (US, 12 months to 2026-12-03, averages
// on one chart): ai agents 45, ai status 36, mcp server 21, claude code status 2,
// llms.txt 1, web mcp 1, webmcp <1 - with "webmcp chrome" and "webmcp google" as
// rising breakouts. "ai status" is also what this site already earns in Search
// Console. So: the two big terms the page is honestly about, then WebMCP.
const TITLE = 'AI Status MCP Server & WebMCP for AI Agents: Is ChatGPT Down?';
const DESCRIPTION = `MCP server and Chrome WebMCP tools that tell AI agents whether ChatGPT, Claude, Gemini and ${APP_COUNT - 3} other AI apps are down. ${MCP_TOOLS.length} read-only tools, no sign-in, official status read every 5 minutes.`;

export const metadata: Metadata = {
  title: { absolute: TITLE },
  description: DESCRIPTION,
  alternates: { canonical: '/mcp-server' },
  openGraph: { ...OG_BASE, title: TITLE, description: DESCRIPTION, url: `${SITE}/mcp-server`, type: 'article' },
  twitter: { card: 'summary_large_image', title: TITLE, description: DESCRIPTION },
};

// What each tool does, in the page's own words. Keyed by tool name so a tool
// added to lib/mcp/tools.ts without a line here still shows its description.
const PLAIN: Record<string, string> = {
  status_get_summary:
    'The current status of every app, or of one app or provider. With no argument it names every app that is down or having issues.',
  incidents_search:
    'Recent incidents from the providers’ status pages, newest first. Filter by app, provider, text, ongoing only, or date.',
  incidents_get:
    'One incident by its id: whether it is resolved, when it started and ended, the provider’s latest update and a link to their own report.',
};

const code = 'block overflow-x-auto rounded-lg bg-slate-900 text-slate-100 text-xs p-4 font-mono whitespace-pre';

export default function McpServerPage() {
  const jsonLd = [
    {
      '@context': 'https://schema.org',
      '@type': 'SoftwareApplication',
      name: 'AI Status MCP server',
      description: DESCRIPTION,
      url: `${SITE}/mcp-server`,
      applicationCategory: 'DeveloperApplication',
      operatingSystem: 'Any',
      softwareVersion: '2.0.0',
      dateModified: MCP_PAGE_UPDATED,
      isAccessibleForFree: true,
      offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
      featureList: MCP_TOOLS.map((tool) => `${tool.name}: ${PLAIN[tool.name] || tool.description}`),
      installUrl: ENDPOINT,
      codeRepository: 'https://github.com/aistatusdashboard/aistatusdashboard',
      publisher: { '@type': 'Organization', name: 'AI Status', url: SITE },
    },
    breadcrumbLd([
      { name: 'AI Status', path: '/' },
      { name: 'MCP server', path: '/mcp-server' },
    ]),
  ];

  return (
    <main className="flex-1 px-4 sm:px-6 py-10">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <div className="max-w-3xl mx-auto space-y-8">
        <header className="pt-4 space-y-3">
          <h1 className="text-3xl md:text-4xl font-bold tracking-tight text-slate-900 dark:text-white">
            AI Status MCP server and WebMCP tools
          </h1>
          <p className="text-base text-slate-600 dark:text-slate-300">
            Let your AI agent check whether an AI app is down. The same answer this site gives people — the official
            status of {APP_COUNT} AI apps, read from each provider&apos;s own status page every five minutes — as{' '}
            {MCP_TOOLS.length} read-only tools. Free, no sign-in, no key.
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">Updated {MCP_PAGE_UPDATED}</p>
        </header>

        <section className="surface-card p-6 space-y-3">
          <h2 className="text-xl font-semibold text-slate-900 dark:text-white">Connect the MCP server</h2>
          <p className="text-sm text-slate-600 dark:text-slate-300">
            A remote MCP server over Streamable HTTP. Give your client this address:
          </p>
          <code className={code}>{ENDPOINT}</code>
          <p className="text-sm text-slate-600 dark:text-slate-300">In Claude Code:</p>
          <code className={code}>{`claude mcp add --transport http ai-status ${ENDPOINT}`}</code>
          <p className="text-sm text-slate-600 dark:text-slate-300">
            In a client configured with JSON (Cursor and others that accept a server URL):
          </p>
          <code className={code}>{`{
  "mcpServers": {
    "ai-status": { "url": "${ENDPOINT}" }
  }
}`}</code>
          <p className="text-sm text-slate-600 dark:text-slate-300">
            Listed in the official MCP Registry as{' '}
            <a href={REGISTRY_URL} className="underline text-slate-700 dark:text-slate-200">
              {REGISTRY_NAME}
            </a>
            .
          </p>
        </section>

        <section className="surface-card p-6 space-y-4">
          <h2 className="text-xl font-semibold text-slate-900 dark:text-white">The tools</h2>
          <ul className="space-y-3">
            {MCP_TOOLS.map((tool) => (
              <li key={tool.name} className="text-sm text-slate-600 dark:text-slate-300">
                <span className="font-mono font-semibold text-slate-900 dark:text-white">{tool.name}</span>{' '}
                <span className="text-xs uppercase tracking-wide text-emerald-700 dark:text-emerald-400">read-only</span>
                <br />
                {PLAIN[tool.name] || tool.description}
              </li>
            ))}
          </ul>
          <p className="text-sm text-slate-600 dark:text-slate-300">
            Ask your agent &ldquo;is ChatGPT down?&rdquo; and it calls <span className="font-mono">status_get_summary</span>.
            An answer looks like this:
          </p>
          <code className={code}>{`ChatGPT (OpenAI): up. No widespread issues detected.
Official status page https://status.openai.com reads "operational" as of 2026-12-03T16:40:06Z.
Page: https://aistatusdashboard.com/chatgpt`}</code>
          <p className="text-sm text-slate-600 dark:text-slate-300">
            Incident titles and updates are the providers&apos; own words. An app that is only part of its
            provider&apos;s status page, such as ChatGPT on OpenAI&apos;s, is judged on its own parts: an API-only
            incident does not show as ChatGPT being down.
          </p>
        </section>

        <section className="surface-card p-6 space-y-3">
          <h2 className="text-xl font-semibold text-slate-900 dark:text-white">Works with WebMCP in Chrome</h2>
          <p className="text-sm text-slate-600 dark:text-slate-300">
            WebMCP lets a page hand tools to the agent inside the browser. Every page of this site registers the same{' '}
            {MCP_TOOLS.length} tools, all read-only: {MCP_TOOLS.map((tool) => tool.name).join(', ')}. An agent in Chrome can
            call them while you are on the site, with nothing to install or connect.
          </p>
          <p className="text-sm text-slate-600 dark:text-slate-300">
            It works in Chrome without a flag during Chrome&apos;s WebMCP origin trial (Chrome 149 to 162), which this
            site has joined. In other browsers the script does nothing.
          </p>
          <p className="text-sm text-slate-600 dark:text-slate-300">
            Adding web MCP tools to your own site? Ours is one small script you can read:{' '}
            <a href="/webmcp.js" className="underline text-slate-700 dark:text-slate-200">
              /webmcp.js
            </a>{' '}
            (
            <a href={WEBMCP_SOURCE} className="underline text-slate-700 dark:text-slate-200">
              source on GitHub
            </a>
            ). It registers each tool with <span className="font-mono">document.modelContext.registerTool</span>, marks
            them read-only and as returning third-party text, and reads only this site&apos;s own public data.
          </p>
        </section>

        <section className="surface-card p-6 space-y-3">
          <h2 className="text-xl font-semibold text-slate-900 dark:text-white">Without MCP</h2>
          <p className="text-sm text-slate-600 dark:text-slate-300">The same data is public in plain formats:</p>
          <ul className="text-sm text-slate-600 dark:text-slate-300 list-disc pl-5 space-y-1">
            <li>
              <a href="/status.json" className="underline text-slate-700 dark:text-slate-200">/status.json</a> — every
              app&apos;s current status in one request
            </li>
            <li>
              <a href="/rss.xml" className="underline text-slate-700 dark:text-slate-200">/rss.xml</a> — the incident feed
            </li>
            <li>
              <a href="/llms.txt" className="underline text-slate-700 dark:text-slate-200">/llms.txt</a> — a map of the
              site for assistants
            </li>
            <li>
              <Link href="/embed" className="underline text-slate-700 dark:text-slate-200">Status badges</Link> — a live
              badge for any app, for a README or a status page
            </li>
          </ul>
          <div className="flex flex-wrap gap-3 pt-1">
            <Link href="/" className="cta-secondary text-xs">See the live board</Link>
            <Link href="/how-it-works" className="cta-secondary text-xs">How the status is read</Link>
          </div>
        </section>
      </div>
    </main>
  );
}
