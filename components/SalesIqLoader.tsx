'use client';

import { useEffect } from 'react';
import { onFirstInteraction } from '@/lib/firstInteraction';
import { getMarketingConsent, subscribeMarketingConsent } from '@/lib/marketingConsent';
import { loadSalesIq } from '@/lib/salesiqLoader';

/**
 * Zoho SalesIQ tracks visitors as well as providing chat, so it loads only with
 * analytics consent (on first interaction, to keep page load fast). Without
 * consent it loads solely when the visitor opens live chat: see
 * UnifiedChatLauncher, which calls loadSalesIq() directly.
 */
export default function SalesIqLoader({ widgetCode }: { widgetCode: string }) {
  useEffect(() => {
    window.__pragSalesIqCode = widgetCode;
    const stopWaiting = onFirstInteraction(() => { if (getMarketingConsent().analytics) loadSalesIq(); });
    const unsubscribe = subscribeMarketingConsent((consent) => { if (consent.analytics) onConsent(); });
    // Answering the banner is itself an interaction, so load straight away then.
    // The initial sync event for returning visitors must still wait for one.
    let engaged = false;
    const stopEngaged = onFirstInteraction(() => { engaged = true; });
    function onConsent() { if (engaged) loadSalesIq(); }
    return () => { stopWaiting(); stopEngaged(); unsubscribe(); };
  }, [widgetCode]);
  return null;
}
