import type { Metadata, Viewport } from 'next';
import { resolveSalesIqWidgetCode } from '@/lib/salesiq';
import { CartProvider } from '@/lib/CartContext';
import { WishlistProvider } from '@/lib/WishlistContext';
import TrackingLoader from '@/components/TrackingLoader';
import CookieConsentLoader from '@/components/CookieConsentLoader';
import SiteShell from '@/components/SiteShell';
import DeferredPopup from '@/components/DeferredPopup';
import { getB2CPublicContent } from '@/lib/b2cContent';
import './globals.css';

// Site-wide Organization structured data. References the same Organization
// entity as the brand site (www.prag.global) so Google links the shop to the
// brand knowledge panel. Logo must be >= 112x112px per Google's rules.
// https://developers.google.com/search/docs/appearance/structured-data/logo
const organizationJsonLd = {
  '@context': 'https://schema.org',
  '@type': 'Organization',
  '@id': 'https://www.prag.global/#organization',
  name: 'PRAG',
  url: 'https://www.prag.global/',
  logo: 'https://www.prag.global/images/prag-logo.png',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
};

export const metadata: Metadata = {
  title: {
    default: 'PRAG Shop – Inverters, Stabilizers, Batteries & Solar Products',
    template: '%s | PRAG Shop',
  },
  description: 'Shop PRAG inverters, voltage stabilizers, lithium batteries and solar products online, with secure payment and nationwide delivery across Nigeria.',
  metadataBase: new URL('https://shop.prag.global'),
  alternates: { canonical: 'https://shop.prag.global' },
  openGraph: {
    title: 'PRAG Shop – Inverters, Stabilizers, Batteries & Solar Products',
    description: 'Shop PRAG inverters, voltage stabilizers, lithium batteries and solar products online, with secure payment and nationwide delivery across Nigeria.',
    url: 'https://shop.prag.global/',
    siteName: 'PRAG',
    images: [
      {
        url: 'https://central.prag.global/wp-content/uploads/2026/04/Prag-Logo.png',
        width: 1200,
        height: 630,
        alt: 'PRAG Shop – Inverters, Stabilizers, Batteries & Solar Products',
      },
    ],
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'PRAG Shop – Inverters, Stabilizers, Batteries & Solar Products',
    description: 'Shop PRAG inverters, voltage stabilizers, lithium batteries and solar products online, with secure payment and nationwide delivery across Nigeria.',
    images: ['https://central.prag.global/wp-content/uploads/2026/04/Prag-Logo.png'],
  },
  // Search Console verification must be in the static HTML (GSC does not run
  // JS for HTML-tag verification). Set GOOGLE_SITE_VERIFICATION in env; the
  // admin-configured value is also injected client-side by TrackingLoader.
  verification: process.env.GOOGLE_SITE_VERIFICATION
    ? { google: process.env.GOOGLE_SITE_VERIFICATION }
    : undefined,
};

export default async function RootLayout({ children, modal }: { children: React.ReactNode; modal: React.ReactNode }) {
  const content = await getB2CPublicContent();
  const salesIqEnvironmentCode = process.env.ZOHO_SALESIQ_WIDGET_CODE?.trim() || '';
  // Validate deployment overrides during rendering/build, before client execution.
  if (salesIqEnvironmentCode) resolveSalesIqWidgetCode(salesIqEnvironmentCode);

  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <link rel="preconnect" href="https://www.termsfeed.com" />
        <link rel="preload" href="/fonts/onest-latin-v1.woff2" as="font" type="font/woff2" crossOrigin="anonymous" />
        <link rel="preload" href="/fonts/space-grotesk-latin-v1.woff2" as="font" type="font/woff2" crossOrigin="anonymous" />
      </head>
      <body className="antialiased" suppressHydrationWarning>
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(organizationJsonLd) }}
        />
        <CookieConsentLoader />
        <CartProvider>
          <WishlistProvider>
            <SiteShell>
              {children}
            </SiteShell>
            {modal}
            <DeferredPopup settings={content?.popup} />
          </WishlistProvider>
        </CartProvider>
        <TrackingLoader salesIqEnvironmentCode={salesIqEnvironmentCode} />
      </body>
    </html>
  );
}
