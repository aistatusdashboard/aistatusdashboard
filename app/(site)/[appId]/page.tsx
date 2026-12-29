import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import Image from 'next/image';
import Link from 'next/link';
import { providerIsEndpointOnly, getCasualApp, getCasualStatus, listCasualApps, listUpAlternatives } from '@/lib/services/casual';
import { getAppReliability } from '@/lib/services/reliability';
import { getStatusStrip } from '@/lib/services/status-strip';
import { incidentAppliesToApp } from '@/lib/services/app-scope';
import StatusStrip from '@/app/components/casual/StatusStrip';
import { intelligenceService } from '@/lib/services/intelligence';
import { normalizeIncidentDates } from '@/lib/utils/normalize-dates';
import { breadcrumbLd } from '@/lib/ui/breadcrumbs';
import { OG_BASE } from '@/lib/ui/metadata';
import { categoryForApp, rivalFor, comparePath } from '@/lib/ui/categories';
import { APP_DESCRIPTIONS } from '@/lib/casual/descriptions';
import NotifyInlineForm from '@/app/components/NotifyInlineForm';
import PushToggle from '@/app/components/PushToggle';
import CasualReportPanel from '@/app/components/casual/CasualReportPanel';
import CasualShareButton from '@/app/components/casual/CasualShareButton';
import SharePrompt from '@/app/components/casual/SharePrompt';
import CasualHelpful from '@/app/components/casual/CasualHelpful';
import ClientTimestamp from '@/app/components/ClientTimestamp';
import { formatTimeAgo } from '@/lib/utils/time';
import {
  APP_LOGOS, FALLBACK_LOGO,
  VERDICT_COPY,
  VERDICT_TONE,
  shortName,
  verdictKey,
} from '@/lib/ui/verdict';

type AppParams = { appId: string };

// Rendered for each visitor, never served from a saved copy. With ISR the site
// handed out its saved page first and refreshed it afterwards, so a visitor
// saw an answer as old as the gap since the previous visitor (measured: 591s
// old after 9.5 idle minutes; app pages average a visit every ~17 minutes).
// On a site whose whole job is "is it down right now" that is the wrong
// answer, however fast it arrives. Rendering per request is cheap now: every
// read behind this page goes through the 4-minute in-memory caches.
// Unknown slugs (scanner bots, old links) 404 through notFound() below.
export const dynamic = 'force-dynamic';

const STATUS_FIRST_TITLES = new Set([
  'azure-openai', 'gemini-api', 'replicate', 'groq', 'cohere',
  'chatgpt', 'claude', 'claude-code', 'character-ai',
]);

export async function generateMetadata({ params }: { params: Promise<AppParams> }): Promise<Metadata> {
  const { appId } = await params;
  const app = getCasualApp(appId);
  if (!app) return { title: 'Status' };
  const name = shortName(app.id, app.label);
  // Most pages are found by "is X down". These are found by "X status":
  // Search Console, Aug 2025 - Dec 2026, impressions for "status" queries
  // against "down" queries - Azure OpenAI 122 v 2, Gemini API 85 v 9, Replicate
  // 51 v 3, Groq 46 v 9, Cohere 29 v 0 (earned by their old /provider/ pages);
  // and Dec 1-29 2026, "status"/"uptime" against "down" - ChatGPT 588 v 163,
  // Character.AI 348 v 210, Claude 313 v 100, Claude Code 191 v 85.
  // Their title leads with the term people use; everyone else keeps the
  // original wording, which is what the working pages rank on.
  const statusFirst = STATUS_FIRST_TITLES.has(app.id);
  const title = statusFirst ? `${name} status: is it down? Live uptime` : `Is ${name} down? Live status & uptime`;
  // No status page comes first: never promise a provider's official status there.
  const description = providerIsEndpointOnly(app.providerId)
    ? `Is ${name} down right now? ${app.providerDisplay} publishes no status page, so we check ${name}'s servers every few minutes and count reports from other users. Plus ${name}'s 30-day history.`
    : statusFirst
      ? `${name} status page: is ${name} down right now? ${app.providerDisplay}'s official status, read every 5 minutes, with ${name}'s 30-day uptime and outage history.`
      : `Is ${name} down right now? ${app.providerDisplay}'s official status, read every 5 minutes, plus ${name}'s 30-day uptime and outage history.`;
  return {
    title,
    description,
    alternates: { canonical: `/${app.id}` },
    openGraph: {
      ...OG_BASE,
      title,
      description,
      url: `https://aistatusdashboard.com/${app.id}`,
      type: 'website',
      images: [{ url: `https://aistatusdashboard.com/og/app/${app.id}`, width: 1200, height: 630, alt: `${name} status` }],
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
      images: [`https://aistatusdashboard.com/og/app/${app.id}`],
    },
  };
}

