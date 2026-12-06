import { narrowToComponents } from '@/lib/utils/narrow-components';

const page: any = {
  providerId: 'replicate', sourceId: 's', status: 'degraded', lastUpdated: 'now',
  components: [
    { id: 'a', name: 'Replicate', status: 'operational' },
    { id: 'b', name: 'Paris, France - (CDG)', status: 'partial_outage' },
  ],
  incidents: [
    { id: '1', title: 'CDG re-routed', impactedComponents: ['b'] },
    { id: '2', title: 'Replicate predictions failing', impactedComponents: ['a'] },
    { id: '3', title: 'Named only', impactedComponents: [], impactedComponentNames: ['Replicate'] },
  ],
  maintenances: [{ id: 'm', affectedComponents: ['b'] }],
};

describe('a provider that is one line of someone else\'s status page', () => {
  it('is judged by its own line, not the page', () => {
    const out = narrowToComponents(page, ['Replicate']);
    expect(out.status).toBe('operational');
    expect(out.incidents.map((i: any) => i.id)).toEqual(['2', '3']);
    expect(out.maintenances).toEqual([]);
  });
  it('says unknown when its line is no longer on the page', () => {
    expect(narrowToComponents(page, ['Gone']).status).toBe('unknown');
  });
});
