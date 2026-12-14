import { getSiteSettings } from '../lib/site-content';
import type { Metadata } from 'next';
import { siteThemeStyle } from '@leek/contracts';
import { Footer, DemoNotice } from '@leek/ui';
import '@leek/ui/styles.css';
import './theme.css';
import './services.css';
import { SiteChrome } from '../components/site-chrome';
import { SiteHeader } from '../components/site-header';
import { siteUrl } from '../lib/data';

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: { default: 'Loode24 — Koos kasvab Loode-Eesti', template: '%s | Loode24' },
  description: 'Avasta Loode-Eesti ettevõtted, kohalikud teenused, pakkumised ja töökohad. Loode24 ühendab piirkonna tegijad.',
  robots: process.env.DEMO_MODE === 'true' ? { index: false, follow: false } : { index: true, follow: true },
  openGraph: {
    type: 'website',
    locale: 'et_EE',
    siteName: 'Loode24',
    images: [{ url: '/opengraph-image', width: 1200, height: 630 }],
  },
};

export default async function Layout({ children }: { children: React.ReactNode }) {
  const { content, theme } = await getSiteSettings();
  return (
    <html lang="et">
      <body>
        <a href="#main" className="skip-link">Liigu põhisisu juurde</a>
        <SiteChrome
          themeStyle={siteThemeStyle(theme)}
          header={<>{process.env.DEMO_MODE === 'true' && <DemoNotice />}<SiteHeader /></>}
          footer={<Footer content={content} description={content.footerDescription} copyright={content.footerCopyright} signature={content.footerSignature} />}
        >
          {children}
        </SiteChrome>
      </body>
    </html>
  );
}
