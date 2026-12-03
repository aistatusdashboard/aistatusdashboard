import type { Metadata } from 'next';
import { Suspense } from 'react';
import Link from 'next/link';
import NotifyInlineForm from '@/app/components/NotifyInlineForm';
import SubscriptionNotice from '@/app/components/SubscriptionNotice';
import { getCasualStatus, listCasualApps } from '@/lib/services/casual';
import { getDb } from '@/lib/db/firestore';
import { TtlCache } from '@/lib/utils/ttl-cache';
import { categoryForApp, CATEGORIES } from '@/lib/ui/categories';
import StatusBoard, { type BoardItem } from '@/app/components/casual/StatusBoard';
import { OG_BASE } from '@/lib/ui/metadata';
import { searchIncidents } from '@/lib/services/public-data';
import { formatTimeAgo } from '@/lib/utils/time';
import { VERDICT_COPY, VERDICT_ORDER, shortName, verdictKey } from '@/lib/ui/verdict';

// Rendered for each visitor, never served from a saved copy. With ISR the site
// handed out its saved page first and refreshed it afterwards, so a visitor
// saw an answer as old as the gap since the previous visitor (measured: 591s
// old after 9.5 idle minutes; app pages average a visit every ~17 minutes).
// On a site whose whole job is "is it down right now" that is the wrong
// answer, however fast it arrives. Rendering per request is cheap now: every
// read behind this page goes through the 4-minute in-memory caches, so a
// render only touches Firestore when the data could actually have changed.
export const dynamic = 'force-dynamic';

// Title and description lead with what this page already earns in Search
// Console (90 days to 2026-12-02): "ai status" 490 impressions at position 8.5,
// "ai down" 111, "ai status page" 45, "is ai working today" 36 - against
// "chatgpt status" 87 at position 28. Google Trends (US, 12 months) puts
// "ai status" at 41 to llms.txt's 1.
const TITLE = 'AI Status: Is ChatGPT, Claude or Gemini Down Right Now?';
const DESCRIPTION = `AI status page for ${listCasualApps().length} AI apps. Is ChatGPT down? Is Claude down? Is AI working today? Each provider's official status, in plain English, read every 5 minutes.`;

export const metadata: Metadata = {
  title: { absolute: TITLE },
  description: DESCRIPTION,
  alternates: { canonical: '/' },
  openGraph: {
    ...OG_BASE,
    title: 'Is your AI down right now?',
    description: DESCRIPTION,
    images: [{ url: 'https://aistatusdashboard.com/og/home', width: 1200, height: 630, alt: 'Live AI status board' }],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Is your AI down right now?',
    description: DESCRIPTION,
    images: ['https://aistatusdashboard.com/og/home'],
  },
};

// The popularity order is rewritten once a week by a cron; reading it on every
// render would be one Firestore read per visitor for no change.
const popularityCache = new TtlCache<string[]>(600_000, 1);
async function loadPopularityOrder(): Promise<string[]> {
  return popularityCache.wrap('order', async () => {
    const snap = await getDb().collection('config').doc('popularity').get();
    return (snap.data()?.order as string[] | undefined) || [];
  });
}

