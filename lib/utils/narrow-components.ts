import type { NormalizedProviderSummary, NormalizedSeverity } from '@/lib/types/ingestion';

// A provider whose status lives on someone else's status page (Replicate's
// moved onto Cloudflare's when Cloudflare bought it) is only a few lines of
// that page. `metadata.components` on the source names those lines; everything
// else on the page - the owner's other components, incidents and maintenance -
// is dropped before it is stored, and the status is the worst of those lines.
const RANK: Record<string, number> = { operational: 0, unknown: 0, maintenance: 1, degraded: 2, partial_outage: 3, major_outage: 4 };
const norm = (value: unknown) => String(value || '').trim().toLowerCase();

export function narrowToComponents(summary: NormalizedProviderSummary, names: string[]): NormalizedProviderSummary {
  const wanted = new Set(names.map(norm).filter(Boolean));
  if (!wanted.size) return summary;
  const components = (summary.components || []).filter((component) => wanted.has(norm(component.name)));
  const ids = new Set(components.map((component) => String(component.id)));
  const touches = (list: string[] | undefined, byName: string[] | undefined) =>
    (list || []).some((id) => ids.has(String(id))) || (byName || []).some((name) => wanted.has(norm(name)));
  const status = components.length
    ? components.reduce<NormalizedSeverity>((worst, component) => {
        const s = String(component.status) as NormalizedSeverity;
        return (RANK[s] ?? 0) > (RANK[worst] ?? 0) ? s : worst;
      }, 'operational')
    : 'unknown'; // the named lines are gone from the page: we no longer know
  return {
    ...summary,
    status,
    components,
    incidents: (summary.incidents || []).filter((incident) => touches(incident.impactedComponents, incident.impactedComponentNames)),
    maintenances: (summary.maintenances || []).filter((m) => touches(m.affectedComponents, undefined)),
  };
}
