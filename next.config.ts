import type { NextConfig } from 'next';
import { LEGACY_REDIRECTS } from './lib/redirects';

const isDev = process.env.NODE_ENV === 'development';
// The Vercel extension can inject its staff toolbar on production domains too.
const previewToolbar = process.env.VERCEL_ENV === 'preview' || process.env.VERCEL_ENV === 'production';
const previewToolbarScript = previewToolbar ? ' https://vercel.live' : '';
const previewToolbarConnect = previewToolbar ? ' https://vercel.live wss://ws-us3.pusher.com' : '';
const previewToolbarImage = previewToolbar ? ' https://vercel.live https://vercel.com' : '';
const previewToolbarFrame = previewToolbar ? ' https://vercel.live' : '';
const previewToolbarStyle = previewToolbar ? ' https://vercel.live' : '';
const previewToolbarFont = previewToolbar ? ' https://vercel.live https://assets.vercel.com' : '';

const nextConfig: NextConfig = {
  devIndicators: false,
  poweredByHeader: false,
  httpAgentOptions: {
    keepAlive: true,
  },
  images: {
    remotePatterns: [
      { protocol: 'https', hostname: 'central.prag.global' },
      { protocol: 'https', hostname: 'placehold.co' },
      { protocol: 'https', hostname: 'images.unsplash.com' },
    ],
    qualities: [75, 80, 85],
    // Cache optimized image variants for a day. 0 would force the optimizer to
    // re-process every /_next/image request, adding latency and CPU per image.
    minimumCacheTTL: 86400,
    formats: ['image/avif', 'image/webp'],
  },
  env: {
    NEXT_PUBLIC_SHOP_URL: process.env.NEXT_PUBLIC_SHOP_URL ?? 'https://shop.xyz.com',
    // Lets the client Turnstile component detect preview deployments and use
    // Cloudflare's test sitekey (production sitekey rejects *.vercel.app hosts).
    NEXT_PUBLIC_VERCEL_ENV: process.env.VERCEL_ENV ?? '',
  },
  async redirects() {
    return [
      ...LEGACY_REDIRECTS.map((r) => ({ ...r, permanent: true })),
    ];
  },
  async headers() {
    // The two *.run.app hosts in connect-src are the event gateways configured in
    // PRAG's own Meta pixel (244250522703133). Before allowing any other new host,
    // confirm that PRAG uses the vendor: an unknown one means a rogue tag.
    return [
      {
        source: '/fonts/:file*',
        headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }],
      },
      {
        source: '/(.*)',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Cross-Origin-Opener-Policy', value: 'same-origin-allow-popups' },
          { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains; preload' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
          {
            key: 'Content-Security-Policy',
            value: [
              "default-src 'self'",
              // Allow unsafe-eval only in dev (React DevTools / HMR need it)
              isDev
                ? `script-src 'self' 'unsafe-inline' 'unsafe-eval' https://www.googletagmanager.com https://www.google-analytics.com https://js.paystack.co https://www.termsfeed.com https://challenges.cloudflare.com https://connect.facebook.net https://analytics.tiktok.com https://sc-static.net https://*.sc-static.net https://snap.licdn.com https://s.pinimg.com https://static.ads-twitter.com https://www.redditstatic.com https://bat.bing.com https://www.googleadservices.com https://*.googleadservices.com https://*.doubleclick.net https://salesiq.zohopublic.com https://static.zohocdn.com https://*.zoho.com https://*.zohopublic.com${previewToolbarScript}`
                : `script-src 'self' 'unsafe-inline' https://www.googletagmanager.com https://www.google-analytics.com https://js.paystack.co https://www.termsfeed.com https://challenges.cloudflare.com https://connect.facebook.net https://analytics.tiktok.com https://sc-static.net https://*.sc-static.net https://snap.licdn.com https://s.pinimg.com https://static.ads-twitter.com https://www.redditstatic.com https://bat.bing.com https://www.googleadservices.com https://*.googleadservices.com https://*.doubleclick.net https://salesiq.zohopublic.com https://static.zohocdn.com https://*.zoho.com https://*.zohopublic.com${previewToolbarScript}`,
              `style-src 'self' 'unsafe-inline' https://static.zohocdn.com https://salesiq.zohopublic.com${previewToolbarStyle}`,
              `img-src 'self' data: blob: https://central.prag.global https://images.unsplash.com https://www.google-analytics.com https://www.googletagmanager.com https://www.google.com https://www.google.com.ng https://stats.g.doubleclick.net https://www.termsfeed.com https://www.facebook.com https://connect.facebook.net https://analytics.tiktok.com https://*.tiktok.com https://sc-static.net https://*.sc-static.net https://*.snapchat.com https://px.ads.linkedin.com https://ct.pinterest.com https://analytics.twitter.com https://t.co https://www.redditstatic.com https://bat.bing.com https://c.bing.com https://*.zohopublic.com https://*.zoho.com https://static.zohocdn.com https://pagead2.googlesyndication.com${previewToolbarImage}`,
              `font-src 'self' data: https://static.zohocdn.com${previewToolbarFont}`,
              `connect-src 'self' https://mpc-pilot-3-s6uit34pua-ew.a.run.app https://bded8a3c6ae-1-1053047382554.us-central1.run.app https://pagead2.googlesyndication.com https://central.prag.global https://www.google-analytics.com https://analytics.google.com https://region1.google-analytics.com https://www.googletagmanager.com https://www.google.com https://stats.g.doubleclick.net https://*.doubleclick.net https://*.googleadservices.com https://api.paystack.co https://www.termsfeed.com https://challenges.cloudflare.com https://connect.facebook.net https://www.facebook.com https://analytics.tiktok.com https://*.tiktok.com https://sc-static.net https://*.sc-static.net https://*.snapchat.com https://tr.snapchat.com https://px.ads.linkedin.com https://ct.pinterest.com https://analytics.twitter.com https://t.co https://events.reddit.com https://*.reddit.com https://bat.bing.com https://c.bing.com https://*.zohopublic.com wss://*.zohopublic.com https://static.zohocdn.com https://*.zoho.com wss://*.zoho.com${previewToolbarConnect}`,
              `frame-src 'self' https://js.paystack.co https://checkout.paystack.com https://www.googletagmanager.com https://www.google.com https://*.doubleclick.net https://www.facebook.com https://px.ads.linkedin.com https://www.termsfeed.com https://challenges.cloudflare.com https://*.zohopublic.com https://*.zoho.com${previewToolbarFrame}`,
              "object-src 'none'",
              "base-uri 'self'",
              "form-action 'self' https://www.facebook.com/tr/",
              "frame-ancestors 'self'",
              'upgrade-insecure-requests',
            ].join('; '),
          },
        ],
      },
    ];
  },
};

export default nextConfig;
