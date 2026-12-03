import type { MetadataRoute } from 'next';
import { listCasualApps } from '@/lib/services/casual';
import { intelligenceService } from '@/lib/services/intelligence';
import { MCP_PAGE_UPDATED } from '@/lib/mcp/page-meta';

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || 'https://aistatusdashboard.com';

// Regenerated every 30 minutes so fresh incidents reach the sitemap while the
// outage is still what people are searching for.
export const revalidate = 1800;

// Incident pages carry more than half of the site's search impressions —
// Google was finding them by chance, since none were listed here.
const INCIDENT_WINDOW_DAYS = 90;
const MAX_INCIDENT_URLS = 1500;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const now = new Date();
  const staticRoutes: MetadataRoute.Sitemap = [
    { url: `${SITE_URL}/`, lastModified: now, changeFrequency: 'always', priority: 1 },
    { url: `${SITE_URL}/incidents`, lastModified: now, changeFrequency: 'hourly', priority: 0.7 },
    { url: `${SITE_URL}/reliability`, lastModified: now, changeFrequency: 'daily', priority: 0.8 },
    { url: `${SITE_URL}/mcp-server`, lastModified: new Date(MCP_PAGE_UPDATED), changeFrequency: 'monthly', priority: 0.7 },
    { url: `${SITE_URL}/embed`, changeFrequency: 'monthly', priority: 0.6 },
    { url: `${SITE_URL}/blog`, lastModified: now, changeFrequency: 'weekly', priority: 0.6 },
    { url: `${SITE_URL}/blog/most-reliable-ai`, lastModified: now, changeFrequency: 'daily', priority: 0.7 },
    { url: `${SITE_URL}/blog/chatgpt-down-august-31-2026`, changeFrequency: 'monthly', priority: 0.6 },
    { url: `${SITE_URL}/how-it-works`, changeFrequency: 'monthly', priority: 0.4 },
    { url: `${SITE_URL}/about`, changeFrequency: 'monthly', priority: 0.3 },
    { url: `${SITE_URL}/privacy`, changeFrequency: 'yearly', priority: 0.1 },
    { url: `${SITE_URL}/terms`, changeFrequency: 'yearly', priority: 0.1 },
  ];

  const summaries = await intelligenceService.getProviderSummaries().catch(() => []);
  const lastReadByProvider = new Map(
    summaries.map((s) => [s.providerId, s.lastUpdated ? new Date(s.lastUpdated) : now])
  );
  const appRoutes: MetadataRoute.Sitemap = listCasualApps().map((app) => ({
    url: `${SITE_URL}/${app.id}`,
    // Honest freshness: the provider's own status was re-read this recently, so
    // the page genuinely changed then. Without this Google assumed the page is
    // static and crawled it roughly twice a month.
    lastModified: lastReadByProvider.get(app.providerId) || now,
    changeFrequency: 'hourly',
    priority: 0.9,
  }));

  let incidentRoutes: MetadataRoute.Sitemap = [];
  try {
    const since = new Date(Date.now() - INCIDENT_WINDOW_DAYS * 24 * 60 * 60 * 1000).toISOString();
    const incidents = await intelligenceService.getIncidents({ startDate: since, limit: MAX_INCIDENT_URLS });
    incidentRoutes = incidents.map((incident) => {
      const resolved = Boolean(incident.resolvedAt);
      return {
        url: `${SITE_URL}/incidents/${incident.providerId}:${incident.id}`,
        lastModified: incident.updatedAt ? new Date(incident.updatedAt) : undefined,
        changeFrequency: resolved ? 'monthly' : 'hourly',
        priority: resolved ? 0.5 : 0.8,
      };
    });
  } catch {
    // A sitemap without incidents is still a valid sitemap.
  }

  const POPULAR = ['chatgpt','claude','gemini','grok','perplexity','deepseek','copilot','cursor'];
  const compareRoutes: MetadataRoute.Sitemap = [];
  for (let i = 0; i < POPULAR.length; i++) {
    for (let j = i + 1; j < POPULAR.length; j++) {
      compareRoutes.push({ url: `${SITE_URL}/compare/${POPULAR[i]}-vs-${POPULAR[j]}`, lastModified: now, changeFrequency: 'daily', priority: 0.6 });
    }
  }

  const CATEGORIES = ['ai-chatbot','ai-coding-assistant','ai-image-generator','ai-video-generator','ai-writing-assistant'];
  const bestRoutes: MetadataRoute.Sitemap = CATEGORIES.map((c) => ({ url: `${SITE_URL}/best/${c}`, lastModified: now, changeFrequency: 'daily' as const, priority: 0.7 }));

  return [...staticRoutes, ...appRoutes, ...incidentRoutes, ...compareRoutes, ...bestRoutes];
}
