'use client';

import Image from 'next/image';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import type { B2CPopupSettings } from '@/lib/b2cContent';

const POPUP_OPTOUT_KEY = 'prag-main-popup-optout-until';
const POPUP_SEEN_KEY = 'prag-main-popup-seen-this-session';
const POPUP_DELAY_MS = 5000;
const EMPTY_TARGET_PAGES: string[] = [];

declare global {
  interface Window {
    dataLayer?: Array<Record<string, unknown>>;
    gtag?: (...args: unknown[]) => void;
  }
}

function matchesTargetPage(pathname: string, route: string): boolean {
  const actualSegments = pathname.split('/').filter(Boolean);
  const routeSegments = route.split('/').filter(Boolean);

  for (let index = 0; index < routeSegments.length; index += 1) {
    const segment = routeSegments[index];
    if (segment.startsWith('[...') && segment.endsWith(']')) {
      return actualSegments.length > index;
    }
    if (segment.startsWith('[[...') && segment.endsWith(']]')) return true;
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

  window.gtag?.('event', analyticsEvent, { event_category: 'popup', site: 'b2c' });
  window.dataLayer?.push({ event: analyticsEvent, site: 'b2c' });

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
  const shownThisSession = useRef(false);
  const targetPages = settings?.targetPages ?? EMPTY_TARGET_PAGES;
  const targetPagesKey = targetPages.join('|');

  useEffect(() => {
    if (
      !settings?.enabled
      || !settings.title?.trim()
      || !settings.ctaLabel?.trim()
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
  }, [pathname, settings, targetPages, targetPagesKey]);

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

  function dismiss() {
    setOpen(false);
    trackPopupEvent('dismiss');
  }

  const desktopImage = settings.imageUrl || settings.mobileImageUrl;

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-4"
      role="presentation"
      onClick={dismiss}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="prag-main-popup-title"
        className="relative w-full max-w-2xl overflow-hidden rounded-2xl bg-white shadow-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        <button
          type="button"
          aria-label="Close popup"
          onClick={dismiss}
          className="absolute right-3 top-3 z-10 flex h-10 w-10 items-center justify-center rounded-full bg-white/90 text-2xl text-gray-700 shadow hover:bg-white"
        >
          &times;
        </button>
        {desktopImage && (
          <div className="relative aspect-[16/7] w-full bg-gray-100">
            <picture>
              {settings.mobileImageUrl && (
                <source media="(max-width: 640px)" srcSet={settings.mobileImageUrl} />
              )}
              <Image
                src={desktopImage}
                alt={settings.imageAlt?.trim() || ''}
                fill
                sizes="(max-width: 768px) 100vw, 672px"
                className="object-cover"
              />
            </picture>
          </div>
        )}
        <div className="p-6 sm:p-8">
          <h2 id="prag-main-popup-title" className="text-2xl font-bold text-gray-900">
            {settings.title}
          </h2>
          {settings.message && <p className="mt-3 whitespace-pre-line text-gray-600">{settings.message}</p>}
          <a
            href={settings.ctaHref}
            onClick={() => trackPopupEvent('click')}
            className="mt-6 inline-flex min-h-11 items-center justify-center rounded-lg bg-amber-600 px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-amber-700"
          >
            {settings.ctaLabel}
          </a>
          <button
            type="button"
            onClick={optOut}
            className="ml-4 mt-6 text-sm text-gray-500 underline underline-offset-2 hover:text-gray-800"
          >
            Don&apos;t show this again for {dismissDays} days
          </button>
        </div>
      </section>
    </div>
  );
}