export default async function AppStatusPage({ params }: { params: Promise<AppParams> }) {
  const { appId } = await params;
  const app = getCasualApp(appId);
  if (!app) return notFound();
  // Uppercase variants (/ChatGPT) are redirected to the lowercase URL by the
  // middleware. Never do that redirect here: from this ISR page it emits a
  // doubled Location header ("/chatgpt,/chatgpt") - see 4c68c76 and 598457a.

  const [status, reliability, strip, recentIncidents] = await Promise.all([
    getCasualStatus({ appId: app.id }).catch(() => null),
    getAppReliability(app.providerId).catch(() => null),
    getStatusStrip(app.providerId, app.id).catch(() => []),
    // The app's own recent incidents, linked inline. Each incident page ranks
    // far better than this templated app page, so surfacing them here gives the
    // page unique, dated, per-app content and funnels crawl + link equity to
    // the pages that already rank.
    // Same query the verdict uses (so it is served from the read cache), then
    // only this app's incidents: ChatGPT's page does not list API-only ones.
    intelligenceService
      .getIncidents({ providerId: app.providerId, limit: 20 })
      .then((rows) => rows.filter((row) => incidentAppliesToApp(row, app)).slice(0, 6).map(normalizeIncidentDates))
      .catch(() => []),
  ]);
  const name = shortName(app.id, app.label);
  const appCategory = categoryForApp(app.id);
  const rivalId = rivalFor(app.id);
  const rivalApp = rivalId ? getCasualApp(rivalId) : null;

  if (!status) {
    // Data layer unreachable (e.g. build-time prerender): render an honest
    // "checking" shell; ISR replaces it within a minute at runtime.
    return (
      <main className="flex-1 px-4 sm:px-6 py-10">
        <div className="max-w-3xl mx-auto pt-6 text-center space-y-4">
          <p className="font-mono text-xs uppercase tracking-[0.28em] text-slate-500 dark:text-slate-400">
            Is {name} down?
          </p>
          <h1 className="text-4xl sm:text-5xl font-bold tracking-tight text-slate-500 dark:text-slate-400">
            Checking {name} now…
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-300">
            Refresh in a few seconds for a live verdict.
          </p>
        </div>
      </main>
    );
  }

  const key = verdictKey(status.overall_status);
  const tone = VERDICT_TONE[key];
  const page = status.official_page;
  // No status page: all we read is whether the provider's servers answer.
  // Nothing on the page may then say the provider "reports" anything.
  const endpointOnly = page.kind === 'endpoint';
  const sourceKind = endpointOnly ? 'public endpoint' : 'status page';
  const byReports = endpointOnly && key === 'wobbly';

  const answer =
    key === 'down'
      ? `Yes — ${name} looks down.`
      : key === 'wobbly'
        ? `Sort of — ${name} is having issues.`
        : key === 'unknown'
          ? `We can't read ${name}'s status right now.`
          : `No — ${name} is up.`;

  const reports = status.is_it_just_me;
  const typicalResolution = status.history.typical_resolution_minutes;
  const lastSimilar = status.history.last_similar_event;

  // "What's still working" — the thing you actually want mid-outage.
  const alternatives = (await listUpAlternatives(app.id, 4)).map((item) => ({
    id: item.id,
    name: shortName(item.id, item.label),
  }));

  const troubledSurfaces = status.surfaces.filter((s) => s.status !== 'operational');

  // Real-data FAQ: rendered on the page AND mirrored into FAQPage JSON-LD
  // (Google requires content parity between the two).
  const provider = app.providerDisplay;
  const statusPageHost = status.evidence.find((e) => e.type === 'official')?.url;
  // Evergreen reliability facts — these give the page something to rank for
  // between outages ("how reliable is X", "X uptime", "how often does X go down").
  const uptimeText = reliability ? `${reliability.uptimePct.toFixed(reliability.uptimePct >= 99.9 ? 2 : 1)}%` : null;
  const rankText = reliability?.rank ? `#${reliability.rank} of ${reliability.total}` : null;
  const reliabilityAnswer = reliability
    ? reliability.incidentCount === 0
      ? (reliability.limitedData
        ? `${provider} publishes no incident feed we can read, so we have no outage history for ${name} — only a live reachability check.`
        : `Very reliable lately: over the last ${reliability.windowDays} days we recorded no ${provider} incidents, for ${uptimeText} uptime${rankText ? ` — ${rankText} of the AI apps we track` : ''}.`)
      : `Over the last ${reliability.windowDays} days ${name} had ${reliability.incidentCount} incident${reliability.incidentCount === 1 ? '' : 's'} totalling about ${reliability.downtimeMinutes} minutes of disruption, for ${uptimeText} uptime${rankText ? ` — ${rankText} of the AI apps we track` : ''}. The longest single incident lasted ${reliability.longestIncidentMinutes >= 1440 ? '24 hours or more' : `about ${reliability.longestIncidentMinutes} minutes`}.`
    : `We are still building ${name}'s outage history.`;

  const faqs: Array<{ q: string; a: string }> = [
    {
      q: `Is ${name} down right now?`,
      a: endpointOnly
        ? `${answer} ${status.headline} ${provider} publishes no status page for ${name}, so this is based on whether its servers answer (checked every few minutes) and on reports from people on this page.`
        : `${answer} ${status.headline} This is ${provider}'s own reported status, read every five minutes.`,
    },
    {
      q: `Why is ${name} not working for me?`,
      a:
        key === 'up'
          ? `${endpointOnly ? `${name}'s servers are answering and few people are reporting problems` : `${provider} reports ${name} as operational`} right now, so a problem is likely on your side: try refreshing, logging out and back in, disabling VPNs or browser extensions, or switching networks. If others start reporting the same issue, this page will say so.`
          : `${name} is currently having service-side problems, so it is probably not you. ${status.symptoms.slice(0, 2).join('. ')}.`,
    },
    {
      q: `How long do ${name} outages usually last?`,
      a: typicalResolution
        ? `Based on recent ${provider} incidents we have tracked, outages like this typically resolve in about ${typicalResolution} minutes, though major incidents can take longer.`
        : `Most ${provider} incidents we have tracked resolve within an hour, though major outages can take several hours. Check the outage history on this site for recent examples.`,
    },
    {
      q: `What can I use while ${name} is down?`,
      a: alternatives.length
        ? `Right now these comparable AI services report themselves as up: ${alternatives.map((item) => item.name).join(', ')}.`
        : `Check our live board at aistatusdashboard.com for AI services that are currently up.`,
    },
    {
      q: `Does ${name} have an official status page?`,
      a: statusPageHost
        ? `Yes — ${provider} publishes an official status page at ${statusPageHost}; this page mirrors it.`
        : `No. ${provider} does not publish a status page for ${name}. This page checks whether ${name}'s servers answer and counts reports from people who visit it.`,
    },
    {
      q: `How reliable is ${name}?`,
      a: reliabilityAnswer,
    },
    {
      q: `How often does ${name} go down?`,
      a: reliability
        ? reliability.incidentCount === 0
          ? `${name} has not had a recorded incident in the last ${reliability.windowDays} days.`
          : `${name} has had ${reliability.incidentCount} incident${reliability.incidentCount === 1 ? '' : 's'} in the last ${reliability.windowDays} days${reliability.lastIncidentAt ? `, most recently on ${new Date(reliability.lastIncidentAt).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' })}` : ''}. See the full outage history below.`
        : `See ${name}'s outage history below.`,
    },
  ];

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: faqs.map((faq) => ({
      '@type': 'Question',
      name: faq.q,
      acceptedAnswer: { '@type': 'Answer', text: faq.a },
    })),
  };

  return (
    <main className="flex-1 px-4 sm:px-6 py-10">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbLd([{ name: 'Home', path: '/' }, { name: name, path: `/${app.id}` }])) }} />
      <div className="max-w-3xl mx-auto space-y-10">
        {/* The answer. */}
        <header className="pt-6 text-center space-y-4">
          <div className="flex items-center justify-center gap-3">
            <Image src={APP_LOGOS[app.id] || FALLBACK_LOGO} alt="" width={32} height={32} priority className="rounded-lg" />
            <p className="font-mono text-xs uppercase tracking-[0.28em] text-slate-500 dark:text-slate-400">
              Is {name} down?
            </p>
          </div>
          <h1 className={`text-4xl sm:text-5xl font-bold tracking-tight ${tone.text}`}>{answer}</h1>
          <p className="font-mono text-xs text-slate-500 dark:text-slate-400">
            <span className={`inline-block h-2 w-2 rounded-full mr-2 align-middle ${tone.dot} ${key !== 'up' ? 'animate-pulse' : ''}`} aria-hidden="true" />
            checked {formatTimeAgo(status.updated_at)} · {reports.reports} user report{reports.reports === 1 ? '' : 's'} in the last {reports.window_minutes} min
          </p>
          {key !== 'up' && (
            <p className="text-base text-slate-700 dark:text-slate-200 max-w-xl mx-auto">{status.headline}</p>
          )}
          {key !== 'up' && (
            <div className="max-w-md mx-auto pt-2">
              <NotifyInlineForm
                providerIds={[app.providerId]}
                prompt=""
                ctaLabel={`Email me when ${name} is back`}
                className="space-y-2"
              />
            </div>
          )}
          {/* In-the-moment share prompt: only when down/degraded (the "it's not
              just you" moment), once per browser. */}
          {key !== 'up' && (
            <div className="pt-2">
              <SharePrompt text={`${answer} ${status.headline}`} path={`/${app.id}`} />
            </div>
          )}
        </header>

        {/* Plain-language context: what this app is. Unique, factual content per
            page (helps visitors, differentiates every page from the template). */}
        {APP_DESCRIPTIONS[app.id] && (
          <p className="text-sm text-slate-600 dark:text-slate-300 text-center max-w-xl mx-auto">
            {APP_DESCRIPTIONS[app.id]}
          </p>
        )}

        {/* The provider's own word, when it's open but stale: shown, not scored. */}
        {status.official_notices.length > 0 && (
          <section className="surface-card p-5 space-y-2">
            <p className="font-mono text-xs uppercase tracking-[0.2em] text-slate-500 dark:text-slate-400">
              Still open on {app.providerDisplay}&apos;s status page
            </p>
            <ul className="space-y-1.5">
              {status.official_notices.map((notice) => (
                <li key={notice.id} className="text-sm text-slate-700 dark:text-slate-200">
                  <Link href={notice.url} className="underline">{notice.title}</Link>
                  <span className="text-slate-500 dark:text-slate-400">
                    {' '}— marked {notice.status}, no update since {formatTimeAgo(notice.updated_at)}
                  </span>
                </li>
              ))}
            </ul>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {app.providerDisplay} still lists this on its status page while reporting overall service as operational — usually an incident being monitored after a fix. It may still affect a specific feature.
            </p>
          </section>
        )}

        {/* What the provider says, and when we read it. */}
        <section className="surface-card p-5 space-y-3">
          <p className="font-mono text-xs uppercase tracking-[0.2em] text-slate-500 dark:text-slate-400">
            {page.exists ? (endpointOnly ? 'No official status page' : `${app.providerDisplay}'s ${sourceKind}`) : 'No official status'}
          </p>
          {page.exists ? (
            <p className="text-sm text-slate-700 dark:text-slate-200">
              {endpointOnly
                ? `${app.providerDisplay} publishes no status page for ${name}. We check that its servers answer${page.read_at ? ` (last checked ${formatTimeAgo(page.read_at)})` : ''}; they ${page.status === 'operational' ? 'do' : 'do not, or we could not tell'}.`
                : `${page.read_at ? `Read ${formatTimeAgo(page.read_at)}` : 'Not read yet'}${page.says ? ` — ${page.says}` : ''}`}
              {page.url && (
                <>
                  {' '}
                  <a className="underline" href={page.url} rel="noopener noreferrer" target="_blank">
                    open it
                  </a>
                </>
              )}
            </p>
          ) : (
            <p className="text-sm text-slate-600 dark:text-slate-300">
              {app.providerDisplay} publishes no status page or public endpoint we can read.
            </p>
          )}
          <p className="text-xs text-slate-500 dark:text-slate-400 border-t border-slate-200/70 dark:border-slate-700/60 pt-3">
            As of{' '}
            {/* Rendered in the viewer's own timezone on the client; the server
                falls back to UTC so crawlers still get an absolute time. */}
            <ClientTimestamp date={new Date(status.updated_at)} format="datetime" />
            ,{' '}
            {endpointOnly
              ? byReports
                ? `many people here are reporting problems with ${name}; ${app.providerDisplay} has not confirmed anything.`
                : `${name}'s servers ${key === 'up' ? 'are answering and few people are reporting problems' : key === 'down' ? 'are not answering' : 'could not be checked'}.`
              : `${app.providerDisplay} reports ${name} as ${key === 'up' ? 'operational' : key === 'wobbly' ? 'having issues' : key === 'down' ? 'experiencing an outage' : 'unknown'}.`}
          </p>
        </section>

        <StatusStrip days={strip} name={name} provider={app.providerDisplay} endpointOnly={endpointOnly} />

        {/* Is it just me? */}
        <section className="surface-card-strong p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-lg font-semibold text-slate-900 dark:text-white">Is it just you?</h2>
            <span className={`px-3 py-1 text-xs font-semibold rounded-full border ${reports.likely_global ? VERDICT_TONE.wobbly.badge : VERDICT_TONE.up.badge}`}>
              {reports.likely_global ? 'Others are reporting problems too' : 'Probably just you'}
            </span>
          </div>
          <p className="text-sm text-slate-600 dark:text-slate-300">{reports.note}</p>
          <CasualReportPanel appId={app.id} surfaces={status.surfaces} />
        </section>

        {/* What's off, what to do. */}
        {key !== 'up' && (
          <section className="grid gap-4 sm:grid-cols-2">
            <div className="surface-card p-5">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">What you might be seeing</h2>
              <ul className="mt-2 text-sm text-slate-600 dark:text-slate-300 list-disc list-inside space-y-1">
                {status.symptoms.map((symptom) => (
                  <li key={symptom}>{symptom}</li>
                ))}
              </ul>
              {troubledSurfaces.length > 0 && (
                <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
                  Affected: {troubledSurfaces.map((s) => s.label).join(', ')}
                </p>
              )}
            </div>
            <div className="surface-card p-5">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">What you can do now</h2>
              <ul className="mt-2 text-sm text-slate-600 dark:text-slate-300 list-disc list-inside space-y-1">
                {status.actions.map((action) => (
                  <li key={action}>{action}</li>
                ))}
              </ul>
            </div>
          </section>
        )}

        {/* When will it be back + alternatives. */}
        {key !== 'up' && (
          <section className="grid gap-4 sm:grid-cols-2">
            <div className="surface-card p-5">
              <p className="font-mono text-xs uppercase tracking-[0.2em] text-slate-500 dark:text-slate-400">
                Outages like this usually last
              </p>
              <p className="mt-2 text-3xl font-bold text-slate-900 dark:text-white">
                {typicalResolution ? `~${typicalResolution} min` : 'Hard to say yet'}
              </p>
              {lastSimilar && (
                <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                  Last time: {lastSimilar.title} — back in {lastSimilar.duration_minutes || '?'} min.
                </p>
              )}
            </div>
            <div className="surface-card p-5">
              <p className="font-mono text-xs uppercase tracking-[0.2em] text-slate-500 dark:text-slate-400">
                Working right now
              </p>
              {alternatives.length ? (
                <div className="mt-3 flex flex-wrap gap-2">
                  {alternatives.map((item) => (
                    <Link
                      key={item.id}
                      href={`/${item.id}`}
                      className="inline-flex items-center gap-2 rounded-full border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 px-3 py-1.5 text-sm font-medium text-emerald-800 dark:text-emerald-300"
                    >
                      <span className="h-2 w-2 rounded-full bg-emerald-500" aria-hidden="true" />
                      {item.name}
                    </Link>
                  ))}
                </div>
              ) : (
                <p className="mt-3 text-sm text-slate-600 dark:text-slate-300">
                  Nothing we can confidently recommend right now.
                </p>
              )}
            </div>
          </section>
        )}

        {/* Quiet-state CTA: the outage case is captured inline under the hero. */}
        {key === 'up' && (
          <section id="alerts" className="surface-card-strong p-6 text-center space-y-3">
            <h2 className="text-lg font-semibold text-slate-900 dark:text-white">
              Get an email the next time {name} breaks
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              One email when {name} goes down, one when it&apos;s back. Nothing else.
            </p>
            <NotifyInlineForm
              providerIds={[app.providerId]}
              prompt=""
              ctaLabel="Alert me"
              className="space-y-2 max-w-md mx-auto"
            />
          </section>
        )}

        {/* Per-app push switch (shown only where the browser supports web push). */}
        <PushToggle topic={app.providerId} name={name} />

        <section className="flex flex-wrap items-center justify-center gap-4">
          <CasualShareButton text={`${answer} ${status.headline}`} path={`/${app.id}`} where="app" />
          <CasualHelpful appId={app.id} />
        </section>

        {/* Real-data FAQ — the questions people actually search mid-outage. */}
        <section className="space-y-3">
          <h2 className="text-lg font-semibold text-slate-900 dark:text-white">Common questions</h2>
          <div className="surface-card divide-y divide-slate-200/70 dark:divide-slate-800/70">
            {faqs.slice(1).map((faq) => (
              <details key={faq.q} className="p-4 group">
                <summary className="text-sm font-semibold text-slate-900 dark:text-white cursor-pointer list-none flex justify-between items-center">
                  {faq.q}
                  <span className="text-slate-400 group-open:rotate-90 transition-transform" aria-hidden="true">›</span>
                </summary>
                <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">{faq.a}</p>
              </details>
            ))}
          </div>
        </section>

        {/* Evergreen: reliability facts that rank between outages. */}
        {reliability && (
          <section className="surface-card p-5 space-y-4">
            <h2 className="text-lg font-semibold text-slate-900 dark:text-white">
              How reliable is {name}?
            </h2>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <p className="text-2xl font-bold text-slate-900 dark:text-white">{uptimeText}</p>
                <p className="text-xs text-slate-500 dark:text-slate-400">uptime · last {reliability.windowDays} days</p>
              </div>
              <div>
                <p className="text-2xl font-bold text-slate-900 dark:text-white">{reliability.incidentCount}</p>
                <p className="text-xs text-slate-500 dark:text-slate-400">incident{reliability.incidentCount === 1 ? '' : 's'} · {reliability.windowDays} days</p>
              </div>
              <div>
                <p className="text-2xl font-bold text-slate-900 dark:text-white">{reliability.limitedData ? '—' : reliability.longestIncidentMinutes >= 1440 ? '\u226524h' : reliability.longestIncidentMinutes > 0 ? `${reliability.longestIncidentMinutes}m` : '\u2014'}</p>
                <p className="text-xs text-slate-500 dark:text-slate-400">longest outage</p>
              </div>
              <div>
                <p className="text-2xl font-bold text-slate-900 dark:text-white">{rankText || '—'}</p>
                <p className="text-xs text-slate-500 dark:text-slate-400">reliability rank</p>
              </div>
            </div>
            <p className="text-sm text-slate-600 dark:text-slate-300">{reliabilityAnswer}</p>
            <p className="flex flex-wrap gap-4 text-sm">
              <Link href="/reliability" className="underline text-slate-700 dark:text-slate-200">
                Compare AI reliability →
              </Link>
              <Link href={`/incidents?app=${app.id}`} className="underline text-slate-700 dark:text-slate-200">
                {name}&apos;s full outage history →
              </Link>
              {rivalApp && (
                <Link href={comparePath(app.id, rivalApp.id)} className="underline text-slate-700 dark:text-slate-200">
                  {name} vs {shortName(rivalApp.id, rivalApp.label)} →
                </Link>
              )}
              {appCategory && (
                <Link href={`/best/${appCategory.slug}`} className="underline text-slate-700 dark:text-slate-200">
                  Most reliable {appCategory.label} →
                </Link>
              )}
            </p>
          </section>
        )}

        {/* Recent incidents for this app — unique, dated, and each a direct link
            to the incident page (which ranks far better than this one). */}
        {recentIncidents.length > 0 && (
          <section className="space-y-3">
            <h2 className="text-lg font-semibold text-slate-900 dark:text-white">
              Recent {name} incidents
            </h2>
            <div className="surface-card divide-y divide-slate-200/70 dark:divide-slate-800/70">
              {recentIncidents.map((incident) => {
                const done =
                  ['resolved', 'completed', 'cancelled'].includes(String(incident.status || '').toLowerCase()) ||
                  Boolean(incident.resolvedAt);
                const when = incident.startedAt || incident.updatedAt;
                const whenLabel = when
                  ? new Date(when).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
                  : null;
                return (
                  <Link
                    key={`${incident.providerId}:${incident.id}`}
                    href={`/incidents/${incident.providerId}:${incident.id}`}
                    className="flex items-start justify-between gap-3 p-4 hover:bg-slate-50 dark:hover:bg-slate-900/40 transition"
                  >
                    <span className="min-w-0">
                      <span className="block text-sm font-medium text-slate-900 dark:text-white truncate">
                        {incident.title}
                      </span>
                      {whenLabel && (
                        <span className="block text-xs text-slate-500 dark:text-slate-400 mt-0.5">{whenLabel}</span>
                      )}
                    </span>
                    <span
                      className={`shrink-0 text-xs font-semibold px-2.5 py-1 rounded-full border ${
                        done
                          ? 'bg-slate-50 text-slate-600 border-slate-200 dark:bg-slate-900/60 dark:text-slate-300 dark:border-slate-700'
                          : 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-900'
                      }`}
                    >
                      {done ? 'Resolved' : 'Ongoing'}
                    </span>
                  </Link>
                );
              })}
            </div>
            <p className="text-sm">
              <Link href={`/incidents?app=${app.id}`} className="underline text-slate-700 dark:text-slate-200">
                {name}&apos;s full outage history →
              </Link>
            </p>
          </section>
        )}

        {/* Receipts. */}
        <section className="surface-card p-5">
          <details>
            <summary className="text-sm font-semibold text-slate-900 dark:text-white cursor-pointer">
              How we know
            </summary>
            <div className="mt-3 space-y-2 text-sm text-slate-600 dark:text-slate-300">
              <p>
                {endpointOnly
                  ? `${app.providerDisplay} publishes no status page for ${name}. This verdict is whether ${name}'s servers answer, checked every few minutes; when many people on this page report problems at once, it changes to "having issues".`
                  : `This verdict is ${app.providerDisplay}'s own reported status, read every five minutes. Reports from people on this page are shown alongside it, never mixed into it.`}
              </p>
              {status.evidence.length > 0 && (
                <ul className="list-disc list-inside">
                  {status.evidence.map((item) => (
                    <li key={`${item.type}-${item.url}`}>
                      <a className="underline" href={item.url} rel="noopener noreferrer">
                        {item.label}
                      </a>
                    </li>
                  ))}
                </ul>
              )}
              <p>
                <Link href="/how-it-works" className="underline">More on how this works →</Link>
              </p>
            </div>
          </details>
        </section>
      </div>
    </main>
  );
}
