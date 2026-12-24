'use client';

import Image, { getImageProps } from 'next/image';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import type { B2CPopupSettings } from '@/lib/b2cContent';
import type {} from '@/lib/marketingTracking';

const POPUP_OPTOUT_KEY = 'prag-main-popup-optout-until';
const POPUP_SEEN_KEY = 'prag-main-popup-seen-this-session';
const POPUP_DELAY_MS = 5000;
const EMPTY_TARGET_PAGES: string[] = [];

function matchesTargetPage(pathname: string, route: string): boolean {
  const actualSegments = pathname.split('/').filter(Boolean);
  const routeSegments = route.split('/').filter(Boolean);

  for (let index = 0; index < routeSegments.length; index += 1) {
    const segment = routeSegments[index];
    if (segment.startsWith('[...') && segment.endsWith(']')) {
      return actualSegments.length > index;
    }
    if (segment.startsWith('[[...') && segment.endsWith(']]')) {
      return true;
    }
    if (actualSegments[index] === undefined) return false;
    if (segment.startsWith('[') && segment.endsWith(']')) continue;
    if (actualSegments[index] !== segment) return false;
  }

  return actualSegments.length === routeSegments.length;
}

function isSafeHref(value: string): boolean {
  const href = value.trim();
  return (href.startsWith('/') && !href.startsWith('//'))
    || /^(https?:|mailto:|tel:)/i.test(href);
}

function trackPopupEvent(event: 'impression' | 'click' | 'dismiss' | 'opt_out') {
  const analyticsEvent = {
    impression: 'popup_impression',
    click: 'popup_cta_click',
    dismiss: 'popup_dismiss',
    opt_out: 'popup_opt_out',
  }[event];

  // One gtag call reaches GA4 and any matching GTM trigger; no second push.
  if (window.__pragMarketingConsent?.analytics) {
    window.gtag?.('event', analyticsEvent, { event_category: 'popup', site: 'b2c' });
  }

  void fetch('/api/popup-metric', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ event, site: 'b2c' }),
    keepalive: true,
  })
    .then((response) => {
      if (!response.ok) console.error(`Popup metric request failed: ${response.status}`);
    })
    .catch((error: unknown) => console.error('Popup metric request failed', error));
}

export default function PromotionalPopup({ settings }: { settings?: B2CPopupSettings }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [imageAspectRatio, setImageAspectRatio] = useState(16 / 7);
  const [loadedImage, setLoadedImage] = useState('');
  const shownThisSession = useRef(false);
  const targetPages = settings?.targetPages ?? EMPTY_TARGET_PAGES;
  const targetPagesKey = targetPages.join('|');
  const desktopImage = settings?.imageUrl || settings?.mobileImageUrl || '';
  const imageKey = `${desktopImage}|${settings?.mobileImageUrl || ''}`;

  useEffect(() => {
    if (
      !settings?.enabled
      || !desktopImage
      || !settings.ctaHref?.trim()
      || !isSafeHref(settings.ctaHref)
      || !targetPages.some((route) => matchesTargetPage(pathname, route))
      || shownThisSession.current
    ) {
      return;
    }

    try {
      const optOutUntil = Number(window.localStorage.getItem(POPUP_OPTOUT_KEY) ?? 0);
      if (optOutUntil > Date.now()) return;
      if (window.sessionStorage.getItem(POPUP_SEEN_KEY) === 'true') {
        shownThisSession.current = true;
        return;
      }
    } catch (error) {
      console.error('Unable to read popup display preference', error);
    }

    // Mounted by DeferredPopup after the visitor's first interaction.
    const timeout = window.setTimeout(() => {
      shownThisSession.current = true;
      try {
        window.sessionStorage.setItem(POPUP_SEEN_KEY, 'true');
      } catch (error) {
        console.error('Unable to save popup display preference', error);
      }
      setOpen(true);
      trackPopupEvent('impression');
    }, POPUP_DELAY_MS);

    return () => window.clearTimeout(timeout);
  }, [desktopImage, pathname, settings, targetPages, targetPagesKey]);

  useEffect(() => {
    if (!open) return;
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setOpen(false);
        trackPopupEvent('dismiss');
      }
    }
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [open]);

  const dismissDays = Math.min(365, Math.max(1, Number(settings?.dismissDays) || 30));

  if (!open || !settings) return null;

  function optOut() {
    try {
      window.localStorage.setItem(POPUP_OPTOUT_KEY, String(Date.now() + dismissDays * 24 * 60 * 60 * 1000));
    } catch (error) {
      console.error('Unable to save popup opt-out preference', error);
    }
    setOpen(false);
    trackPopupEvent('opt_out');
  }

  const popupSizes = '(max-width: 1056px) calc(100vw - 2rem), 1024px';
  const mobileSource = settings.mobileImageUrl
    ? getImageProps({ src: settings.mobileImageUrl, alt: '', width: 800, height: 1000, sizes: popupSizes }).props
    : null;

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-4"
      role="presentation"
      style={{ visibility: loadedImage === imageKey ? 'visible' : 'hidden' }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-label="Promotional flyer"
        className="relative max-h-[calc(100dvh-2rem)] w-full max-w-5xl overflow-y-auto rounded-2xl bg-white shadow-2xl"
      >
        <button
          type="button"
          aria-label="Close popup"
          onClick={optOut}
          className="absolute right-3 top-3 z-20 flex h-10 w-10 items-center justify-center rounded-full bg-white/95 text-2xl text-gray-700 shadow hover:bg-white"
        >
          &times;
        </button>
        <a
          href={settings.ctaHref}
          onClick={() => trackPopupEvent('click')}
          className="block text-left"
        >
          <div
            className="relative w-full bg-gray-100"
            style={{ aspectRatio: String(imageAspectRatio) }}
          >
            <picture>
              {mobileSource && (
                <source media="(max-width: 640px)" srcSet={mobileSource.srcSet} sizes={mobileSource.sizes} />
              )}
              <Image
                src={desktopImage}
                alt={settings.imageAlt?.trim() || 'Promotional flyer'}
                width={1600}
                height={Math.round(1600 / imageAspectRatio)}
                loading="eager"
                sizes={popupSizes}
                className="absolute inset-0 h-full w-full object-contain"
                onError={() => setLoadedImage(imageKey)}
                onLoad={(event) => {
                  const image = event.currentTarget;
                  if (image.naturalWidth && image.naturalHeight) {
                    setImageAspectRatio(image.naturalWidth / image.naturalHeight);
                    setLoadedImage(imageKey);
                  }
                }}
              />
            </picture>
          </div>
          {((settings.showTitle && settings.title?.trim()) || (settings.showMessage && settings.message?.trim())) && (
            <div className="space-y-3 p-5 sm:p-7">
              {settings.showTitle && settings.title?.trim() && (
                <h2 className="text-2xl font-bold text-gray-900">{settings.title}</h2>
              )}
              {settings.showMessage && settings.message?.trim() && (
                <p className="whitespace-pre-line text-gray-600">{settings.message}</p>
              )}
            </div>
          )}
        </a>
      </section>
    </div>
  );
}
