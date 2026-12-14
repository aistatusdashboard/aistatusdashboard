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

describe('the one-off re-confirmation email', () => {
  const mail = renderEmailTemplate('reconfirm', { link: 'https://aistatusdashboard.com/api/email/confirm?token=abc123' })!;
  it('carries the approved wording and the exact link, in both parts', () => {
    expect(mail.subject).toBe('Incident report: your alert confirmation was never delivered');
    expect(mail.text).toContain('https://aistatusdashboard.com/api/email/confirm?token=abc123');
    expect(mail.html).toContain('href="https://aistatusdashboard.com/api/email/confirm?token=abc123"');
    expect(mail.html).toContain('Turn on my alerts');
    expect(mail.text).toContain('We will delete your address in 7 days and not contact you again.');
  });
});