export default async function HomePage() {
  const apps = listCasualApps();
  // Rounded down to the hour so the incident query is identical from one render
  // to the next and is served from the read cache (a millisecond-precise
  // timestamp made every render a brand-new Firestore query).
  const hourNow = Math.floor(new Date().getTime() / 3_600_000) * 3_600_000;
  const sevenDaysAgoIso = new Date(hourNow - 7 * 24 * 60 * 60 * 1000).toISOString();

  const [statuses, incidentPayload] = await Promise.all([
    Promise.all(
      apps.map(async (app) => {
        const status = await getCasualStatus({ appId: app.id }).catch(() => null);
        return { app, status };
      })
    ),
    searchIncidents({ since: sevenDaysAgoIso, limit: 6 }).catch(() => ({ data: { incidents: [] } })),
  ]);

  // Popularity = real search demand (per-app Search Console impressions), refreshed
  // by the popularity cron into config/popularity. Apps not in it yet (brand new,
  // no searches) fall back behind the ranked ones in config order, so they never
  // vanish — they rise on their own once people start searching them.
  const configOrder = new Map(apps.map((app, index) => [app.id, index]));
  const popRank = new Map<string, number>();
  try {
    const order = await loadPopularityOrder();
    order.forEach((id, i) => popRank.set(id, i));
  } catch {
    /* no popularity doc yet: fall back to config order below */
  }
  const popularity = (id: string) => (popRank.has(id) ? popRank.get(id)! : 1000 + (configOrder.get(id) ?? 99));

  const board = statuses
    .map(({ app, status }) => {
      const key = status ? verdictKey(status.overall_status) : ('unknown' as const);
      const noPage = status ? !status.official_page.exists : false;
      return { app, status, key, noPage, name: shortName(app.id, app.label) };
    })
    .sort((a, b) => VERDICT_ORDER[a.key] - VERDICT_ORDER[b.key] || popularity(a.app.id) - popularity(b.app.id));

  // Serializable rows for the interactive board (already in the smart default
  // order: status severity first, then popularity). The client only filters/
  // re-sorts from here.
  const boardItems: BoardItem[] = board.map(({ app, key, noPage, name }) => {
    const c = categoryForApp(app.id);
    return { id: app.id, name, key, noPage, category: c ? { slug: c.slug, label: c.label } : null };
  });
  const boardCategories = Object.entries(CATEGORIES).map(([slug, c]) => ({ slug, label: c.label }));

  const verified = board.filter((item) => item.status);
  const troubled = board.filter((item) => item.key === 'down' || item.key === 'wobbly');
  const updatedAt = verified
    .map((item) => item.status!.updated_at)
    .sort()
    .pop();

  const heroSentence = verified.length === 0
    ? 'Reading every status page now…'
    : troubled.length === 0
      ? 'All quiet. Every AI we watch is up.'
      : troubled.length === 1
        ? VERDICT_COPY[troubled[0].key].sentence(troubled[0].name)
        : `${troubled.map((item) => item.name).slice(0, 3).join(', ')} ${troubled.length === 2 ? 'are' : 'and more are'} having issues.`;

  const heroTone = verified.length === 0
    ? 'text-slate-500 dark:text-slate-400'
    : troubled.some((item) => item.key === 'down')
      ? 'text-rose-600 dark:text-rose-400'
      : troubled.length
        ? 'text-amber-600 dark:text-amber-400'
        : 'text-emerald-600 dark:text-emerald-400';

  const recentIncidents = (incidentPayload.data?.incidents || []).slice(0, 6);
  const providerIds = Array.from(new Set(board.map((item) => item.app.providerId)));

  // The live board, machine-readable — so AI Overviews and assistants that
  // already cite us (ChatGPT, Perplexity) can read each app's current verdict.
  const itemListLd = {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    name: 'Live status of AI apps',
    itemListElement: board.map((item, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name: `${item.name} — ${VERDICT_COPY[item.key].label}`,
      url: `https://aistatusdashboard.com/${item.app.id}`,
    })),
  };

  const downNow = troubled.map((item) => item.name);
  const aggregateFaqs = [
    {
      q: 'Which AI is down right now?',
      a: downNow.length === 0
        ? 'No major AI app is down right now — every service we track reports itself as operational. We read 26 providers\u2019 official status pages every five minutes.'
        : `Right now ${downNow.slice(0, 5).join(', ')}${downNow.length > 5 ? ' and others' : ''} ${downNow.length === 1 ? 'is' : 'are'} reporting problems. Every other AI app we track is up.`,
    },
    {
      q: 'Are any AI services having problems today?',
      a: downNow.length === 0
        ? 'Not right now. ChatGPT, Claude, Gemini, Grok, Perplexity, DeepSeek and the other AI apps we watch all report operational.'
        : `Yes — ${downNow.join(', ')} ${downNow.length === 1 ? 'is' : 'are'} currently reporting issues on ${downNow.length === 1 ? 'its' : 'their'} official status page.`,
    },
    {
      q: 'How do you know if an AI app is down?',
      a: 'We read each provider\u2019s own official status page (or public endpoint) every five minutes and report exactly what they say, in plain English \u2014 plus 30-day uptime and outage history for each app.',
    },
  ];
  const faqLd = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: aggregateFaqs.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })),
  };

  return (
    <main className="flex-1 px-4 sm:px-6 py-10">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(itemListLd) }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(faqLd) }} />
      <div className="max-w-5xl mx-auto space-y-12">
        <Suspense fallback={null}>
          <SubscriptionNotice />
        </Suspense>
        {/* The answer, before anything else. */}
        <header className="pt-6 md:pt-10 text-center space-y-4">
          <p className="font-mono text-xs uppercase tracking-[0.28em] text-slate-500 dark:text-slate-400">
            <span className="inline-block h-2 w-2 rounded-full bg-emerald-500 animate-pulse mr-2 align-middle" aria-hidden="true" />
            Live · official pages read {updatedAt ? formatTimeAgo(updatedAt) : 'just now'}
          </p>
          <h1 className={`text-4xl sm:text-5xl md:text-6xl font-bold tracking-tight ${heroTone}`}>
            {heroSentence}
          </h1>
          <p className="text-base text-slate-600 dark:text-slate-300 max-w-2xl mx-auto">
            Every AI app&apos;s official status page, read every five minutes and put in one place —
            in plain English, exactly as the provider reports it.
          </p>
        </header>

        {/* The board. Troubled apps float to the top. */}
        <StatusBoard items={boardItems} categories={boardCategories} />

        {/* One alert CTA for the whole page. */}
        <section id="alerts" className="surface-card-strong p-6 md:p-8 max-w-2xl mx-auto text-center space-y-3">
          <h2 className="text-xl font-semibold text-slate-900 dark:text-white">
            Know the moment your AI breaks
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-300">
            One email when something goes down, one when it&apos;s back. Nothing else.
          </p>
          <NotifyInlineForm
            providerIds={providerIds}
            prompt=""
            ctaLabel="Alert me"
            className="space-y-2 max-w-md mx-auto"
          />
        </section>

        {/* What broke recently — social proof that we catch things. */}
        <section className="space-y-4">
          <h2 className="text-lg font-semibold text-slate-900 dark:text-white">This week&apos;s incidents</h2>
          {recentIncidents.length ? (
            <ul className="divide-y divide-slate-200/70 dark:divide-slate-800/70 surface-card">
              {recentIncidents.map((incident: any) => (
                <li key={incident.incident_id}>
                  <Link
                    href={incident.permalink}
                    className="flex items-center justify-between gap-4 p-4 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition"
                  >
                    <span className="min-w-0">
                      <span className="block text-sm font-medium text-slate-900 dark:text-white truncate">
                        {incident.title}
                      </span>
                      <span className="block font-mono text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        {incident.providerId} · {formatTimeAgo(incident.updatedAt)}
                      </span>
                    </span>
                    <span className="text-slate-400 shrink-0" aria-hidden="true">→</span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-slate-600 dark:text-slate-300 surface-card p-4">
              A quiet week — no outages recorded in the last 7 days.{' '}
              <Link href="/incidents" className="underline">See the full history</Link>.
            </p>
          )}
          <div className="flex flex-wrap gap-4">
            <Link href="/incidents" className="inline-block text-sm underline text-slate-700 dark:text-slate-200">
              All outage history →
            </Link>
            <Link href="/reliability" className="inline-block text-sm underline text-slate-700 dark:text-slate-200">
              Which AI is most reliable? →
            </Link>
          </div>
        </section>

        {/* What this is. */}
        <section className="grid gap-4 sm:grid-cols-3 text-sm">
          <div className="surface-card p-5">
            <p className="font-semibold text-slate-900 dark:text-white">Straight from the source</p>
            <p className="mt-1 text-slate-600 dark:text-slate-300">
              Each verdict is the provider&apos;s own status page, read every five minutes — nothing added.
            </p>
          </div>
          <div className="surface-card p-5">
            <p className="font-semibold text-slate-900 dark:text-white">People like you report in</p>
            <p className="mt-1 text-slate-600 dark:text-slate-300">
              One tap to say &ldquo;it&apos;s broken for me too&rdquo; — so you know if it&apos;s just you.
            </p>
          </div>
          <div className="surface-card p-5">
            <p className="font-semibold text-slate-900 dark:text-white">We say when there&apos;s nothing to read</p>
            <p className="mt-1 text-slate-600 dark:text-slate-300">
              If a provider publishes no status page, or we can&apos;t reach it, we say so — never a made-up green light.
            </p>
          </div>
        </section>

        {/* Explore: internal links so compare/category pages aren't orphaned. */}
        <section className="space-y-3">
          <h2 className="text-lg font-semibold text-slate-900 dark:text-white">Compare & rank</h2>
          <div className="flex flex-wrap gap-3 text-sm">
            <Link href="/reliability" className="underline text-slate-700 dark:text-slate-200">Which AI is most reliable?</Link>
            <Link href="/best/ai-chatbot" className="underline text-slate-700 dark:text-slate-200">Most reliable AI chatbot</Link>
            <Link href="/best/ai-coding-assistant" className="underline text-slate-700 dark:text-slate-200">Most reliable AI coding assistant</Link>
            <Link href="/best/ai-image-generator" className="underline text-slate-700 dark:text-slate-200">Most reliable AI image generator</Link>
            <Link href="/compare/chatgpt-vs-claude" className="underline text-slate-700 dark:text-slate-200">ChatGPT vs Claude</Link>
            <Link href="/compare/chatgpt-vs-gemini" className="underline text-slate-700 dark:text-slate-200">ChatGPT vs Gemini</Link>
            <Link href="/compare/claude-vs-gemini" className="underline text-slate-700 dark:text-slate-200">Claude vs Gemini</Link>
          </div>
        </section>

        {/* Where the site is available outside the browser tab. */}
        <section className="space-y-3">
          <h2 className="text-lg font-semibold text-slate-900 dark:text-white">Use it in your AI</h2>
          <p className="text-sm text-slate-600 dark:text-slate-300">
            Let your AI agent check this board itself: a free, read-only{' '}
            <Link href="/mcp-server" className="underline text-slate-700 dark:text-slate-200">AI Status MCP server</Link>, listed in the{' '}
            <a href="https://registry.modelcontextprotocol.io/v0/servers?search=io.github.aistatusdashboard/aistatusdashboard" className="underline text-slate-700 dark:text-slate-200">official MCP Registry</a>
            , and WebMCP tools for agents in Chrome.
          </p>
        </section>

        {/* Aggregate answers — the broad questions people and assistants ask. */}
        <section className="space-y-4">
          <h2 className="text-lg font-semibold text-slate-900 dark:text-white">Common questions</h2>
          <div className="surface-card divide-y divide-slate-200/70 dark:divide-slate-800/70">
            {aggregateFaqs.map((f) => (
              <div key={f.q} className="p-5">
                <p className="text-sm font-semibold text-slate-900 dark:text-white">{f.q}</p>
                <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">{f.a}</p>
              </div>
            ))}
          </div>
        </section>
      </div>
    </main>
  );
}
