jest.mock('next/headers', () => ({ headers: jest.fn(async () => new Map()) }));
jest.mock('@/lib/db/firestore', () => ({ getDb: jest.fn() }));
jest.mock('@/lib/services/public-data', () => ({ getIncidentById: jest.fn() }));
jest.mock('@/lib/services/casual', () => ({
  ...jest.requireActual('@/lib/services/casual'),
  getCasualStatus: jest.fn(async () => ({ overall_status: 'operational' })),
}));

import { incidentNoun } from '@/lib/services/reliability';
import { getIncidentById } from '@/lib/services/public-data';
import { generateMetadata as incidentMetadata } from '@/app/(site)/incidents/[incident_id]/page';
import { generateMetadata as appMetadata } from '@/app/(site)/[appId]/page';

const incident = {
  incident_id: 'deepseek:1',
  providerId: 'deepseek',
  title: 'Login failures',
  severity: 'major_outage',
  status: 'resolved',
  startedAt: '2026-12-14T10:00:00.000Z',
  updatedAt: '2026-12-14T12:00:00.000Z',
  updates: [],
};
const forIncident = async (data: object) => {
  (getIncidentById as jest.Mock).mockResolvedValue({ ...incident, ...data });
  return incidentMetadata({ params: { incident_id: 'deepseek:1' } });
};
const forApp = (appId: string) => appMetadata({ params: Promise.resolve({ appId }) });

describe('page titles', () => {
  it('leaves "is X down" to the app page once an incident is resolved', async () => {
    const meta = await forIncident({ resolvedAt: '2026-12-14T12:00:00.000Z' });
    expect(meta.title).toBe('DeepSeek outage, Dec 14, 2026: Login failures');
    expect(meta.description).toMatch(/^DeepSeek is up right now\./);
  });

  it('says "outage" only for a real outage', async () => {
    const resolvedAt = '2026-12-14T12:00:00.000Z';
    const titleOf = async (data: object) => (await forIncident({ resolvedAt, ...data })).title;
    expect(await titleOf({ severity: 'degraded' })).toBe('DeepSeek incident, Dec 14, 2026: Login failures');
    expect(await titleOf({ severity: undefined })).toContain('DeepSeek incident,');
    expect(await titleOf({ title: 'Elevated error rates' })).toContain('DeepSeek incident,');
    expect(await titleOf({ severity: 'maintenance' })).toContain('DeepSeek maintenance,');
  });

  it.each([
    ['大语言模型 LLM 错误率升高', 'incident'],
    ['Kimi Code K3 TTFT 响应延迟升高', 'incident'],
    ['Kimi Code K3 OTPS 响应生成速度严重下降', 'incident'],
    ['Kimi Code K3 模型服务持续波动', 'incident'],
    ['DeepSeek 网页/API 部分中断', 'incident'],
    ['短信登录异常', 'outage'],
    ['API 服务可用性低', 'outage'],
    ['Kimi Code K3 请求处理严重异常', 'outage'],
  ])('reads the Chinese title %s as an %s', (title, noun) => {
    expect(incidentNoun('major_outage', title)).toBe(noun);
  });

  it('keeps "is X down" on an incident that is still going on', async () => {
    const meta = await forIncident({ status: 'investigating' });
    expect(meta.title).toBe('Is DeepSeek down? Ongoing DeepSeek outage since Dec 14, 2026');
  });

  it('leads with "status" for the apps people search that way', async () => {
    expect((await forApp('chatgpt')).title).toBe('ChatGPT status: is it down? Live uptime');
    expect((await forApp('muse')).title).toBe('Is Muse down? Live status & uptime');
  });

  it('never promises an official status where the provider has none', async () => {
    const meta = await forApp('character-ai');
    expect(meta.title).toBe('Character.AI status: is it down? Live uptime');
    expect(meta.description).toContain('publishes no status page');
  });
});
