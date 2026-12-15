import Link from 'next/link';

export const metadata = {
  title: 'Privacy Policy',
  description:
    'How AI Status handles your data: no account, nothing sold, analytics cookies only with your consent, and how to delete what we hold.',
  alternates: { canonical: '/privacy' },
};

// Every statement here must match what the code does. When the code changes
// (what is stored, for how long, or who processes it), change this page and
// the date below, and the Data safety form in Play Console and the App Privacy
// answers in App Store Connect with it. Sentences that name the Android app are
// marked data-hide-in-ios-app: they stay on the web and are hidden in the iOS app.
const UPDATED = '15 December 2026';
const CONTACT = 'hello@aistatusdashboard.com';

const h2 = 'text-base font-semibold text-slate-900 dark:text-white';
const card = 'surface-card p-6 space-y-4 text-sm text-slate-600 dark:text-slate-300';
const strong = 'text-slate-900 dark:text-white';

export default function PrivacyPage() {
  return (
    <main className="px-4 sm:px-6 py-10">
      <div className="max-w-3xl mx-auto space-y-6">
        <header className="pt-4 space-y-3">
          <h1 className="text-3xl md:text-4xl font-bold tracking-tight text-slate-900 dark:text-white">Privacy Policy</h1>
          <p className="text-base text-slate-600 dark:text-slate-300">
            This covers the website aistatusdashboard.com<span data-hide-in-ios-app>, the AI Status Android app</span>{' '}
            and the AI Status iOS app, which show the same site.
            Minimal by design: there are no accounts, and nothing is sold.
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">Last updated: {UPDATED}</p>
        </header>

        <section className={card}>
          <h2 className={h2}>Who runs it and how to reach us</h2>
          <p>
            AI Status is built and run by Khalid Saidi, an individual. It is independent and not affiliated with any
            AI provider. For anything about your data, write to{' '}
            <a className="underline" href={`mailto:${CONTACT}`}>{CONTACT}</a>.
          </p>
        </section>

        <section className={card}>
          <h2 className={h2}>What we collect</h2>
          <p>
            You cannot create an account or sign in, so there is no profile, password or sign-in data. What the site
            and app can hold is listed here, and each item exists only if you use that feature.
          </p>
          <p>
            <strong className={strong}>Just reading the site.</strong> The status data comes from providers&apos; public
            status pages; none of it is about you. Our hosting keeps standard request logs (IP address, browser type,
            page requested, time) for security and troubleshooting.
          </p>
          <p>
            <strong className={strong}>&ldquo;It&apos;s broken for me too&rdquo; reports.</strong> Anonymous. We store
            the app, the kind of issue, a coarse region, and hashed technical identifiers used only to filter spam and
            duplicates. Your IP address is used at that moment for abuse prevention and stored only as a masked prefix.
          </p>
          <p>
            <strong className={strong}>Email alerts.</strong> If you sign up, we store your email address and the apps
            you chose, solely to send the alerts you asked for.
          </p>
          <p>
            <strong className={strong}>Notifications on this device.</strong> If you turn on notifications for an app,
            we store your browser&apos;s push address (a URL issued by your browser&apos;s push service), its encryption
            keys, and the apps you chose. In the iOS app, we store instead the device token that the Apple Push
            Notification service issues to the app, and the apps you chose. Neither is linked to a name or an email
            address.
          </p>
          <p>
            <strong className={strong}>Analytics.</strong> We use Google Analytics. If you accept it in the cookie
            banner, it records pages viewed and actions such as turning notifications on, with a cookie-based device
            identifier and an approximate location derived from your IP address. If you decline, or before you choose,
            no analytics cookies are set and no identifier is stored, but Google Analytics still receives anonymous,
            cookieless signals (that a page was viewed or an action happened, and the country it came from) that
            cannot be tied to you or your device. Separately, our server sends Google Analytics anonymous counts of
            events such as &ldquo;an alert subscription was created&rdquo;, with a random ID that is not linked to you.
          </p>
        </section>

        <section className={card}>
          <h2 className={h2}>Stored on your device</h2>
          <p>
            Your browser keeps your dark-mode choice, your cookie choice, the list of apps you turned notifications on
            for, and, so the app can show something without a connection, a copy of the last pages you opened (up to
            40). None of this is sent to us. Clearing the site&apos;s data in your browser
            <span data-hide-in-ios-app>, or uninstalling the Android app and clearing Chrome&apos;s data for the site,</span>{' '}
            removes it. Deleting the iOS app removes what it kept.
          </p>
        </section>

        <section className={card}>
          <h2 className={h2}>Who processes it for us</h2>
          <ul className="list-disc pl-5 space-y-1">
            <li>Google Cloud and Firebase (hosting, database, request logs)</li>
            <li>Resend (sending alert and confirmation emails)</li>
            <li>Google Analytics (as described above)</li>
            <li>
              Your browser&apos;s push service, such as Google&apos;s Firebase Cloud Messaging for Chrome, Mozilla for
              Firefox or Apple for Safari, and the Apple Push Notification service for the iOS app (delivering
              notifications you turned on)
            </li>
          </ul>
          <p>
            <strong className={strong}>We do not sell personal data</strong>, and we do not share it with anyone for
            their own use. There are no ads and no advertising identifiers.
          </p>
        </section>

        <section className={card} id="deleting">
          <h2 className={h2}>How long we keep it, and how to delete it</h2>
          <ul className="list-disc pl-5 space-y-1">
            <li>
              <strong className={strong}>Email alerts:</strong> until you unsubscribe. Every email has an unsubscribe
              link, and using it deletes your address from our database. An address that is never confirmed is not sent
              anything.
            </li>
            <li>
              <strong className={strong}>Notifications:</strong> until you turn them off on the app&apos;s page, which
              deletes the record (in the iOS app, the stored device token), or until your browser&apos;s push service
              or Apple tells us the address or token has expired, when we delete it automatically.
            </li>
            <li>
              <strong className={strong}>Reports:</strong> kept as anonymous statistics. They cannot be traced back to
              you, so there is nothing of yours to delete.
            </li>
            <li>
              <strong className={strong}>Analytics:</strong> Google Analytics keeps event data for 14 months.
            </li>
            <li>
              <strong className={strong}>Request logs:</strong> 30 days.
            </li>
          </ul>
          <p>
            To have your email address or anything else we hold about you deleted, or to ask what we hold, write to{' '}
            <a className="underline" href={`mailto:${CONTACT}`}>{CONTACT}</a> from the address concerned. We answer
            within 30 days.
          </p>
        </section>

        <section className={card}>
          <h2 className={h2}>Cookies and your choices</h2>
          <p>
            Essential browser storage powers core features such as your dark-mode preference. Analytics cookies are set
            only after you accept them; without them, only the anonymous signals described above are sent. You can change your choice any time via the{' '}
            <strong>Cookie preferences</strong> link in the footer.
          </p>
        </section>

        <section className={card}>
          <h2 className={h2}>Children</h2>
          <p>
            AI Status is a general-audience tool and is not directed to children under 13. We do not knowingly collect
            personal data from children. If you believe a child has given us an email address, write to us and we will
            delete it.
          </p>
        </section>

        <section className={card}>
          <h2 className={h2}>Changes</h2>
          <p>
            If this policy changes, the date at the top changes with it. See also the{' '}
            <Link className="underline" href="/terms">Terms</Link>.
          </p>
        </section>
      </div>
    </main>
  );
}
