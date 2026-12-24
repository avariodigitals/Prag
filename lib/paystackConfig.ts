export function isPaystackGateway(id: string): boolean {
  return id.toLowerCase().includes('paystack');
}

type GatewaySettings = Record<string, { value?: string } | undefined>;

/**
 * The public key to charge with, or '' when card payment cannot be completed.
 * Prag-Admin's value wins; when it is blank, use the one in WooCommerce's own
 * Paystack settings. The server must hold the secret key of the same mode,
 * otherwise a customer could pay for an order we are unable to confirm.
 */
export function usablePaystackKey(adminKey: string | undefined, gateway: GatewaySettings | undefined, secretKey: string | undefined): string {
  const testMode = gateway?.testmode?.value === 'yes';
  const key = adminKey?.trim() || gateway?.[testMode ? 'test_public_key' : 'live_public_key']?.value?.trim() || '';
  const mode = /^pk_(live|test)_/.exec(key)?.[1];
  return mode && secretKey?.trim().startsWith(`sk_${mode}_`) ? key : '';
}
