'use client';

import Script from 'next/script';
import AdminScripts from '@/components/AdminScripts';
import SalesIqLoader from '@/components/SalesIqLoader';
import { resolveSalesIqWidgetCode, stripSalesIqEmbed } from '@/lib/salesiq';
import { useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import UnifiedChatLauncher from '@/components/UnifiedChatLauncher';
import { getMarketingConsent, subscribeMarketingConsent, type MarketingConsent } from '@/lib/marketingConsent';
import { emitMarketingEvent, ensureGtag, flushPendingMarketingEvents, MARKETING_INTEGRATIONS_ENABLED, type PublicMarketingConfig } from '@/lib/marketingTracking';
import { campaignQuery, restoreCampaignParams } from '@/lib/campaignParams';
import { ctaClickEvent } from '@/lib/ctaTracking';
import { discardRevokedMarketingEvents, markMarketingProviderReady } from '@/lib/marketingDelivery';

interface SiteConfig {
  googleSearchConsoleVerification?: string;
  whatsappChatEnabled?: boolean;
  whatsappChatNumber?: string;
  whatsappChatText?: string;
  customHeadScripts?: string;
  customBodyScripts?: string;
  customFooterScripts?: string;
  zohoSalesIqCode?: string;
}

interface SiteSettings {
  whatsapp?: string;
}

/**
 * Google, Meta, TikTok and Snapchat IDs come only from Prag-Admin -> Marketing
 * Integrations and load only after cookie consent. The chat launcher and other
 * admin scripts come from the ecommerce settings.
 */
export default function TrackingLoader({ salesIqEnvironmentCode = '' }: { salesIqEnvironmentCode?: string }) {
  const [cfg, setCfg] = useState<SiteConfig | null>(null);
  const [cfgResolved, setCfgResolved] = useState(false);
  const [fallbackWhatsapp, setFallbackWhatsapp] = useState('');
  const [marketing, setMarketing] = useState<PublicMarketingConfig | null>(null);
  const [consent, setConsent] = useState<MarketingConsent>({ analytics: false, marketing: false });
  const pathname = usePathname();
  const consentDefaultsSet = useRef(false);

  useEffect(() => {
    const host = window.location.hostname;
    fetch('/api/settings', { cache: 'no-store' })
      .then((r) => (r.ok ? (r.json() as Promise<SiteSettings>) : null))
      .then((settings) => {
        if (settings) setFallbackWhatsapp((settings.whatsapp ?? '').trim());
      })
      .catch(() => {});
    // Resolved independently of site settings. A hung request must not prevent
    // the default chat launcher from appearing.
    fetch(`/api/tracking?host=${encodeURIComponent(host)}`, {
      cache: 'no-store',
      signal: AbortSignal.timeout(15000),
    })
      .then((r) => (r.ok ? (r.json() as Promise<SiteConfig>) : null))
      .catch(() => null)
      .then((config) => {
        if (config) setCfg(config);
        // Search Console verification meta — injected client-side because the
        // root layout no longer reads per-request headers (keeps pages static).
        // For GSC HTML-tag verification, prefer the GOOGLE_SITE_VERIFICATION
        // env var, which renders the tag into the static HTML.
        const verification = config?.googleSearchConsoleVerification?.trim();
        if (verification && !document.querySelector('meta[name="google-site-verification"]')) {
          const meta = document.createElement('meta');
          meta.name = 'google-site-verification';
          meta.content = verification;
          document.head.appendChild(meta);
        }
        setCfgResolved(true);
      });
  }, []);

  useEffect(() => {
    fetch('/api/marketing-config', { cache: 'no-store' })
      .then(async (response) => {
        if (!response.ok) throw new Error('Marketing config unavailable');
        return response.json() as Promise<PublicMarketingConfig>;
      })
      .then((value) => {
        setMarketing(value);
        window.__pragMarketingConfig = MARKETING_INTEGRATIONS_ENABLED ? value : { ...value, migrated: false };
        flushPendingMarketingEvents();
      })
      .catch(() => setMarketing(null));
    queueMicrotask(() => {
      const initial = getMarketingConsent();
      window.__pragMarketingConsent = initial;
      if (initial.analytics || initial.marketing) restoreCampaignParams();
      setConsent(initial);
    });
    return subscribeMarketingConsent((value) => {
      if (value.analytics || value.marketing) restoreCampaignParams();
      setConsent(value);
      window.__pragMarketingConsent = value;
      discardRevokedMarketingEvents(value);
    });
  }, []);

  useEffect(() => {
    window.__pragMarketingConsent = consent;
    discardRevokedMarketingEvents(consent);
  }, [consent]);

  useEffect(() => {
    const trackClick = (event: MouseEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      if (!target) return;
      if (target.closest('a[href^="tel:"]')) {
        emitMarketingEvent({ event: 'phone_click', link_type: 'phone' });
        return;
      }
      if (target.closest('a[href^="mailto:"]')) {
        emitMarketingEvent({ event: 'email_click', link_type: 'email' });
        return;
      }
      const whatsapp = target.closest<HTMLAnchorElement>('a[href*="wa.me/"], a[href*="api.whatsapp.com/send"]');
      if (!whatsapp) {
        const cta = ctaClickEvent(target, window.location.origin);
        if (cta) emitMarketingEvent(cta);
        return;
      }
      try {
        const url = new URL(whatsapp.href);
        if (/^\/\d+/.test(url.pathname) || url.searchParams.has('phone')) {
          emitMarketingEvent({ event: 'whatsapp_click', link_type: 'whatsapp' });
        }
      } catch {}
    };
    // Capture phase: the label is read before the click re-renders the element.
    document.addEventListener('click', trackClick, true);
    return () => document.removeEventListener('click', trackClick, true);
  }, []);

  useEffect(() => {
    const states = {
      analytics_storage: consent.analytics ? 'granted' : 'denied',
      ad_storage: consent.marketing ? 'granted' : 'denied',
      ad_user_data: consent.marketing ? 'granted' : 'denied',
      ad_personalization: consent.marketing ? 'granted' : 'denied',
    };
    const gtag = ensureGtag();
    if (!consentDefaultsSet.current) {
      gtag('consent', 'default', states);
      consentDefaultsSet.current = true;
    }
    window.dataLayer?.push({ event: 'prag_consent_update', ...states });
    gtag('consent', 'update', states);
    window.fbq?.('consent', consent.marketing ? 'grant' : 'revoke');
    if (consent.marketing) window.ttq?.grantConsent?.();
    if (!consent.marketing) {
      window.ttq?.revokeConsent?.();
      window.snaptr?.('consent', 'revoke');
    }
  }, [consent]);

  useEffect(() => {
    if (!MARKETING_INTEGRATIONS_ENABLED || !marketing || !pathname || (!consent.analytics && !consent.marketing)) return;
    const campaign = campaignQuery(window.location.search);
    emitMarketingEvent({ event: 'page_view', page_location: `${window.location.origin}${pathname}${campaign ? `?${campaign}` : ''}`, page_title: document.title });
  }, [marketing, pathname, consent]);

  // A config outage fails closed: no IDs, no tags.
  const legacy = !marketing?.migrated;
  const providerId = (key: 'ga4' | 'gtm' | 'meta' | 'tiktok' | 'snapchat') => {
    const item = MARKETING_INTEGRATIONS_ENABLED ? marketing?.providers[key] : undefined;
    return item?.enabled && item.delivery === 'direct' ? item.id.trim() : '';
  };
  const gaId = providerId('ga4');
  const gtmId = providerId('gtm');
  const metaId = providerId('meta');
  const tiktokId = providerId('tiktok');
  const snapchatId = providerId('snapchat');

  // The SalesIQ loader owns the chat widget; drop pasted copies.
  const customHeadScripts = stripSalesIqEmbed(cfg?.customHeadScripts);
  const customBodyScripts = stripSalesIqEmbed(cfg?.customBodyScripts);
  const customFooterScripts = stripSalesIqEmbed(cfg?.customFooterScripts);

  const configuredWhatsapp = (cfg?.whatsappChatNumber ?? '').trim();
  const whatsappNumber = (configuredWhatsapp || fallbackWhatsapp).replace(/\D/g, '');
  const whatsappEnabled = Boolean(cfg?.whatsappChatEnabled) || (!configuredWhatsapp && Boolean(fallbackWhatsapp));

  // GTM runs with Custom HTML ('html') and Universal Analytics ('ua') tags
  // blocked: injected scripts bypass this file's consent and vendor controls.
  return (
    <>
      {gaId && consent.analytics && <Script id="ga-loader" strategy="afterInteractive" src={`https://www.googletagmanager.com/gtag/js?id=${gaId}`} onReady={() => { const gtag = ensureGtag(); gtag('js', new Date()); gtag('config', gaId, { send_page_view: legacy }); markMarketingProviderReady('ga4'); }} />}
      {gtmId && (consent.analytics || consent.marketing) && (
        <Script id="gtm-loader" strategy="afterInteractive" onReady={() => { markMarketingProviderReady('gtm'); }}
          dangerouslySetInnerHTML={{
            __html: `(function(w,d,s,l,i){w[l]=w[l]||[];w.gtag=w.gtag||function(){w[l].push(arguments)};w.gtag('consent','default',{analytics_storage:'${consent.analytics ? 'granted' : 'denied'}',ad_storage:'${consent.marketing ? 'granted' : 'denied'}',ad_user_data:'${consent.marketing ? 'granted' : 'denied'}',ad_personalization:'${consent.marketing ? 'granted' : 'denied'}'});w[l].push({'gtm.blocklist':['html','ua']});w[l].push({'gtm.start':new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src='https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);})(window,document,'script','dataLayer','${gtmId}');`,
          }} />
      )}
      {metaId && consent.marketing && (
        <Script id="meta-pixel" strategy="afterInteractive" onReady={() => { markMarketingProviderReady('meta'); }}
          dangerouslySetInnerHTML={{
            __html: `!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');fbq('skipOpenbridge','${metaId}');fbq('init','${metaId}');${legacy ? "fbq('track','PageView');" : ''}`,
          }} />
      )}
      {tiktokId && consent.marketing && (
        <Script id="tiktok-pixel" strategy="afterInteractive" onReady={() => { markMarketingProviderReady('tiktok'); }}
          dangerouslySetInnerHTML={{
            __html: `!function(w,d,t){w.TiktokAnalyticsObject=t;var ttq=w[t]=w[t]||[];ttq.methods=["page","track","identify","instances","debug","on","off","once","ready","alias","group","enableCookie","disableCookie","holdConsent","revokeConsent","grantConsent"],ttq.setAndDefer=function(t,e){t[e]=function(){t.push([e].concat(Array.prototype.slice.call(arguments,0)))}};for(var i=0;i<ttq.methods.length;i++)ttq.setAndDefer(ttq,ttq.methods[i]);ttq.load=function(e,n){var r="https://analytics.tiktok.com/i18n/pixel/events.js",o=n&&n.partner;ttq._i=ttq._i||{},ttq._i[e]=[],ttq._i[e]._u=r,ttq._t=ttq._t||{},ttq._t[e]=+new Date,ttq._o=ttq._o||{},ttq._o[e]=n||{};n=document.createElement("script");n.type="text/javascript",n.async=!0,n.src=r+"?sdkid="+e+"&lib="+t;e=document.getElementsByTagName("script")[0];e.parentNode.insertBefore(n,e)};ttq.load('${tiktokId}');${legacy ? 'ttq.page();' : ''}}(window,document,'ttq');`,
          }} />
      )}
      {snapchatId && consent.marketing && <Script id="snap-pixel" strategy="afterInteractive" onReady={() => { markMarketingProviderReady('snapchat'); }} dangerouslySetInnerHTML={{ __html: `!function(e,t,n){if(e.snaptr)return;var a=e.snaptr=function(){a.handleRequest?a.handleRequest.apply(a,arguments):a.queue.push(arguments)};a.queue=[];var r=t.createElement('script');r.async=!0;r.src=n;var s=t.getElementsByTagName('script')[0];s.parentNode.insertBefore(r,s)}(window,document,'https://sc-static.net/scevent.min.js');snaptr('init','${snapchatId}');` }} />}

      {customHeadScripts && <AdminScripts id="custom-head" strategy="afterInteractive" snippet={customHeadScripts} />}
      {customBodyScripts && <AdminScripts id="custom-body" strategy="afterInteractive" snippet={customBodyScripts} />}
      {customFooterScripts && <AdminScripts id="custom-footer" strategy="afterInteractive" snippet={customFooterScripts} />}

      {cfgResolved && <>
        <SalesIqLoader widgetCode={resolveSalesIqWidgetCode(salesIqEnvironmentCode, cfg?.zohoSalesIqCode)} />
        <UnifiedChatLauncher
          whatsappEnabled={whatsappEnabled && Boolean(whatsappNumber)}
          whatsappNumber={whatsappNumber}
          whatsappText={(cfg?.whatsappChatText ?? '').trim() || 'Chat with us on WhatsApp'}
        />
      </>}
    </>
  );
}
