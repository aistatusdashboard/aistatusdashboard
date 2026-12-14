import { renderEmailTemplate } from '@/lib/utils/email-templates';

const base = { providerName: 'Muse', appUrl: 'https://aistatusdashboard.com/muse', unsubscribeUrl: 'https://x/u' };

describe('alerts for an app with no status page', () => {
  it('says the alert comes from reports, not from the company', () => {
    const mail = renderEmailTemplate('status_change', { ...base, currentStatus: 'degraded', basis: 'reports', reportCount: 23 })!;
    expect(mail.subject).toBe('Muse is not working for many people');
    expect(mail.text).toContain('23 people reported problems with Muse');
    expect(mail.text).toContain('not from the company');
    expect(mail.text).not.toMatch(/is having issues|is down/);
  });
  it('does not claim a fix when the reports stop', () => {
    const mail = renderEmailTemplate('status_change', { ...base, currentStatus: 'operational', basis: 'reports' })!;
    expect(mail.subject).toBe('Muse: reports have stopped');
    expect(mail.text).toContain('cannot confirm a fix');
    expect(mail.text).not.toContain('is back up');
  });
  it('leaves ordinary alerts as they were', () => {
    expect(renderEmailTemplate('status_change', { ...base, providerName: 'ChatGPT (OpenAI)', currentStatus: 'operational' })!.subject).toBe('ChatGPT (OpenAI) is back up');
    expect(renderEmailTemplate('status_change', { ...base, providerName: 'ChatGPT (OpenAI)', currentStatus: 'degraded' })!.subject).toBe('ChatGPT (OpenAI) is having issues');
  });
});
