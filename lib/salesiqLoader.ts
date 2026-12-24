import { emitMarketingEvent } from '@/lib/marketingTracking';

type SalesIq = {
  ready?: () => void;
  visitor?: { chat?: (callback: () => void) => void };
};

declare global {
  interface Window {
    __pragSalesIqCode?: string;
  }
}

/** Inject the SalesIQ widget once. */
export function loadSalesIq() {
  const code = window.__pragSalesIqCode;
  if (!code || document.getElementById('zsiqscript')) return;
  const scope = window as unknown as { $zoho?: { salesiq?: SalesIq } };
  scope.$zoho = scope.$zoho || {};
  const salesiq = (scope.$zoho.salesiq = scope.$zoho.salesiq || {});
  const previousReady = salesiq.ready;
  salesiq.ready = () => {
    previousReady?.();
    // Zoho passes the visitor's name, email and question to this callback.
    // They are deliberately ignored: only the fact that a chat began is reported.
    scope.$zoho?.salesiq?.visitor?.chat?.(() => {
      emitMarketingEvent({ event: 'live_chat_started', link_type: 'live_chat' });
    });
  };
  const script = document.createElement('script');
  script.id = 'zsiqscript';
  script.defer = true;
  script.src = `https://salesiq.zohopublic.com/widget?wc=${encodeURIComponent(code)}`;
  document.body.appendChild(script);
}
